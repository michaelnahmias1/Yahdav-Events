// Installable-app behaviour around the app file: service worker, install button, connection
// status, new-version notice, back button, home-screen shortcuts and icon badge.
// It is added to whatever app file is uploaded, so every hook into the app is optional.
(() => {
const app = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const el = (tag, id, html) => { const e = document.createElement(tag); e.id = id; e.innerHTML = html || ""; return e };
const get = (f, d) => { try { return f() } catch (e) { return d } };
const part = (name, f) => { try { f() } catch (e) { console.warn("pwa: " + name, e) } };
if (app) document.documentElement.classList.add("pwa-app");

const bar = el("div", "pwa-bar");
document.body.append(bar);

part("lock", () => {
  if (!window.appUnlock) return;
  const f = el("form", "pwa-lock", '<img src="icons/icon-192.png" alt=""><h1>יחדיו אירועים</h1><p>הכניסה לצוות בלבד. מכניסים את הקוד פעם אחת בכל מכשיר.</p><input id="pwa-code" type="password" autocomplete="current-password" aria-label="קוד כניסה" required><button>כניסה</button><p class="bad" role="alert"></p>');
  document.body.append(f);
  const say = t => { f.querySelector(".bad").textContent = t };
  f.onsubmit = async e => {
    e.preventDefault(); say("");
    try { if (!await appUnlock(f.querySelector("input").value.trim())) say("הקוד לא נכון.") }
    catch (x) { say("אין חיבור. בודקים את האינטרנט ומנסים שוב.") }
  };
});

part("connection status", () => {
  const net = el("div", "pwa-net"); net.hidden = true; net.setAttribute("role", "status"); bar.append(net);
  let timer = 0;
  const draw = () => {
    const s = window.dbStatus, n = s.pending, wait = n === 1 ? "שינוי אחד ממתין" : n + " שינויים ממתינים";
    clearTimeout(timer);
    net.className = s.error ? "bad" : "";
    if (s.error && n) net.textContent = "⚠ השרת לא קיבל את העדכון · " + wait;
    else if (s.error) net.textContent = "⚠ השרת לא זמין, מוצגים הנתונים האחרונים";
    else if (!s.online) net.textContent = "אין חיבור · " + (n ? wait + " לשליחה" : "מוצגים הנתונים האחרונים");
    else if (n) { timer = setTimeout(() => { net.textContent = "שולח שינויים…"; net.hidden = false }, 2000); return }
    net.hidden = !s.error && s.online;
  };
  if (window.dbStatus && window.APP_MODE === "shared") { addEventListener("db-status", draw); draw() }
});

part("service worker", () => {
  if (!("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker;
  sw.register("sw.js").catch(e => console.warn("sw", e));
  const box = el("div", "pwa-new", "<span>יש גרסה חדשה</span><button type=button>רענון</button>");
  box.hidden = true; bar.append(box);
  box.querySelector("button").onclick = () => location.reload();
  sw.addEventListener("message", e => { if (e.data === "updated") box.hidden = false });
  let last = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || Date.now() - last < 6e5 || !sw.controller) return;
    last = Date.now(); sw.controller.postMessage("check");
  });
});

// Client files live on their own page (tik.html). The tile appears once db/setup.sql has been run.
part("client files", () => {
  const home = document.getElementById("home"), C = window.APP_CONFIG || {}, KEY = "yf-ready";
  if (!home || !C.SUPABASE_URL) return;
  const tile = el("button", "pwa-clients", '<span class="ic">💍</span><span class="t"><b>תיקי לקוחות</b><small>תפריט, הושבה, סיכום והזמנת מטבח</small></span>');
  tile.type = "button"; tile.className = "tile w"; tile.style.setProperty("--c", "#7a1020"); tile.hidden = !get(() => localStorage.getItem(KEY));
  tile.onclick = () => { location.href = "tik.html" };
  home.insertBefore(tile, home.querySelector(".tile.w"));
  if (tile.hidden) fetch(C.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/rpc/cf_ready", { method: "POST", headers: { apikey: C.SUPABASE_KEY, "Content-Type": "application/json" }, body: "{}" })
    .then(r => r.ok ? r.json() : false).then(ok => { if (ok === true) { tile.hidden = false; localStorage.setItem(KEY, "1") } }).catch(() => {});
});

// Seating by guest name (hosh.html) opens only with the owner's own code. Once that code exists, the tile shows only on managers' devices and where it was already opened.
part("guest seating", () => {
  const home = document.getElementById("home"), C = window.APP_CONFIG || {}, mine = get(() => localStorage.getItem("yh-tile"));
  if (!home || !C.SUPABASE_URL) return;
  const tile = el("button", "pwa-guests", '<span class="ic">🪑</span><span class="t"><b>סידורי הושבה</b><small>מוזמנים, הזמנות ומארחת. סגור עם קוד</small></span>');
  tile.type = "button"; tile.className = "tile w"; tile.style.setProperty("--c", "#6c6a1c"); tile.hidden = !mine;
  tile.onclick = () => { location.href = "hosh.html" };
  const c = document.getElementById("pwa-clients");
  if (c) c.after(tile); else home.insertBefore(tile, home.querySelector(".tile.w"));
  if (mine) return;
  const code = get(() => JSON.parse(localStorage.getItem("yf-code")), "") || get(() => localStorage.getItem("app-code"), "") || "";
  const ask = (fn, b) => fetch(C.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/rpc/" + fn, { method: "POST", headers: { apikey: C.SUPABASE_KEY, "Content-Type": "application/json" }, body: JSON.stringify(b) });
  // Before db/hosh.sql has run there is no gs_state, and only a manager's code passes cf_list; the tile then leads to the activation steps.
  ask("gs_state", { p_code: code }).then(async r => { if (r.ok) tile.hidden = !(await r.json()).mgr; else if (r.status === 404 && code) tile.hidden = !(await ask("cf_list", { p_code: code })).ok }).catch(() => {});
});

part("install", () => {
  const home = document.getElementById("home");
  if (app || !home) return;
  const tile = el("button", "pwa-install", '<span class="ic">📲</span><span class="t"><b>התקנת האפליקציה</b><small>אייקון במסך הבית, עובד גם בלי אינטרנט</small></span>');
  tile.type = "button"; tile.className = "tile w"; tile.style.setProperty("--c", "#a7a43c"); tile.hidden = true;
  home.append(tile);
  let ask = null;
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); ask = e; tile.hidden = false });
  addEventListener("appinstalled", () => { tile.hidden = true });
  // Safari has no install prompt, only a menu item.
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) tile.hidden = false;
  tile.onclick = async () => {
    if (ask) { const p = ask; ask = null; tile.hidden = true; await p.prompt(); return }
    tile.querySelector("small").innerHTML = '<span id="pwa-ios">1. לוחצים על כפתור השיתוף <svg width="16" height="18" viewBox="0 0 16 18" fill="none" stroke="currentColor" stroke-width="1.6" style="vertical-align:-3px" aria-hidden="true"><path d="M5 7H2v10h12V7h-3M8 12V1M4.5 4.5 8 1l3.5 3.5"/></svg> בדפדפן<br>2. בוחרים <b>הוספה למסך הבית</b><br>3. לוחצים <b>הוספה</b></span>';
  };
});

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// The app's own state is read defensively: these are globals of the app file.
const after = (name, f) => {
  const old = window[name];
  if (typeof old === "function") window[name] = function () { const r = old.apply(this, arguments); part(name, f); return r };
};

part("badge", () => {
  if (!navigator.setAppBadge) return;
  let shown = -1;
  after("tiles", () => {
    const n = get(() => items.filter(i => { const d = days(i.exp); return d !== null && d <= xdays() }).length, 0);
    if (n !== shown) { shown = n; navigator.setAppBadge(n).catch(() => {}) }
  });
});

// Client files in the event calendar: a read-only summary, not the file itself. The team code is enough once db/summary.sql has run; before that only the manager code gets them.
part("client files in the calendar", () => {
  const C = window.APP_CONFIG || {}, box = document.getElementById("cal"), CACHE = "yf-cal", DAY = "yf-cal-day", COLOR = "#2f6fb5";
  if (!box || !C.SUPABASE_URL || typeof window.calR !== "function") return;
  const code = () => get(() => JSON.parse(localStorage.getItem("yf-code")), "") || get(() => localStorage.getItem("app-code"), "") || "";
  const iso = d => /^\d{4}-\d\d-\d\d$/.test(d);
  let files = get(() => JSON.parse(localStorage.getItem(CACHE)), null) || [], last = 0, denied = "";
  if (!Array.isArray(files)) files = [];
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e };
  const on = d => files.filter(f => f.date === d);

  const draw = () => {
    const sel = get(() => clsel, ""), pre = get(() => cly + "-" + String(clm + 1).padStart(2, "0") + "-", "");
    if (!files.length || !pre) return;
    box.querySelectorAll(".calg [data-d]").forEach(b => {
      if (!on(b.dataset.d).length) return;
      const u = make("u"); u.style.background = COLOR; (b.querySelector("i") || b).append(u);
    });
    const leg = box.querySelector(".cleg");
    if (leg) { const x = make("span"), u = make("u"); u.style.background = COLOR; x.append(u, " תיקי לקוחות"); leg.append(x) }
    const [dayHead, monthHead] = box.querySelectorAll("h3");
    if (!dayHead || !monthHead) return;
    const none = h => { const n = h.nextElementSibling; if (n && n.matches("p.m")) n.remove() };
    const today = on(sel);
    if (today.length) {
      none(dayHead);
      const list = make("div", "pwa-files");
      today.forEach(f => {
        const b = make("button"); b.type = "button";
        b.append(make("b", "", f.names), make("small", "", ["סיכום האירוע", f.place, f.guests && f.guests + " מוזמנים", f.done && "הזוג אישר ושלח"].filter(Boolean).join(" · ")));
        b.onclick = () => { get(() => sessionStorage.setItem(DAY, sel)); location.href = "tik.html#s=" + encodeURIComponent(f.id) };
        list.append(b);
      });
      dayHead.after(list);
    }
    [...new Set(files.map(f => f.date))].filter(d => d.startsWith(pre)).sort().forEach(d => {
      const names = on(d).map(f => f.names), rows = [...box.querySelectorAll(".row[data-d]")], row = rows.find(r => r.dataset.d === d);
      if (row) {
        const t = row.querySelector("small"), have = t ? t.textContent.split(" · ").filter(Boolean) : [];
        if (t) t.textContent = [...new Set([...have, ...names])].join(" · ");
        return;
      }
      none(monthHead);
      const r = make("div", "row"), n = make("div", "n", get(() => sDay(d), d)); r.dataset.d = d;
      n.append(make("small", "", names.join(" · "))); r.append(n, "‹");
      const next = rows.find(x => x.dataset.d > d); next ? next.before(r) : box.append(r);
    });
  };
  const keep = l => {
    const old = JSON.stringify(files); files = l;
    get(() => l.length ? localStorage.setItem(CACHE, JSON.stringify(l)) : localStorage.removeItem(CACHE));
    if (JSON.stringify(l) !== old) calR();
  };
  const s = v => typeof v === "string" || typeof v === "number" ? String(v) : "";
  const brief = rows => keep(rows.map(x => ({ id: s(x.id), names: s(x.data && x.data.names).trim(), date: s(x.data && x.data.date), place: s(x.data && x.data.place), guests: s(x.data && x.data.guests), done: !!(x.data && x.data.done) }))
    .filter(f => f.id && f.names && iso(f.date)).sort((a, b) => a.date.localeCompare(b.date) || a.names.localeCompare(b.names, "he")));

  // Until cf_summary is installed, a manager's device copies the summaries (no phones, links or
  // kitchen fields) to the shared "cfsum" collection, and the team code reads them from there.
  // tik.html does the same after a change; "yf-sum" holds a hash of what was last copied.
  const SUM = ["pick", "vr", "desm", "veg", "mnote", "lin", "flax", "times", "seat", "per", "snote", "ex", "note", "done", "plan", "names", "date", "place", "guests"];
  const canon = x => Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).filter(k => k !== "_w").sort().map(k => [k, canon(x[k])])) : x;
  const text = d => JSON.stringify(canon(Object.fromEntries(SUM.filter(k => d && d[k] != null).map(k => [k, d[k]]))));
  const hash = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0; return t.length + "." + h };
  let copies = null, rows = null, team2 = false;
  const publish = () => {
    if (!rows || !copies) return;
    const l = rows.filter(x => s(x.data && x.data.names).trim()), have = copies, seen = {};
    rows = null;
    l.forEach(x => { const t = text(x.data); seen[x.id] = hash(t); if (!have.has(x.id) || text(have.get(x.id)) !== t) db.doc("cfsum/" + x.id).set(JSON.parse(t)).catch(() => {}) });
    have.forEach((d, id) => { if (!(id in seen)) db.doc("cfsum/" + id).delete().catch(() => {}) });
    get(() => localStorage.setItem("yf-sum", JSON.stringify(seen)));
  };
  const shared = () => { if (team2 && copies) brief([...copies].map(([id, data]) => ({ id, data }))) };
  get(() => db.collection("cfsum").onSnapshot(q => { copies = new Map(q.docs.map(d => [d.id, d.data()])); publish(); shared() }));

  const load = async () => {
    const team = get(() => localStorage.getItem("app-code"), "") || code();
    let c = team;
    if (!c || c === denied || Date.now() - last < 15000) return;
    last = Date.now();
    try {
      const ask = fn => fetch(C.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/rpc/" + fn, { method: "POST", headers: { apikey: C.SUPABASE_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ p_code: c }) });
      let r = await ask("cf_summary");
      const old = r.status === 404;
      if (old) { c = code(); r = await ask("cf_list") }
      if (!r.ok) { if (/bad_code/.test(await r.text())) { denied = team; if (old) { team2 = true; shared() } else keep([]) } return }
      const l = (await r.json()).filter(x => !String(x.id).startsWith("rv-")); // reviews, see README
      brief(l);
      if (old) { rows = l; publish() }
    } catch (e) {}
  };
  after("calR", () => { draw(); load() });
  setTimeout(load, 3000);
  setInterval(() => { if (!document.hidden) load() }, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && box.offsetParent) load() });
  // Coming back from a summary: open the calendar on the day it was opened from.
  const day = get(() => sessionStorage.getItem(DAY), "");
  if (day && iso(day) && new URLSearchParams(location.search).get("go") === "ev") get(() => { clsel = day; cly = +day.slice(0, 4); clm = +day.slice(5, 7) - 1 });
  get(() => sessionStorage.removeItem(DAY));
});

part("back button", () => {
  if (typeof window.go !== "function" || typeof window.bk !== "function") return;
  const q = s => document.querySelector(s), visible = s => { const e = q(s); return !!e && !e.hidden };
  const staff = () => get(() => ks, "") || "", staffPage = () => staff() === "ev" && get(() => kss, "list") !== "list";
  const event = () => get(() => openEv, null);
  // How many "back" presses the current screen is away from the home screen.
  const depth = () => visible("#home") ? 0
    : 1 + (get(() => fzv, false) ? 1 : 0) + (event() ? 1 : 0) + (staff() ? 1 : 0) + (staffPage() ? 1 : 0);
  const back = () => {
    if (visible("#cf")) cn();
    else if (event()) { openEv = null; render() }
    else if (staffPage()) { if (kss === "page") kback(); else ksu("list") }
    else if (staff()) ksw("");
    else bk();
  };
  const at = () => (history.state && history.state.d) || 0;
  let moving = false;
  const sync = () => {
    if (moving) return;
    const d = depth(), h = at();
    for (let i = h + 1; i <= d; i++) history.pushState({ d: i }, "");
    if (d < h) { moving = true; history.go(d - h) }
  };
  const later = () => setTimeout(sync, 0);
  addEventListener("popstate", () => {
    if (moving) moving = false;
    else if (at() < depth()) back();
    later();
  });
  document.addEventListener("click", later);
  ["go", "render", "kb", "kv"].forEach(n => after(n, later));

  const to = new URLSearchParams(location.search).get("go");
  if (to) {
    history.replaceState({ d: 0 }, "", location.pathname);
    if (["exp", "ev", "brd", "calc", "stf"].includes(to)) go(to);
  }
  later();
});
})();
