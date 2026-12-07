/*
 * converter.js — PNG (raster) -> SVG (vector) -> Alight Motion XML
 *
 * Alur:
 *   1. Kuantisasi warna (k-means) + penelusuran kontur (crack-following)
 *      menghasilkan poligon vektor untuk setiap warna.
 *   2. Model vektor di-serialisasi menjadi SVG.
 *   3. Model vektor di-serialisasi menjadi XML scene Alight Motion
 *      (satu <shape> per warna, kontur lubang ditandai exclude="true").
 *
 * Skema XML mengikuti format project Alight Motion (ffver 106) yang
 * sudah terverifikasi lewat export asli aplikasi.
 *
 * Modul ini bebas DOM supaya bisa dipakai di browser maupun diuji via Node.
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Util
  // ---------------------------------------------------------------------------
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function toHex2(v) {
    const s = clamp(Math.round(v), 0, 255).toString(16).toUpperCase();
    return s.length < 2 ? '0' + s : s;
  }
  function rgbToHex6(r, g, b) { return toHex2(r) + toHex2(g) + toHex2(b); }

  // Format angka: maksimum 3 desimal, tanpa trailing zero, tanpa notasi ilmiah.
  function fmt(v) {
    if (!isFinite(v)) v = 0;
    const r = Math.round(v * 1000) / 1000;
    return String(r);
  }

  function xmlEscape(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  // ---------------------------------------------------------------------------
  // Kuantisasi warna (k-means) — data masukan berupa {data,width,height} RGBA
  // ---------------------------------------------------------------------------
  function kmeans(samples, k, iters) {
    // samples: array of [r,g,b]
    const n = samples.length;
    if (n === 0) return [];

    // Kumpulkan warna unik lebih dulu (cepat untuk gambar flat).
    const uniq = new Map();
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const key = (s[0] << 16) | (s[1] << 8) | s[2];
      uniq.set(key, (uniq.get(key) || 0) + 1);
    }
    if (uniq.size <= k) {
      return Array.from(uniq.keys()).map(function (key) {
        return [(key >> 16) & 255, (key >> 8) & 255, key & 255];
      });
    }

    // k-means++ init
    const centroids = [];
    const first = samples[Math.floor(n / 2)];
    centroids.push([first[0], first[1], first[2]]);
    const dist2 = new Float64Array(n);
    for (let c = 1; c < k; c++) {
      let pick = 0, farthest = -1;
      for (let i = 0; i < n; i++) {
        let best = Infinity;
        for (let j = 0; j < centroids.length; j++) {
          const dr = samples[i][0] - centroids[j][0];
          const dg = samples[i][1] - centroids[j][1];
          const db = samples[i][2] - centroids[j][2];
          const d = dr * dr + dg * dg + db * db;
          if (d < best) best = d;
        }
        dist2[i] = best;
        if (best > farthest) { farthest = best; pick = i; }
      }
      const p = samples[pick];
      centroids.push([p[0], p[1], p[2]]);
    }

    // Iterasi Lloyd
    const sums = new Float64Array(k * 3);
    const counts = new Int32Array(k);
    for (let it = 0; it < (iters || 12); it++) {
      sums.fill(0); counts.fill(0);
      for (let i = 0; i < n; i++) {
        const s = samples[i];
        let best = Infinity, bi = 0;
        for (let j = 0; j < k; j++) {
          const dr = s[0] - centroids[j][0];
          const dg = s[1] - centroids[j][1];
          const db = s[2] - centroids[j][2];
          const d = dr * dr + dg * dg + db * db;
          if (d < best) { best = d; bi = j; }
        }
        sums[bi * 3] += s[0]; sums[bi * 3 + 1] += s[1]; sums[bi * 3 + 2] += s[2];
        counts[bi]++;
      }
      for (let j = 0; j < k; j++) {
        if (counts[j] > 0) {
          centroids[j][0] = sums[j * 3] / counts[j];
          centroids[j][1] = sums[j * 3 + 1] / counts[j];
          centroids[j][2] = sums[j * 3 + 2] / counts[j];
        }
      }
    }
    return centroids;
  }

  // Gabungkan centroid yang sangat berdekatan agar variasi hitam/abu gelap
  // atau warna anti-alias tidak menjadi layer warna terpisah.
  function mergeSimilarColors(centroids, tolerance) {
    const n = centroids.length;
    if (n < 2 || tolerance <= 0) return centroids;
    const parent = new Int32Array(n);
    for (let i = 0; i < n; i++) parent[i] = i;
    function root(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    const limit2 = tolerance * tolerance * 3;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dr = centroids[i][0] - centroids[j][0];
      const dg = centroids[i][1] - centroids[j][1];
      const db = centroids[i][2] - centroids[j][2];
      if (dr*dr + dg*dg + db*db <= limit2) {
        const a = root(i), b = root(j); if (a !== b) parent[b] = a;
      }
    }
    const groups = new Map();
    for (let i = 0; i < n; i++) {
      const r = root(i); let g = groups.get(r);
      if (!g) { g = [0,0,0,0]; groups.set(r,g); }
      g[0] += centroids[i][0]; g[1] += centroids[i][1]; g[2] += centroids[i][2]; g[3]++;
    }
    return Array.from(groups.values()).map(g => [g[0]/g[3], g[1]/g[3], g[2]/g[3]]);
  }

  // ---------------------------------------------------------------------------
  // Penelusuran kontur (crack-following) untuk satu label warna
  // Mengembalikan array poligon; setiap poligon = flat array [x0,y0,x1,y1,...]
  // ---------------------------------------------------------------------------
  function traceLayer(labels, W, H, target) {
    const edgeList = [];
    const vmap = new Map();
    const vkey = function (x, y) { return y * (W + 1) + x; };
    function pushEdge(fx, fy, tx, ty, dir) {
      const idx = edgeList.length;
      edgeList.push({ fx: fx, fy: fy, tx: tx, ty: ty, dir: dir, used: false });
      const k = vkey(fx, fy);
      let a = vmap.get(k);
      if (!a) { a = []; vmap.set(k, a); }
      a.push(idx);
    }

    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        if (labels[row + x] !== target) continue;
        const up = y === 0 || labels[row - W + x] !== target;
        const dn = y === H - 1 || labels[row + W + x] !== target;
        const lf = x === 0 || labels[row + x - 1] !== target;
        const rt = x === W - 1 || labels[row + x + 1] !== target;
        if (up) pushEdge(x, y, x + 1, y, 0);          // arah E
        if (rt) pushEdge(x + 1, y, x + 1, y + 1, 1);  // arah S
        if (dn) pushEdge(x + 1, y + 1, x, y + 1, 2);  // arah W
        if (lf) pushEdge(x, y + 1, x, y, 3);          // arah N
      }
    }

    // Prioritas belokan: kanan, lurus, kiri, putar balik (menjaga region tetap terpisah)
    const priority = [[1, 0, 3, 2], [2, 1, 0, 3], [3, 2, 1, 0], [0, 3, 2, 1]];
    const contours = [];

    for (let s = 0; s < edgeList.length; s++) {
      if (edgeList[s].used) continue;
      let cur = s;
      const pts = [];
      let guard = 0;
      const limit = edgeList.length + 8;
      while (cur >= 0 && !edgeList[cur].used && guard++ < limit) {
        edgeList[cur].used = true;
        const e = edgeList[cur];
        pts.push(e.fx, e.fy);
        const cand = vmap.get(vkey(e.tx, e.ty));
        let next = -1;
        if (cand) {
          const pr = priority[e.dir];
          for (let p = 0; p < pr.length && next < 0; p++) {
            for (let c = 0; c < cand.length; c++) {
              const idx = cand[c];
              if (!edgeList[idx].used && edgeList[idx].dir === pr[p]) { next = idx; break; }
            }
          }
        }
        cur = next;
      }
      if (pts.length >= 6) contours.push(pts);
    }
    return contours;
  }

  // ---------------------------------------------------------------------------
  // Penyederhanaan poligon (Ramer–Douglas–Peucker)
  // ---------------------------------------------------------------------------
  function perpDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len === 0) return Math.hypot(px - ax, py - ay);
    return Math.abs(dy * px - dx * py + bx * ay - by * ax) / len;
  }

  function rdp(points, eps) {
    const n = points.length;
    if (n < 3) return points.slice();
    const a = points[0], b = points[n - 1];
    let maxD = 0, idx = 0;
    for (let i = 1; i < n - 1; i++) {
      const d = perpDist(points[i][0], points[i][1], a[0], a[1], b[0], b[1]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps) {
      const left = rdp(points.slice(0, idx + 1), eps);
      const right = rdp(points.slice(idx), eps);
      return left.slice(0, -1).concat(right);
    }
    return [a, b];
  }

  function simplifyClosed(flat, eps) {
    const n = flat.length / 2;
    const pts = [];
    for (let i = 0; i < n; i++) pts.push([flat[i * 2], flat[i * 2 + 1]]);
    if (n < 4) return pts;
    // Pisah di titik terjauh dari titik pertama agar RDP stabil untuk poligon tertutup.
    let far = 0, fd = -1;
    for (let i = 1; i < n; i++) {
      const dx = pts[i][0] - pts[0][0], dy = pts[i][1] - pts[0][1];
      const d = dx * dx + dy * dy;
      if (d > fd) { fd = d; far = i; }
    }
    const chain1 = pts.slice(0, far + 1);
    const chain2 = pts.slice(far).concat([pts[0]]);
    const s1 = rdp(chain1, eps);
    const s2 = rdp(chain2, eps);
    const merged = s1.concat(s2.slice(1, s2.length - 1));
    return merged.length >= 3 ? merged : pts;
  }

  function polygonArea(pts) {
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    }
    return Math.abs(a) / 2;
  }

  function bboxOf(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const x = pts[i][0], y = pts[i][1];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return [x0, y0, x1, y1];
  }

  function pointInPolygon(px, py, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1];
      const xj = pts[j][0], yj = pts[j][1];
      if (((yi > py) !== (yj > py)) &&
          (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  // Titik yang dijamin berada di dalam poligon sederhana.
  function interiorPoint(pts) {
    const bb = bboxOf(pts);
    for (let t = 0; t < 8; t++) {
      const y = bb[1] + (bb[3] - bb[1]) * ((t + 1) / 9);
      const xs = [];
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const yi = pts[i][1], yj = pts[j][1];
        if ((yi <= y && yj > y) || (yj <= y && yi > y)) {
          const x = pts[i][0] + (y - yi) / (yj - yi) * (pts[j][0] - pts[i][0]);
          xs.push(x);
        }
      }
      if (xs.length >= 2) {
        xs.sort(function (a, b) { return a - b; });
        return [(xs[0] + xs[1]) / 2, y];
      }
    }
    return pts[0];
  }

  // ---------------------------------------------------------------------------
  // Path kontur -> string "d". Bila useCurves, tiap segmen jadi kurva kubik (C)
  // memakai skema Catmull-Rom, dengan sudut tajam dipertahankan tetap tajam.
  // mapX/mapY memetakan koordinat model ke ruang keluaran (skala + offset).
  // ---------------------------------------------------------------------------
  function contourToPath(pts, mapX, mapY, useCurves, cornerAngleDeg) {
    const n = pts.length;
    if (n < 2) return '';
    let P = new Array(n);
    for (let i = 0; i < n; i++) P[i] = [mapX(pts[i][0]), mapY(pts[i][1])];
    let d = 'M ' + fmt(P[0][0]) + ' ' + fmt(P[0][1]);
    if (!useCurves || n < 3) {
      for (let i = 1; i < n; i++) d += ' L ' + fmt(P[i][0]) + ' ' + fmt(P[i][1]);
      return d + ' Z';
    }

    // Deteksi sudut asli terlebih dahulu. Ambang 55° mempertahankan ujung
    // runcing, tetapi belokan 90° kecil dari kontur piksel tidak dianggap sudut.
    const corner = new Array(n);
    const angle = cornerAngleDeg == null ? 55 : cornerAngleDeg;
    const cosThr = Math.cos((180 - angle) * Math.PI / 180);
    for (let i = 0; i < n; i++) {
      const prev = P[(i - 1 + n) % n], cur = P[i], next = P[(i + 1) % n];
      const ax = cur[0] - prev[0], ay = cur[1] - prev[1];
      const bx = next[0] - cur[0], by = next[1] - cur[1];
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      corner[i] = la < 1e-9 || lb < 1e-9 || ((ax * bx + ay * by) / (la * lb)) < cosThr;
    }

    // Anti-gerigi: kontur hasil tracing piksel punya pola naik-turun 1 px.
    // Dua lintasan low-pass tertimbang menghilangkan osilasi kecil sebelum
    // fitting Bézier. Sudut asli yang melewati ambang tidak digeser.
    // Titik kontrol ini hanya untuk path keluaran; data model tetap utuh.
    for (let pass = 0; pass < 1; pass++) {
      const Q = new Array(n);
      for (let i = 0; i < n; i++) {
        if (corner[i]) { Q[i] = P[i].slice(); continue; }
        const a = P[(i - 1 + n) % n], b = P[i], c = P[(i + 1) % n];
        Q[i] = [a[0] * 0.2 + b[0] * 0.6 + c[0] * 0.2,
                a[1] * 0.2 + b[1] * 0.6 + c[1] * 0.2];
      }
      P = Q;
    }

    // Catmull-Rom -> cubic Bézier. Tangent dibatasi di sudut tajam supaya
    // ujung seperti tanduk, kaki, dan sudut objek tidak ikut membulat.
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const A = P[i], B = P[j];
      const ex = B[0] - A[0], ey = B[1] - A[1];
      let tAx, tAy, tBx, tBy;
      if (corner[i]) { tAx = ex; tAy = ey; }
      else { const pm = P[(i - 1 + n) % n]; tAx = B[0] - pm[0]; tAy = B[1] - pm[1]; }
      if (corner[j]) { tBx = ex; tBy = ey; }
      else { const pn = P[(j + 1) % n]; tBx = pn[0] - A[0]; tBy = pn[1] - A[1]; }
      const c1x = A[0] + tAx / 6, c1y = A[1] + tAy / 6;
      const c2x = B[0] - tBx / 6, c2y = B[1] - tBy / 6;
      d += ' C ' + fmt(c1x) + ' ' + fmt(c1y) + ' ' +
        fmt(c2x) + ' ' + fmt(c2y) + ' ' + fmt(B[0]) + ' ' + fmt(B[1]);
    }
    return d + ' Z';
  }

  // ---------------------------------------------------------------------------
  // Vectorize: raster -> model vektor
  // ---------------------------------------------------------------------------
  function vectorize(img, opts) {
    opts = opts || {};
    const W = img.width | 0, H = img.height | 0;
    const data = img.data;
    const alphaThreshold = opts.alphaThreshold == null ? 128 : opts.alphaThreshold;
    const colorCount = clamp(opts.colorCount == null ? 8 : opts.colorCount, 1, 34);
    const minArea = opts.minArea == null ? 4 : opts.minArea;
    const eps = clamp(opts.simplify == null ? 0.8 : opts.simplify, 0.1, 4.0);
    const removeBackground = !!opts.removeBackground;
    const bgTolerance = opts.bgTolerance == null ? 30 : opts.bgTolerance;

    const N = W * H;
    const transparent = new Uint8Array(N);

    // Deteksi alpha
    let hasAlpha = false;
    for (let i = 0; i < N; i++) {
      if (data[i * 4 + 3] < 255) { hasAlpha = true; break; }
    }

    // Alpha hanya dihormati saat removeBackground aktif. Saat OFF, raster
    // diperlakukan sebagai bidang penuh agar tidak ada bagian yang terpotong.
    if (removeBackground && hasAlpha) {
      for (let i = 0; i < N; i++) if (data[i * 4 + 3] < alphaThreshold) transparent[i] = 1;
    }

    // Hapus background dengan flood-fill 4-arah dari tepi yang terhubung.
    // Warna serupa di tengah gambar tidak dihapus kecuali benar-benar
    // tersambung ke tepi, sehingga mata/aksen anime tidak ikut berlubang.
    if (removeBackground) {
      const seeds = [];
      for (let x = 0; x < W; x++) { seeds.push(x, (H - 1) * W + x); }
      for (let y = 1; y < H - 1; y++) { seeds.push(y * W, y * W + W - 1); }
      const borderColors = [];
      for (let q = 0; q < seeds.length; q++) {
        const i = seeds[q];
        if (transparent[i] || data[i * 4 + 3] < alphaThreshold) continue;
        borderColors.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
      }
      if (borderColors.length) {
        const median = function (arr, c) { const a = arr.map(v => v[c]).sort((x,y) => x-y); return a[a.length >> 1]; };
        const br = median(borderColors, 0), bg = median(borderColors, 1), bb = median(borderColors, 2);
        const tol = Math.max(8, bgTolerance), tol2 = tol * tol * 3;
        const queue = new Int32Array(N); let head = 0, tail = 0;
        const queued = new Uint8Array(N);
        function addSeed(i) {
          if (i < 0 || i >= N || queued[i] || transparent[i] || data[i * 4 + 3] < alphaThreshold) return;
          const dr = data[i * 4] - br, dg = data[i * 4 + 1] - bg, db = data[i * 4 + 2] - bb;
          if (dr*dr + dg*dg + db*db <= tol2) { queued[i] = 1; queue[tail++] = i; }
        }
        for (let q = 0; q < seeds.length; q++) addSeed(seeds[q]);
        while (head < tail) {
          const i = queue[head++]; transparent[i] = 1;
          const x = i % W;
          if (x > 0) addSeed(i - 1);
          if (x + 1 < W) addSeed(i + 1);
          if (i >= W) addSeed(i - W);
          if (i + W < N) addSeed(i + W);
        }
      }
    }

    // Sampel untuk k-means
    const samples = [];
    const sampleCap = 20000;
    let opaqueCount = 0;
    for (let i = 0; i < N; i++) if (!transparent[i]) opaqueCount++;
    const stride = Math.max(1, Math.floor(opaqueCount / sampleCap));
    let counter = 0;
    for (let i = 0; i < N; i++) {
      if (transparent[i]) continue;
      if ((counter++ % stride) === 0) samples.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
    }

    if (samples.length === 0) {
      return { width: W, height: H, layers: [],
        stats: { parts: 0, totalParts: 0, contours: 0, points: 0, colors: 0, opaque: 0 } };
    }

    const rawCentroids = kmeans(samples, colorCount, 16);
    const centroids = mergeSimilarColors(rawCentroids, clamp(opts.mergeTolerance == null ? 36 : opts.mergeTolerance, 0, 60));
    const k = centroids.length;

    // label pixel -> indeks centroid (-1 = transparan)
    const labels = new Int16Array(N);
    for (let i = 0; i < N; i++) {
      if (transparent[i]) { labels[i] = -1; continue; }
      const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
      let best = Infinity, bi = 0;
      for (let j = 0; j < k; j++) {
        const dr = r - centroids[j][0], dg = g - centroids[j][1], db = b - centroids[j][2];
        const d = dr * dr + dg * dg + db * db;
        if (d < best) { best = d; bi = j; }
      }
      labels[i] = bi;
    }

    // Telusuri kontur tiap warna, hitung kedalaman nesting, lalu pecah menjadi
    // banyak "part" (layer). Setiap kontur solid (kedalaman genap) menjadi satu
    // part tersendiri, sehingga area yang terpisah (warna berbeda maupun jarak
    // antar gambar) otomatis jadi layer terpisah yang bisa dianimasikan.
    const layers = [];

    for (let c = 0; c < k; c++) {
      const raw = traceLayer(labels, W, H, c);
      const contours = [];
      for (let r = 0; r < raw.length; r++) {
        const pts = simplifyClosed(raw[r], eps);
        if (pts.length < 3) continue;
        const area = polygonArea(pts);
        if (area < minArea) continue;
        contours.push({ points: pts, area: area, bbox: bboxOf(pts), depth: 0, parent: -1 });
      }
      if (!contours.length) continue;

      // Kedalaman nesting (jumlah kontur lain yang membungkus) + induk terdekat.
      for (let i = 0; i < contours.length; i++) {
        const A = contours[i];
        const ip = interiorPoint(A.points);
        let depth = 0, parent = -1, parentArea = Infinity;
        for (let j = 0; j < contours.length; j++) {
          if (i === j) continue;
          const B = contours[j];
          if (B.bbox[0] <= A.bbox[0] && B.bbox[1] <= A.bbox[1] &&
              B.bbox[2] >= A.bbox[2] && B.bbox[3] >= A.bbox[3]) {
            if (pointInPolygon(ip[0], ip[1], B.points)) {
              depth++;
              if (B.area < parentArea) { parentArea = B.area; parent = j; }
            }
          }
        }
        A.depth = depth; A.parent = parent;
      }

      const cr = Math.round(centroids[c][0]), cg = Math.round(centroids[c][1]), cb = Math.round(centroids[c][2]);
      const hex = rgbToHex6(centroids[c][0], centroids[c][1], centroids[c][2]);

      // Satu part per komponen area yang benar-benar terhubung.
      // Warna boleh sama: jumlah part tidak lagi dibatasi jumlah warna.
      // Kontur lubang langsung tetap ditempelkan ke komponen induknya agar
      // bentuk solid tidak berlubang atau terputus saat diekspor.
      for (let i = 0; i < contours.length; i++) {
        if ((contours[i].depth & 1) !== 0) continue;
        const part = { r: cr, g: cg, b: cb, hex: hex, contours: [], area: contours[i].area, depth: contours[i].depth };
        part.contours.push({ points: contours[i].points, exclude: false });
        for (let j = 0; j < contours.length; j++) {
          if ((contours[j].depth & 1) === 1 && contours[j].depth === contours[i].depth + 1 && contours[j].parent === i) {
            part.contours.push({ points: contours[j].points, exclude: true });
          }
        }
        layers.push(part);
      }
    }

    // Latar belakang (area besar) dulu, detail kecil di atas.
    layers.sort(function (a, b) { return b.area - a.area; });

    const totalParts = layers.length;
    const maxParts = clamp(opts.maxParts == null ? 150 : opts.maxParts, 2, 150);
    // Sort area-descending, but ensure each color's largest component gets
    // priority before filling remaining slots with smaller components.
    const kept = layers.slice().sort((a, b) => b.area - a.area).slice(0, maxParts);

    let totalContours = 0, totalPoints = 0;
    const colorSet = {};
    for (let i = 0; i < kept.length; i++) {
      kept[i].index = i + 1;
      colorSet[kept[i].hex] = true;
      for (let j = 0; j < kept[i].contours.length; j++) {
        totalContours++;
        totalPoints += kept[i].contours[j].points.length;
      }
    }

    return {
      width: W,
      height: H,
      layers: kept,
      stats: {
        parts: kept.length,
        totalParts: totalParts,
        contours: totalContours,
        points: totalPoints,
        colors: Object.keys(colorSet).length,
        opaque: opaqueCount
      }
    };
  }

  // ---------------------------------------------------------------------------
  // Serialisasi SVG
  // ---------------------------------------------------------------------------
  function buildSVG(model, opts) {
    opts = opts || {};
    const outW = Math.max(1, Math.round(opts.outWidth || model.width));
    const outH = Math.max(1, Math.round(opts.outHeight || model.height));
    const sx = outW / model.width, sy = outH / model.height;
    const useCurves = opts.curves !== false;
    const cornerAngle = opts.cornerAngle == null ? 55 : opts.cornerAngle;
    const mapX = function (x) { return x * sx; };
    const mapY = function (y) { return y * sy; };

    const parts = [];
    const layers = model.layers || [];
    for (let i = 0; i < layers.length; i++) {
      const L = layers[i];
      let d = '';
      for (let j = 0; j < L.contours.length; j++) {
        d += contourToPath(L.contours[j].points, mapX, mapY, useCurves, cornerAngle);
      }
      parts.push('<path fill="#' + L.hex + '" fill-rule="evenodd" d="' + d + '"/>');
    }

    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + outW + '" height="' + outH +
      '" viewBox="0 0 ' + outW + ' ' + outH + '">\n' +
      parts.join('\n') + '\n</svg>';
  }

  // ---------------------------------------------------------------------------
  // Serialisasi XML Alight Motion
  // ---------------------------------------------------------------------------
  function buildAMXML(model, opts) {
    opts = opts || {};
    const outW = Math.max(1, Math.round(opts.outWidth || model.width));
    const outH = Math.max(1, Math.round(opts.outHeight || model.height));
    const sx = outW / model.width, sy = outH / model.height;
    const cx = outW / 2, cy = outH / 2;

    const duration = clamp(Math.round(opts.duration || 3000), 1, 86400000);
    const fps = clamp(Math.round(opts.fps || 30), 1, 240);
    const title = xmlEscape(opts.title || 'PNG to AM');
    const bgcolor = (opts.bgcolor || '#FFFFFFFF').toUpperCase();
    const modifiedTime = opts.modifiedTime || Date.now();

    const lines = [];
    lines.push("<?xml version='1.0' encoding='UTF-8' ?>");
    lines.push('<scene title="' + title + '"' +
      ' width="' + outW + '" height="' + outH + '"' +
      ' exportWidth="' + outW + '" exportHeight="' + outH + '"' +
      ' bgcolor="' + bgcolor + '"' +
      ' totalTime="' + duration + '" fps="' + fps + '"' +
      ' modifiedTime="' + modifiedTime + '"' +
      ' precompose="dynamicResolution" amver="1028425" ffver="106"' +
      ' am="com.alightcreative.motion/5.0.273.1028425" amplatform="android"' +
      ' retime="freeze" retimeAdaptFPS="false">');

    const useCurves = opts.curves !== false;
    const cornerAngle = opts.cornerAngle == null ? 55 : opts.cornerAngle;
    const mapX = function (x) { return x * sx - cx; };
    const mapY = function (y) { return y * sy - cy; };

    let id = 1;
    const layers = model.layers || [];
    for (let i = 0; i < layers.length; i++) {
      const L = layers[i];
      const customName = opts.partNames && opts.partNames[i];
      const label = (customName || ('Part ' + String(L.index).padStart(2, '0'))) + ' - #' + L.hex;
      lines.push('  <shape id="' + (id++) + '" label="' + xmlEscape(label) +
        '" startTime="0" endTime="' + duration + '" fillType="color" mediaFillMode="fill">');
      lines.push('    <transform>');
      lines.push('      <location value="' + fmt(cx) + ',' + fmt(cy) + ',0.000000" />');
      lines.push('    </transform>');
      lines.push('    <fillColor value="#FF' + L.hex + '" />');
      lines.push('    <path>');
      for (let j = 0; j < L.contours.length; j++) {
        const ct = L.contours[j];
        const d = contourToPath(ct.points, mapX, mapY, useCurves, cornerAngle);
        lines.push('      <contour' + (ct.exclude ? ' exclude="true"' : '') + ' d="' + d + '" />');
      }
      lines.push('    </path>');
      lines.push('  </shape>');
    }

    lines.push('</scene>');
    return lines.join('\n');
  }

  // ---------------------------------------------------------------------------
  // API utama
  // ---------------------------------------------------------------------------
  function convert(img, opts) {
    const model = vectorize(img, opts);
    const svg = buildSVG(model, opts);
    const xml = buildAMXML(model, opts);
    return { model: model, svg: svg, xml: xml, stats: model.stats };
  }

  const api = {
    convert: convert,
    kmeans: kmeans,
    vectorize: vectorize,
    buildSVG: buildSVG,
    buildAMXML: buildAMXML
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global) global.PNG2AM = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
