# Yahdav-Events

<div dir="rtl">

## איך מעדכנים את האפליקציה

1. נכנסים לעמוד הזה ב-GitHub ולוחצים **Add file ← Upload files**.
2. מעלים את קובץ האפליקציה החדש (`.html`). השם לא משנה, גם קובץ שהגיע מוואטסאפ.
3. לוחצים **Commit changes**. תוך דקה-שתיים הגרסה החדשה באוויר.

הקובץ שהועלה אחרון הוא הגרסה שמוצגת. ההתקנה בטלפון, העבודה בלי אינטרנט והאייקון נוספים אליו אוטומטית, ואין צורך להתקין מחדש.
אם הקובץ פגום או נקטע באמצע, הוא לא עולה והגרסה הקודמת ממשיכה לעבוד.
לחזרה לגרסה קודמת מעלים שוב את הקובץ הישן (אם התוכן זהה לקובץ שכבר קיים כאן באותו שם, מעלים אותו בשם אחר).

**לא למחוק:** התיקייה `pwa` והקבצים `build.js`, `vercel.json`, `config.js`, `migrate-local.js`.

</div>

## For developers

`node build.js` picks the newest app file, adds the PWA from `pwa/` and writes the site to `dist/`; Vercel runs it on every deploy.
`pwa/db.js` replaces the app's own `makeDb` with one that caches data and queues changes offline.
