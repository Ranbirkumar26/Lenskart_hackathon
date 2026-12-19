// Turns raw text (from a barcode, OCR, or a vision model) into a known code.
(function (root) {
  function norm(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

  function lev(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }

  // OCR commonly confuses these.
  function ocrFix(s) {
    return s.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
  }

  // known: array of codes. Returns {code, exact} or null.
  function matchCode(raw, known) {
    const text = norm(raw);
    if (!text) return null;
    for (const k of known) if (norm(k) === text) return { code: k, exact: true };
    // Substring hit (model or OCR returned extra words).
    const hits = known.filter(k => text.includes(norm(k)));
    if (hits.length) return { code: hits.sort((a, b) => b.length - a.length)[0], exact: true };
    // Fuzzy: compare with digit-confusions folded, over sliding windows.
    const ft = ocrFix(text);
    let best = null;
    for (const k of known) {
      const fk = ocrFix(norm(k));
      for (let w = fk.length - 1; w <= fk.length + 1; w++) {
        for (let i = 0; i + w <= ft.length; i++) {
          const d = lev(ft.slice(i, i + w), fk);
          if (!best || d < best.d) best = { code: k, d };
        }
      }
    }
    if (best && best.d <= 2) return { code: best.code, exact: false };
    return null;
  }

  const api = { norm, lev, matchCode };
  if (typeof module !== 'undefined') module.exports = api; else root.Match = api;
})(this);
