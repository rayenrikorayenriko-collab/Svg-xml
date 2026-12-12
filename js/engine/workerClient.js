/* ============================================================
   Worker client — promise-based wrapper with graceful fallback
   to main-thread execution when Workers are unavailable.
   ============================================================ */
import { vectorize } from './vectorize.js';
import { analyzePortrait, portraitTunedSettings } from './portrait.js';

export class EngineClient {
  constructor() {
    this.worker = null;
    this.seq = 0;
    this.pending = new Map();
    this._init();
  }

  _init() {
    try {
      if (typeof Worker === 'undefined') throw new Error('no worker');
      this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => this._onMessage(e.data);
      this.worker.onerror = () => { /* fall back silently next call */ };
    } catch (err) {
      this.worker = null;
    }
  }

  get usingWorker() { return !!this.worker; }

  _onMessage({ id, type, payload }) {
    const entry = this.pending.get(id);
    if (!entry) return;
    if (type === 'progress') { entry.onProgress(payload.p, payload.label); return; }
    this.pending.delete(id);
    if (type === 'result') entry.resolve(payload);
    else entry.reject(new Error(payload && payload.message || 'Worker error'));
  }

  _send(type, payload, onProgress) {
    return new Promise((resolve, reject) => {
      if (this.worker) {
        const id = ++this.seq;
        this.pending.set(id, { resolve, reject, onProgress });
        this.worker.postMessage({ id, type, payload });
      } else {
        // main-thread fallback
        try {
          const { image, settings } = payload;
          const src = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
          let analysis = null;
          let ws = { ...settings };
          if (settings.style === 'anime' || settings.style === 'portrait' || settings.portraitAware) {
            onProgress(0.02, 'Analyzing portrait');
            analysis = analyzePortrait(src);
            if (analysis.hasFace) ws = portraitTunedSettings(ws, analysis);
          }
          const doc = vectorize(src, ws, (p, l) => onProgress(p, l), analysis);
          resolve({ doc, analysis });
        } catch (err) { reject(err); }
      }
    });
  }

  vectorize(image, settings, onProgress = () => {}) {
    return this._send('vectorize', { image, settings }, onProgress);
  }

  analyze(image) {
    return this._send('analyze', { image }, () => {});
  }
}
