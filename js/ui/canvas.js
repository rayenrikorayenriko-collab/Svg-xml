/* ============================================================
   Canvas editor — renders the vector document, handles zoom/pan,
   checkerboard, grid, before/after split, selection highlight.
   ============================================================ */
import { closeAllPaths } from '../engine/quality.js';

const NS = 'http://www.w3.org/2000/svg';

export class CanvasEditor {
  constructor({ stage, svg, srcImg, wrap, zoomReadout, onChange }) {
    this.stage = stage;
    this.svg = svg;
    this.srcImg = srcImg;
    this.wrap = wrap;
    this.zoomReadout = zoomReadout;
    this.onChange = onChange || (() => {});
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.doc = null;
    this.view = 'vector';       // vector | original | split
    this.selected = new Set();
    this.hoverId = null;
    this._bindPan();
    this._bindResize();
  }

  setDoc(doc) {
    this.doc = doc;
    if (!doc) { this.svg.innerHTML = ''; this.srcImg.classList.add('hidden'); return; }
    this.svg.setAttribute('viewBox', `0 0 ${doc.width} ${doc.height}`);
    this.svg.setAttribute('width', doc.width);
    this.svg.setAttribute('height', doc.height);
    this.render();
    this.fit();
  }

  setSourceImage(dataURL) {
    if (dataURL) {
      this.srcImg.src = dataURL;
      this.srcImg.classList.remove('hidden');
      this.srcImg.width = this.doc ? this.doc.width : this.srcImg.naturalWidth;
      this.srcImg.height = this.doc ? this.doc.height : this.srcImg.naturalHeight;
    } else this.srcImg.classList.add('hidden');
  }

  render() {
    const doc = this.doc;
    if (!doc) return;
    this.svg.innerHTML = '';
    for (const layer of doc.layers) {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('fill', layer.hex);
      for (const part of layer.parts) {
        if (part.visible === false) continue;
        const path = document.createElementNS(NS, 'path');
        path.setAttribute('d', closeAllPaths(part.d));
        path.setAttribute('fill-rule', 'evenodd');
        if (part.opacity != null && part.opacity < 1) path.setAttribute('opacity', part.opacity);
        if (doc.settings.strokeWidth > 0) {
          path.setAttribute('stroke', doc.settings.outline ? doc.settings.outlineColor : 'none');
          path.setAttribute('stroke-width', doc.settings.strokeWidth);
          path.setAttribute('stroke-linejoin', doc.settings.joinStyle);
          path.setAttribute('stroke-linecap', doc.settings.capStyle);
        }
        path.dataset.partId = part.id;
        path.dataset.layerId = layer.id;
        if (this.selected.has(part.id)) {
          path.setAttribute('stroke', '#F2C14E');
          path.setAttribute('stroke-width', 1.4 / this.scale);
          path.setAttribute('vector-effect', 'non-scaling-stroke');
          path.setAttribute('data-selected', '1');
        }
        path.style.cursor = 'pointer';
        path.addEventListener('click', (e) => {
          e.stopPropagation();
          this.onChange({ type: 'select', partId: part.id, additive: e.shiftKey || e.metaKey || e.ctrlKey });
        });
        g.appendChild(path);
      }
      this.svg.appendChild(g);
    }
    this.applyTransform();
    this.applyView();
  }

  applyTransform() {
    const t = `translate(${this.tx}px, ${this.ty}px) scale(${this.scale})`;
    this.svg.style.transform = t;
    this.srcImg.style.transform = t;
    this.zoomReadout.textContent = Math.round(this.scale * 100) + '%';
  }

  applyView() {
    const split = this.view === 'split';
    let oldHandle = this.wrap.querySelector('.compare-handle');
    if (oldHandle) oldHandle.remove();
    this.wrap.querySelectorAll('.compare-label').forEach(e => e.remove());

    if (this.view === 'original') {
      this.svg.style.visibility = 'hidden';
      this.srcImg.classList.remove('hidden');
    } else if (this.view === 'vector') {
      this.svg.style.visibility = 'visible';
      this.srcImg.classList.add('hidden');
    } else {
      // split
      this.svg.style.visibility = 'visible';
      this.srcImg.classList.remove('hidden');
      const rect = this.stage.getBoundingClientRect();
      const mid = this.splitRatio == null ? 0.5 : this.splitRatio;
      const px = rect.left + rect.width * mid;
      const clip = `inset(0 0 0 ${(mid * 100).toFixed(2)}%)`;
      // original shows on the left of the handle, vector on the right
      this.srcImg.style.clipPath = `inset(0 ${((1 - mid) * 100).toFixed(2)}% 0 0)`;
      this.svg.style.clipPath = clip;
      const handle = document.createElement('div');
      handle.className = 'compare-handle';
      const placeHandle = (ratio) => {
        const wrapRect = this.wrap.getBoundingClientRect();
        const stageRect = this.stage.getBoundingClientRect();
        const x = (stageRect.left - wrapRect.left) + stageRect.width * ratio;
        handle.style.left = `${x}px`;
      };
      const applyRatio = (ratio) => {
        const mr = Math.max(0.01, Math.min(0.99, ratio));
        this.splitRatio = mr;
        // Update the divider and both image clips in one synchronous frame.
        placeHandle(mr);
        this.srcImg.style.clipPath = `inset(0 ${(1 - mr) * 100}% 0 0)`;
        this.svg.style.clipPath = `inset(0 0 0 ${mr * 100}%)`;
      };
      const drag = (ev) => {
        const r = this.stage.getBoundingClientRect();
        if (!r.width) return;
        applyRatio((ev.clientX - r.left) / r.width);
      };
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        handle.setPointerCapture(e.pointerId);
        drag(e);
      });
      handle.addEventListener('pointermove', (e) => {
        if (!handle.hasPointerCapture(e.pointerId)) return;
        e.preventDefault();
        drag(e);
      });
      const finish = (e) => {
        if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
      };
      handle.addEventListener('pointerup', finish);
      handle.addEventListener('pointercancel', finish);
      placeHandle(mid);
      this.wrap.appendChild(handle);
      const l1 = document.createElement('div'); l1.className = 'compare-label'; l1.textContent = 'ORIGINAL'; l1.style.left = '10px'; this.wrap.appendChild(l1);
      const l2 = document.createElement('div'); l2.className = 'compare-label'; l2.textContent = 'VECTOR'; l2.style.right = '10px'; this.wrap.appendChild(l2);
    }
  }

  setView(v) {
    this.view = v;
    if (v !== 'split') { this.srcImg.style.clipPath = ''; this.svg.style.clipPath = ''; }
    this.applyView();
  }

  fit() {
    if (!this.doc) return;
    const r = this.stage.getBoundingClientRect();
    const pad = 48;
    const s = Math.min((r.width - pad) / this.doc.width, (r.height - pad) / this.doc.height);
    this.scale = Math.max(0.02, Math.min(s, 6));
    this.tx = (r.width - this.doc.width * this.scale) / 2;
    this.ty = (r.height - this.doc.height * this.scale) / 2;
    this.applyTransform();
    if (this.view === 'split') this.applyView();
  }

  zoomAt(factor, cx, cy) {
    const r = this.stage.getBoundingClientRect();
    const x = cx != null ? cx - r.left : r.width / 2;
    const y = cy != null ? cy - r.top : r.height / 2;
    const ns = Math.max(0.02, Math.min(24, this.scale * factor));
    this.tx = x - (x - this.tx) * (ns / this.scale);
    this.ty = y - (y - this.ty) * (ns / this.scale);
    this.scale = ns;
    this.applyTransform();
    if (this.selected.size) this.render();
  }

  setSelection(ids) {
    this.selected = new Set(ids);
    this.render();
  }

  _bindPan() {
    let dragging = false, sx = 0, sy = 0, stx = 0, sty = 0;
    this.stage.addEventListener('pointerdown', (e) => {
      if (e.target !== this.stage && e.target !== this.svg && e.target !== this.srcImg) return;
      dragging = true; this.stage.classList.add('panning');
      sx = e.clientX; sy = e.clientY; stx = this.tx; sty = this.ty;
      this.stage.setPointerCapture(e.pointerId);
      this.onChange({ type: 'deselect' });
    });
    this.stage.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      this.tx = stx + (e.clientX - sx);
      this.ty = sty + (e.clientY - sy);
      this.applyTransform();
    });
    const up = (e) => { dragging = false; this.stage.classList.remove('panning'); };
    this.stage.addEventListener('pointerup', up);
    this.stage.addEventListener('pointercancel', up);

    this.stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      this.zoomAt(factor, e.clientX, e.clientY);
    }, { passive: false });

    // drag & drop
    ['dragover', 'dragenter'].forEach(ev => this.wrap.addEventListener(ev, (e) => { e.preventDefault(); }));
  }

  _bindResize() {
    let lastW = 0, lastH = 0;
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box || !this.doc) return;
      if (Math.abs(box.width - lastW) < 1 && Math.abs(box.height - lastH) < 1) return;
      lastW = box.width; lastH = box.height;
      // Re-fit on responsive viewport changes so artwork stays centered.
      this.fit();
    });
    ro.observe(this.stage);
  }
}
