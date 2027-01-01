// Runs on Vercel at every deploy. Takes the app file that was uploaded last (any .html name in
// the repository root), adds the PWA from the pwa/ folder to it, and writes the site to dist/.
// The uploaded file itself is never changed. If it is damaged the build fails, and the previous
// version stays online.
const fs = require("fs"), path = require("path"), vm = require("vm"), { execFileSync } = require("child_process");
process.chdir(__dirname);
const git = (...a) => { try { return execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60000 }).trim() } catch (e) { return "" } };

const isApp = h => /id=["']?home["']?/.test(h) && /collection\(["']items["']\)/.test(h);

function pick() {
  const files = fs.readdirSync(".").filter(f => /\.html?$/i.test(f));
  if (files.length > 1 && git("rev-parse", "--is-shallow-repository") === "true") git("fetch", "--unshallow", "--quiet");
  const list = files.map(f => ({ f, html: fs.readFileSync(f, "utf8"), t: +git("log", "-1", "--format=%ct", "--", f) || 0 }));
  // Newest upload first; with equal times prefer an uploaded name over index.html, then the later WhatsApp number.
  list.sort((a, b) => b.t - a.t || (a.f === "index.html") - (b.f === "index.html") || b.f.localeCompare(a.f, "en", { numeric: true }));
  console.log("app files, newest first:", list.map(x => `${x.f} (${x.t ? new Date(x.t * 1000).toISOString() : "no date"})`).join(", "));
  // Other pages are ignored, but a cut-off upload must stop the build and not fall back silently.
  const best = list.find(x => isApp(x.html) || !/<\/html>\s*$/i.test(x.html));
  if (!best) throw new Error("No app file (.html) found in the repository root");
  return best;
}

function check(html, f) {
  if (!isApp(html) || !/<\/head>/i.test(html) || !/<\/html>\s*$/i.test(html)) throw new Error(f + " is incomplete or is not the app");
  for (const m of html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi))
    try { new vm.Script(m[1]) } catch (e) { throw new Error(f + " has a code error: " + e.message) }
}

// The offline data layer can replace the app's own only while the app talks to it the same way.
function offlineData(html) {
  if (/makeDb\s*=/.test(html) && !/rest\/v1\/docs\b/.test(html)) return false;
  const only = (re, ok) => [...html.matchAll(re)].every(m => ok.includes(m[1]));
  return only(/\bdb\.(\w+)/g, ["collection", "doc"])
    && only(/\bdb\.collection\([^()]*\)\.(\w+)/g, ["onSnapshot"])
    && only(/\bdb\.doc\([^()]*\)\.(\w+)/g, ["set", "update", "delete"]);
}

const { f, html: raw } = pick();
let html = raw.replace(/<!--pwa-->[\s\S]*?<!--\/pwa-->\n?/g, "");
check(html, f);
const offline = offlineData(html);
if (!offline) console.warn("WARNING: the app stores its data in a new way, so offline editing is off until pwa/db.js is adapted");

const title = (html.match(/<title>([^<]*)/i) || [])[1] || "";
const head = `<!--pwa-->
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<meta name="theme-color" content="#ffffff">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="ניהול אירועים">
<meta name="description" content="${title}">
<link rel="stylesheet" href="pwa.css">
<script src="config.js"></script>
<script src="migrate-local.js"></script>
${offline ? '<script src="db.js"></script>\n' : ""}${offline && !/makeDb/.test(html) ? '<script>window.claude=window.claude||{use:async n=>n==="db"?makeDb():null}</script>\n' : ""}<script src="pwa.js" defer></script>
<!--/pwa-->
`;
// The font is served from the site, so it also works offline.
html = html.replace(/<link[^>]*fonts\.googleapis\.com[^>]*>\n?/gi, "").replace(/<\/head>/i, m => head + m);

fs.rmSync("dist", { recursive: true, force: true });
fs.cpSync("pwa", "dist", { recursive: true });
for (const x of ["config.js", "migrate-local.js"]) fs.copyFileSync(x, path.join("dist", x));
fs.writeFileSync("dist/index.html", html);
// The guest-seating page draws the same sketches: it takes the sketch code from tik.html. It must never stop the app itself from going online.
fs.copyFileSync("db/hosh.sql", "dist/hosh.sql");
try {
  const tik = fs.readFileSync("pwa/tik.html", "utf8"), cut = (re, what) => { const m = tik.match(re); if (!m) throw new Error(what + " not found in tik.html"); return m[1] };
  const code = cut(/(const \$=s=>[\s\S]*?)\n<\/script>/, "sketch code") + "\n" + cut(/\n(const S=x=>[^\n]*\nconst cleanPlan=[\s\S]*?)\nconst norm=/, "cleanPlan");
  const page = fs.readFileSync("pwa/hosh.html", "utf8").replace("/*SKETCH*/", () => code);
  for (const m of page.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(m[1]);
  fs.writeFileSync("dist/hosh.html", page);
} catch (e) { console.warn("WARNING: the guest-seating page is damaged: " + e.message) }
console.log(`built from ${f}, offline editing: ${offline ? "on" : "off"}`);
