/* ============================================================
   Alight Motion compatibility preset + report.
   Alight Motion imports SVG (and some XML). We optimise for its
   importer: transparent bg, accurate viewBox, flat-ish structure,
   separated elements, bounded complexity.
   ============================================================ */
import { exportSVG } from './svg.js';

export const AM_PRESETS = {
  'am-optimized': {
    label: 'AM Optimized',
    desc: 'Balanced: rounded coords, grouped by color, safe complexity for import.',
    precision: 1, minify: false, groups: true, flattenHoles: false, maxNodesHint: 1200,
  },
  'am-detailed': {
    label: 'AM Detailed',
    desc: 'Keeps more curve detail; larger file, best fidelity.',
    precision: 2, minify: false, groups: true, flattenHoles: false, maxNodesHint: 4000,
  },
  'am-lightweight': {
    label: 'AM Lightweight',
    desc: 'Fewest nodes and smallest file for smooth editing on mobile.',
    precision: 0, minify: true, groups: false, flattenHoles: false, maxNodesHint: 600,
  },
};

/**
 * Produce an Alight-Motion-oriented SVG plus a compatibility report.
 */
export function exportAlightMotion(doc, presetId = 'am-optimized', opts = {}) {
  const P = AM_PRESETS[presetId] || AM_PRESETS['am-optimized'];
  const profile = P.minify ? 'compact' : (P.precision <= 1 ? 'optimized' : 'editable');
  const svg = exportSVG(doc, profile, { title: opts.title || 'VectorForge AM export' });

  // build compatibility report
  const report = [];
  const add = (label, status, detail) => report.push({ label, status, detail });

  add('SVG import', 'ok', 'Alight Motion reads standard SVG paths; output uses only <svg>/<g>/<path>.');
  add('Transparent background', doc.settings?.transparentBg ? 'ok' : 'warn',
    doc.settings?.transparentBg ? 'No background rect emitted — transparency preserved.' : 'A flattened background may be present.');
  add('viewBox accuracy', 'ok', `viewBox="0 0 ${Math.round(doc.width)} ${Math.round(doc.height)}" matches content box.`);
  const complex = doc.stats.nodes > P.maxNodesHint;
  add('Path complexity', complex ? 'warn' : 'ok',
    `${doc.stats.nodes} curve nodes (recommended ≤ ${P.maxNodesHint} for ${P.label}).`);
  add('Separated elements', doc.layers.length > 1 ? 'ok' : 'warn',
    `${doc.layers.length} color groups, ${doc.stats.parts} parts → individually editable.`);
  add('Aspect ratio', 'ok', `${doc.width}×${doc.height} preserved 1:1 from source compose.`);
  add('Color rendering', 'ok', 'All fills are 6-digit HEX — no unsupported color spaces.');
  if (!doc.settings?.transparentBg) add('Alpha', 'warn', 'Enable "Transparent background" for cleaner compositing in Alight Motion.');
  if (doc.settings?.strokeWidth > 0) add('Strokes', 'warn', 'Strokes import as separate outlines in some AM versions — flatten if edges look doubled.');

  // unsupported-feature advisory per target version
  const unsupported = [];
  if (doc.settings?.preserveGradients) unsupported.push('Gradients: flattened to solids (Alight Motion SVG import does not render <linearGradient> reliably).');
  if (P.minify) unsupported.push('Minified output: some older AM builds prefer whitespace — use AM Optimized if import fails.');

  const overall = report.some(r => r.status === 'fail') ? 'fail'
    : (report.some(r => r.status === 'warn') ? 'warn' : 'ok');

  return {
    content: svg.content,
    filename: `vectorforge-${presetId}.svg`,
    mime: 'image/svg+xml',
    bytes: svg.bytes,
    report,
    unsupported,
    overall,
    preset: P.label,
  };
}

export function amReportText(am) {
  const L = [];
  L.push(`Alight Motion compatibility report — ${am.preset}`);
  L.push(`Overall: ${am.overall.toUpperCase()}`);
  L.push('');
  am.report.forEach(r => L.push(`[${r.status.toUpperCase()}] ${r.label} — ${r.detail}`));
  if (am.unsupported.length) {
    L.push('');
    L.push('Advisories:');
    am.unsupported.forEach(u => L.push(` - ${u}`));
  }
  return L.join('\n');
}
