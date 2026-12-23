// Stand-in for the shared database the app gets inside Claude (`claude.use("db")`).
// Data is kept in this browser's localStorage only: it is NOT shared between devices.
// Replace this file with a real database client to make the app multi-user.
(() => {
  if (window.claude && window.claude.use) return;

  const PREFIX = "yahdav:";
  const listeners = {};

  const read = (col) => JSON.parse(localStorage.getItem(PREFIX + col) || "{}");
  const write = (col, data) => localStorage.setItem(PREFIX + col, JSON.stringify(data));
  const snapshot = (col) => ({
    docs: Object.entries(read(col)).map(([id, value]) => ({ id, data: () => value })),
  });
  const notify = (col) => (listeners[col] || []).forEach((fn) => fn(snapshot(col)));

  const doc = (path) => {
    const [col, id] = path.split("/");
    // A failed write (e.g. storage full) must reject, so the app shows "not saved".
    const change = async (mutate) => {
      const data = read(col);
      mutate(data);
      write(col, data);
    };
    // Listeners run after the caller's own .then(), which updates its local copy first.
    const later = (p) => (p.then(() => setTimeout(() => notify(col), 0), () => {}), p);
    return {
      set: (value) => later(change((data) => { data[id] = value; })),
      delete: () => later(change((data) => { delete data[id]; })),
      // Notifies immediately, so consecutive quantity updates see each other's result.
      update: (patch) => {
        const p = change((data) => {
          if (!data[id]) throw new Error("Document not found: " + path);
          Object.assign(data[id], patch);
        });
        notify(col);
        return p;
      },
    };
  };

  const collection = (col) => ({
    onSnapshot: (fn) => {
      (listeners[col] ||= []).push(fn);
      setTimeout(() => fn(snapshot(col)), 0);
    },
  });

  // Keep other tabs of the same browser in sync.
  addEventListener("storage", (e) => {
    if (e.key && e.key.startsWith(PREFIX)) notify(e.key.slice(PREFIX.length));
  });

  window.claude = { use: async (name) => (name === "db" ? { doc, collection } : null) };

  addEventListener("DOMContentLoaded", () => {
    const note = document.createElement("p");
    note.textContent = "גרסת ניסיון: הנתונים נשמרים בדפדפן הזה בלבד ולא משותפים עם מכשירים אחרים.";
    note.style.cssText = "margin:20px 0 4px;padding:8px 12px;border-radius:10px;background:var(--card);color:var(--mu);font-size:13px;text-align:center";
    document.body.append(note);
  });
})();
