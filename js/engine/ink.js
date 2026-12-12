/* ============================================================
   Ink / line-art engine
   ------------------------------------------------------------
   Detects whether the raster contains dark line work ("ink"),
   distinguishes black ink from merely dark colours, measures the
   stroke thickness actually present in the PNG, and snaps the
   quantised label map back onto that real thickness so traced
   lines do not come out artificially fat.

   The thickness metric is run-length based: for every dark pixel we
   take min(horizontal run, vertical run). Thin strokes produce a
   small value, large filled areas a huge one, so a median over the
   short runs gives a robust "how many px wide is a line" estimate
   without a distance transform.
   ============================================================ */
import { luminance, nearestIndex } from '../util/color.js';

export function analyzeInk(img, { darkLuma = 100, maxBlobRun = 48 } = {}) {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const empty = { hasInk: false, mask: null, color: [0, 0, 0], isBlack: false, thicknessPx: 0, coreLuma: 0, coverage: 0, darkLuma };

  // 1. dark mask + luma histogram
  const mask = new Uint8Array(n);
  const hist = new Uint32Array(256);
  let area = 0, sr = 0, sg = 0, sb = 0;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    if (data[i + 3] < 16) continue;
    const l = luminance(data[i], data[i + 1], data[i + 2]);
    if (l < darkLuma) {
      mask[p] = 1; area++;
      sr += data[i]; sg += data[i + 1]; sb += data[i + 2];
      hist[l | 0]++;
    }
  }
  if (area < n * 0.0004) return empty;

  // 2. run lengths (horizontal & vertical) through dark pixels
  const hRun = new Uint32Array(n);
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      const row = y * w;
      if (!mask[row + x]) { x++; continue; }
      let e = x; while (e < w && mask[row + e]) e++;
      const len = e - x;
      for (let k = x; k < e; k++) hRun[row + k] = len;
      x = e;
    }
  }
  const vRun = new Uint32Array(n);
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!mask[y * w + x]) { y++; continue; }
      let e = y; while (e < h && mask[e * w + x]) e++;
      const len = e - y;
      for (let k = y; k < e; k++) vRun[k * w + x] = len;
      y = e;
    }
  }

  // 3. thickness = low percentile of short runs. Line work lives in the thin
  //    tail of the distribution; large filled areas pile up at the high end,
  //    so a 25th-percentile is a robust "how wide is a stroke" estimate.
  const THIN = 6; // px below which a run counts as a stroke, not a fill
  const runs = [];
  let thinCount = 0;
  for (let p = 0; p < n; p++) {
    if (!mask[p]) continue;
    const r = hRun[p] < vRun[p] ? hRun[p] : vRun[p];
    if (r <= maxBlobRun) { runs.push(r); if (r <= THIN) thinCount++; }
  }
  if (runs.length < 12 || thinCount < 12) return empty;
  const thinFrac = thinCount / runs.length;
  if (thinFrac < 0.08) return empty; // dark areas without any stroke structure
  runs.sort((a, b) => a - b);
  const thickness = Math.max(1, runs[Math.floor(runs.length * 0.25)]);

  // 4. line-like mask: dark pixel with at least one bounded short axis
  const maxLineW = Math.max(3, Math.min(16, Math.round(thickness * 2.6)));
  const lineMask = new Uint8Array(n);
  let lArea = 0, lr = 0, lg = 0, lb = 0;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    if (!mask[p]) continue;
    if (hRun[p] <= maxLineW || vRun[p] <= maxLineW) {
      lineMask[p] = 1; lArea++;
      lr += data[i]; lg += data[i + 1]; lb += data[i + 2];
    }
  }
  if (lArea < n * 0.0002) return empty;

  const color = [lr / lArea, lg / lArea, lb / lArea];
  const isBlack = Math.max(color[0], color[1], color[2]) < 72;

  // core luma = 25th percentile of dark-pixel luminance (anti-alias halo excluded)
  let acc = 0, coreLuma = 0;
  for (let l = 0; l < 256; l++) { acc += hist[l]; if (acc >= area * 0.25) { coreLuma = l; break; } }

  return {
    hasInk: true,
    mask: lineMask,
    color,
    isBlack,
    thicknessPx: thickness,
    maxLineWidth: maxLineW,
    coreLuma,
    coverage: lArea / n,
    darkLuma,
    area: lArea,
  };
}

/**
 * Snap the quantised label map onto the ink thickness measured from the
 * source. Pixels that were labelled as ink but are not actually dark in the
 * source (the anti-aliased halo) are pushed back to their nearest non-ink
 * colour; the inverse correction only runs on pixels that are dark in the
 * source AND already surrounded by ink, so unrelated dark areas never turn
 * black.
 *
 * @returns {{applied:boolean, thinned:number, grown:number, cut:number}}
 */
export function refineInkLabels(labels, palette, srcImg, ink, strength = 0.6) {
  const res = { applied: false, thinned: 0, grown: 0, cut: 0, band: 0 };
  if (!ink || !ink.hasInk || !ink.mask || strength <= 0) return res;

  const { width: w, height: h, data } = srcImg;

  // Ink entries are the darkest slice of the palette. The cut is derived from
  // the darkest entry itself, so everything that is genuinely dark keeps its
  // colour and only the anti-aliased halo (brighter than the ink core) is
  // pushed back to the surrounding colour.
  const lumas = palette.map(c => luminance(c[0], c[1], c[2]));
  let darkest = Infinity;
  for (const l of lumas) if (l < darkest) darkest = l;
  if (!Number.isFinite(darkest)) return res;

  const band = 14 + 24 * strength;
  const cut = Math.min(160, darkest + band + 8);
  const isInkIdx = lumas.map(l => l <= darkest + band);
  let inkCount = 0;
  for (const v of isInkIdx) if (v) inkCount++;
  if (inkCount === 0 || inkCount === palette.length) { res.inkSet = isInkIdx.map(Boolean); return res; }
  res.cut = cut; res.band = band; res.inkSet = isInkIdx;

  const orig = labels.slice(); // Int16Array snapshot for stable neighbourhood test
  const inkSet = isInkIdx.map(Boolean);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x, i = p * 4;
      if (data[i + 3] < 16) continue;
      const ol = orig[p];
      if (ol < 0) continue;

      const l = luminance(data[i], data[i + 1], data[i + 2]);
      const darkSrc = l < cut;
      const wasInk = inkSet[ol];

      if (wasInk && !darkSrc) {
        // halo / over-merged pixel → restore the surrounding colour
        const nIdx = nearestOf(palette, inkSet, false, data[i], data[i + 1], data[i + 2]);
        if (nIdx !== ol) { labels[p] = nIdx; res.thinned++; }
      } else if (!wasInk && darkSrc) {
        // genuine ink core that landed on another colour → only if it is
        // already enclosed by ink, so we never create new dark regions
        let nb = 0;
        if (x > 0 && orig[p - 1] >= 0 && inkSet[orig[p - 1]]) nb++;
        if (x < w - 1 && orig[p + 1] >= 0 && inkSet[orig[p + 1]]) nb++;
        if (y > 0 && orig[p - w] >= 0 && inkSet[orig[p - w]]) nb++;
        if (y < h - 1 && orig[p + w] >= 0 && inkSet[orig[p + w]]) nb++;
        if (nb >= 2) {
          const nIdx = nearestOf(palette, inkSet, true, data[i], data[i + 1], data[i + 2]);
          if (nIdx !== ol) { labels[p] = nIdx; res.grown++; }
        }
      }
    }
  }
  res.applied = res.thinned + res.grown > 0;
  res.cut = cut;
  return res;
}

/** Nearest palette entry restricted to ink (wantInk=true) or non-ink entries. */
function nearestOf(palette, inkSet, wantInk, r, g, b) {
  let best = -1, bd = Infinity;
  for (let i = 0; i < palette.length; i++) {
    if (inkSet[i] !== wantInk) continue;
    const dr = palette[i][0] - r, dg = palette[i][1] - g, db = palette[i][2] - b;
    const d = dr * dr + dg * dg + db * db;
    if (d < bd) { bd = d; best = i; }
  }
  return best === -1 ? nearestIndex(palette, r, g, b) : best;
}
