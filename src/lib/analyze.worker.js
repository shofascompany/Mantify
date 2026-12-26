import { analyze } from './analyze.js';

// in:  { id, mono, rate }  (mono: Int16Array)
// out: { id, info }
self.onmessage = ({ data: { id, mono, rate } }) => {
  try {
    const info = analyze(mono, rate);
    self.postMessage({ id, info }, [info.wave.buffer]);
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};
