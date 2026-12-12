/* ============================================================
   Export Studio — SVG profiles, XML profiles, Alight Motion.
   ============================================================ */
import { openModal } from './modal.js';
import { icon } from './icons.js';
import { SVG_PROFILES, exportSVG } from '../export/svg.js';
import { XML_PROFILES, exportXML } from '../export/xml.js';
import { AM_PRESETS, exportAlightMotion, amReportText } from '../export/alight.js';
import { validateDocument } from '../engine/quality.js';
import { download } from '../util/download.js';

export function openExportStudio(doc, opts = {}) {
  if (!doc) return;
  const state = { tab: 'svg', svg: 'svg-1.1', xml: 'alight-motion', am: 'am-optimized', responsive: false, title: 'VectorForge Project' };

  const body = `
    <div class="field" style="margin-bottom:12px">
      <label class="field-label" for="exp-project-name">Project / file name</label>
      <input id="exp-project-name" type="text" maxlength="64" value="VectorForge Project" placeholder="Enter project name" autocomplete="off" />
      <div class="hint">Used as the downloaded filename for SVG and XML exports.</div>
    </div>
    <div class="seg wide" id="exp-tabs" style="margin-bottom:14px">
      <button data-tab="svg" class="active">SVG</button>
      <button data-tab="xml">XML</button>
      <button data-tab="am">Alight Motion</button>
      <button data-tab="validate">Validate</button>
    </div>
    <div id="exp-panel"></div>`;

  const footer = `
    <button class="btn ghost" data-act="copy">${icon('copy', 15)} Copy</button>
    <button class="btn ghost" data-act="preview">Re-validate</button>
    <button class="btn primary" data-act="download">${icon('save', 15)} Download</button>`;

  openModal({
    title: 'Export Studio',
    bodyHTML: body,
    footerHTML: footer,
    width: 'min(760px, calc(100vw - 24px))',
    onMount: (modal, close) => {
      const panel = modal.querySelector('#exp-panel');
      const tabs = modal.querySelector('#exp-tabs');
      const nameInput = modal.querySelector('#exp-project-name');
      nameInput.value = state.title;
      nameInput.addEventListener('input', () => {
        state.title = nameInput.value.trim() || 'VectorForge Project';
      });

      tabs.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tab]');
        if (!b) return;
        state.tab = b.dataset.tab;
        tabs.querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
        render();
      });

      function render() {
        if (state.tab === 'svg') renderSVG();
        else if (state.tab === 'xml') renderXML();
        else if (state.tab === 'am') renderAM();
        else renderValidate();
      }

      function renderSVG() {
        const P = SVG_PROFILES[state.svg];
        const out = exportSVG(doc, state.svg, { title: state.title, filenameBase: state.title });
        panel.innerHTML = `
          <div class="exp-grid">
            ${Object.entries(SVG_PROFILES).map(([k, v]) => `
              <button class="exp-card ${state.svg === k ? 'active' : ''}" data-svg="${k}">
                <div class="ec-t">${v.label}</div><div class="ec-d">${v.desc}</div>
              </button>`).join('')}
          </div>
          <div class="row" style="gap:10px;margin:12px 0">
            <span class="badge">${size(out.bytes)}</span>
            <span class="badge">${doc.stats.paths} paths · ${doc.stats.nodes} nodes</span>
          </div>
          <pre class="code">${escapeHtml(out.content.slice(0, 4000))}${out.content.length > 4000 ? '\n…' : ''}</pre>`;
        panel.querySelectorAll('[data-svg]').forEach(b => b.onclick = () => { state.svg = b.dataset.svg; render(); });
        modal.querySelector('[data-act="download"]').onclick = () => {
          const fresh = state.tab === 'svg'
            ? exportSVG(doc, state.svg, { title: state.title, filenameBase: state.title })
            : state.tab === 'xml'
              ? exportXML(doc, state.xml, { title: state.title, filenameBase: state.title, amPreset: state.am })
              : exportAlightMotion(doc, state.am, { title: state.title, filenameBase: state.title });
          download(fresh.filename, fresh.content, fresh.mime);
        };
        modal.querySelector('[data-act="copy"]').onclick = () => copy(out.content);
        modal.querySelector('[data-act="preview"]').onclick = () => render();
      }

      function renderXML() {
        const out = exportXML(doc, state.xml, { title: state.title, filenameBase: state.title, amPreset: state.am });
        panel.innerHTML = `
          <div class="hint" style="margin-bottom:10px"><strong>Alight Motion Project XML (.xml)</strong> tersedia sebagai pilihan tersendiri di kumpulan XML. Pilih kartu <strong>Alight Motion Project XML</strong> untuk mengunduh <code>${escapeHtml(out.filename)}</code> yang bisa dicoba melalui Project → Import di Alight Motion.</div>
          <div class="exp-grid">
            ${Object.entries(XML_PROFILES).map(([k, v]) => `
              <button class="exp-card ${state.xml === k ? 'active' : ''}" data-xml="${k}">
                <div class="ec-t">${v.label}</div><div class="ec-d">${v.desc}</div>
                <div class="ec-d" style="color:var(--text-3);margin-top:4px">Target: ${v.target}</div>
              </button>`).join('')}
          </div>
          <div class="row" style="gap:10px;margin:12px 0">
            <span class="badge">${size(out.bytes)}</span>
            ${out.paths != null ? `<span class="badge">${out.paths} &lt;path&gt;</span>` : ''}
          </div>
          ${(out.warnings || []).length ? `<div class="warnbox" style="margin-bottom:10px">${icon('warn', 15)}<div>${out.warnings.map(escapeHtml).join('<br>')}</div></div>` : ''}
          <pre class="code">${escapeHtml(out.content.slice(0, 4000))}${out.content.length > 4000 ? '\n…' : ''}</pre>`;
        panel.querySelectorAll('[data-xml]').forEach(b => b.onclick = () => { state.xml = b.dataset.xml; render(); });
        modal.querySelector('[data-act="download"]').onclick = () => {
          const fresh = state.tab === 'svg'
            ? exportSVG(doc, state.svg, { title: state.title, filenameBase: state.title })
            : state.tab === 'xml'
              ? exportXML(doc, state.xml, { title: state.title, filenameBase: state.title, amPreset: state.am })
              : exportAlightMotion(doc, state.am, { title: state.title, filenameBase: state.title });
          download(fresh.filename, fresh.content, fresh.mime);
        };
        modal.querySelector('[data-act="copy"]').onclick = () => copy(out.content);
      }

      function renderAM() {
        const out = exportAlightMotion(doc, state.am, { title: state.title, filenameBase: state.title });
        const overall = out.overall;
        panel.innerHTML = `
          <div class="exp-grid">
            ${Object.entries(AM_PRESETS).map(([k, v]) => `
              <button class="exp-card ${state.am === k ? 'active' : ''}" data-am="${k}">
                <div class="ec-t">${v.label}</div><div class="ec-d">${v.desc}</div>
              </button>`).join('')}
          </div>
          <div class="row" style="gap:10px;margin:12px 0">
            <span class="badge ${overall === 'ok' ? 'ok' : overall === 'warn' ? 'warn' : 'err'}">Compatibility: ${overall.toUpperCase()}</span>
            <span class="badge">${size(out.bytes)}</span>
            <span class="badge">${out.preset}</span>
          </div>
          <div class="rep">
            ${out.report.map(r => `<div class="rep-row ${r.status}"><span class="dot"></span><div><span class="rl">${escapeHtml(r.label)}</span> — <span class="rd">${escapeHtml(r.detail)}</span></div></div>`).join('')}
          </div>
          ${out.unsupported.length ? `<div class="warnbox" style="margin-top:10px">${icon('warn', 15)}<div>${out.unsupported.map(escapeHtml).join('<br>')}</div></div>` : ''}
          <div class="hint" style="margin-top:8px">This is a native Alight Motion project XML (.xml). Import it in Alight Motion via Project → Import; vector shapes use native path/contour elements centred on the canvas.</div>`;
        panel.querySelectorAll('[data-am]').forEach(b => b.onclick = () => { state.am = b.dataset.am; render(); });
        modal.querySelector('[data-act="download"]').onclick = () => {
          const fresh = state.tab === 'svg'
            ? exportSVG(doc, state.svg, { title: state.title, filenameBase: state.title })
            : state.tab === 'xml'
              ? exportXML(doc, state.xml, { title: state.title, filenameBase: state.title, amPreset: state.am })
              : exportAlightMotion(doc, state.am, { title: state.title, filenameBase: state.title });
          download(fresh.filename, fresh.content, fresh.mime);
        };
        modal.querySelector('[data-act="copy"]').onclick = () => copy(out.content);
        modal.querySelector('[data-act="preview"]').onclick = () => {
          navigator.clipboard?.writeText(amReportText(out)).then(() => opts.toast?.('Report copied to clipboard', 'ok'));
        };
      }

      function renderValidate() {
        const v = validateDocument(doc);
        panel.innerHTML = `
          <div class="row" style="gap:10px;margin-bottom:12px">
            <span class="badge ${v.ok ? 'ok' : 'err'}">${v.ok ? 'All checks passed' : (v.errors.length + ' error(s)')}</span>
            <span class="badge ${v.warnings.length ? 'warn' : ''}">${v.warnings.length} warning(s)</span>
            <span class="badge">${v.summary.totalPaths} paths · ${v.summary.maxNodes} max nodes</span>
          </div>
          <div class="checklist">
            ${v.checks.map(c => `<div class="ck ${c.status}"><span class="st">${c.status === 'pass' ? '✓' : c.status === 'warn' ? '!' : '✕'}</span><span>${escapeHtml(c.label)}</span><span class="cd">${escapeHtml(c.detail)}</span></div>`).join('')}
          </div>`;
        modal.querySelector('[data-act="download"]').disabled = true;
        modal.querySelector('[data-act="copy"]').onclick = () => copy(JSON.stringify(v, null, 2));
        modal.querySelector('[data-act="preview"]').onclick = () => renderValidate();
      }

      render();
    },
  });
}

function size(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(2) + ' MB';
}
function escapeHtml(s) { return String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }
function copy(text) {
  navigator.clipboard?.writeText(text).then(
    () => document.dispatchEvent(new CustomEvent('vf-toast', { detail: { message: 'Copied to clipboard', type: 'ok' } })),
    () => document.dispatchEvent(new CustomEvent('vf-toast', { detail: { message: 'Clipboard unavailable', type: 'warn' } })),
  );
}
