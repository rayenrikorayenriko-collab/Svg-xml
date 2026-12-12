/* ============================================================
   VECTORFORGE STUDIO — main controller
   ============================================================ */
import { EngineClient } from './engine/workerClient.js';
import { DEFAULT_SETTINGS, PART_PRESETS, STYLE_PRESETS, applyStylePreset } from './engine/vectorize.js';
import { validateDocument, parsePathD, closeAllPaths } from './engine/quality.js';
import { CanvasEditor } from './ui/canvas.js';
import { LayersPanel, PalettePanel } from './ui/layers.js';
import { buildRightPanel, syncRightPanel, setPortraitNote, setTextNote } from './ui/rightpanel.js';
import { openExportStudio } from './ui/exportStudio.js';
import { toast } from './ui/toast.js';
import { openModal } from './ui/modal.js';
import { icon } from './ui/icons.js';
import { hexToRgb } from './util/color.js';

const MAX_SIDE = 8192;
const MAX_BYTES = 24 * 1024 * 1024;
const ACCEPTED = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];

/* ---------------- state ---------------- */
const state = {
  settings: { ...DEFAULT_SETTINGS },
  imageData: null,          // working source ImageData
  dataURL: null,
  fileName: '',
  doc: null,
  analysis: null,
  selection: new Set(),
  history: [],
  future: [],
};

const engine = new EngineClient();

/* ---------------- dom ---------------- */
const $ = (id) => document.getElementById(id);
const els = {
  fileInput: $('file-input'),
  dropzone: $('dropzone'),
  srcThumb: $('src-thumb'),
  srcName: $('src-name'),
  srcDims: $('src-dims'),
  layerList: $('layer-list'),
  layerFilter: $('layer-filter'),
  paletteGrid: $('palette-grid'),
  paletteEdit: $('palette-edit'),
  paletteHex: $('palette-hex'),
  statusDot: $('status-dot'),
  statusText: $('status-text'),
  progressFill: $('progress-fill'),
  progressLabel: $('progress-label'),
  rightScroll: $('right-scroll'),
  zoomReadout: $('zoom-readout'),
  btnUndo: $('btn-undo'),
  btnRedo: $('btn-redo'),
  st: {
    parts: $('st-parts'), paths: $('st-paths'), nodes: $('st-nodes'), colors: $('st-colors'),
    dims: $('st-dims'), size: $('st-size'), valid: $('st-valid'), engine: $('st-engine'),
  },
};

const canvas = new CanvasEditor({
  stage: $('canvas-stage'), svg: $('vf-svg'), srcImg: $('vf-src-img'),
  wrap: $('canvas-wrap'), zoomReadout: els.zoomReadout,
  onChange: (ev) => handleCanvasEvent(ev),
});

const layersPanel = new LayersPanel({
  listEl: els.layerList, filterEl: els.layerFilter, doc: null,
  onChange: (ev) => handleLayerEvent(ev),
});

const palettePanel = new PalettePanel({
  gridEl: els.paletteGrid, editColor: els.paletteEdit, editHex: els.paletteHex,
  applyBtn: $('btn-apply-color'),
  onChange: (ev) => handlePaletteEvent(ev),
});

/* ---------------- boot ---------------- */
function boot() {
  // Explicit button types prevent accidental form submissions on mobile browsers.
  document.querySelectorAll('button').forEach((button) => { button.type = 'button'; });
  const buttonTypeObserver = new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType !== 1) continue;
      if (node.matches?.('button')) node.type = 'button';
      node.querySelectorAll?.('button').forEach((button) => { button.type = 'button'; });
    }
  });
  buttonTypeObserver.observe(document.body, { childList: true, subtree: true });

  buildRightPanel(els.rightScroll, state.settings, onSettingChange);
  // On phones the left rail is hidden; append its sections to the settings
  // scroller so Layers, Palette and Source remain accessible.
  const leftPanelScroll = document.querySelector('.panel-left .panel-scroll');
  const mobilePanelQuery = window.matchMedia('(max-width: 900px)');
  const syncMobilePanels = () => {
    if (!leftPanelScroll) return;
    if (mobilePanelQuery.matches) {
      [...leftPanelScroll.querySelectorAll(':scope > .sec')].forEach((section) => {
        section.dataset.mobileLeft = 'true'; els.rightScroll.appendChild(section);
      });
    } else {
      [...els.rightScroll.querySelectorAll(':scope > .sec[data-mobile-left]')].forEach((section) => leftPanelScroll.appendChild(section));
    }
  };
  syncMobilePanels();
  mobilePanelQuery.addEventListener?.('change', syncMobilePanels);
  els.st.engine.textContent = engine.usingWorker ? 'Web Worker' : 'Main thread';
  els.st.engine.style.color = engine.usingWorker ? 'var(--ok)' : 'var(--warn)';
  wireTopbar();
  syncTopbarControls();
  wireCanvasToolbar();
  wireLayerButtons();
  wireDropzone();
  wireKeyboard();
  wireDragDrop();
  document.addEventListener('vf-toast', (e) => toast(e.detail.message, e.detail));
  updateStatusBar();
}

/* ---------------- image loading ---------------- */
function wireDropzone() {
  els.dropzone.addEventListener('click', () => els.fileInput.click());
  $('btn-upload').addEventListener('click', () => els.fileInput.click());
  $('dz-btn').addEventListener('click', (e) => { e.stopPropagation(); els.fileInput.click(); });
  els.fileInput.addEventListener('change', () => {
    const f = els.fileInput.files[0];
    if (f) loadFile(f);
    els.fileInput.value = '';
  });
}

function wireDragDrop() {
  const wrap = $('canvas-wrap');
  ['dragover', 'dragenter'].forEach(evt => wrap.addEventListener(evt, (e) => {
    e.preventDefault(); els.dropzone.classList.add('drag');
  }));
  ['dragleave', 'drop'].forEach(evt => wrap.addEventListener(evt, (e) => {
    e.preventDefault(); els.dropzone.classList.remove('drag');
  }));
  wrap.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (f) loadFile(f);
  });
}

async function loadFile(file) {
  if (!ACCEPTED.includes(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
    toast('Unsupported file type. Use PNG, JPG, JPEG or WEBP.', { type: 'err', title: 'Cannot open file' });
    return;
  }
  if (file.size > MAX_BYTES) {
    toast(`File is ${(file.size / 1024 / 1024).toFixed(1)} MB — the limit is 24 MB.`, { type: 'err', title: 'File too large' });
    return;
  }
  try {
    setStatus('busy', 'Loading image');
    const bitmap = await loadBitmap(file);
    if (Math.max(bitmap.width, bitmap.height) > MAX_SIDE) {
      toast(`Image is ${bitmap.width}×${bitmap.height} — the ${MAX_SIDE}px limit will be applied on process.`, { type: 'warn', title: 'Large image' });
    }
    const { imageData, dataURL } = rasterize(bitmap);
    state.imageData = imageData;
    state.dataURL = dataURL;
    state.fileName = file.name;

    $('src-thumb').src = dataURL;
    els.srcName.textContent = file.name;
    els.srcDims.textContent = `${imageData.width}×${imageData.height}`;
    canvas.setSourceImage(dataURL);
    canvas.doc = { width: imageData.width, height: imageData.height };
    canvas.fit();

    els.dropzone.classList.add('hidden');
    toast('Image loaded. Vectorizing…', { type: 'ok', title: file.name });
    requestProcess(true);
  } catch (err) {
    setStatus('err', 'Load failed');
    toast(err.message || 'Could not decode image.', { type: 'err', title: 'Load error' });
  }
}

function loadBitmap(file) {
  if (window.createImageBitmap) return createImageBitmap(file);
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Image decode failed'));
    img.src = URL.createObjectURL(file);
  });
}

function rasterize(bitmap) {
  const w = bitmap.width, h = bitmap.height;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  return { imageData: ctx.getImageData(0, 0, w, h), dataURL: c.toDataURL('image/png') };
}

/* ---------------- processing queue ---------------- */
let running = false;
function requestProcess(force = false) {
  if (!state.imageData) return;
  if (running) { pending = true; return; }
  runProcess();
}
let pending = false;

async function runProcess() {
  if (!state.imageData) return;
  running = true; pending = false;
  setStatus('busy', 'Processing');
  els.progressFill.parentElement.classList.add('indet');
  try {
    const { doc, analysis } = await engine.vectorize(
      { width: state.imageData.width, height: state.imageData.height, data: state.imageData.data },
      state.settings,
      (p, label) => setProgress(p, label),
    );
    state.doc = doc;
    state.analysis = analysis;
    state.selection.clear();
    state.history = []; state.future = [];
    canvas.setDoc(doc);
    canvas.setSourceImage(state.dataURL);
    canvas.render();
    layersPanel.setDoc(doc);
    palettePanel.setDoc(doc);
    syncRightPanel(els.rightScroll, state.settings);
    setPortraitNote(els.rightScroll, analysis);
    setTextNote(els.rightScroll, state.doc);
    updateStatusBar();
    runValidation(false);
    if (analysis && analysis.warnings && analysis.warnings.length) {
      analysis.warnings.forEach(w => toast(w, { type: 'warn', title: 'Low-confidence region', timeout: 7000 }));
    }
    setStatus('ok', 'Ready');
    setProgress(1, 'Ready');
  } catch (err) {
    console.error(err);
    setStatus('err', 'Processing failed');
    toast(err.message || 'Vectorization failed.', { type: 'err', title: 'Engine error' });
  } finally {
    running = false;
    els.progressFill.parentElement.classList.remove('indet');
    if (pending) runProcess();
  }
}

/* ---------------- settings ---------------- */
function onSettingChange(key, value, meta = {}) {
  if (key === '__export__') { openExportStudio(state.doc, { toast: (m, t) => toast(m, { type: t }) }); return; }
  if (key === '__validate__') { runValidation(true); return; }

  // A template rewrites the WHOLE settings object (geometry, curve, colour,
  // processing) — not just the colour count — then the panel re-syncs.
  if (key === 'style') {
    state.settings = applyStylePreset(state.settings, value);
    syncRightPanel(els.rightScroll, state.settings);
    syncTopbarControls();
    if (autoProcess()) requestProcess();
    return;
  }

  if (key === 'cornerSmoothing') state.settings.cornerMode = 'custom';
  state.settings[key] = value;
  if (key === 'cornerSmoothing') syncRightPanel(els.rightScroll, state.settings);

  // Part preset expands to concrete numbers
  if (key === 'partPreset' && value !== 'custom' && PART_PRESETS[value]) {
    const pp = PART_PRESETS[value];
    state.settings.targetParts = pp.parts;
    state.settings.maxColors = Math.max(state.settings.minColors, pp.colors);
    state.settings.minPathSize = pp.minArea;
    syncRightPanel(els.rightScroll, state.settings);
  }

  if (meta.silent) syncRightPanel(els.rightScroll, state.settings);

  // Live (non-structural) updates apply instantly to the existing doc
  if (!meta.requiresProcess) {
    if (state.doc) { canvas.render(); }
    return;
  }
  if (autoProcess()) requestProcess();
}

/** Keep the top-bar segmented controls in step with the active settings. */
function syncTopbarControls() {
  document.querySelectorAll('#quality-seg button').forEach(b => {
    b.classList.toggle('active', b.dataset.q === state.settings.quality);
  });
}

function autoProcess() {
  const el = document.getElementById('set-auto');
  return el ? el.checked : true;
}

/* ---------------- undo / redo ---------------- */
function snapshot() {
  if (!state.doc) return;
  state.history.push(cloneLayers(state.doc.layers));
  if (state.history.length > 24) state.history.shift();
  state.future = [];
  updateUndoButtons();
}
function cloneLayers(layers) { return JSON.parse(JSON.stringify(layers)); }

function undo() {
  if (!state.history.length || !state.doc) return;
  state.future.push(cloneLayers(state.doc.layers));
  state.doc.layers = state.history.pop();
  refreshAfterEdit();
  updateUndoButtons();
}
function redo() {
  if (!state.future.length || !state.doc) return;
  state.history.push(cloneLayers(state.doc.layers));
  state.doc.layers = state.future.pop();
  refreshAfterEdit();
  updateUndoButtons();
}
function updateUndoButtons() {
  els.btnUndo.disabled = !state.history.length;
  els.btnRedo.disabled = !state.future.length;
}
function refreshAfterEdit() {
  canvas.render();
  layersPanel.setDoc({ ...state.doc });
  layersPanel.setSelection(state.selection);
  palettePanel.setDoc(state.doc);
  updateStatusBar();
}

/* ---------------- selection ---------------- */
function handleCanvasEvent(ev) {
  if (ev.type === 'select') {
    if (ev.additive) {
      if (state.selection.has(ev.partId)) state.selection.delete(ev.partId); else state.selection.add(ev.partId);
    } else state.selection = new Set([ev.partId]);
    applySelection();
  } else if (ev.type === 'deselect') {
    state.selection.clear(); applySelection();
  }
}
function handleLayerEvent(ev) {
  if (ev.type === 'select') {
    if (ev.additive) {
      if (state.selection.has(ev.partId)) state.selection.delete(ev.partId); else state.selection.add(ev.partId);
    } else state.selection = new Set([ev.partId]);
    applySelection();
  } else if (ev.type === 'select-layer') {
    state.selection = new Set(ev.ids); applySelection();
  } else if (ev.type === 'toggle-visibility') {
    snapshot();
    eachPart(ev.partIds, p => { p.visible = ev.visible; });
    refreshAfterEdit();
  }
}
function applySelection() {
  canvas.setSelection(state.selection);
  layersPanel.setSelection(state.selection);
}

/* ---------------- layer actions ---------------- */
function wireLayerButtons() {
  $('btn-select-all').onclick = () => {
    if (!state.doc) return;
    state.selection = new Set();
    state.doc.layers.forEach(l => l.parts.forEach(p => state.selection.add(p.id)));
    applySelection();
  };
  $('btn-hide-sel').onclick = () => editSelection('hide');
  $('btn-show-sel').onclick = () => editSelection('show');
  $('btn-del-sel').onclick = () => editSelection('delete');
  $('btn-merge-sel').onclick = () => mergeSelection();
  $('btn-split-sel').onclick = () => splitSelection();
  $('btn-dup-sel').onclick = () => duplicateSelection();
}

function selectionParts() {
  if (!state.doc) return [];
  const out = [];
  state.doc.layers.forEach(l => l.parts.forEach(p => { if (state.selection.has(p.id)) out.push({ l, p }); }));
  return out;
}

function editSelection(action) {
  if (!state.selection.size) { toast('Select one or more parts first.', { type: 'warn' }); return; }
  snapshot();
  for (const layer of state.doc.layers) {
    if (action === 'delete') layer.parts = layer.parts.filter(p => !state.selection.has(p.id));
    else for (const p of layer.parts) if (state.selection.has(p.id)) p.visible = action === 'show';
  }
  state.doc.layers = state.doc.layers.filter(l => l.parts.length);
  if (action === 'delete') state.selection.clear();
  recalcStats();
  refreshAfterEdit();
  toast(action === 'delete' ? 'Parts deleted.' : 'Visibility updated.', { type: 'ok' });
}

function mergeSelection() {
  const sel = selectionParts();
  if (sel.length < 2) { toast('Select at least two parts to merge.', { type: 'warn' }); return; }
  snapshot();
  // merge into the first part's layer
  const target = sel[0];
  const targetLayer = target.l;
  let mergedD = target.p.d + ' ';
  const ids = new Set(sel.map(s => s.p.id));
  for (let i = 1; i < sel.length; i++) mergedD += sel[i].p.d + ' ';
  target.p.d = mergedD.trim();
  target.p.hasHoles = true;
  target.p.area = sel.reduce((s, o) => s + o.p.area, 0);
  for (const l of state.doc.layers) l.parts = l.parts.filter(p => p === target.p || !ids.has(p.id));
  state.doc.layers = state.doc.layers.filter(l => l.parts.length);
  state.selection = new Set([target.p.id]);
  recalcStats();
  refreshAfterEdit();
  toast(`Merged ${sel.length} parts.`, { type: 'ok' });
}

function splitSelection() {
  const sel = selectionParts();
  if (!sel.length) { toast('Select a part to split.', { type: 'warn' }); return; }
  snapshot();
  let count = 0;
  for (const { l, p } of sel) {
    const subs = parsePathD(p.d);
    if (subs.length < 2) continue;
    const newParts = subs.map(sub => ({
      ...p,
      id: p.id + '-S' + (count++),
      d: closeAllPaths(sub.map(({ cmd, args }) => cmd + args.join(' ')).join(' ')),
      hasHoles: false,
      area: Math.max(1, p.area / subs.length),
      name: (p.name || p.id) + ' · split',
      visible: true, opacity: p.opacity ?? 1,
    }));
    const idx = l.parts.indexOf(p);
    l.parts.splice(idx, 1, ...newParts);
  }
  recalcStats();
  state.selection.clear();
  refreshAfterEdit();
  toast('Compound part split into subpaths.', { type: 'ok' });
}

function duplicateSelection() {
  const sel = selectionParts();
  if (!sel.length) { toast('Select a layer or part to duplicate.', { type: 'warn' }); return; }
  snapshot();
  const newIds = new Set();
  for (const { l, p } of sel) {
    const copy = JSON.parse(JSON.stringify(p));
    copy.id = p.id + '-D' + Math.random().toString(36).slice(2, 5);
    copy.name = (p.name || p.id) + ' copy';
    newIds.add(copy.id);
    l.parts.push(copy);
  }
  state.selection = newIds;
  recalcStats();
  refreshAfterEdit();
  toast('Duplicated.', { type: 'ok' });
}

/* ---------------- palette ---------------- */
function handlePaletteEvent(ev) {
  if (ev.type === 'apply-color') {
    if (!state.doc) return;
    snapshot();
    const layer = state.doc.layers.find(l => l.colorIndex === ev.colorIndex);
    if (!layer) return;
    // if parts of this layer are selected, apply only to those; else whole layer
    const { r, g, b } = hexToRgb(ev.hex);
    let applied = false;
    for (const l of state.doc.layers) {
      for (const p of l.parts) {
        if (l.colorIndex === ev.colorIndex && (state.selection.size === 0 || state.selection.has(p.id))) {
          applied = true;
        }
      }
    }
    if (state.selection.size > 0) {
      // split off selected parts into a new layer of the new color
      const moved = [];
      for (const l of state.doc.layers) {
        l.parts = l.parts.filter(p => { if (state.selection.has(p.id) && l.colorIndex === ev.colorIndex) { moved.push(p); return false; } return true; });
      }
      if (moved.length) {
        state.doc.layers.push(makeLayer(ev.hex, [r, g, b], state.doc.layers.length, moved));
      }
    } else {
      layer.hex = ev.hex; layer.color = [r, g, b];
    }
    state.doc.layers = state.doc.layers.filter(l => l.parts.length);
    recalcStats();
    refreshAfterEdit();
    toast('Color applied.', { type: 'ok' });
  } else if (ev.type === 'palette-select') {
    // select all parts of that color
    const layer = state.doc.layers.find(l => l.colorIndex === ev.colorIndex);
    if (layer) { state.selection = new Set(layer.parts.map(p => p.id)); applySelection(); }
  } else if (ev.type === 'palette-remove') {
    snapshot();
    state.doc.layers = state.doc.layers.filter(l => l.colorIndex !== ev.colorIndex);
    recalcStats(); refreshAfterEdit();
    toast('Color removed.', { type: 'ok' });
  } else if (ev.type === 'palette-notarget') {
    toast('Click a swatch first to choose the target color.', { type: 'warn' });
  }
}

function makeLayer(hex, rgb, index, parts) {
  const id = 'L' + index + '-' + Math.random().toString(36).slice(2, 5);
  parts.forEach((p, i) => { p.id = `${id}-P${i}`; p.layerId = id; });
  return { id, colorIndex: index, color: rgb, hex, parts };
}

/* ---------------- canvas toolbar ---------------- */
function wireCanvasToolbar() {
  $('btn-zoom-in').onclick = () => canvas.zoomAt(1.25);
  $('btn-zoom-out').onclick = () => canvas.zoomAt(1 / 1.25);
  $('btn-fit').onclick = () => canvas.fit();
  $('btn-grid').onclick = (e) => { $('grid-overlay').classList.toggle('hidden'); e.currentTarget.classList.toggle('accent'); };
  $('btn-checker').onclick = (e) => { $('canvas-stage').classList.toggle('checker'); e.currentTarget.classList.toggle('accent'); };
  document.querySelectorAll('#view-seg button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#view-seg button').forEach(x => x.classList.toggle('active', x === b));
      canvas.setView(b.dataset.view);
    };
  });
}

function wireTopbar() {
  els.btnUndo.onclick = undo;
  els.btnRedo.onclick = redo;
  $('btn-reset').onclick = () => {
    state.settings = { ...DEFAULT_SETTINGS };
    state.settings.style = 'standard';
    syncRightPanel(els.rightScroll, state.settings);
    syncTopbarControls();
    setPortraitNote(els.rightScroll, null);
    toast('Settings reset to defaults.', { type: 'ok' });
    if (state.imageData) requestProcess();
  };
  $('btn-reprocess').onclick = () => { if (state.imageData) requestProcess(true); else toast('Upload an image first.', { type: 'warn' }); };
  $('btn-export').onclick = () => { if (state.doc) openExportStudio(state.doc, { toast: (m, t) => toast(m, { type: t }) }); else toast('Process an image first.', { type: 'warn' }); };

  document.querySelectorAll('#quality-seg button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#quality-seg button').forEach(x => x.classList.toggle('active', x === b));
      state.settings.quality = b.dataset.q;
      syncRightPanel(els.rightScroll, state.settings);
      if (state.imageData) requestProcess();
    };
  });
  // collapse panels on small screens handled by CSS
}

function wireKeyboard() {
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) { e.preventDefault(); redo(); }
    else if (e.key === '0' && !isTyping(e)) { canvas.fit(); }
    else if ((e.key === '+' || e.key === '=') && !isTyping(e)) { canvas.zoomAt(1.25); }
    else if (e.key === '-' && !isTyping(e)) { canvas.zoomAt(1 / 1.25); }
  });
}
function isTyping(e) { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'); }

/* ---------------- helpers ---------------- */
function eachPart(ids, fn) {
  const set = new Set(ids);
  for (const l of state.doc.layers) for (const p of l.parts) if (set.has(p.id)) fn(p);
}
function recalcStats() {
  if (!state.doc) return;
  state.doc.layers.forEach(l => l.parts.sort((a, b) => b.area - a.area));
  const parts = state.doc.layers.reduce((s, l) => s + l.parts.length, 0);
  const nodes = state.doc.layers.reduce((s, l) => s + l.parts.reduce((a, p) => a + (p.nodeCount || 0), 0), 0);
  state.doc.stats = { colors: state.doc.layers.length, parts, paths: parts, nodes };
}
function setProgress(p, label) {
  els.progressFill.style.width = Math.round(p * 100) + '%';
  els.progressLabel.textContent = label || '';
}
function setStatus(kind, text) {
  els.statusDot.className = 'status-dot ' + (kind === 'busy' ? 'busy' : kind === 'ok' ? 'ok' : kind === 'err' ? 'err' : kind === 'warn' ? 'warn' : '');
  els.statusText.textContent = text;
}
function updateStatusBar() {
  if (!state.doc) return;
  els.st.parts.textContent = state.doc.stats.parts;
  els.st.paths.textContent = state.doc.stats.paths;
  els.st.nodes.textContent = state.doc.stats.nodes;
  els.st.colors.textContent = state.doc.stats.colors;
  els.st.dims.textContent = `${state.doc.width}×${state.doc.height}`;
  els.st.valid.textContent = els.st.valid.textContent || '—';
  const svgApprox = state.doc.stats.nodes * 12 + state.doc.stats.paths * 60;
  els.st.size.textContent = svgApprox < 1024 ? svgApprox + ' B' : (svgApprox / 1024).toFixed(1) + ' KB';
}

/* ---------------- validation ---------------- */
function runValidation(showModal) {
  if (!state.doc) { toast('Nothing to validate yet.', { type: 'warn' }); return; }
  const v = validateDocument(state.doc);
  els.st.valid.textContent = v.ok ? (v.warnings.length ? `OK (${v.warnings.length} warn)` : 'OK') : 'FAIL';
  els.st.valid.style.color = v.ok ? (v.warnings.length ? 'var(--warn)' : 'var(--ok)') : 'var(--err)';
  const qr = document.getElementById('quick-report');
  if (qr) {
    qr.innerHTML = v.checks.map(c => `<div class="checklist ck ${c.status}" style="display:flex"><span class="st" style="width:14px">${c.status === 'pass' ? '✓' : c.status === 'warn' ? '!' : '✕'}</span><span>${c.label}</span></div>`).join('');
  }
  if (showModal) {
    openModal({
      title: 'Quality Validation',
      bodyHTML: `
        <div class="row" style="gap:10px;margin-bottom:12px">
          <span class="badge ${v.ok ? 'ok' : 'err'}">${v.ok ? 'Passed' : v.errors.length + ' error(s)'}</span>
          <span class="badge ${v.warnings.length ? 'warn' : ''}">${v.warnings.length} warning(s)</span>
        </div>
        <div class="checklist">
          ${v.checks.map(c => `<div class="ck ${c.status}"><span class="st">${c.status === 'pass' ? '✓' : c.status === 'warn' ? '!' : '✕'}</span><span>${c.label}</span><span class="cd">${c.detail}</span></div>`).join('')}
        </div>
        ${v.errors.length ? `<div class="warnbox err" style="margin-top:12px">${icon('warn', 15)}<div>${v.errors.join('<br>')}</div></div>` : ''}`,
      footerHTML: `<button class="btn primary" data-close2>Close</button>`,
      onMount: (modal, close) => { modal.querySelector('[data-close2]').onclick = close; },
    });
  }
  return v;
}

boot();
