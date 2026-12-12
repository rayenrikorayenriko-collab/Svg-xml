/* ============================================================
   Preprocessing — resize, denoise, edge-preserving smoothing.
   All functions operate on {data, width, height} (ImageData-like).
   ============================================================ */

export function cloneImage(img) {
  return {
    width: img.width,
    height: img.height,
    data: new Uint8ClampedArray(img.data),
  };
}

/** Box-downsample so the longest side is <= maxSide. */
export function fitWithin(img, maxSide) {
  const { width, height } = img;
  const longest = Math.max(width, height);
  if (longest <= maxSide) return cloneImage(img);
  const scale = maxSide / longest;
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  return resize(img, w, h);
}

/** Bilinear resize. */
export function resize(img, w, h) {
  const { width: sw, height: sh, data } = img;
  const out = new Uint8ClampedArray(w * h * 4);
  const xr = sw / w, yr = sh / h;
  for (let y = 0; y < h; y++) {
    const sy = y * yr;
    const y0 = Math.floor(sy), y1 = Math.min(sh - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = x * xr;
      const x0 = Math.floor(sx), x1 = Math.min(sw - 1, x0 + 1);
      const fx = sx - x0;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        const p00 = data[(y0 * sw + x0) * 4 + c];
        const p10 = data[(y0 * sw + x1) * 4 + c];
        const p01 = data[(y1 * sw + x0) * 4 + c];
        const p11 = data[(y1 * sw + x1) * 4 + c];
        const top = p00 + (p10 - p00) * fx;
        const bot = p01 + (p11 - p01) * fx;
        out[o + c] = top + (bot - top) * fy;
      }
    }
  }
  return { width: w, height: h, data: out };
}

/** Fast separable Gaussian blur (approximated with 3 box passes). */
export function gaussianBlur(img, sigma) {
  if (sigma <= 0.15) return cloneImage(img);
  const r = Math.max(1, Math.round(sigma * 1.5));
  let cur = cloneImage(img);
  for (let pass = 0; pass < 3; pass++) {
    cur = boxBlurH(cur, r);
    cur = boxBlurV(cur, r);
  }
  return cur;
}

function boxBlurH(img, r) {
  const { width: w, height: h, data } = img;
  const out = new Uint8ClampedArray(data.length);
  const div = r * 2 + 1;
  for (let y = 0; y < h; y++) {
    let ar = 0, ag = 0, ab = 0, aa = 0;
    for (let x = -r; x <= r; x++) {
      const xx = Math.min(w - 1, Math.max(0, x));
      const o = (y * w + xx) * 4;
      ar += data[o]; ag += data[o + 1]; ab += data[o + 2]; aa += data[o + 3];
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      out[o] = ar / div; out[o + 1] = ag / div; out[o + 2] = ab / div; out[o + 3] = aa / div;
      const addX = Math.min(w - 1, x + r + 1);
      const subX = Math.max(0, x - r);
      const oa = (y * w + addX) * 4, os = (y * w + subX) * 4;
      ar += data[oa] - data[os];
      ag += data[oa + 1] - data[os + 1];
      ab += data[oa + 2] - data[os + 2];
      aa += data[oa + 3] - data[os + 3];
    }
  }
  return { width: w, height: h, data: out };
}

function boxBlurV(img, r) {
  const { width: w, height: h, data } = img;
  const out = new Uint8ClampedArray(data.length);
  const div = r * 2 + 1;
  for (let x = 0; x < w; x++) {
    let ar = 0, ag = 0, ab = 0, aa = 0;
    for (let y = -r; y <= r; y++) {
      const yy = Math.min(h - 1, Math.max(0, y));
      const o = (yy * w + x) * 4;
      ar += data[o]; ag += data[o + 1]; ab += data[o + 2]; aa += data[o + 3];
    }
    for (let y = 0; y < h; y++) {
      const o = (y * w + x) * 4;
      out[o] = ar / div; out[o + 1] = ag / div; out[o + 2] = ab / div; out[o + 3] = aa / div;
      const addY = Math.min(h - 1, y + r + 1);
      const subY = Math.max(0, y - r);
      const oa = (addY * w + x) * 4, os = (subY * w + x) * 4;
      ar += data[oa] - data[os];
      ag += data[oa + 1] - data[os + 1];
      ab += data[oa + 2] - data[os + 2];
      aa += data[oa + 3] - data[os + 3];
    }
  }
  return { width: w, height: h, data: out };
}

/** Bilateral-ish edge-preserving denoise: blur only where local variance is low. */
export function denoise(img, strength) {
  if (strength <= 0) return cloneImage(img);
  const blurred = gaussianBlur(img, 1 + strength * 1.6);
  const { width: w, height: h, data } = img;
  const out = new Uint8ClampedArray(data.length);
  const thr = 12 + strength * 26;
  for (let i = 0; i < data.length; i += 4) {
    const d = Math.abs(data[i] - blurred.data[i]) +
              Math.abs(data[i + 1] - blurred.data[i + 1]) +
              Math.abs(data[i + 2] - blurred.data[i + 2]);
    const t = d > thr ? 0 : 1 - d / thr;
    out[i] = data[i] * (1 - t) + blurred.data[i] * t;
    out[i + 1] = data[i + 1] * (1 - t) + blurred.data[i + 1] * t;
    out[i + 2] = data[i + 2] * (1 - t) + blurred.data[i + 2] * t;
    out[i + 3] = data[i + 3];
  }
  return { width: w, height: h, data: out };
}

/** Boost saturation & contrast for stylised modes. */
export function colorAdjust(img, { saturation = 0, contrast = 0, brightness = 0 }) {
  const out = new Uint8ClampedArray(img.data.length);
  const cf = (259 * (contrast + 255)) / (255 * (259 - contrast));
  for (let i = 0; i < img.data.length; i += 4) {
    let r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    if (saturation) {
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = l + (r - l) * (1 + saturation);
      g = l + (g - l) * (1 + saturation);
      b = l + (b - l) * (1 + saturation);
    }
    if (contrast) {
      r = cf * (r - 128) + 128;
      g = cf * (g - 128) + 128;
      b = cf * (b - 128) + 128;
    }
    if (brightness) { r += brightness; g += brightness; b += brightness; }
    out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = img.data[i + 3];
  }
  return { width: img.width, height: img.height, data: out };
}

/** Make near-white / selectable background transparent. */
export function removeBackground(img, { tolerance = 30, color = [255, 255, 255] } = {}) {
  const out = new Uint8ClampedArray(img.data);
  const tol2 = tolerance * tolerance * 3;
  for (let i = 0; i < out.length; i += 4) {
    const dr = out[i] - color[0], dg = out[i + 1] - color[1], db = out[i + 2] - color[2];
    if (dr * dr + dg * dg + db * db <= tol2) out[i + 3] = 0;
  }
  return { width: img.width, height: img.height, data: out };
}

/** Sobel edge magnitude map (0..255), used for style / outline generation. */
export function edgeMap(img) {
  const { width: w, height: h, data } = img;
  const gray = new Float32Array(w * h);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    gray[p] = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  const out = new Uint8ClampedArray(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const gx =
        -gray[p - w - 1] - 2 * gray[p - 1] - gray[p + w - 1] +
         gray[p - w + 1] + 2 * gray[p + 1] + gray[p + w + 1];
      const gy =
        -gray[p - w - 1] - 2 * gray[p - w] - gray[p - w + 1] +
         gray[p + w - 1] + 2 * gray[p + w] + gray[p + w + 1];
      out[p] = Math.min(255, Math.hypot(gx, gy));
    }
  }
  return { width: w, height: h, data: out };
}
