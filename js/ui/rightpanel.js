/* ============================================================
   Right panel — grouped vector / curve / color / export settings.
   Declarative builders keep every control functional and wired.
   ============================================================ */
import { icon } from './icons.js';
import { STYLE_PRESETS, PART_PRESETS, DEFAULT_SETTINGS } from '../engine/vectorize.js';

const MODE_META = {
  standard: { ic: 'layers', d: 'Logos, flat illustration, solid-color art.' },
  anime:    { ic: 'face',   d: 'Photo → anime: eyes, layered hair, soft shading.' },
  cartoon:  { ic: 'sparkle',d: 'Cartoon with realistic form retained.' },
  comic:    { ic: 'outline',d: 'Bold outline, structured shadow, flat color.' },
  portrait: { ic: 'face',   d: 'Face-first: keeps identity of the subject.' },
  custom:   { ic: 'wrench', d: 'Full manual control of every parameter.' },
};

const CORNER_MODES = [
  ['sharp', 'Sharp'], ['balanced', 'Balanced'], ['smooth', 'Smooth'],
  ['extra', 'Extra Smooth'], ['custom', 'Custom'],
];

const JOINS = ['miter', 'round', 'bevel'];
const CAPS = ['butt', 'round', 'square'];

export function buildRightPanel(container, settings, cb) {
  container.innerHTML = '';

  /* ---------- Vectorization mode ---------- */
  container.appendChild(section('mode', 'Vectorization Mode', `
    <div class="mode-list">
      ${Object.entries(STYLE_PRESETS).map(([k, v]) => `
        <button class="mode-btn ${settings.style === k ? 'active' : ''}" data-mode="${k}">
          <span class="mi">${icon(MODE_META[k]?.ic || 'layers', 16)}</span>
          <span class="col" style="min-width:0">
            <span class="mt">${v.label}</span>
            <span class="md">${MODE_META[k]?.d || ''}</span>
          </span>
        </button>`).join('')}
    </div>
    <div id="portrait-note"></div>
  `, true));

  /* ---------- Part & layer control ---------- */
  container.appendChild(section('parts', 'Part &amp; Color Budget', `
    <div class="field"><span class="field-label"><span>Part preset</span><span class="val">independent of colors</span></span>
      <div class="chips">
        ${Object.entries(PART_PRESETS).map(([k, v]) => `<button class="chip ${settings.partPreset === k ? 'active' : ''}" data-partpreset="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}
        <button class="chip ${settings.partPreset === 'custom' ? 'active' : ''}" data-partpreset="custom">Custom</button>
      </div>
    </div>
    ${range('targetParts', 'Target parts', 6, 400, 1, settings.targetParts)}
    ${range('maxColors', 'Maximum colors', 2, 48, 1, settings.maxColors)}
    ${range('minColors', 'Minimum colors', 2, 24, 1, settings.minColors)}
    ${range('minPathSize', 'Minimum path size (px²)', 1, 200, 1, settings.minPathSize)}
    ${range('maxPaths', 'Maximum path count', 20, 4000, 10, settings.maxPaths)}
    ${range('detailThreshold', 'Detail threshold', 0, 1, 0.01, settings.detailThreshold)}
    ${range('colorTolerance', 'Color tolerance', 4, 96, 1, settings.colorTolerance)}
    ${range('layerSeparation', 'Layer separation', 0, 1, 0.01, settings.layerSeparation)}
    ${range('edgeSensitivity', 'Edge sensitivity', 0, 1, 0.01, settings.edgeSensitivity)}
    ${range('shapeMerging', 'Shape merging', 0, 1, 0.01, settings.shapeMerging)}
    ${range('pathSimplification', 'Path simplification', 0, 1, 0.01, settings.pathSimplification)}
    <div class="hint">Parts and colors are independent. More parts than colors → a color is split across multiple shapes. Fewer parts → colors merge intelligently.</div>
  `));

  /* ---------- Corner & curve ---------- */
  container.appendChild(section('curve', 'Corner &amp; Curve Control', `
    <div class="field"><span class="field-label"><span>Corner mode</span></span>
      <div class="chips">
        ${CORNER_MODES.map(([k, l]) => `<button class="chip ${settings.cornerMode === k ? 'active' : ''}" data-corner="${k}">${l}</button>`).join('')}
      </div>
    </div>
    ${range('cornerSmoothing', 'Corner smoothing', 0, 1, 0.01, settings.cornerSmoothing)}
    ${range('curveRoundness', 'Curve roundness', 0, 1, 0.01, settings.curveRoundness)}
    ${range('bezierPrecision', 'Bézier precision', 0, 1, 0.01, settings.bezierPrecision)}
    ${range('outlineSmoothness', 'Outline smoothness', 0, 1, 0.01, settings.outlineSmoothness)}
  `));

  /* ---------- Text & Font ---------- */
  container.appendChild(section('text', 'Text &amp; Font Precision', `
    ${check('textMode', 'Detect &amp; sharpen text / letters', settings.textMode)}
    ${range('textSnap', 'Font edge straightening', 0, 1, 0.01, settings.textSnap, !settings.textMode)}
    <div id="text-note"></div>
    <div class="hint">Text lines are detected automatically and traced with sharp corners, tight precision and straightened stems — so letterforms stay legible instead of blurring into blobs.</div>
  `));

  /* ---------- Outline ---------- */
  container.appendChild(section('outline', 'Outline &amp; Stroke', `
    ${check('outline', 'Add outline layer', settings.outline)}
    <div class="row" style="gap:8px">
      <div class="color-input grow">
        <input type="color" id="set-outlineColor" value="${settings.outlineColor}" />
        <input class="hex-entry" id="set-outlineHex" type="text" value="${settings.outlineColor}" spellcheck="false" />
      </div>
    </div>
    ${range('outlineWidth', 'Outline width', 0, 12, 0.5, settings.outlineWidth)}
    ${range('strokeWidth', 'Stroke width', 0, 24, 0.5, settings.strokeWidth)}
    ${select('joinStyle', 'Join style', JOINS, settings.joinStyle)}
    ${select('capStyle', 'Cap style', CAPS, settings.capStyle)}
  `));

  /* ---------- Color ---------- */
  container.appendChild(section('color', 'Color Control', `
    ${check('autoDetectColors', 'Automatic color detection', settings.autoDetectColors)}
    ${check('backgroundRemoval', 'Background removal (white)', settings.backgroundRemoval)}
    ${range('bgTolerance', 'Background tolerance', 0, 120, 1, settings.bgTolerance)}
    ${check('transparentBg', 'Transparent background', settings.transparentBg)}
    ${check('preserveGradients', 'Preserve gradients (flatten w/ warning)', settings.preserveGradients)}
    ${select('colorFormat', 'Color format', ['HEX', 'RGB', 'HSL'], settings.colorFormat)}
  `));

  /* ---------- Processing ---------- */
  container.appendChild(section('proc', 'Processing', `
    <label class="check"><input type="checkbox" id="set-auto" checked><span class="box">${icon('check', 12)}</span>Auto-process on change</label>
    ${range('maxSide', 'Max working size (px)', 320, 2000, 20, settings.maxSide)}
    ${range('noiseReduction', 'Noise reduction', 0, 1, 0.01, settings.noiseReduction)}
    ${range('gapClose', 'Gap close (hole repair)', 0, 1, 0.01, settings.gapClose)}
    <div class="hint">Higher working size = more detail but slower tracing.</div>
  `));

  /* ---------- Export & validate ---------- */
  container.appendChild(section('exportsec', 'Export &amp; Validate', `
    <button class="btn primary wide" id="panel-export">${icon('export', 15)} Open Export Studio</button>
    <button class="btn wide" id="panel-validate">${icon('check', 15)} Run Full Validation</button>
    <div id="quick-report" class="hint"></div>
  `));

  /* ---------- wire up ---------- */
  wire(container, settings, cb);
}

function section(id, title, body, open = false) {
  const sec = document.createElement('section');
  sec.className = 'sec' + (open ? '' : '');
  sec.dataset.sec = id;
  sec.innerHTML = `
    <div class="sec-head"><h3>${title}</h3><span class="chev">▾</span></div>
    <div class="sec-body">${body}</div>`;
  sec.querySelector('.sec-head').onclick = () => sec.classList.toggle('collapsed');
  return sec;
}

function range(key, label, min, max, step, value, disabled = false) {
  return `<div class="field" data-rangefield="${key}">
    <span class="field-label"><span>${label}</span><span class="val" id="v-${key}">${fmt(value, step)}</span></span>
    <input type="range" id="set-${key}" min="${min}" max="${max}" step="${step}" value="${value}" ${disabled ? 'disabled' : ''} />
  </div>`;
}

function check(key, label, value) {
  return `<label class="check"><input type="checkbox" id="set-${key}" ${value ? 'checked' : ''}><span class="box">${icon('check', 12)}</span>${label}</label>`;
}

function select(key, label, options, value) {
  return `<div class="field"><span class="field-label"><span>${label}</span></span>
    <select id="set-${key}">${options.map(o => `<option value="${o}" ${o === value ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`;
}

function fmt(v, step) { return step < 1 ? Number(v).toFixed(2) : String(v); }

function wire(container, settings, cb) {
  const $ = (sel) => container.querySelector(sel);

  // mode buttons
  container.querySelectorAll('[data-mode]').forEach(btn => {
    btn.onclick = () => {
      cb('style', btn.dataset.mode, { requiresProcess: true, silent: true });
    };
  });
  container.querySelectorAll('[data-partpreset]').forEach(btn => {
    btn.onclick = () => cb('partPreset', btn.dataset.partpreset, { requiresProcess: true });
  });
  container.querySelectorAll('[data-corner]').forEach(btn => {
    btn.onclick = () => {
      settings.cornerMode = btn.dataset.corner;
      container.querySelectorAll('[data-corner]').forEach(b => b.classList.toggle('active', b === btn));
      const slider = $('#set-cornerSmoothing');
      if (slider) slider.disabled = false;
      cb('cornerMode', btn.dataset.corner, { requiresProcess: true });
    };
  });

  const rangeKeys = ['targetParts', 'maxColors', 'minColors', 'minPathSize', 'maxPaths', 'detailThreshold',
    'colorTolerance', 'layerSeparation', 'edgeSensitivity', 'shapeMerging', 'pathSimplification',
    'cornerSmoothing', 'curveRoundness', 'bezierPrecision', 'outlineSmoothness', 'outlineWidth',
    'strokeWidth', 'bgTolerance', 'maxSide', 'noiseReduction', 'gapClose', 'textSnap'];
  for (const key of rangeKeys) {
    const el = $('#set-' + key);
    if (!el) continue;
    const out = $('#v-' + key);
    el.addEventListener('input', () => {
      const val = parseFloat(el.value);
      if (out) out.textContent = fmt(val, parseFloat(el.step));
      if (key === 'cornerSmoothing' && settings.cornerMode !== 'custom') {
        settings.cornerMode = 'custom';
        container.querySelectorAll('[data-corner]').forEach(b => b.classList.toggle('active', b.dataset.corner === 'custom'));
      }
      cb(key, val, { live: true });
    });
    el.addEventListener('change', () => {
      const val = parseFloat(el.value);
      if (key === 'cornerSmoothing' && settings.cornerMode !== 'custom') {
        settings.cornerMode = 'custom';
        container.querySelectorAll('[data-corner]').forEach(b => b.classList.toggle('active', b.dataset.corner === 'custom'));
      }
      cb(key, val, { requiresProcess: true, silent: true });
    });
  }

  ['autoDetectColors', 'backgroundRemoval', 'transparentBg', 'preserveGradients', 'outline', 'textMode']
    .forEach(key => {
      const el = $('#set-' + key);
      if (el) el.addEventListener('change', () => cb(key, el.checked, { requiresProcess: true, silent: true }));
    });

  const joinEl = $('#set-joinStyle'); if (joinEl) joinEl.addEventListener('change', () => cb('joinStyle', joinEl.value, { requiresProcess: false, silent: true }));
  const capEl = $('#set-capStyle'); if (capEl) capEl.addEventListener('change', () => cb('capStyle', capEl.value, { requiresProcess: false, silent: true }));
  const cfEl = $('#set-colorFormat'); if (cfEl) cfEl.addEventListener('change', () => cb('colorFormat', cfEl.value, { requiresProcess: false, silent: true }));

  const oc = $('#set-outlineColor'), oh = $('#set-outlineHex');
  if (oc) oc.addEventListener('input', () => { if (oh) oh.value = oc.value.toUpperCase(); cb('outlineColor', oc.value.toUpperCase(), { silent: true }); });
  if (oh) oh.addEventListener('change', () => {
    const v = oh.value.trim();
    if (/^#?[0-9a-f]{6}$/i.test(v)) { const h = '#' + v.replace('#', '').toUpperCase(); if (oc) oc.value = h; cb('outlineColor', h, { silent: true }); }
  });

  const exp = $('#panel-export'); if (exp) exp.onclick = () => cb('__export__', null, {});
  const val = $('#panel-validate'); if (val) val.onclick = () => cb('__validate__', null, {});

  // auto-process toggle handled in main via #set-auto (read on demand)
}

/** Re-sync active states after settings change. */
export function syncRightPanel(container, settings) {
  container.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === settings.style));
  container.querySelectorAll('[data-partpreset]').forEach(b => b.classList.toggle('active', b.dataset.partpreset === settings.partPreset));
  container.querySelectorAll('[data-corner]').forEach(b => b.classList.toggle('active', b.dataset.corner === settings.cornerMode));

  const rangeKeys = ['targetParts', 'maxColors', 'minColors', 'minPathSize', 'maxPaths', 'detailThreshold',
    'colorTolerance', 'layerSeparation', 'edgeSensitivity', 'shapeMerging', 'pathSimplification',
    'cornerSmoothing', 'curveRoundness', 'bezierPrecision', 'outlineSmoothness', 'outlineWidth',
    'strokeWidth', 'bgTolerance', 'maxSide', 'noiseReduction', 'gapClose', 'textSnap'];
  for (const key of rangeKeys) {
    const el = container.querySelector('#set-' + key);
    const out = container.querySelector('#v-' + key);
    if (el && document.activeElement !== el) {
      el.value = settings[key];
      if (out) out.textContent = fmt(settings[key], parseFloat(el.step));
    }
    const field = container.querySelector(`[data-rangefield="${key}"]`);
    if (field && key === 'cornerSmoothing') el.disabled = false;
    if (field && key === 'textSnap') el.disabled = !settings.textMode;
  }
  ['autoDetectColors', 'backgroundRemoval', 'transparentBg', 'preserveGradients', 'outline', 'textMode']
    .forEach(key => { const el = container.querySelector('#set-' + key); if (el) el.checked = !!settings[key]; });
  const j = container.querySelector('#set-joinStyle'); if (j) j.value = settings.joinStyle;
  const c = container.querySelector('#set-capStyle'); if (c) c.value = settings.capStyle;
  const cf = container.querySelector('#set-colorFormat'); if (cf) cf.value = settings.colorFormat;
  const oc = container.querySelector('#set-outlineColor'), oh = container.querySelector('#set-outlineHex');
  if (oc) oc.value = settings.outlineColor; if (oh) oh.value = settings.outlineColor;
}

export function setPortraitNote(container, analysis) {
  const el = container.querySelector('#portrait-note');
  if (!el) return;
  if (!analysis) { el.innerHTML = ''; return; }
  if (analysis.hasFace) {
    const warns = analysis.warnings.map(w => `<div class="hint" style="color:var(--warn)">${w}</div>`).join('');
    el.innerHTML = `<div class="warnbox"><span>${icon('face', 16)}</span><div><b>Portrait detected.</b> Face box ${Math.round(analysis.faceBox.x1 - analysis.faceBox.x0)}×${Math.round(analysis.faceBox.y1 - analysis.faceBox.y0)}px · sharpness ${(analysis.sharpness * 100).toFixed(0)}%. Identity-protecting curve settings applied.${warns}</div></div>`;
  } else {
    el.innerHTML = `<div class="hint">No confident face region detected — portrait tuning not applied.</div>`;
  }
}

/** Show whether text lines were found and how they were traced. */
export function setTextNote(container, doc) {
  const el = container.querySelector('#text-note');
  if (!el) return;
  const t = doc && doc.text;
  if (!t || !t.detected) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="warnbox"><span>${icon('text', 16)}</span><div><b>Text detected.</b> ${t.lines} line(s) · ${t.glyphs} glyphs · ${t.coverage}% of the image. ${t.enabled ? 'Tracing letterforms with the font-precision profile (sharp corners + straightened stems).' : 'Turn on “Detect &amp; sharpen text / letters” to trace them crisply.'}</div></div>`;
}
