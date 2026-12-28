// Data layer. Shared mode keeps a full copy of the data and a queue of unsent changes in
// IndexedDB, so the app opens and can be edited offline; the queue is sent when back online.
// Once db/setup.sql has been run the docs table is closed, and data is read and written through
// app_pull/app_push with the team code. Until a code is entered the page is covered (html.app-locked).
// The app file carries its own simpler makeDb; this one is loaded first and takes its place.
(function () {
const C = window.APP_CONFIG || {}, shared = !!(C.SUPABASE_URL && C.SUPABASE_KEY);
window.APP_MODE = shared ? "shared" : "local";
const LS = (k, v) => { try { return v === undefined ? localStorage.getItem(k) || "" : v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch (e) { return "" } };
let code = LS("app-code");
const cover = v => { document.documentElement.classList.toggle("app-locked", v); if (v) document.documentElement.classList.remove("app-wait"); window.dispatchEvent(new Event("app-lock")) };
if (shared && !code) LS("app-lock") ? cover(true) : document.documentElement.classList.add("app-wait");
window.dbStatus = { online: true, pending: 0, error: "" };

const clone = o => JSON.parse(JSON.stringify(o));
const rand = () => Math.random().toString(36).slice(2, 12);
const isObj = x => !!x && typeof x === "object" && !Array.isArray(x);

// JSON with sorted keys and without the internal write id (_w), for comparisons.
const canon = x => Array.isArray(x) ? "[" + x.map(canon).join() + "]"
  : isObj(x) ? "{" + Object.keys(x).filter(k => k !== "_w" && x[k] !== undefined).sort().map(k => JSON.stringify(k) + ":" + canon(x[k])).join() + "}"
  : String(JSON.stringify(x));
const same = (a, b) => canon(a) === canon(b);

// Three-way merge: what I changed (base -> mine) applied on top of what is on the server.
// Stock quantities are added up, so two people who each took 2 offline reduce the stock by 4.
const itemKey = x => isObj(x) ? x.id || x.name : typeof x === "string" ? x : undefined;
const keyed = a => { const m = new Map(); for (const x of a) { const k = itemKey(x); if (!k || m.has(k)) return null; m.set(k, x) } return m };
function merge(base, mine, theirs, stock, key) {
  if (same(mine, base)) return theirs;
  if (same(theirs, base)) return mine;
  if (stock && key === "qty" && [base, mine, theirs].every(v => v != null && v !== "" && isFinite(v)))
    return Math.max(0, +(+theirs + +mine - +base).toFixed(6));
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {}, out = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = merge(b[k], mine[k], theirs[k], stock, k);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const b = keyed(Array.isArray(base) ? base : []), m = keyed(mine), t = keyed(theirs);
    if (!b || !m || !t) return mine;
    const out = [];
    t.forEach((x, k) => { if (m.has(k)) out.push(merge(b.get(k), m.get(k), x)); else if (!b.has(k)) out.push(x) });
    m.forEach((x, k) => { if (!t.has(k) && !b.has(k)) out.push(x) });
    return out;
  }
  return mine;
}
window.dbMerge = merge;

const makeDb = function () {
  const view = {}, ls = {};
  let ready = !shared, write;
  const col = n => view[n] || (view[n] = new Map());
  const snap = n => ({ docs: [...col(n)].map(([id, d]) => ({ id, data: () => d })) });
  const emit = n => (ls[n] || []).slice().forEach(f => { try { f(snap(n)) } catch (e) { console.error(e) } });
  const show = (n, id, d) => { if (!d || d._deleted) col(n).delete(id); else col(n).set(id, d) };

  if (!shared) {
    const KEY = "inventory_app_v1";
    try { const j = JSON.parse(localStorage.getItem(KEY) || "{}"); for (const n in j) for (const id in j[n]) col(n).set(id, j[n][id]) } catch (e) {}
    write = async (n, id, d) => {
      show(n, id, d); emit(n);
      const o = {}; for (const c in view) o[c] = Object.fromEntries(view[c]);
      localStorage.setItem(KEY, JSON.stringify(o));
    };
  } else write = sharedStore();

  function sharedStore() {
    const rest = C.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/", url = rest + "docs";
    const H = { apikey: C.SUPABASE_KEY, Authorization: "Bearer " + C.SUPABASE_KEY, "Content-Type": "application/json" };
    const server = new Map();  // "col/id" -> last version known to be on the server
    const pend = new Map();    // "col/id" -> {col, id, base, data, sent}: changes not confirmed yet
    const tab = rand();        // owner of this window's queue entries
    let idb = null, loaded = false, since = "", running = null, again = false;

    const status = p => {
      Object.assign(window.dbStatus, p, { pending: pend.size });
      window.dispatchEvent(new Event("db-status"));
    };

    // --- IndexedDB ---
    const open = () => new Promise((ok, no) => {
      const r = indexedDB.open("yahdav", 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("docs"); r.result.createObjectStore("outbox") };
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
    });
    const tx = fn => !idb ? Promise.resolve() : new Promise((ok, no) => {
      const t = idb.transaction(["docs", "outbox"], "readwrite");
      t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error);
      fn(t.objectStore("docs"), t.objectStore("outbox"));
    });
    const readAll = name => new Promise((ok, no) => {
      const out = [], r = idb.transaction(name).objectStore(name).openCursor();
      r.onsuccess = () => { const c = r.result; if (c) { out.push([c.key, c.value]); c.continue() } else ok(out) };
      r.onerror = () => no(r.error);
    });
    const saveEntry = (box, k) => pend.has(k) ? box.put(pend.get(k), tab + "|" + k) : box.delete(tab + "|" + k);

    // The server holds version s of a document with an unsent change: re-apply the change on top of it.
    function rebase(k, s) {
      const p = pend.get(k);
      if (!p) return;
      // Our last send arrived although its answer was lost, so only later edits are still unsent.
      if (p.sent && s._w === p.sent._w) p.base = p.sent;
      p.sent = null;
      if (s._deleted) { pend.delete(k); return }
      if (!p.data._deleted) {
        const d = merge(p.base || {}, p.data, s, p.col === "items");
        if (same(d, s)) { pend.delete(k); return }
        p.data = { ...d, _w: rand() };
      }
      p.base = s;
    }

    // Take over changes left by windows that were closed before sending them.
    async function adopt() {
      if (!idb) return 0;
      const left = (await readAll("outbox")).filter(([key]) => !key.startsWith(tab + "|"));
      if (!left.length) return 0;
      const work = async () => {
        const live = navigator.locks ? (await navigator.locks.query()).held.map(l => l.name) : [];
        const mine = (await readAll("outbox")).filter(([key]) => !key.startsWith(tab + "|") && !live.includes("tab-" + key.split("|")[0]));
        const touched = new Set();
        for (const [, o] of mine) {
          const k = o.col + "/" + o.id, p = pend.get(k);
          if (p) { if (!p.data._deleted) p.data = o.data._deleted ? o.data : { ...merge(o.base || {}, o.data, p.data, o.col === "items"), _w: rand() } }
          else { pend.set(k, o); const s = server.get(k); if (s && !same(s, o.base)) rebase(k, s) }
          show(o.col, o.id, pend.has(k) ? pend.get(k).data : server.get(k));
          touched.add(o.col);
        }
        await tx((docs, box) => mine.forEach(([key, o]) => { box.delete(key); saveEntry(box, o.col + "/" + o.id) }));
        if (loaded) touched.forEach(emit);
        return left.length - mine.length;
      };
      return navigator.locks ? navigator.locks.request("yahdav-adopt", work) : work();
    }

    async function load() {
      try {
        idb = await open();
        if (navigator.locks) await new Promise(ok => navigator.locks.request("tab-" + tab, () => { ok(); return new Promise(() => {}) }));
        (await readAll("docs")).forEach(([k, x]) => { server.set(k, x.data); show(x.col, x.id, x.data) });
        // After a reload the previous page may still look alive for a moment.
        if (await adopt()) { await new Promise(r => setTimeout(r, 300)); await adopt() }
      } catch (e) { console.warn("offline storage", e) }
      loaded = true;
      if (server.size || pend.size) { document.documentElement.classList.remove("app-wait"); ready = true; Object.keys(ls).forEach(emit) }
      status({});
    }

    // --- network ---
    async function call(u, opt) {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 30000);
      try {
        const r = await fetch(u, { ...opt, signal: ac.signal, cache: "no-store" }), body = await r.text();
        if (!r.ok) {
          const e = new Error("HTTP " + r.status + " " + body.slice(0, 200)); e.http = r.status;
          // The table is closed (no code yet), or the code was changed.
          if (code ? /bad_code/.test(body) : r.status === 401 || r.status === 403) { e.lock = true; code = ""; LS("app-code", ""); LS("app-lock", "1"); cover(true) }
          throw e;
        }
        return body;
      } finally { clearTimeout(t) }
    }

    const rpc = (fn, b) => call(rest + "rpc/" + fn, { method: "POST", headers: H, body: JSON.stringify(b) });
    const getRows = async after => JSON.parse(await (code ? rpc("app_pull", { p_code: code, p_after: after })
      : call(url + "?select=col,id,data,updated_at&order=updated_at.asc&limit=1000&updated_at=gt." + encodeURIComponent(after), { headers: H })));
    const putRow = (n, id, d) => code ? rpc("app_push", { p_code: code, p_col: n, p_id: id, p_data: d })
      : call(url + "?on_conflict=col,id", { method: "POST", headers: { ...H, Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify([{ col: n, id, data: d }]) });
    window.appUnlock = async c => {
      if (await rpc("app_open", { p_code: c }) !== "true") return false;
      code = c; LS("app-code", c); cover(false); sync();
      return true;
    };

    // The first pull of a session fetches everything, later ones only what changed.
    async function pull() {
      const full = !since, seen = new Set();
      let cursor = since || "1970-01-01T00:00:00+00:00", rows;
      do {
        rows = await getRows(cursor);
        const cols = new Set(), keys = [];
        for (const x of rows) {
          const k = x.col + "/" + x.id, d = x.data || { _deleted: true };
          seen.add(k); keys.push(k); cols.add(x.col); cursor = x.updated_at;
          rebase(k, d);
          if (d._deleted) server.delete(k); else server.set(k, d);
          show(x.col, x.id, pend.has(k) ? pend.get(k).data : d);
        }
        if (keys.length) await tx((docs, box) => rows.forEach((x, i) => {
          const k = keys[i];
          if (server.has(k)) docs.put({ col: x.col, id: x.id, data: server.get(k) }, k); else docs.delete(k);
          saveEntry(box, k);
        }));
        if (ready) cols.forEach(emit);
      } while (rows.length === 1000);
      // Rows removed directly in the database. An empty answer is more likely a permissions problem.
      if (full && seen.size) {
        const lost = [...server.keys()].filter(k => !seen.has(k)), cols = new Set();
        for (const k of lost) { const i = k.indexOf("/"), n = k.slice(0, i); server.delete(k); if (!pend.has(k)) show(n, k.slice(i + 1), null); cols.add(n) }
        if (lost.length) { await tx(docs => lost.forEach(k => docs.delete(k))); cols.forEach(emit) }
      }
      since = cursor;
      if (!ready) { ready = true; Object.keys(ls).forEach(emit) }
    }

    async function push() {
      let error = "";
      for (const k of [...pend.keys()]) {
        const p = pend.get(k);
        if (!p) continue;
        const d = p.sent = p.data;
        await tx((docs, box) => saveEntry(box, k));
        try {
          await putRow(p.col, p.id, d);
        } catch (e) { if (!e.http || e.lock) throw e; error = e.message; continue }
        if (d._deleted) server.delete(k); else server.set(k, d);
        if (p.data === d) pend.delete(k); else { p.base = d; p.sent = null }
        await tx((docs, box) => { if (d._deleted) docs.delete(k); else docs.put({ col: p.col, id: p.id, data: d }, k); saveEntry(box, k) });
        status({});
      }
      return error;
    }

    async function once() {
      if (!code && document.documentElement.classList.contains("app-locked")) return;
      if (navigator.onLine === false) { document.documentElement.classList.remove("app-wait"); return status({ online: false }) }
      try {
        await adopt();
        await pull();
        status({ online: true, error: await push() });
      } catch (e) {
        if (e.lock) return;
        console.warn("sync", e.message);
        status(e.http ? { online: true, error: e.message } : { online: false });
      } finally { document.documentElement.classList.remove("app-wait") }
    }
    const sync = () => {
      if (running) { again = true; return running }
      return running = (async () => { await loading; do { again = false; await once() } while (again) })().finally(() => { running = null });
    };

    const loading = load();
    sync();
    setInterval(() => { if (!document.hidden || pend.size) sync() }, 5000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) sync() });
    window.addEventListener("online", sync);
    window.addEventListener("offline", () => status({ online: false }));

    // Resolves once the change is safely stored on this device; sending it is sync's job.
    return async (n, id, d) => {
      const k = n + "/" + id, p = pend.get(k), data = { ...d, _w: rand() };
      if (p) p.data = data; else pend.set(k, { col: n, id, base: server.get(k) || null, data, sent: null });
      show(n, id, data); emit(n); status({});
      // Once more after the caller's own .then(), which may have added the document to its list too.
      if (idb) { await tx((docs, box) => saveEntry(box, k)); setTimeout(emit, 0, n); sync(); return }
      await sync();
      if (pend.has(k)) throw new Error("not saved");
    };
  }

  return {
    collection: n => ({ onSnapshot: cb => { (ls[n] = ls[n] || []).push(cb); if (ready) setTimeout(() => cb(snap(n)), 0); return () => { ls[n] = ls[n].filter(f => f !== cb) } } }),
    doc: path => {
      const [n, id] = path.split("/");
      return {
        set: async o => write(n, id, clone(o)),
        update: async p => write(n, id, { ...(col(n).get(id) || {}), ...clone(p) }),
        delete: async () => write(n, id, { _deleted: true })
      };
    }
  };
};
Object.defineProperty(window, "makeDb", { get: () => makeDb, set() {} });
})();
