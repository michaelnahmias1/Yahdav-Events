# Yahdav-Events

<div dir="rtl">

## איך מעדכנים את האפליקציה

1. נכנסים לעמוד הזה ב-GitHub ולוחצים **Add file ← Upload files**.
2. מעלים את קובץ האפליקציה החדש (`.html`). השם לא משנה, גם קובץ שהגיע מוואטסאפ.
3. לוחצים **Commit changes**. תוך דקה-שתיים הגרסה החדשה באוויר.

הקובץ שהועלה אחרון הוא הגרסה שמוצגת. ההתקנה בטלפון, העבודה בלי אינטרנט והאייקון נוספים אליו אוטומטית, ואין צורך להתקין מחדש.
אם הקובץ פגום או נקטע באמצע, הוא לא עולה והגרסה הקודמת ממשיכה לעבוד.
לחזרה לגרסה קודמת מעלים שוב את הקובץ הישן (אם התוכן זהה לקובץ שכבר קיים כאן באותו שם, מעלים אותו בשם אחר).

**לא למחוק:** התיקיות `pwa` ו-`db` והקבצים `build.js`, `vercel.json`, `config.js`, `migrate-local.js`.

</div>

## For developers

`node build.js` picks the newest app file, adds the PWA from `pwa/` and writes the site to `dist/`; Vercel runs it on every deploy.
`pwa/db.js` replaces the app's own `makeDb` with one that caches data and queues changes offline.
`pwa/tik.html` is the client-files page (managers with a code, couples with a personal link). Its table and functions are in `db/setup.sql`; the home tile stays hidden until that file has been run in Supabase. The same file closes the `docs` table: the app then reads and writes through `app_pull`/`app_push` with the team code, which only `pwa/db.js` knows how to do.
`pwa/todah.html` is the page a family gets after its event to write a review. Each review is its own `client_files` row (`rv-<file id>`) with its own link; lists of client files must skip these rows. Managers read the reviews and pick the thank-you text in `pwa/tik.html`.
A deleted client file moves to a `rv-del-<file id>` row (the recycle bin) for 30 days; its old couple link stops working. The backup file made in `pwa/tik.html` holds all client files and the main app's `docs`; restoring only adds what is missing.
The seating-sketch-only link is a `rv-sk-<file id>` row with its own link. It holds only what the sketch needs, and a manager's open page copies the sketch between that row and the client file (`skSync` in `pwa/tik.html`).
`pwa/hosh.html` is seating by guest name: the owner's private section, the family link and the hostess link. Its tables are in `db/hosh.sql`; the page itself shows the one-time activation steps. `pwa/ok.html` is the guest's own answer page. `build.js` copies the sketch code into it from `pwa/tik.html`, and it never writes a sketch.
