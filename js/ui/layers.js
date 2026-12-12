/* ============================================================
   Layers & parts list UI
   ============================================================ */
import { icon } from './icons.js';

export class LayersPanel {
  constructor({ listEl, filterEl, doc, onChange }) {
    this.listEl = listEl;
    this.filterEl = filterEl;
    this.doc = doc;
    this.onChange = onChange;
    this.selected = new Set();
    this.filter = '';
    this.filterEl.addEventListener('input', () => { this.filter = this.filterEl.value.toLowerCase(); this.render(); });
  }

  setDoc(doc) { this.doc = doc; this.selected.clear(); this.render(); }

  setSelection(ids) { this.selected = new Set(ids); this.render(); }

  render() {
    const doc = this.doc;
    if (!doc || !doc.layers.length) {
      this.listEl.innerHTML = '<p class="hint">No vector parts yet. Upload an image and press Process.</p>';
      return;
    }
    const frag = document.createDocumentFragment();
    doc.layers.forEach((layer) => {
      const parts = layer.parts.filter(p => !this.filter || (p.name || p.id).toLowerCase().includes(this.filter));
      if (this.filter && parts.length === 0 && !layer.hex.toLowerCase().includes(this.filter)) return;

      const layerSelected = parts.some(p => this.selected.has(p.id)) && parts.length > 0;
      const wrap = document.createElement('div');
      wrap.className = 'layer' + (layerSelected ? ' selected' : '') + (this.openSet?.has(layer.id) ? ' open' : '');
      wrap.innerHTML = `
        <div class="layer-head">
          <span class="swatch" style="background:${layer.hex}"></span>
          <span class="lname ellipsis">${layer.hex} <span style="color:var(--text-3)">· ${layer.parts.length} parts</span></span>
          <span class="lmeta">#${layer.colorIndex}</span>
          <button class="visibility" title="Toggle layer visibility">${layer.parts.every(p => p.visible === false) ? icon('eyeOff', 14) : icon('eye', 14)}</button>
        </div>
        <div class="layer-body">
          ${parts.map((p, i) => `
            <div class="part ${this.selected.has(p.id) ? 'selected' : ''}" data-part="${p.id}">
              <span class="pidx">${i + 1}</span>
              <span class="ptag ellipsis">${escapeHtml(p.name || p.id)}${p.hasHoles ? ' ⌾' : ''}</span>
              <span class="pidx" style="width:auto">${Math.round(p.area)}px²</span>
              <button class="pvis" title="Toggle visibility">${p.visible === false ? icon('eyeOff', 13) : icon('eye', 13)}</button>
            </div>`).join('')}
        </div>`;
      // header click: toggle open + select layer
      const head = wrap.querySelector('.layer-head');
      head.addEventListener('click', (e) => {
        if (e.target.closest('.visibility')) return;
        this._toggleOpen(layer.id);
        wrap.classList.toggle('open');
        this.onChange({ type: 'select-layer', layerId: layer.id, ids: layer.parts.map(p => p.id) });
      });
      head.querySelector('.visibility').addEventListener('click', (e) => {
        e.stopPropagation();
        const hide = !layer.parts.every(p => p.visible === false);
        this.onChange({ type: 'toggle-visibility', partIds: layer.parts.map(p => p.id), visible: !hide });
      });
      wrap.querySelectorAll('.part').forEach(row => {
        row.addEventListener('click', (e) => {
          const pid = row.dataset.part;
          this.onChange({ type: 'select', partId: pid, additive: e.shiftKey || e.metaKey || e.ctrlKey });
        });
        row.querySelector('.pvis').addEventListener('click', (e) => {
          e.stopPropagation();
          const part = layer.parts.find(p => p.id === row.dataset.part);
          this.onChange({ type: 'toggle-visibility', partIds: [part.id], visible: part.visible === false });
        });
      });
      frag.appendChild(wrap);
    });
    this.listEl.innerHTML = '';
    this.listEl.appendChild(frag);
    if (!this.listEl.children.length) this.listEl.innerHTML = '<p class="hint">No parts match the filter.</p>';
  }

  _toggleOpen(id) {
    if (!this.openSet) this.openSet = new Set();
    if (this.openSet.has(id)) this.openSet.delete(id); else this.openSet.add(id);
  }
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

/* ============================================================
   Palette UI
   ============================================================ */
export class PalettePanel {
  constructor({ gridEl, editColor, editHex, applyBtn, onChange }) {
    this.gridEl = gridEl;
    this.editColor = editColor;
    this.editHex = editHex;
    this.applyBtn = applyBtn;
    this.onChange = onChange;
    this.activeIndex = null;
    this.doc = null;

    this.editColor.addEventListener('input', () => { this.editHex.value = this.editColor.value.toUpperCase(); });
    this.editHex.addEventListener('change', () => {
      const v = this.editHex.value.trim();
      if (/^#?[0-9a-f]{6}$/i.test(v)) this.editColor.value = '#' + v.replace('#', '').toUpperCase();
    });
    this.applyBtn.addEventListener('click', () => {
      if (this.activeIndex == null) { this.onChange({ type: 'palette-notarget' }); return; }
      this.onChange({ type: 'apply-color', colorIndex: this.activeIndex, hex: this.editColor.value.toUpperCase() });
    });
  }

  setDoc(doc) { this.doc = doc; this.render(); }

  render() {
    const doc = this.doc;
    this.gridEl.innerHTML = '';
    if (!doc) return;
    doc.layers.forEach((layer) => {
      const sw = document.createElement('div');
      sw.className = 'sw' + (this.activeIndex === layer.colorIndex ? ' active' : '');
      sw.style.background = layer.hex;
      sw.title = `${layer.hex} · ${layer.parts.length} parts · ${this.rgb(layer.hex)} · ${this.hsl(layer.hex)}`;
      sw.addEventListener('click', () => {
        this.activeIndex = layer.colorIndex;
        this.editColor.value = layer.hex;
        this.editHex.value = layer.hex;
        this.render();
        this.onChange({ type: 'palette-select', colorIndex: layer.colorIndex });
      });
      const x = document.createElement('span');
      x.className = 'swx'; x.textContent = '×'; x.title = 'Remove this color';
      x.addEventListener('click', (e) => { e.stopPropagation(); this.onChange({ type: 'palette-remove', colorIndex: layer.colorIndex }); });
      sw.appendChild(x);
      this.gridEl.appendChild(sw);
    });
  }

  rgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h, 16);
    return `rgb(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255})`;
  }
  hsl(hex) {
    let r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b); let h = 0, s = 0; const l = (max + min) / 2; const d = max - min;
    if (d) { s = l > .5 ? d / (2 - max - min) : d / (max + min); h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
    return `hsl(${Math.round(h * 360)},${Math.round(s * 100)}%,${Math.round(l * 100)}%)`;
  }
}
