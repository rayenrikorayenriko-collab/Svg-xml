/* ============================================================
   VectorForge processing worker.
   Runs the heavy vectorization pipeline off the main thread.
   ============================================================ */
import { vectorize } from './vectorize.js';
import { analyzePortrait, portraitTunedSettings } from './portrait.js';

self.onmessage = (e) => {
  const { id, type, payload } = e.data || {};
  try {
    if (type === 'vectorize') {
      const { image, settings, mode } = payload;
      const src = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };

      let analysis = null;
      let workingSettings = { ...settings };
      // Portrait-aware modes: analyse then tune before vectorizing
      if (settings.style === 'anime' || settings.style === 'portrait' || settings.portraitAware) {
        post({ id, type: 'progress', payload: { p: 0.02, label: 'Analyzing portrait' } });
        analysis = analyzePortrait(src);
        if (analysis.hasFace) workingSettings = portraitTunedSettings(workingSettings, analysis);
      }

      const doc = vectorize(src, workingSettings, (p, label) => {
        post({ id, type: 'progress', payload: { p, label } });
      }, analysis);

      post({ id, type: 'result', payload: { doc, analysis } });
    } else if (type === 'analyze') {
      const { image } = payload;
      const src = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
      const analysis = analyzePortrait(src);
      post({ id, type: 'result', payload: { analysis } });
    } else {
      post({ id, type: 'error', payload: { message: 'Unknown task type: ' + type } });
    }
  } catch (err) {
    post({ id, type: 'error', payload: { message: err && err.message ? err.message : String(err), stack: err && err.stack } });
  }
};

function post(msg) { self.postMessage(msg); }
