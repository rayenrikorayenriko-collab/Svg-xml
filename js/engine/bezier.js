/* ============================================================
   Bézier curve fitting — adaptive cubic fitting.
   Based on Philip J. Schneider's "An Algorithm for Automatically
   Fitting Digitized Curves" (Graphics Gems), adapted for closed loops.
   ============================================================ */

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, s) => [a[0] * s, a[1] * s];
const len = (v) => Math.hypot(v[0], v[1]);
const norm = (v) => { const l = len(v) || 1; return [v[0] / l, v[1] / l]; };
function dot(a, b) { return a[0] * b[0] + a[1] * b[1]; }

/** Fit a sequence of cubic Bézier segments to a polyline. */
export function fitCurve(points, error = 2.5) {
  if (points.length < 2) return [];
  const pts = dedupe(points, 0.01);
  if (pts.length === 2) return [[pts[0], pts[0], pts[1], pts[1]]];
  const tHat1 = normalizeVec(sub(pts[1], pts[0]));
  const tHat2 = normalizeVec(sub(pts[pts.length - 2], pts[pts.length - 1]));
  const out = [];
  fitCubic(pts, 0, pts.length - 1, tHat1, tHat2, error, out, 0);
  return out;
}

function dedupe(points, minDist) {
  const out = [points[0]];
  const md2 = minDist * minDist;
  for (let i = 1; i < points.length; i++) {
    const p = out[out.length - 1], q = points[i];
    if ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 >= md2) out.push(q);
  }
  if (out.length < 2) out.push(points[points.length - 1]);
  return out;
}

function normalizeVec(v) { const l = len(v); return l === 0 ? [0, 0] : [v[0] / l, v[1] / l]; }

function fitCubic(pts, first, last, tHat1, tHat2, error, out, depth) {
  const nPts = last - first + 1;
  if (nPts === 2) {
    const dist = len(sub(pts[last], pts[first])) / 3;
    out.push([
      pts[first],
      add(pts[first], mul(tHat1, dist)),
      add(pts[last], mul(tHat2, dist)),
      pts[last],
    ]);
    return;
  }
  let u = chordLengthParameterize(pts, first, last);
  let bez = generateBezier(pts, first, last, u, tHat1, tHat2);
  let { maxError, splitPoint } = computeMaxError(pts, first, last, bez, u);
  if (maxError < error) { out.push(bez); return; }
  if (maxError < error * error && depth < 12) {
    for (let i = 0; i < 4; i++) {
      const uPrime = reparameterize(pts, first, last, u, bez);
      bez = generateBezier(pts, first, last, uPrime, tHat1, tHat2);
      const r = computeMaxError(pts, first, last, bez, uPrime);
      maxError = r.maxError; splitPoint = r.splitPoint;
      if (maxError < error) { out.push(bez); return; }
      u = uPrime;
    }
  }
  if (depth > 20) { out.push(bez); return; }
  const tHatCenter = computeCenterTangent(pts, splitPoint);
  fitCubic(pts, first, splitPoint, tHat1, tHatCenter, error, out, depth + 1);
  fitCubic(pts, splitPoint, last, negate(tHatCenter), tHat2, error, out, depth + 1);
}

function negate(v) { return [-v[0], -v[1]]; }

function chordLengthParameterize(pts, first, last) {
  const u = [0];
  for (let i = first + 1; i <= last; i++) u[i - first] = u[i - first - 1] + len(sub(pts[i], pts[i - 1]));
  const total = u[last - first] || 1;
  for (let i = 0; i <= last - first; i++) u[i] /= total;
  return u;
}

function B0(u) { const t = 1 - u; return t * t * t; }
function B1(u) { const t = 1 - u; return 3 * u * t * t; }
function B2(u) { return 3 * u * u * (1 - u); }
function B3(u) { return u * u * u; }

function generateBezier(pts, first, last, uPrime, tHat1, tHat2) {
  const nPts = last - first + 1;
  const A = [[0, 0], [0, 0]];
  const C = [[0, 0], [0, 0]];
  const X = [0, 0];
  for (let i = 0; i < nPts; i++) {
    const u = uPrime[i];
    A[0][0] += dot(mul(tHat1, B1(u)), mul(tHat1, B1(u)));
    A[0][1] += dot(mul(tHat1, B1(u)), mul(tHat2, B2(u)));
    A[1][0] = A[0][1];
    A[1][1] += dot(mul(tHat2, B2(u)), mul(tHat2, B2(u)));
    const tmp = sub(pts[first + i],
      add(add(mul(pts[first], B0(u)), mul(pts[first], B1(u))),
          add(mul(pts[last], B2(u)), mul(pts[last], B3(u)))));
    X[0] += dot(mul(tHat1, B1(u)), tmp);
    X[1] += dot(mul(tHat2, B2(u)), tmp);
  }
  const det_C0_C1 = A[0][0] * A[1][1] - A[1][0] * A[0][1];
  const det_C0_X = A[0][0] * X[1] - A[1][0] * X[0];
  const det_X_C1 = X[0] * A[1][1] - X[1] * A[0][1];
  let alphaL = det_C0_C1 === 0 ? 0 : det_X_C1 / det_C0_C1;
  let alphaR = det_C0_C1 === 0 ? 0 : det_C0_X / det_C0_C1;
  const segLength = len(sub(pts[last], pts[first]));
  const epsilon = 1e-6 * segLength;
  if (alphaL < epsilon || alphaR < epsilon) {
    const dist = segLength / 3;
    return [pts[first], add(pts[first], mul(tHat1, dist)), add(pts[last], mul(tHat2, dist)), pts[last]];
  }
  return [pts[first], add(pts[first], mul(tHat1, alphaL)), add(pts[last], mul(tHat2, alphaR)), pts[last]];
}

function computeMaxError(pts, first, last, bez, u) {
  let maxDist = 0, splitPoint = (last - first + 1) / 2 | 0;
  for (let i = first + 1; i < last; i++) {
    const P = bezierPoint(bez, u[i - first]);
    const d = (P[0] - pts[i][0]) ** 2 + (P[1] - pts[i][1]) ** 2;
    if (d >= maxDist) { maxDist = d; splitPoint = i; }
  }
  return { maxError: maxDist, splitPoint };
}

function bezierPoint(bez, u) {
  return [
    bez[0][0] * B0(u) + bez[1][0] * B1(u) + bez[2][0] * B2(u) + bez[3][0] * B3(u),
    bez[0][1] * B0(u) + bez[1][1] * B1(u) + bez[2][1] * B2(u) + bez[3][1] * B3(u),
  ];
}

function reparameterize(pts, first, last, u, bez) {
  const out = [];
  for (let i = 0; i <= last - first; i++) out.push(newtonRaphson(bez, pts[first + i], u[i]));
  return out;
}

function newtonRaphson(Q, P, u) {
  const Q1 = bezierPrime(Q, u);   // first derivative at u
  const Q2 = bezierPrime2(Q, u);  // second derivative at u
  const Qa = bezierPoint(Q, u);
  const diff = sub(Qa, P);
  const numerator = diff[0] * Q1[0] + diff[1] * Q1[1];
  const denominator = Q1[0] * Q1[0] + Q1[1] * Q1[1] + diff[0] * Q2[0] + diff[1] * Q2[1];
  if (denominator === 0) return u;
  return u - numerator / denominator;
}

/** First derivative of a cubic Bézier at parameter u. */
function bezierPrime(b, u) {
  const t = 1 - u;
  const a = mul(sub(b[1], b[0]), 3 * t * t);
  const c = mul(sub(b[2], b[1]), 6 * t * u);
  const d = mul(sub(b[3], b[2]), 3 * u * u);
  return [a[0] + c[0] + d[0], a[1] + c[1] + d[1]];
}

/** Second derivative of a cubic Bézier at parameter u. */
function bezierPrime2(b, u) {
  const t = 1 - u;
  const p0 = add(sub(b[2], mul(b[1], 2)), b[0]); // b0 - 2b1 + b2
  const p1 = add(sub(b[3], mul(b[2], 2)), b[1]); // b1 - 2b2 + b3
  return [6 * (t * p0[0] + u * p1[0]), 6 * (t * p0[1] + u * p1[1])];
}

function computeCenterTangent(pts, center) {
  const V1 = sub(pts[center - 1], pts[center]);
  const V2 = sub(pts[center], pts[center + 1]);
  return normalizeVec([(V1[0] + V2[0]) / 2, (V1[1] + V2[1]) / 2]);
}

/** Convert fitted cubic segments to an SVG path `d` string. */
export function segmentsToPathD(segments, { close = true, precision = 2 } = {}) {
  if (!segments.length) return '';
  const f = (v) => {
    const r = Number(v.toFixed(precision));
    return String(r);
  };
  let d = `M${f(segments[0][0][0])} ${f(segments[0][0][1])}`;
  let cur = segments[0][0];
  for (const seg of segments) {
    // avoid emitting a redundant implicit lineto start
    if (seg[0][0] !== cur[0] || seg[0][1] !== cur[1]) d += ` L${f(seg[0][0])} ${f(seg[0][1])}`;
    d += ` C${f(seg[1][0])} ${f(seg[1][1])} ${f(seg[2][0])} ${f(seg[2][1])} ${f(seg[3][0])} ${f(seg[3][1])}`;
    cur = seg[3];
  }
  if (close) d += ' Z';
  return d;
}

export { len as vlen, sub as vsub, add as vadd, mul as vmul, norm as vnorm };
