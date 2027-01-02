// Reads a guest list from a photo or a PDF, on the phone itself: nothing is sent anywhere. Loaded by hosh.html only when such a file is chosen.
// A PDF that holds text is read as it is. A photo or a scanned PDF goes through two passes: Hebrew for the names, then digits for the phones and counts.
window.readDoc = (() => {
  const U = new URL("ocr/", document.currentScript.src).href, med = a => { a = [...a].sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0 };
  const script = s => new Promise((y, n) => { const e = document.createElement("script"); e.src = s; e.onload = y; e.onerror = () => n("אין חיבור. צריך אינטרנט לקריאה הראשונה של תמונה."); document.head.append(e) });
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.round(w); c.height = Math.round(h); return c };
  const ctx = c => c.getContext("2d", { willReadFrequently: true });

  // Words with their place on the page -> rows of cells, first column on the right
  const table = (words, wide) => {
    if (!words.length) return [];
    const H = med(words.map(w => w.h)), L = [];
    if (words[0].l !== undefined) { const o = {}; for (const w of words) (o[w.l] = o[w.l] || { m: 0, w: [] }).w.push(w); L.push(...Object.values(o)); for (const l of L) l.m = med(l.w.map(w => w.y + w.h / 2)); L.sort((a, b) => a.m - b.m) }
    else for (const w of [...words].sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2)) {
      const m = w.y + w.h / 2, l = L[L.length - 1];
      if (l && Math.abs(m - l.m) < H * .6) { l.w.push(w); l.m += (m - l.m) / l.w.length } else L.push({ m, w: [w] });
    }
    for (const l of L) {
      l.w.sort((a, b) => b.x + b.w - a.x - a.w); l.c = [];
      for (const w of l.w) { const c = l.c[l.c.length - 1]; if (c && c.x - w.x - w.w < H * 1.1) { c.t += (c.x - w.x - w.w < H * .08 ? "" : " ") + w.t; c.r = Math.max(c.r, w.x + w.w); c.x = Math.min(c.x, w.x) } else l.c.push({ t: w.t, x: w.x, r: w.x + w.w }) }
      l.y = Math.min(...l.w.map(w => w.y)); l.b = Math.max(...l.w.map(w => w.y + w.h));
    }
    // A column border is a strip that almost no row crosses
    const N = 600, cov = new Float32Array(N), q = L.filter(l => l.c.length > 1);
    for (const l of q) for (const c of l.c) for (let i = Math.floor(c.x / wide * N); i <= c.r / wide * N && i < N; i++) if (i >= 0) cov[i]++;
    const lim = Math.max(.5, q.length * .12), cols = []; let s = -1;
    for (let i = 0; i <= N; i++) { const on = i < N && cov[i] > lim; if (on && s < 0) s = i; if (!on && s >= 0) { if (cols.length && s - cols[cols.length - 1][1] < 5) cols[cols.length - 1][1] = i; else cols.push([s, i]); s = -1 } }
    cols.reverse();
    const rows = L.map(l => {
      if (cols.length < 2) return { cells: null, text: l.c.map(c => c.t).join("  "), y: l.y, b: l.b };
      const r = cols.map(() => "");
      for (const c of l.c) { const m = (c.x + c.r) / 2 / wide * N; let k = 0, d = 1e9; cols.forEach(([a, b], i) => { const z = m < a ? a - m : m > b ? m - b : 0; if (z < d) { d = z; k = i } }); r[k] = (r[k] + " " + c.t).trim() }
      return { cells: r, text: l.c.map(c => c.t).join("  "), y: l.y, b: l.b };
    });
    // A narrow column of a few lone 1s is what is left of a table border
    if (cols.length > 2) for (let i = cols.length - 1; i >= 0; i--) { const v = rows.map(r => r.cells[i]).filter(Boolean); if (v.length < rows.length * .35 && v.every(x => /^1+$/.test(x))) rows.forEach(r => r.cells.splice(i, 1)) }
    return rows.filter(r => (r.cells ? r.cells.join("") : r.text).replace(/[^א-תa-z0-9]/gi, "").length > 1);
  };

  // Even light, straight page, no table lines
  const prepare = src => {
    const big = Math.max(src.width, src.height), k = Math.min(2600, Math.max(2000, big)) / big, w = Math.round(src.width * k), h = Math.round(src.height * k), c = canvas(w, h), g = ctx(c);
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = "high"; g.drawImage(src, 0, 0, w, h);
    const gray = (c) => { const d = ctx(c).getImageData(0, 0, c.width, c.height).data, o = new Uint8Array(c.width * c.height); for (let i = 0, j = 0; i < o.length; i++, j += 4) o[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8; return o };
    const dark = (G, w, h) => { const I = new Float64Array((w + 1) * (h + 1)), R = Math.round(w / 45), o = new Uint8Array(w * h); for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += G[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s } } for (let y = 0; y < h; y++) { const a = Math.max(0, y - R), b = Math.min(h, y + R + 1); for (let x = 0; x < w; x++) { const l = Math.max(0, x - R), r = Math.min(w, x + R + 1), m = (I[b * (w + 1) + r] - I[a * (w + 1) + r] - I[b * (w + 1) + l] + I[a * (w + 1) + l]) / ((b - a) * (r - l)); o[y * w + x] = G[y * w + x] < m * .82 - 4 ? 1 : 0 } } return o };
    const D = dark(gray(c), w, h), P = []; for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) if (D[y * w + x]) P.push(x, y);
    const step = Math.max(2, 2 * Math.ceil(P.length / 120000)), score = a => { const t = Math.tan(a), B = new Float64Array(Math.ceil(h / 3) * 3); for (let i = 0; i < P.length; i += step) B[Math.round((P[i + 1] - P[i] * t) / 3) + Math.ceil(h / 3)]++; let s = 0; for (const v of B) s += v * v; return s };
    let best = 0, bs = -1; const R = Math.PI / 180; for (let a = -8; a <= 8; a += .5) { const s = score(a * R); if (s > bs) { bs = s; best = a } } for (let a = best - .4, e = best + .41; a < e; a += .1) { const s = score(a * R); if (s > bs) { bs = s; best = a } }
    const f = canvas(w, h), fg = ctx(f); fg.fillStyle = "#fff"; fg.fillRect(0, 0, w, h); fg.translate(w / 2, h / 2); fg.rotate(-best * R); fg.drawImage(c, -w / 2, -h / 2);
    const G = gray(f), M = dark(G, w, h), X = new Uint8Array(w * h), lx = Math.round(w * .05), ly = Math.round(w * .04);
    for (let y = 0; y < h; y++) for (let x = 0, s = 0, gap = 0; x <= w; x++) { if (x < w && (M[y * w + x] || y && M[(y - 1) * w + x] && M[y * w + x - 1])) s++; else { if (s > lx) for (let i = x - s; i < x; i++) for (let d = -2; d < 3; d++) if (y + d >= 0 && y + d < h) X[(y + d) * w + i] = 1; s = 0 } }
    for (let x = 0; x < w; x++) for (let y = 0, s = 0; y <= h; y++) { if (y < h && M[y * w + x]) s++; else { if (s > ly) for (let i = y - s; i < y; i++) for (let d = -2; d < 3; d++) if (x + d >= 0 && x + d < w) X[i * w + x + d] = 1; s = 0 } }
    // What is left of the lines, specks, and the dark edge around the paper: judged by the shape of each connected piece
    const Q = new Int32Array(w * h), seen = new Uint8Array(w * h), C = [];
    for (let i = 0; i < M.length; i++) if (M[i] && !X[i] && !seen[i]) {
      let a = 0, n = 1, x0 = w, x1 = 0, y0 = h, y1 = 0; Q[0] = i; seen[i] = 1;
      while (a < n) { const p = Q[a++], x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) { const u = x + dx, v = y + dy, q = v * w + u; if (u >= 0 && v >= 0 && u < w && v < h && M[q] && !X[q] && !seen[q]) { seen[q] = 1; Q[n++] = q } } }
      C.push({ x: x0, y: y0, e: x0 < 3 || y0 < 3 || x1 > w - 4 || y1 > h - 4, n, p: n < 9 ? null : Q.slice(0, n), q: n < 9 ? [...Q.slice(0, n)] : null, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    }
    const T = med(C.filter(c => c.h > 9 && c.h < h / 12 && c.w < w / 12 && c.w > c.h * .3).map(c => c.h)) || 24;
    for (const c of C) if (c.h > T * 4 || c.w > T * 12 || c.e || c.h > T * 1.45 && c.w < T * .3 || c.w > T * .6 && c.h < c.w * .24 || c.w > T && c.h > T && c.n < c.w * c.h * .12 || c.n < T * T * .012) for (const p of c.p || c.q) X[p] = 1;
    const K = M.map((m, i) => m && !X[i] ? 1 : 0);
    const o = canvas(w, h), og = ctx(o), z = og.createImageData(w, h);
    // Soft edges read better than pure black and white: keep the grey near the ink, whiten the rest
    for (let i = 0, j = 0; i < M.length; i++, j += 4) { const x = i % w, near = K[i] || !X[i] && (x && K[i - 1] || x < w - 1 && K[i + 1] || i >= w && K[i - w] || i < M.length - w && K[i + w]); const v = near ? (K[i] ? Math.min(G[i], 70) : Math.max(G[i], 130)) : 255; z.data[j] = z.data[j + 1] = z.data[j + 2] = v; z.data[j + 3] = 255 }
    og.putImageData(z, 0, 0); return { clean: o, photo: f, T, C: C.filter(c => c.n >= T * T * .012 && !X[(c.p || c.q)[0]]).map(c => ({ x: c.x, y: c.y, w: c.w, h: c.h })) };
  };

  let W = null;
  const workers = async say => {
    if (W) return W; say("מכין את הקריאה. בפעם הראשונה זה לוקח קצת יותר...");
    if (!window.Tesseract) await script(U + "tesseract.min.js");
    const mk = async (l, p) => { const w = await Tesseract.createWorker(l, 1, { workerPath: U + "worker.min.js", corePath: U + "tesseract-core-simd-lstm.wasm.js", langPath: U.replace(/\/$/, ""), gzip: true }); await w.setParameters(p); return w };
    return W = await Promise.all([mk("heb", { tessedit_pageseg_mode: "6", preserve_interword_spaces: "1" }), mk("eng", { tessedit_pageseg_mode: "6", tessedit_char_whitelist: "0123456789+-", preserve_interword_spaces: "1" })]);
  };
  const box = a => { const x = Math.min(...a.map(c => c.x)), y = Math.min(...a.map(c => c.y)); return { c: a, x, y, w: Math.max(...a.map(c => c.x + c.w)) - x, h: Math.max(...a.map(c => c.y + c.h)) - y } };
  // Ink pieces -> written lines (followed from right to left, so a slightly bent page is fine) -> pieces of a line with a wide gap between them
  const split = (a, gap) => { a = [...a].sort((p, q) => q.x + q.w - p.x - p.w); const o = []; let l = 1e9; for (const c of a) { if (!o.length || l - c.x - c.w > gap) o.push([]), l = c.x; o[o.length - 1].push(c); l = Math.min(l, c.x) } return o.map(box) };
  const segs = (C, T) => {
    const L = [], big = C.filter(c => c.h > T * .55 && c.h < T * 3).sort((a, b) => b.x + b.w - a.x - a.w);
    for (const c of big) { const m = c.y + c.h / 2; let k = null, d = T * .75; for (const l of L) { const z = Math.abs(l.m - m); if (z < d) { d = z; k = l } } if (k) { k.a.push(c); k.m = k.m * .7 + m * .3 } else L.push({ m, a: [c] }) }
    for (const c of C) if (c.h <= T * .55) { const x = c.x + c.w / 2, y = c.y + c.h / 2; let k = null, d = T * 1.2; for (const l of L) for (const b of l.a) { const z = Math.max(0, b.x - x, x - b.x - b.w) + 1.5 * Math.max(0, b.y - y, y - b.y - b.h); if (z < d) { d = z; k = l } } if (k) (k.s = k.s || []).push(c) }
    return L.flatMap((l, i) => split([...l.a, ...l.s || []], T * 1.15).map(b => ({ ...b, l: i })));
  };
  // The pieces are copied one under the other to a clean sheet, which reads far better than a page with columns
  const read = async (w, clean, S, T) => {
    const k = 34 / T, p = 84, out = S.map(() => []);
    for (let i = 0; i < S.length; i += 30) {
      const a = S.slice(i, i + 30), W = Math.max(...a.map(s => s.w)) * k + 80, c = canvas(W, a.length * p + 40), g = ctx(c); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high";
      a.forEach((s, n) => { const o = canvas(s.w + 6, s.h + 6), q = ctx(o); q.fillStyle = "#fff"; q.fillRect(0, 0, o.width, o.height); for (const b of s.c) q.drawImage(clean, b.x - 1, b.y - 1, b.w + 2, b.h + 2, b.x - s.x + 2, b.y - s.y + 2, b.w + 2, b.h + 2); s.ox = W - 40 - s.w * k; s.oy = 20 + n * p + (p - s.h * k) / 2; g.drawImage(o, s.ox - 3 * k, s.oy - 3 * k, o.width * k, o.height * k) });
      const r = await w.recognize(c, {}, { text: false, blocks: true });
      for (const q of (r.data.blocks || []).flatMap(b => b.paragraphs).flatMap(b => b.lines).flatMap(l => l.words)) { const n = Math.floor(((q.bbox.y0 + q.bbox.y1) / 2 - 20) / p), s = a[n]; if (s) out[i + n].push({ t: q.text, k: q.confidence, x: s.x + (q.bbox.x0 - s.ox) / k, w: (q.bbox.x1 - q.bbox.x0) / k }) }
    }
    return out;
  };
  const image = async (src, say) => {
    const { clean, photo, T, C } = prepare(src), S = segs(C, T); if (!S.length) return { rows: [], conf: 0 };
    const [he, en] = await workers(say); say("קורא את השמות...");
    const A = await read(he, clean, S, T), all = [], num = [], ks = [];
    S.forEach((s, i) => {
      const names = A[i].filter(w => (w.t.match(/[א-ת]/g) || []).length >= 2 && w.k > 30); let rest = s.c;
      if (names.length) { const n = names.map(w => w.t.replace(/[|_[\]{}~=<>\\₪0-9]/g, "")).join(" "), x = Math.min(...names.map(w => w.x)), e = Math.max(...names.map(w => w.x + w.w)); all.push({ t: n, x, y: s.y, w: e - x, h: s.h, l: s.l }); ks.push(...names.map(w => w.k)); rest = s.c.filter(c => c.x + c.w / 2 < x - 2 || c.x + c.w / 2 > e + 2) }
      for (const b of rest.length ? split(rest, T * .8).map(b => ({ ...b, l: s.l })) : []) if (b.h > T * .5 && !(b.c.length < 3 && b.w < T * .24)) num.push(b);
    });
    if (num.length) {
      say("קורא את הטלפונים..."); const B = (await read(en, clean, num, T)).map(a => a.map(w => w.t).join("").replace(/^\d(05\d-?\d{7})$/, "$1")), ok = t => { const n = t.replace(/\D/g, "").length; return n === 9 || n === 10 || n === 12 || n && n < 4 }, bad = num.map((_, i) => i).filter(i => !ok(B[i])).slice(0, 60);
      if (bad.length) { await en.setParameters({ tessedit_pageseg_mode: "7" }); for (const i of bad) { const t = (await read(en, clean, [num[i]], T))[0].map(w => w.t).join(""); if (ok(t) || !B[i]) B[i] = t } await en.setParameters({ tessedit_pageseg_mode: "6" }) }
      num.forEach((b, i) => { if (/\d/.test(B[i])) all.push({ t: B[i], x: b.x, y: b.y, w: b.w, h: b.h, l: b.l }) });
    }
    const rows = table(all, clean.width), pad = T * .35, X0 = Math.max(0, Math.min(...all.map(w => w.x)) - T), X1 = Math.min(photo.width, Math.max(...all.map(w => w.x + w.w)) + T), pw = X1 - X0;
    for (const r of rows) { const y = Math.max(0, r.y - pad), h = Math.min(photo.height, r.b + pad) - y, k = Math.min(1, 800 / pw), c = canvas(pw * k, h * k); c.getContext("2d").drawImage(photo, X0, y, pw, h, 0, 0, c.width, c.height); r.pic = c.toDataURL("image/jpeg", .6) }
    return { rows, conf: med(ks) };
  };

  const pdf = async (buf, say) => {
    const P = await import(U + "pdf.min.mjs"); P.GlobalWorkerOptions.workerSrc = U + "pdf.worker.min.mjs";
    let d; try { d = await P.getDocument({ data: new Uint8Array(buf), wasmUrl: U + "wasm/" }).promise } catch (e) { throw e && e.name === "PasswordException" ? "הקובץ נעול בסיסמה. שומרים אותו בלי סיסמה ומנסים שוב." : "קובץ ה־PDF לא נקרא." }
    const rows = []; let scan = false, conf = 100;
    for (let i = 1; i <= Math.min(d.numPages, 40); i++) {
      say(`קורא עמוד ${i} מתוך ${d.numPages}...`); const p = await d.getPage(i), v = p.getViewport({ scale: 1 }), it = (await p.getTextContent()).items.filter(x => x.str && x.str.trim());
      if (it.map(x => x.str).join("").length > 12) rows.push(...table(it.map(x => { const [a, b] = v.convertToViewportPoint(x.transform[4], x.transform[5]), h = x.height || Math.hypot(x.transform[2], x.transform[3]) || 10; return { t: x.str.trim(), x: a, y: b - h, w: x.width, h } }), v.width));
      else { const s = 2200 / Math.max(v.width, v.height), q = p.getViewport({ scale: s }), c = canvas(q.width, q.height); await p.render({ canvasContext: c.getContext("2d"), viewport: q, canvas: c }).promise; const r = await image(c, say); scan = true; conf = Math.min(conf, r.conf); rows.push(...r.rows) }
    }
    return { rows, scan, conf };
  };
  return async (file, say) => {
    const buf = await file.arrayBuffer(), u = new Uint8Array(buf); if (u[0] === 0x25 && u[1] === 0x50) return pdf(buf, say);
    let b; try { b = await createImageBitmap(file) } catch (e) { const i = new Image; i.src = URL.createObjectURL(file); try { await i.decode() } catch (_) { throw "התמונה לא נפתחה. מצלמים מסך של התמונה ומעלים אותו." } b = i }
    return { ...await image(b, say), scan: true };
  };
})();
