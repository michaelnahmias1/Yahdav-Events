// One-time copy of data saved by the first version of the app ("yahdav:<collection>")
// into the key the current version reads. The old data is left in place as a backup.
(() => {
  const OLD = "yahdav:", NEW = "inventory_app_v1", DONE = "yahdav-migrated";
  try {
    if (localStorage.getItem(DONE)) return;
    const data = JSON.parse(localStorage.getItem(NEW) || "{}");
    let found = false;
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(OLD)) continue;
      const col = key.slice(OLD.length);
      data[col] = { ...JSON.parse(localStorage.getItem(key)), ...data[col] };
      found = true;
    }
    if (found) localStorage.setItem(NEW, JSON.stringify(data));
    localStorage.setItem(DONE, "1");
  } catch (e) {
    console.error("migrate-local", e);
  }
})();
