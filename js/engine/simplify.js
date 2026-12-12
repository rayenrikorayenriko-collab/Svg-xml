/* ============================================================
   Path simplification & corner handling
   - Ramer–Douglas–Peucker
   - Chaikin corner cutting
   - corner detection
   ============================================================ */

function sqSegDist(p, a, b) {
  let x = a[0], y = a[1];
  let dx = b[0] - x, dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) { x = b[0]; y = b[1]; }
    else if (t > 0) { x += dx * t; y += dy * t; }
  }
  dx = p[0] - x; dy = p[1] - y;
  return dx * dx + dy * dy;
}

/** Ramer–Douglas–Peucker, works on closed loops by splitting at the farthest point. */
export function simplifyClosed(points, tolerance) {
  if (points.length <= 3 || tolerance <= 0) return points.slice();
  const n = points.length;
  // find the point farthest from points[0] as the second anchor so the loop is split
  let far = 0, fd = -1;
  for (let i = 1; i < n; i++) {
    const d = sqSegDist(points[i], points[0], points[0]);
    if (d > fd) { fd = d; far = i; }
  }
  const a = rdp(points.slice(0, far + 1), tolerance);
  const b = rdp(points.slice(far).concat([points[0]]), tolerance);
  const out = a.slice(0, -1).concat(b.slice(0, -1));
  return out.length >= 3 ? out : points.slice();
}

export function rdp(points, tolerance) {
  if (points.length <= 2) return points.slice();
  const tol2 = tolerance * tolerance;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let maxD = 0, idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = sqSegDist(points[i], points[s], points[e]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol2 && idx !== -1) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  const out = [];
  for (let i = 0; i < points.length; i++) if (keep[i]) out.push(points[i]);
  return out;
}

/** Chaikin corner cutting — smooths a closed loop (one pass). */
export function chaikinClosed(points, passes = 1, ratio = 0.25) {
  let pts = points;
  for (let p = 0; p < passes; p++) {
    const out = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      out.push([a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio]);
      out.push([a[0] + (b[0] - a[0]) * (1 - ratio), a[1] + (b[1] - a[1]) * (1 - ratio)]);
    }
    pts = out;
  }
  return pts;
}

/** Angle (radians) at vertex b for the polyline a-b-c. */
export function cornerAngle(a, b, c) {
  const v1x = a[0] - b[0], v1y = a[1] - b[1];
  const v2x = c[0] - b[0], v2y = c[1] - b[1];
  const d = v1x * v2x + v1y * v2y;
  const l = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1;
  let cos = d / l;
  cos = Math.max(-1, Math.min(1, cos));
  return Math.acos(cos);
}

/** Detect sharp corners: returns boolean[] at each vertex. */
export function detectCorners(points, thresholdDeg = 55) {
  const n = points.length;
  const out = new Array(n).fill(false);
  const thr = (180 - thresholdDeg) * Math.PI / 180;
  for (let i = 0; i < n; i++) {
    const a = points[(i - 1 + n) % n], b = points[i], c = points[(i + 1) % n];
    if (cornerAngle(a, b, c) < thr) out[i] = true;
  }
  return out;
}

/** Chamfer (cut) a corner at vertex b by inserting two points along the
 *  adjacent edges a-b and b-c. The inserted points stay on the existing edges,
 *  so the shape's bounding box and overall extent are preserved — a rectangle
 *  is rounded, never shrunk. `amount` (0..1) sets how far along each edge the
 *  cut reaches; below ~0.08 the corner is left sharp. */
export function chamferCorner(a, b, c, amount) {
  if (amount < 0.08) return [b];
  const f = Math.min(0.5, amount * 0.45);
  return [
    [b[0] + (a[0] - b[0]) * f, b[1] + (a[1] - b[1]) * f],
    [b[0] + (c[0] - b[0]) * f, b[1] + (c[1] - b[1]) * f],
  ];
}

/** Apply corner rounding across a loop based on per-vertex strength (0..1).
 *  Returns a new — possibly longer — point list (one extra point per rounded
 *  corner). Strength 0 leaves the vertex untouched. */
export function applyCornerRounding(points, strengths) {
  const n = points.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = points[(i - 1 + n) % n], b = points[i], c = points[(i + 1) % n];
    const s = strengths[i] || 0;
    const cut = chamferCorner(a, b, c, s);
    for (const p of cut) out.push(p);
  }
  return out;
}

/** Remove vertices closer than `minDist` (path simplification / dedupe). */
export function dedupe(points, minDist = 0.35) {
  if (points.length === 0) return points;
  const out = [points[0]];
  const md2 = minDist * minDist;
  for (let i = 1; i < points.length; i++) {
    const p = out[out.length - 1], q = points[i];
    const dx = p[0] - q[0], dy = p[1] - q[1];
    if (dx * dx + dy * dy >= md2) out.push(q);
  }
  if (out.length > 2) {
    const p = out[out.length - 1], q = out[0];
    const dx = p[0] - q[0], dy = p[1] - q[1];
    if (dx * dx + dy * dy < md2) out.pop();
  }
  return out;
}
