/* ============================================================
   Segmentation
   - label map (pixel -> palette index)
   - binary masks
   - morphological open/close for shape merging & noise removal
   - marching-squares contour extraction
   - nesting tree (outer shapes vs holes)
   ============================================================ */
import { nearestIndex } from '../util/color.js';

/** Map each pixel to the nearest palette entry. Returns Int16Array labels. */
export function buildLabelMap(img, palette, { alphaThreshold = 16 } = {}) {
  const { width: w, height: h, data } = img;
  const labels = new Int16Array(w * h);
  const cache = new Map();
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    if (data[i + 3] < alphaThreshold) { labels[p] = -1; continue; }
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const key = (r >> 2 << 12) | (g >> 2 << 6) | (b >> 2);
    let idx = cache.get(key);
    if (idx === undefined) { idx = nearestIndex(palette, r, g, b); cache.set(key, idx); }
    labels[p] = idx;
  }
  return labels;
}

export function maskForLabel(labels, index, w, h) {
  const m = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) m[p] = labels[p] === index ? 1 : 0;
  return m;
}

/* ---------- morphology ---------- */
function dilate(mask, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (mask[p]) { out[p] = 1; continue; }
      if (
        (x > 0 && mask[p - 1]) || (x < w - 1 && mask[p + 1]) ||
        (y > 0 && mask[p - w]) || (y < h - 1 && mask[p + w])
      ) out[p] = 1;
    }
  }
  return out;
}

function erode(mask, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (!mask[p]) continue;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { out[p] = 1; continue; }
      if (mask[p - 1] && mask[p + 1] && mask[p - w] && mask[p + w]) out[p] = 1;
    }
  }
  return out;
}

/** Close gaps / merge fragments, then open to drop speckle. */
export function shapeMerge(mask, w, h, { close = 0, open = 0 } = {}) {
  let m = mask;
  for (let i = 0; i < close; i++) m = erode(dilate(m, w, h), w, h);
  for (let i = 0; i < open; i++) m = dilate(erode(m, w, h), w, h);
  return m;
}

/* ---------- marching squares ---------- */
/**
 * Trace closed contours of a binary mask.
 * Returns array of { points:[[x,y],...], area, winding }.
 */
export function marchingSquares(mask, w, h) {
  const g = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : mask[y * w + x];
  const segs = [];
  const push = (x1, y1, x2, y2) => segs.push([x1, y1, x2, y2]);
  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const a = g(x, y), b = g(x + 1, y), c = g(x + 1, y + 1), d = g(x, y + 1);
      const code = (a << 3) | (b << 2) | (c << 1) | d;
      if (code === 0 || code === 15) continue;
      const T = [x + 0.5, y], R = [x + 1, y + 0.5], B = [x + 0.5, y + 1], L = [x, y + 0.5];
      // corners: a=TL, b=TR, c=BR, d=BL  (code = a<<3 | b<<2 | c<<1 | d)
      // segments are oriented so the filled region lies on the RIGHT of travel,
      // which makes adjacent cells stitch into consistently wound closed loops.
      switch (code) {
        case 1: push(...L, ...B); break;              // BL inside
        case 2: push(...B, ...R); break;              // BR inside
        case 3: push(...L, ...R); break;              // bottom row
        case 4: push(...R, ...T); break;              // TR inside
        case 5: push(...R, ...T); push(...L, ...B); break; // saddle TR+BL
        case 6: push(...B, ...T); break;              // right column
        case 7: push(...L, ...T); break;              // all but TL
        case 8: push(...T, ...L); break;              // TL inside
        case 9: push(...T, ...B); break;              // left column
        case 10: push(...T, ...L); push(...B, ...R); break; // saddle TL+BR
        case 11: push(...T, ...R); break;             // all but TR
        case 12: push(...R, ...L); break;             // top row
        case 13: push(...R, ...B); break;             // all but BR
        case 14: push(...B, ...L); break;             // all but BL
      }
    }
  }
  // stitch directed segments into loops
  const key = (x, y) => `${x},${y}`;
  const startMap = new Map();
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const k = key(s[0], s[1]);
    let arr = startMap.get(k);
    if (!arr) { arr = []; startMap.set(k, arr); }
    arr.push(i);
  }
  const used = new Uint8Array(segs.length);
  const loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    const loop = [];
    let ci = i;
    let guard = 0;
    while (ci !== -1 && !used[ci] && guard++ < segs.length + 4) {
      used[ci] = 1;
      const s = segs[ci];
      loop.push([s[0], s[1]]);
      const arr = startMap.get(key(s[2], s[3]));
      let next = -1;
      if (arr) for (const j of arr) { if (!used[j]) { next = j; break; } }
      ci = next;
    }
    if (loop.length >= 3) {
      const { area, winding } = polyArea(loop);
      if (Math.abs(area) > 0.5) loops.push({ points: loop, area, winding });
    }
  }
  return loops;
}

export function polyArea(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  a /= 2;
  return { area: a, winding: a > 0 ? 1 : -1 };
}

export function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x; if (y < y0) y0 = y;
    if (x > x1) x1 = x; if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

export function pointInPoly(pt, poly) {
  let inside = false;
  const [x, y] = pt;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

/**
 * Robust interior point strictly inside a closed loop.
 * Needed because adjacent regions share the exact same boundary
 * coordinates, making an on-boundary sample point ambiguous.
 */
export function interiorPoint(points) {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i], q = points[(i + 1) % n];
    const dx = q[0] - p[0], dy = q[1] - p[1];
    const l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
    const nx = -dy / l, ny = dx / l;
    const a = [mx + nx * 0.5, my + ny * 0.5];
    const b = [mx - nx * 0.5, my - ny * 0.5];
    if (pointInPoly(a, points)) return a;
    if (pointInPoly(b, points)) return b;
  }
  // fallback: centroid
  let sx = 0, sy = 0;
  for (const [x, y] of points) { sx += x; sy += y; }
  return [sx / n, sy / n];
}

/**
 * Nest loops: even depth = outer shapes (parts), odd depth = holes.
 * Returns array of nodes { i, loop, area, depth, bbox, parent, holes[], sample }.
 */
export function buildNesting(loops) {
  const nodes = loops.map((l, i) => {
    const bb = bbox(l.points);
    return {
      i, loop: l, area: Math.abs(l.area), depth: 0, bbox: bb, parent: -1, holes: [],
      sample: null,
    };
  });
  for (const n of nodes) n.sample = interiorPoint(n.loop.points);

  const byIndex = new Array(nodes.length);
  nodes.forEach(n => { byIndex[n.i] = n; });

  for (const n of nodes) {
    // parent = smallest-area loop that strictly contains n's interior sample
    let parent = null, bestArea = Infinity;
    for (const m of nodes) {
      if (m === n) continue;
      if (m.area <= n.area) continue;
      if (m.area >= bestArea) continue;
      const ob = m.bbox;
      if (n.bbox.x0 < ob.x0 - 0.01 || n.bbox.y0 < ob.y0 - 0.01 || n.bbox.x1 > ob.x1 + 0.01 || n.bbox.y1 > ob.y1 + 0.01) continue;
      if (pointInPoly(n.sample, m.loop.points)) { parent = m; bestArea = m.area; }
    }
    n.parent = parent ? parent.i : -1;
  }
  for (const n of nodes) {
    let d = 0, p = n.parent;
    let guard = 0;
    while (p !== -1 && guard++ < nodes.length) { d++; p = byIndex[p].parent; }
    n.depth = d;
  }
  for (const n of nodes) {
    if (n.parent !== -1) byIndex[n.parent].holes.push(n);
  }
  return nodes;
}
