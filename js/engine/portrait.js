/* ============================================================
   Portrait / Anime portrait engine (heuristic, no backend AI).
   Detects face region, skin, hair, and builds region hints that
   bias the vectorizer (protected face detail, layered hair, etc.).
   Falls back gracefully and warns on low-quality input.
   ============================================================ */
import { edgeMap } from './preprocess.js';

/** Heuristic skin-tone detector on RGB. */
function isSkin(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max === 0) return false;
  const rr = r / max, gg = g / max;
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  return r > 60 && g > 30 && b > 15 && r > b && (max - min) > 10 &&
    Math.abs(rr - gg) > 0.06 && y > 40;
}

/**
 * Analyze an image for portrait content.
 * Returns { hasFace, faceBox, skinRatio, sharpness, regions, warnings }.
 */
export function analyzePortrait(img) {
  const { width: w, height: h, data } = img;
  const step = 3;
  let skin = 0, total = 0;
  let sx = 0, sy = 0, c = 0;
  let minX = w, minY = h, maxX = 0, maxY = 0;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      total++;
      if (isSkin(data[i], data[i + 1], data[i + 2])) {
        skin++; sx += x; sy += y; c++;
        if (x < minX) minX = x; if (y < minY) minY = y;
        if (x > maxX) maxX = x; if (y > maxY) maxY = y;
      }
    }
  }
  const skinRatio = total ? skin / total : 0;
  const hasFace = skinRatio > 0.03 && c > 40;

  // sharpness via edge density
  const em = edgeMap(img);
  let eSum = 0, eCount = 0;
  for (let i = 0; i < em.data.length; i += 4) { eSum += em.data[i]; eCount++; }
  const sharpness = eCount ? eSum / eCount / 255 : 0;

  const warnings = [];
  if (sharpness < 0.05) warnings.push('Source image looks blurry — detail below the confidence threshold. Vector output will approximate soft edges rather than invent detail.');
  if (skinRatio < 0.02 && skinRatio > 0) warnings.push('Only a small amount of skin tone detected — face similarity confidence is low.');

  const faceBox = hasFace
    ? { x0: minX, y0: minY, x1: maxX, y1: maxY }
    : null;

  const regions = {
    face: faceBox,
    skin: { detected: hasFace, ratio: skinRatio, centroid: c ? [sx / c, sy / c] : null },
    // hair / eyes / clothes are estimated bands relative to the face box
    hair: faceBox ? { y0: 0, y1: Math.min(h, faceBox.y0 + (faceBox.y1 - faceBox.y0) * 0.55) } : null,
    eyes: faceBox ? { y0: faceBox.y0 + (faceBox.y1 - faceBox.y0) * 0.35, y1: faceBox.y0 + (faceBox.y1 - faceBox.y0) * 0.55 } : null,
    clothes: faceBox ? { y0: Math.min(h, faceBox.y1 - (faceBox.y1 - faceBox.y0) * 0.2), y1: h } : null,
  };

  return { hasFace, faceBox, skinRatio, sharpness, regions, warnings };
}

/**
 * Bias settings for portrait modes: protect face detail (finer precision,
 * more colors) while allowing stronger smoothing in background/clothes.
 */
export function portraitTunedSettings(base, analysis) {
  const s = { ...base };
  if (!analysis.hasFace) return s;
  // Protect identity: precision-oriented curves + more colors around contrast
  s.maxColors = Math.min(48, Math.max(s.maxColors, 24));
  s.minPathSize = Math.max(4, Math.round(s.minPathSize * 0.6));
  if (s.quality === 'precision') s.bezierPrecision = Math.max(s.bezierPrecision, 0.6);
  s.cornerMode = s.cornerMode === 'sharp' ? 'balanced' : s.cornerMode;
  s.noiseReduction = Math.min(s.noiseReduction, 0.35);
  return s;
}

export const PORTRAIT_PARTS = [
  'Face', 'Eyes', 'Eyebrows', 'Nose', 'Mouth',
  'Hair', 'Ears', 'Neck', 'Clothes', 'Accessories', 'Background',
];
