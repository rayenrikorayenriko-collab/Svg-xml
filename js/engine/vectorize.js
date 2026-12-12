/* ============================================================
   Vectorize pipeline — orchestration of the full engine.
   ============================================================ */
import { fitWithin, denoise, colorAdjust, removeBackground, resize } from './preprocess.js';
import { medianCut, refineKMeans, mergeSimilar } from './quantize.js';
import { buildLabelMap, maskForLabel, shapeMerge, marchingSquares, buildNesting, polyArea } from './segment.js';
import { simplifyClosed, chaikinClosed, detectCorners, applyCornerRounding, dedupe, axisSnap } from './simplify.js';
import { fitCurve, segmentsToPathD } from './bezier.js';
import { rgbToHex } from '../util/color.js';
import { analyzeInk, refineInkLabels } from './ink.js';
import { analyzeText, partInText, textTraceSettings, textTraceStyle } from './text.js';

/*
 * Every template is a COMPLETE parameter set, not just a colour count.
 * `pre` holds the engine-side stylisation knobs (colour grading, corner
 * threshold, presmoothing); `settings` holds every user-facing control so
 * picking a template genuinely reconfigures the whole pipeline. `colors`
 * is the palette target used when the settings block is absent.
 */
export const STYLE_PRESETS = {
  standard: {
    label: 'Standard Vector',
    colors: 16,
    pre: { saturation: 0.05, contrast: 0, cornerThresh: 62, smooth: 0.15, minAreaFactor: 1.0 },
    settings: {
      quality: 'smooth', partPreset: 'medium', targetParts: 80, maxColors: 16, minColors: 4,
      minPathSize: 16, maxPaths: 2000, detailThreshold: 0.5, colorTolerance: 24,
      layerSeparation: 0.5, edgeSensitivity: 0.5, shapeMerging: 0.35, pathSimplification: 0.45,
      cornerMode: 'balanced', cornerSmoothing: 0.4, curveRoundness: 0.5, bezierPrecision: 0.5,
      outlineSmoothness: 0.5, strokeWidth: 0, outline: false,
      noiseReduction: 0.35, gapClose: 0.3, inkMatch: 0.5,
      textMode: true, textSnap: 0.6,
    },
  },
  anime: {
    label: 'Anime Vector',
    colors: 26,
    portrait: true,
    pre: { saturation: 0.28, contrast: 4, cornerThresh: 70, smooth: 0.34, minAreaFactor: 1.2 },
    settings: {
      quality: 'precision', partPreset: 'high', targetParts: 150, maxColors: 26, minColors: 6,
      minPathSize: 6, maxPaths: 3200, detailThreshold: 0.72, colorTolerance: 16,
      layerSeparation: 0.4, edgeSensitivity: 0.7, shapeMerging: 0.18, pathSimplification: 0.28,
      cornerMode: 'smooth', cornerSmoothing: 0.6, curveRoundness: 0.55, bezierPrecision: 0.62,
      outlineSmoothness: 0.55, strokeWidth: 0, outline: false,
      noiseReduction: 0.2, gapClose: 0.12, inkMatch: 0.9,
      textMode: true, textSnap: 0.7,
    },
  },
  cartoon: {
    label: 'Cartoon Realistic',
    colors: 20,
    pre: { saturation: 0.16, contrast: 6, cornerThresh: 64, smooth: 0.26, minAreaFactor: 1.1 },
    settings: {
      quality: 'smooth', partPreset: 'medium', targetParts: 110, maxColors: 20, minColors: 5,
      minPathSize: 10, maxPaths: 2400, detailThreshold: 0.6, colorTolerance: 20,
      layerSeparation: 0.5, edgeSensitivity: 0.6, shapeMerging: 0.4, pathSimplification: 0.38,
      cornerMode: 'balanced', cornerSmoothing: 0.5, curveRoundness: 0.45, bezierPrecision: 0.5,
      outlineSmoothness: 0.5, strokeWidth: 0, outline: false,
      noiseReduction: 0.3, gapClose: 0.25, inkMatch: 0.6,
      textMode: true, textSnap: 0.6,
    },
  },
  comic: {
    label: 'Comic Vector',
    colors: 12,
    pre: { saturation: 0.2, contrast: 14, cornerThresh: 54, smooth: 0.12, minAreaFactor: 1.0 },
    settings: {
      quality: 'smooth', partPreset: 'low', targetParts: 60, maxColors: 12, minColors: 4,
      minPathSize: 24, maxPaths: 1600, detailThreshold: 0.4, colorTolerance: 34,
      layerSeparation: 0.55, edgeSensitivity: 0.55, shapeMerging: 0.5, pathSimplification: 0.6,
      cornerMode: 'sharp', cornerSmoothing: 0.3, curveRoundness: 0.25, bezierPrecision: 0.35,
      outlineSmoothness: 0.4, strokeWidth: 0, outline: false,
      noiseReduction: 0.45, gapClose: 0.45, inkMatch: 0.75,
      textMode: true, textSnap: 0.75,
    },
  },
  portrait: {
    label: 'Portrait Vector',
    colors: 28,
    portrait: true,
    pre: { saturation: 0.06, contrast: 2, cornerThresh: 72, smooth: 0.36, minAreaFactor: 1.15 },
    settings: {
      quality: 'precision', partPreset: 'high', targetParts: 160, maxColors: 28, minColors: 6,
      minPathSize: 4, maxPaths: 3600, detailThreshold: 0.78, colorTolerance: 14,
      layerSeparation: 0.35, edgeSensitivity: 0.72, shapeMerging: 0.15, pathSimplification: 0.22,
      cornerMode: 'smooth', cornerSmoothing: 0.65, curveRoundness: 0.6, bezierPrecision: 0.68,
      outlineSmoothness: 0.6, strokeWidth: 0, outline: false,
      noiseReduction: 0.16, gapClose: 0.1, inkMatch: 0.55,
      textMode: true, textSnap: 0.7,
    },
  },
  custom: {
    label: 'Custom Style',
    colors: 16,
    pre: { saturation: 0, contrast: 0, cornerThresh: 60, smooth: 0.2, minAreaFactor: 1.0 },
  },
};

/** Engine-side view of a template (colour grading + geometry hints). */
function styleOf(key) {
  return STYLE_PRESETS[key] || STYLE_PRESETS.standard;
}

/**
 * Expand a template into a full settings object. Returns a NEW object so the
 * caller can reassign state without stale references.
 */
export function applyStylePreset(settings, key) {
  const p = STYLE_PRESETS[key];
  if (!p) return { ...settings, style: key };
  const s = { ...settings, style: key };
  if (key !== 'custom' && p.settings) Object.assign(s, p.settings);
  if (p.colors != null) s.maxColors = Math.max(s.minColors ?? DEFAULT_SETTINGS.minColors, p.colors);
  return s;
}

export const PART_PRESETS = {
  lite:   { parts: 12,  colors: 6,  minArea: 90 },
  low:    { parts: 30,  colors: 8,  minArea: 45 },
  medium: { parts: 80,  colors: 16, minArea: 18 },
  high:   { parts: 150, colors: 24, minArea: 8 },
  ultra:  { parts: 320, colors: 32, minArea: 3 },
};

export const DEFAULT_SETTINGS = {
  style: 'standard',
  quality: 'smooth',            // 'smooth' | 'precision'
  // part & color
  partPreset: 'medium',
  targetParts: 80,
  maxColors: 16,
  minColors: 4,
  minPathSize: 18,
  maxPaths: 2000,
  detailThreshold: 0.5,
  colorTolerance: 26,
  layerSeparation: 0.5,
  edgeSensitivity: 0.5,
  shapeMerging: 0.35,
  pathSimplification: 0.45,
  // curve
  cornerMode: 'balanced',       // sharp | balanced | smooth | extra | custom
  cornerSmoothing: 0.4,
  curveRoundness: 0.5,
  bezierPrecision: 0.5,
  outlineSmoothness: 0.5,
  strokeWidth: 0,
  joinStyle: 'round',
  capStyle: 'round',
  // color
  autoDetectColors: true,
  backgroundRemoval: false,
  bgTolerance: 32,
  transparentBg: true,
  flattenAlpha: false,
  preserveGradients: false,
  colorFormat: 'HEX',
  // processing
  maxSide: 1100,
  noiseReduction: 0.35,
  gapClose: 0.3,
  outline: false,
  outlineColor: '#111111',
  outlineWidth: 2,
  // ink / line-art fidelity: 0 = ignore, 1 = match source stroke weight hard
  inkMatch: 0.6,
  // text / font precision: detect text lines and trace letterforms crisply
  textMode: true,
  textSnap: 0.6,
};

const CORNER_PRESETS = { sharp: 0.05, balanced: 0.4, smooth: 0.68, extra: 0.85 };

/**
 * Run the full pipeline.
 * @param {{data:Uint8ClampedArray,width:number,height:number}} srcImage
 * @param {object} settings
 * @param {(p:number,label:string)=>void} onProgress
 * @param {object} portraitRegions optional portrait segmentation hint
 */
export function vectorize(srcImage, settings, onProgress = () => {}, portraitRegions = null) {
  const S = { ...DEFAULT_SETTINGS, ...settings };
  const preset = styleOf(S.style);
  const style = { ...(preset.pre || {}), label: preset.label };

  onProgress(0.03, 'Preparing image');
  const source = fitWithin(srcImage, S.maxSide);

  // Ink analysis runs on the untouched (only rescaled) source so the traced
  // stroke weight reflects the PNG, not the stylised / contrast-boosted copy.
  const ink = analyzeInk(source);
  // Text / font line detection, same untouched source.
  const textReport = S.textMode ? analyzeText(source) : { hasText: false, regions: [] };

  onProgress(0.08, 'Noise reduction');
  let img = denoise(source, S.noiseReduction);

  if (S.backgroundRemoval) {
    onProgress(0.12, 'Removing background');
    img = removeBackground(img, { tolerance: S.bgTolerance, color: [255, 255, 255] });
  }

  onProgress(0.16, 'Color adjustment');
  img = colorAdjust(img, { saturation: style.saturation, contrast: style.contrast });

  // ---- color quantization ----
  onProgress(0.24, 'Color detection');
  let palette = medianCut(img.data, Math.max(2, S.maxColors));
  palette = refineKMeans(img.data, palette, 4);
  palette = mergeSimilar(palette, S.colorTolerance * S.colorTolerance * 0.25);
  if (palette.length > S.maxColors) palette = palette.slice(0, S.maxColors);
  if (palette.length < S.minColors) {
    // keep as-is; minColors is a soft floor that palette extraction usually satisfies
  }

  onProgress(0.32, 'Segmentation');
  const labels = buildLabelMap(img, palette);
  const w = img.width, h = img.height;

  // ---- ink thickness matching (keeps traced line work as thin as the PNG) ----
  let inkReport = null;
  if (ink.hasInk && S.inkMatch > 0) {
    onProgress(0.35, 'Matching line weight');
    inkReport = refineInkLabels(labels, palette, source, ink, S.inkMatch);
  }

  // ---- per-color contour extraction ----
  const layers = [];
  const minAreaPx = S.minPathSize;
  const closeOps = S.gapClose > 0.6 ? 2 : (S.gapClose > 0.15 ? 1 : 0);
  const openOps = S.shapeMerging > 0.55 ? 1 : 0;
  const inkSet = inkReport && inkReport.inkSet ? inkReport.inkSet : null;

  for (let ci = 0; ci < palette.length; ci++) {
    onProgress(0.32 + 0.5 * (ci / palette.length), `Tracing color ${ci + 1}/${palette.length}`);
    // Line work gets traced in a fidelity mode so thin strokes keep the exact
    // weight measured from the PNG instead of being smoothed into fat blobs.
    const isInkLayer = !!(inkSet && inkSet[ci]);
    const layerS = isInkLayer ? inkTraceSettings(S, ink) : S;
    const layerStyle = isInkLayer ? inkTraceStyle(style) : style;

    let mask = maskForLabel(labels, ci, w, h);
    if (closeOps || openOps) mask = shapeMerge(mask, w, h, { close: closeOps, open: openOps });
    const loops = marchingSquares(mask, w, h);
    if (!loops.length) continue;
    const nodes = buildNesting(loops);

    const parts = [];
    for (const node of nodes) {
      if (node.depth % 2 !== 0) continue; // odd depth = hole
      const area = node.area;
      if (area < minAreaPx) continue;
      // Text / font shapes get the precision profile: traced polygon (no
      // fattening), sharp corners and axis snapping that tidies the letterform.
      const useText = textReport.hasText && S.textMode && partInText(node.bbox, textReport.regions);
      const nS = useText ? textTraceSettings(layerS) : layerS;
      const nStyle = useText ? textTraceStyle(layerStyle, S.textSnap) : layerStyle;
      const outerPts = node.loop.points;
      const holesPts = node.holes.map(hh => hh.loop.points);
      const part = buildPart(outerPts, holesPts, nS, nStyle, img.width, img.height);
      if (part) parts.push(part);
    }
    if (parts.length) {
      parts.sort((a, b) => b.area - a.area);
      layers.push({
        id: `L${ci}`,
        colorIndex: ci,
        color: palette[ci].map(v => Math.round(v)),
        hex: rgbToHex(...palette[ci]),
        parts,
      });
    }
  }

  // ---- global part budget ----
  onProgress(0.86, 'Optimizing paths');
  let totalParts = layers.reduce((s, l) => s + l.parts.length, 0);
  const maxPaths = Math.max(4, S.maxPaths);
  if (totalParts > maxPaths) {
    // gather all parts, rank by area, cut the smallest
    const all = [];
    layers.forEach(l => l.parts.forEach(p => all.push({ l, p })));
    all.sort((a, b) => b.p.area - a.p.area);
    const keep = new Set(all.slice(0, maxPaths).map(o => o.p));
    layers.forEach(l => { l.parts = l.parts.filter(p => keep.has(p)); });
  }

  // ---- color merging if asked for fewer parts than colors (soft) ----
  layers.sort((a, b) => {
    const aa = a.parts.reduce((s, p) => s + p.area, 0);
    const bb = b.parts.reduce((s, p) => s + p.area, 0);
    return bb - aa;
  });
  layers.forEach(l => {
    l.parts.sort((a, b) => b.area - a.area);
    l.parts.forEach((p, i) => { p.id = `${l.id}-P${i}`; p.layerId = l.id; p.visible = true; p.opacity = 1; p.name = `${l.hex} #${i + 1}`; });
  });

  totalParts = layers.reduce((s, l) => s + l.parts.length, 0);
  const totalPaths = totalParts; // one compound path per part

  onProgress(0.94, 'Assembling layers');
  const doc = {
    width: img.width,
    height: img.height,
    sourceWidth: srcImage.width,
    sourceHeight: srcImage.height,
    palette,
    layers,
    stats: {
      colors: layers.length,
      parts: totalParts,
      paths: totalPaths,
      nodes: layers.reduce((s, l) => s + l.parts.reduce((a, p) => a + (p.nodeCount || 0), 0), 0),
    },
    settings: S,
    styleLabel: style.label,
    portraitHint: portraitRegions || null,
    ink: ink.hasInk
      ? {
          detected: true,
          isBlack: ink.isBlack,
          thicknessPx: Math.round(ink.thicknessPx * 100) / 100,
          color: rgbToHex(ink.color[0], ink.color[1], ink.color[2]),
          coverage: Math.round(ink.coverage * 10000) / 100,
          matched: !!(inkReport && inkReport.applied),
          thinned: inkReport ? inkReport.thinned : 0,
          grown: inkReport ? inkReport.grown : 0,
        }
      : { detected: false },
    text: textReport.hasText
      ? {
          detected: true,
          lines: textReport.lines,
          glyphs: textReport.glyphs,
          coverage: Math.round(textReport.coverage * 10000) / 100,
          enabled: !!S.textMode,
        }
      : { detected: false },
  };
  onProgress(1, 'Done');
  return doc;
}

/**
 * Tracing settings for a detected line-art (ink) layer. Line work must stay as
 * thin as the source, so we disable the smoothing that fattens thin strokes and
 * tighten the simplification / Bézier tolerances in proportion to the measured
 * stroke weight: a 1–2 px line needs a sub-pixel tolerance, a 6 px line more
 * slack. Geometry-only; colours are untouched.
 */
function inkTraceSettings(S, ink) {
  const t = Math.max(1, ink && ink.thicknessPx ? ink.thicknessPx : 1.5);
  // tolerance budget ~ 0.4 * stroke width, clamped to a sane range
  const budget = Math.max(0.28, Math.min(1.1, t * 0.4));
  return {
    ...S,
    quality: 'precision',
    curveRoundness: 0,               // no Chaikin presmoothing (it bloats slivers)
    cornerMode: 'sharp',             // no corner cutting on thin geometry
    pathSimplification: 1 - (budget - 0.4) / 3.2,
    bezierPrecision: 1 - Math.max(0, budget - 0.4) / 1.4,
  };
}

/** Style hints for ink tracing: no smoothing, no corner rounding, crisp polygon. */
function inkTraceStyle(style) {
  return { ...style, smooth: 0, cornerThresh: 179, raw: true };
}

function buildPart(outerPts, holesPts, S, style, W, H) {
  let outer = dedupe(outerPts, 0.3);
  const { area } = polyArea(outer);
  if (Math.abs(area) < 1) return null;

  const cornerAmount = S.cornerMode === 'custom'
    ? S.cornerSmoothing
    : (CORNER_PRESETS[S.cornerMode] ?? 0.4);

  const pathD = processLoop(outer, S, style, cornerAmount, true, { W, H });
  let holeD = '';
  for (const hp of holesPts) {
    let hpts = dedupe(hp, 0.3);
    if (hpts.length < 3) continue;
    const d = processLoop(hpts, S, style, cornerAmount, true, { W, H });
    if (d) holeD += ' ' + d;
  }
  const fullD = pathD + (holeD ? ' ' + holeD : '');

  const dAll = fullD.trim();
  if (!dAll) return null;
  return {
    d: dAll,
    hasHoles: holesPts.length > 0,
    area: Math.abs(area),
    bbox: computeBBox(outerPts),
    nodeCount: (outerPts.length + holesPts.reduce((s, h) => s + h.length, 0)),
  };
}

function processLoop(points, S, style, cornerAmount, closed, dims) {
  const W = dims ? dims.W : 0, H = dims ? dims.H : 0;

  // Line-art / text fidelity: emit the traced polygon (lightly rounded to kill
  // the marching-squares staircase). Adaptive Bézier fitting bulges a 1–3 px
  // stroke into a fat blob, so this keeps its exact traced width instead.
  if (style.raw) {
    let pts = dedupe(points, 0.01);
    if (pts.length < 3) return '';
    if (style.textPass) { pts = simplifyClosed(pts, 0.75); if (pts.length < 3) return ''; }
    if (style.snap > 0) pts = axisSnap(pts, style.snap); // tidy stems / bars
    pts = chaikinClosed(pts, 1, 0.2);
    return polylineToPathD(dedupe(pts, 0.01), closed);
  }

  // A vertex sitting on the image frame must never be rounded or cut away,
  // otherwise the silhouette loses coverage at the border and a transparent
  // gap appears where the source image had colour.
  const onBorder = (p) => W > 0 && (p[0] <= 1.5 || p[1] <= 1.5 || p[0] >= W - 2.5 || p[1] >= H - 2.5);

  // 1. simplification
  const simpTol = 0.4 + (1 - S.pathSimplification) * 3.2;
  let pts = simplifyClosed(points, simpTol);

  const touchesBorder = pts.some(onBorder);

  // 2. corner handling — only round corners that are safely inside the frame
  const corners = detectCorners(pts, style.cornerThresh);
  const strengths = corners.map((c, i) => (c && !onBorder(pts[i])) ? cornerAmount : 0);
  if (cornerAmount > 0 && strengths.some(s => s > 0)) pts = applyCornerRounding(pts, strengths);

  // 3. presmoothing (Chaikin). Skipped for contours that touch the frame so the
  //    border vertices keep their exact positions and the silhouette stays closed.
  const prePasses = Math.round(style.smooth * 3 + S.curveRoundness * 2);
  if (prePasses > 0 && S.quality === 'smooth' && !touchesBorder) pts = chaikinClosed(pts, prePasses, 0.25);

  // 4. dedupe
  pts = dedupe(pts, 0.3);
  if (pts.length < 2) return '';

  // 5. adaptive Bézier fit
  const baseError = S.quality === 'precision'
    ? 1.0 + (1 - S.bezierPrecision) * 1.4
    : 2.4 + (1 - S.bezierPrecision) * 3.4;
  const err = baseError;

  // closed loop: append first point to close for fitting
  const fitPts = closed && (pts[0][0] !== pts[pts.length - 1][0] || pts[0][1] !== pts[pts.length - 1][1])
    ? pts.concat([pts[0]]) : pts;

  const segs = fitCurve(fitPts, err);
  if (!segs.length) return '';
  const precision = S.quality === 'precision' ? 2 : 1;
  return segmentsToPathD(segs, { close: closed, precision });
}

/** Straight-line path from traced contour points (used for ink line work). */
function polylineToPathD(pts, closed) {
  const f = (v) => Number(v.toFixed(2));
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) d += ` L${f(pts[i][0])} ${f(pts[i][1])}`;
  if (closed) d += ' Z';
  return d;
}

function computeBBox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}
