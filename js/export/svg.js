/* ============================================================
   SVG Export Engine — 6 profiles.
   ============================================================ */
import { closeAllPaths } from '../engine/quality.js';

export const SVG_PROFILES = {
  'svg-1.1': {
    label: 'SVG 1.1',
    desc: 'Full SVG 1.1 document with XML declaration and namespaces.',
    decl: true, groups: true, meta: true, minify: false, precision: 2,
  },
  'optimized': {
    label: 'Optimized SVG',
    desc: 'Rounded coordinates, minimal attributes, no metadata.',
    decl: true, groups: true, meta: false, minify: false, precision: 1,
  },
  'layered': {
    label: 'Layered SVG',
    desc: 'One <g> per color layer with data attributes for re-import.',
    decl: true, groups: true, meta: false, minify: false, precision: 2, dataAttrs: true,
  },
  'editable': {
    label: 'Editable SVG',
    desc: 'Named layers/parts, stable IDs, preserved structure for editing.',
    decl: true, groups: true, meta: true, minify: false, precision: 2, dataAttrs: true, ids: true,
  },
  'compact': {
    label: 'Compact SVG',
    desc: 'Minified markup, 0-decimal coordinates, smallest file size.',
    decl: false, groups: false, meta: false, minify: true, precision: 0,
  },
  'full-detail': {
    label: 'Full-detail SVG',
    desc: 'Maximum precision, no simplification, all metadata retained.',
    decl: true, groups: true, meta: true, minify: false, precision: 3, dataAttrs: true, ids: true,
  },
};

function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

/**
 * Build an SVG string from a vector document.
 * @param {object} doc
 * @param {string} profileId
 * @param {object} opts { title, responsive }
 */
export function exportSVG(doc, profileId = 'svg-1.1', opts = {}) {
  const P = SVG_PROFILES[profileId] || SVG_PROFILES['svg-1.1'];
  const { width, height } = doc;
  const parts = [];
  if (P.decl) parts.push('<?xml version="1.0" encoding="UTF-8"?>');
  const meta = P.meta && !P.minify;

  let header = `<svg xmlns="http://www.w3.org/2000/svg"`;
  header += ` xmlns:xlink="http://www.w3.org/1999/xlink"`;
  header += ` viewBox="0 0 ${round(width, P.precision)} ${round(height, P.precision)}" preserveAspectRatio="xMidYMid meet"`;
  header += ` width="${round(width, P.precision)}" height="${round(height, P.precision)}"`;
  if (meta && opts.title) header += ` role="img" aria-label="${esc(opts.title)}"`;
  header += '>';

  const body = [];
  if (meta && opts.title) body.push(`<title>${esc(opts.title)}</title>`);
  if (meta) {
    body.push(`<!-- VECTORFORGE STUDIO — ${esc(doc.styleLabel || 'Vector')} -->`);
    body.push(`<!-- colors: ${doc.stats.colors} · parts: ${doc.stats.parts} · paths: ${doc.stats.paths} -->`);
  }

  const flat = !P.groups;
  for (const layer of doc.layers) {
    const visibleParts = layer.parts.filter(p => p.visible !== false);
    if (!visibleParts.length) continue;
    const layerAttrs = [];
    layerAttrs.push(`fill="${layer.hex}"`);
    if (P.ids) layerAttrs.push(`id="${layer.id}"`);
    if (P.dataAttrs) layerAttrs.push(`data-vf-color="${layer.hex}" data-vf-color-index="${layer.colorIndex}"`);
    if (!flat) body.push(`<g ${P.minify ? '' : 'class="vf-layer" '}${layerAttrs.join(' ')}>`);

    for (const part of visibleParts) {
      const d = closeAllPaths(part.d);
      const a = [`d="${P.minify ? minifyD(d) : d}"`];
      if (flat) a.push(`fill="${layer.hex}"`);
      a.push('fill-rule="evenodd"');
      if (part.opacity != null && part.opacity < 1) a.push(`opacity="${round(part.opacity, 2)}"`);
      if (P.ids) a.push(`id="${part.id}"`);
      if (P.dataAttrs) a.push(`data-vf-part="${esc(part.name || part.id)}"`);
      if (doc.settings.strokeWidth > 0) {
        a.push(`stroke="${doc.settings.outline ? doc.settings.outlineColor : 'none'}"`);
        a.push(`stroke-width="${doc.settings.strokeWidth}"`);
        a.push(`stroke-linejoin="${doc.settings.joinStyle}"`);
        a.push(`stroke-linecap="${doc.settings.capStyle}"`);
      }
      body.push(`<path ${a.join(' ')}${P.minify ? '/>' : ' />'}`);
    }
    if (!flat) body.push('</g>');
  }

  let svg = [header, ...body, '</svg>'].join(P.minify ? '' : '\n');
  if (P.minify) svg = svg.replace(/\n/g, '');
  const filenameBase = safeFileBase(opts.filenameBase || opts.title);
  return { content: svg, filename: `${filenameBase}-${profileId}.svg`, mime: 'image/svg+xml', bytes: byteLen(svg) };
}

function minifyD(d) {
  return d.replace(/\s+/g, ' ').replace(/([A-Za-z])\s+/g, '$1')
    .replace(/(\d)\s+(-)/g, '$1$2').replace(/\.0+(?=\D|$)/g, '').trim();
}

function round(n, p) {
  const f = Math.pow(10, p);
  return Math.round(n * f) / f;
}

function safeFileBase(value) {
  const cleaned = String(value || 'vectorforge-project')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'vectorforge-project';
}
export function byteLen(s) { return new TextEncoder().encode(s).length; }
