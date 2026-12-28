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
