/* ============================================================
   Vectorize pipeline — orchestration of the full engine.
   ============================================================ */
import { fitWithin, denoise, colorAdjust, removeBackground, resize } from './preprocess.js';
import { medianCut, refineKMeans, mergeSimilar } from './quantize.js';
import { buildLabelMap, maskForLabel, shapeMerge, marchingSquares, buildNesting, polyArea } from './segment.js';
import { simplifyClosed, chaikinClosed, detectCorners, applyCornerRounding, dedupe } from './simplify.js';
import { fitCurve, segmentsToPathD } from './bezier.js';
import { rgbToHex } from '../util/color.js';

export const STYLE_PRESETS = {
  standard: { label: 'Standard Vector', colors: 16, saturation: 0.05, contrast: 0, cornerThresh: 62, smooth: 0.15, minAreaFactor: 1.0 },
  anime:    { label: 'Anime Vector',    colors: 24, saturation: 0.28, contrast: 8, cornerThresh: 70, smooth: 0.34, minAreaFactor: 1.2, portrait: true },
  cartoon:  { label: 'Cartoon Realistic', colors: 20, saturation: 0.16, contrast: 6, cornerThresh: 64, smooth: 0.26, minAreaFactor: 1.1 },
  comic:    { label: 'Comic Vector',    colors: 14, saturation: 0.2, contrast: 14, cornerThresh: 54, smooth: 0.12, minAreaFactor: 1.0 },
  portrait: { label: 'Portrait Vector', colors: 28, saturation: 0.06, contrast: 2, cornerThresh: 72, smooth: 0.36, minAreaFactor: 1.15, portrait: true },
  custom:   { label: 'Custom Style',    colors: 16, saturation: 0, contrast: 0, cornerThresh: 60, smooth: 0.2, minAreaFactor: 1.0 },
};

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
  const style = STYLE_PRESETS[S.style] || STYLE_PRESETS.standard;

  onProgress(0.03, 'Preparing image');
  let img = fitWithin(srcImage, S.maxSide);

  onProgress(0.08, 'Noise reduction');
  img = denoise(img, S.noiseReduction);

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

  // ---- per-color contour extraction ----
  const layers = [];
  const minAreaPx = S.minPathSize;
  const closeOps = S.gapClose > 0.6 ? 2 : (S.gapClose > 0.15 ? 1 : 0);
  const openOps = S.shapeMerging > 0.55 ? 1 : 0;

  for (let ci = 0; ci < palette.length; ci++) {
    onProgress(0.32 + 0.5 * (ci / palette.length), `Tracing color ${ci + 1}/${palette.length}`);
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
      const outerPts = node.loop.points;
      const holesPts = node.holes.map(hh => hh.loop.points);
      const part = buildPart(outerPts, holesPts, S, style, img.width, img.height);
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
  };
  onProgress(1, 'Done');
  return doc;
}

function buildPart(outerPts, holesPts, S, style, W, H) {
  let outer = dedupe(outerPts, 0.3);
  if (outer.length < 3) return null;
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

function computeBBox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}
