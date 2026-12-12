/* ============================================================
   Color quantization — median-cut + k-means refinement
   Operates on a Uint8ClampedArray RGBA buffer.
   ============================================================ */
import { dist2, clamp } from '../util/color.js';

/**
 * Build a histogram of quantised colors to keep median-cut fast.
 * Buckets are 5-bit per channel (32³).
 */
function histogram(data) {
  const hist = new Map();
  const step = 4;
  for (let i = 0; i < data.length; i += step) {
    const a = data[i + 3];
    if (a < 8) continue; // ignore fully transparent pixels
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let e = hist.get(key);
    if (e) { e.n++; e.r += r; e.g += g; e.b += b; }
    else hist.set(key, { n: 1, r, g, b });
  }
  return [...hist.values()].map(e => ({
    n: e.n,
    r: e.r / e.n, g: e.g / e.n, b: e.b / e.n,
  }));
}

function boxRange(box) {
  let rmin = 255, rmax = 0, gmin = 255, gmax = 0, bmin = 255, bmax = 0;
  for (const c of box) {
    if (c.r < rmin) rmin = c.r; if (c.r > rmax) rmax = c.r;
    if (c.g < gmin) gmin = c.g; if (c.g > gmax) gmax = c.g;
    if (c.b < bmin) bmin = c.b; if (c.b > bmax) bmax = c.b;
  }
  return { r: rmax - rmin, g: gmax - gmin, b: bmax - bmin };
}

function boxAvg(box) {
  let n = 0, r = 0, g = 0, b = 0;
  for (const c of box) { r += c.r * c.n; g += c.g * c.n; b += c.b * c.n; n += c.n; }
  if (n === 0) return [0, 0, 0];
  return [r / n, g / n, b / n];
}

/**
 * Median-cut producing up to `maxColors` palette entries.
 */
export function medianCut(data, maxColors) {
  const hist = histogram(data);
  if (hist.length === 0) return [[0, 0, 0]];
  if (hist.length <= maxColors) {
    return hist.map(c => [clamp(c.r), clamp(c.g), clamp(c.b)]);
  }
  let boxes = [hist];
  while (boxes.length < maxColors) {
    // pick box with largest weighted range * population
    let bi = -1, bs = -1;
    for (let i = 0; i < boxes.length; i++) {
      const rg = boxRange(boxes[i]);
      const maxr = Math.max(rg.r, rg.g, rg.b);
      const pop = boxes[i].reduce((s, c) => s + c.n, 0);
      const score = maxr * Math.log(1 + pop);
      if (score > bs) { bs = score; bi = i; }
    }
    if (bi < 0) break;
    const box = boxes[bi];
    if (box.length < 2) { boxes.splice(bi, 1); if (boxes.length === 0) break; continue; }
    const rg = boxRange(box);
    const axis = rg.r >= rg.g && rg.r >= rg.b ? 'r' : (rg.g >= rg.b ? 'g' : 'b');
    box.sort((a, b) => a[axis] - b[axis]);
    const total = box.reduce((s, c) => s + c.n, 0);
    let acc = 0, split = 1;
    for (let i = 0; i < box.length; i++) {
      acc += box[i].n;
      if (acc >= total / 2) { split = i + 1; break; }
    }
    split = Math.max(1, Math.min(box.length - 1, split));
    boxes.splice(bi, 1, box.slice(0, split), box.slice(split));
  }
  return boxes.filter(b => b.length).map(boxAvg).map(c => [clamp(c[0]), clamp(c[1]), clamp(c[2])]);
}

/**
 * Refine a palette with k-means over the histogram (weighted).
 */
export function refineKMeans(data, palette, iterations = 4) {
  const hist = histogram(data);
  let pal = palette.map(c => c.slice());
  const k = pal.length;
  for (let it = 0; it < iterations; it++) {
    const sums = Array.from({ length: k }, () => [0, 0, 0, 0]);
    for (const c of hist) {
      let best = 0, bd = Infinity;
      for (let i = 0; i < k; i++) {
        const d = dist2(pal[i], [c.r, c.g, c.b]);
        if (d < bd) { bd = d; best = i; }
      }
      sums[best][0] += c.r * c.n; sums[best][1] += c.g * c.n;
      sums[best][2] += c.b * c.n; sums[best][3] += c.n;
    }
    let moved = false;
    for (let i = 0; i < k; i++) {
      if (sums[i][3] > 0) {
        const nr = sums[i][0] / sums[i][3], ng = sums[i][1] / sums[i][3], nb = sums[i][2] / sums[i][3];
        if (Math.abs(nr - pal[i][0]) > 0.5 || Math.abs(ng - pal[i][1]) > 0.5 || Math.abs(nb - pal[i][2]) > 0.5) moved = true;
        pal[i] = [clamp(nr), clamp(ng), clamp(nb)];
      }
    }
    if (!moved) break;
  }
  return pal;
}

/**
 * Merge palette entries closer than `tol` (squared distance in RGB).
 */
export function mergeSimilar(palette, tol = 26 * 26) {
  const out = [];
  for (const c of palette) {
    let merged = false;
    for (const o of out) {
      if (dist2(c, o.color) < tol) { o.count++; merged = true; break; }
    }
    if (!merged) out.push({ color: c.slice(), count: 1 });
  }
  return out.map(o => o.color);
}
