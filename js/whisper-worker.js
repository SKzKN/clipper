// Whisper speech-to-text running in the browser (transformers.js), for languages DeepSeek can't transcribe, like Estonian.
// In:  { id, audio: Float32Array (16 kHz mono, one speech segment ≤ 25 s), language: 'et' | null, model }
// Out: { id, type: 'done', text, chunks:[{start,end,text}] } · { id, type: 'error', message } · { type: 'progress', phase: 'download', loaded, total }
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';

env.allowLocalModels = false; // the model comes from the Hugging Face hub and is cached by the browser after the first download

let asr = null, loading = null;
function load(model) {
  return (loading ||= (async () => {
    const files = {};
    const progress_callback = e => {
      if (e.status !== 'progress' || !e.total) return;
      files[e.file] = { loaded: e.loaded, total: e.total };
      const all = Object.values(files);
      postMessage({ type: 'progress', phase: 'download', loaded: all.reduce((n, f) => n + f.loaded, 0), total: all.reduce((n, f) => n + f.total, 0) });
    };
    asr = await pipeline('automatic-speech-recognition', model, { dtype: 'q8', progress_callback }); // ~250 MB, WebAssembly
    return asr;
  })().catch(e => { loading = null; throw e; }));
}

onmessage = async ({ data }) => {
  try {
    const run = await load(data.model);
    postMessage({ id: data.id, type: 'status', phase: 'transcribe' });
    const out = await run(data.audio, { language: data.language || null, task: 'transcribe', return_timestamps: true, chunk_length_s: 30 });
    const chunks = (out.chunks || [])
      .map(c => ({ start: c.timestamp?.[0] ?? 0, end: c.timestamp?.[1] ?? null, text: String(c.text || '').trim() }))
      .filter(c => c.text && !/^\[.*\]$|^\(.*\)$/.test(c.text)); // drop "[Music]"-style tags
    postMessage({ id: data.id, type: 'done', text: String(out.text || '').trim(), chunks });
  } catch (e) {
    postMessage({ id: data.id, type: 'error', message: e?.message || String(e) });
  }
};
