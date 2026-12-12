/* ============================================================
   Text & Font vectorization engine
   ------------------------------------------------------------
   Detects text-line regions in the raster (edge components that
   are glyph-sized and line up into baselines), then hands the
   tracer a precision profile so letterforms come out sharp and
   tidy: tight simplification, sharp corners, no stroke fattening,
   and axis snapping that straightens stems / crossbars.

   Detection is geometry-only (no OCR): it never invents characters,
   it only decides WHICH traced shapes should be traced in the
   high-fidelity text profile.
   ============================================================ */
import { edgeMap } from './preprocess.js';

/**
 * @returns {{hasText:boolean, regions:Array, coverage:number, glyphs:number, lines:number}}
 *   regions[i] = { x0, y0, x1, y1, glyphs } in image pixels.
 */
export function analyzeText(img, opts = {}) {
  const { width: w, height: h } = img;
  const n = w * h;
  const empty = { hasText: false, regions: [], coverage: 0, glyphs: 0, lines: 0 };

  // 1. strong-edge mask
  const em = edgeMap(img);
  const edgeThr = opts.edgeThr ?? 46;
  const bin = new Uint8Array(n);
  let edgeCount = 0;
  for (let p = 0; p < n; p++) if (em.data[p] > edgeThr) { bin[p] = 1; edgeCount++; }
  if (edgeCount < n * 0.0006) return empty;

  // 2. connected components of edge pixels → candidate glyph outlines
  const label = new Int32Array(n).fill(-1);
  const stack = [];
  const comps = [];
  for (let s = 0; s < n; s++) {
    if (!bin[s] || label[s] !== -1) continue;
    const id = comps.length;
    let x0 = s % w, y0 = (s / w) | 0, x1 = x0, y1 = y0, cnt = 0;
    stack.length = 0; stack.push(s); label[s] = id;
    while (stack.length) {
      const p = stack.pop(); cnt++;
      const x = p % w, y = (p / w) | 0;
      if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
      if (x > 0 && bin[p - 1] && label[p - 1] === -1) { label[p - 1] = id; stack.push(p - 1); }
      if (x < w - 1 && bin[p + 1] && label[p + 1] === -1) { label[p + 1] = id; stack.push(p + 1); }
      if (y > 0 && bin[p - w] && label[p - w] === -1) { label[p - w] = id; stack.push(p - w); }
      if (y < h - 1 && bin[p + w] && label[p + w] === -1) { label[p + w] = id; stack.push(p + w); }
    }
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    // glyph filter: glyph-sized, sane aspect, outline-ish (not a solid blob)
    if (ch < 5 || ch > h * 0.6) continue;
    if (cw < 2 || cw > ch * 6) continue;
    const dens = cnt / (cw * ch);
    if (dens < 0.03 || dens > 0.9) continue;
    comps.push({ x0, y0, x1, y1, cw, ch });
  }
  if (comps.length < 3) return empty;

  // 3. group glyphs into text lines: shared baseline band + close in x
  const sorted = comps.slice().sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const used = new Uint8Array(sorted.length);
  const regions = [];
  for (let i = 0; i < sorted.length; i++) {
    if (used[i]) continue;
    const g = sorted[i];
    used[i] = 1;
    let gy0 = g.y0, gy1 = g.y1, gx0 = g.x0, gx1 = g.x1, count = 1;
    let changed = true, pass = 0;
    while (changed && pass++ < 8) {
      changed = false;
      const gh = gy1 - gy0 + 1;
      for (let j = 0; j < sorted.length; j++) {
        if (used[j]) continue;
        const o = sorted[j];
        const oh = o.y1 - o.y0 + 1;
        const overlap = Math.min(gy1, o.y1) - Math.max(gy0, o.y0) + 1;
        if (overlap <= 0.5 * Math.min(gh, oh)) continue;          // baseline band
        if (Math.abs(oh - gh) > 0.65 * Math.max(oh, gh)) continue; // similar height
        const gap = Math.max(0, Math.max(gx0, o.x0) - Math.min(gx1, o.x1));
        if (gap > gh * 1.7) continue;                             // on the same line
        used[j] = 1; count++;
        gy0 = Math.min(gy0, o.y0); gy1 = Math.max(gy1, o.y1);
        gx0 = Math.min(gx0, o.x0); gx1 = Math.max(gx1, o.x1);
        changed = true;
      }
    }
    if (count >= 3) regions.push({ x0: gx0, y0: gy0, x1: gx1, y1: gy1, glyphs: count });
  }
  if (!regions.length) return empty;

  regions.sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0));
  let area = 0, glyphs = 0;
  const kept = regions.slice(0, 60);
  for (const r of kept) { area += (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1); glyphs += r.glyphs; }
  return { hasText: true, regions: kept, coverage: area / n, glyphs, lines: regions.length };
}

/** True when a part's bounding box sits mostly inside a detected text line. */
export function partInText(bbox, regions) {
  if (!bbox || !regions || !regions.length) return false;
  const pa = Math.max(1, (bbox.x1 - bbox.x0) * (bbox.y1 - bbox.y0));
  for (const r of regions) {
    const ox = Math.min(bbox.x1, r.x1) - Math.max(bbox.x0, r.x0);
    const oy = Math.min(bbox.y1, r.y1) - Math.max(bbox.y0, r.y0);
    if (ox <= 0 || oy <= 0) continue;
    if ((ox * oy) / pa > 0.55) return true;
  }
  return false;
}

/** Precision tracing settings for text / font shapes. */
export function textTraceSettings(S) {
  return {
    ...S,
    quality: 'precision',
    cornerMode: 'sharp',
    curveRoundness: 0.05,
    pathSimplification: Math.min(S.pathSimplification, 0.12),
    bezierPrecision: Math.max(S.bezierPrecision, 0.85),
  };
}

/**
 * Style hints for text tracing: traced polygon (never bulged by Bézier fit),
 * no corner rounding, and axis snapping proportional to `snap` (0..1).
 */
export function textTraceStyle(style, snap = 0.6) {
  const deg = snap > 0 ? Math.min(16, snap * 14) : 0;
  return { ...style, smooth: 0, cornerThresh: 179, raw: true, snap: deg, textPass: true };
}
