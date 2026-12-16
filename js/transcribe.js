// Speech to text for uploaded clips.
// The audio is cut into speech segments (split at pauses), then each segment is transcribed by
//   • DeepSeek on the Zhorts server (signed in, language supported, enough credits), or
//   • Whisper running in this browser (free; used for Estonian and other languages DeepSeek doesn't support).
// Results live on the media item as m.transcript = { status, lang, engine, segments:[{start,end,text}], text }.
import { serverAIAvailable, transcribeAudio, creditsNow } from './cloud.js';
import { S, mediaStore, mediaOf, commit, saveProject } from './store.js';
import { bus } from './util.js';
import { transcriptFromCaptions } from './youtube.js';

export const SPEECH_LANGS = {
  auto: 'Auto-detect', en: 'English', et: 'Estonian', fi: 'Finnish', ru: 'Russian', lv: 'Latvian', lt: 'Lithuanian',
  de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', pt: 'Portuguese', pl: 'Polish', nl: 'Dutch', sv: 'Swedish',
  no: 'Norwegian', da: 'Danish', uk: 'Ukrainian', tr: 'Turkish', ar: 'Arabic', hi: 'Hindi', ja: 'Japanese', ko: 'Korean', zh: 'Chinese',
};
// languages DeepSeek's speech API lists (api-docs.deepseek.com/guides/asr)
const DEEPSEEK_LANGS = new Set(['zh', 'yue', 'en', 'ja', 'ko', 'de', 'fr', 'es', 'pt', 'it', 'ru', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'ms', 'fil', 'pl', 'hu']);
const WHISPER_MODEL = 'onnx-community/whisper-small';
export const WHISPER_DOWNLOAD_MB = 250;
const DEEPSEEK_CREDITS_PER_MIN = 0.116 / 60 * 10 * 100; // list price × 10 margin, in credits
const SR = 16000;

export function engineFor(lang, seconds) {
  if (!serverAIAvailable()) return 'whisper';
  if (lang !== 'auto' && !DEEPSEEK_LANGS.has(lang)) return 'whisper';
  const c = creditsNow();
  if (c && c.total < estimateCredits(seconds)) return 'whisper'; // not enough credits: do it for free in the browser
  return 'deepseek';
}
export const estimateCredits = seconds => Math.ceil(seconds / 60 * DEEPSEEK_CREDITS_PER_MIN * 10) / 10;

// ---------------------------------------------------------------- live status (not saved)
const live = new Map(); // mediaId -> { phase, engine, done, total, loaded, size, promise }
export const txStatus = id => live.get(id) || null;
const emit = id => bus.emit('transcript', { id });

export const needsTranscript = m => (m.type === 'video' || m.type === 'audio') && m.hasAudio !== false && !m.transcript && !live.has(m.id);

// Start (or join) transcription of every clip in the project that has none yet.
export function ensureTranscripts(p) { for (const m of p.media) if (needsTranscript(m)) transcribeMedia(p, m); }

// Wait for the given media (e.g. just attached) to finish; progress via onProgress(text).
export async function awaitTranscripts(p, ids, onProgress) {
  const pending = ids.map(id => live.get(id)?.promise).filter(Boolean);
  if (!pending.length) return;
  const off = bus.on('transcript', () => onProgress?.(progressText(p, ids)));
  onProgress?.(progressText(p, ids));
  try { await Promise.allSettled(pending); } finally { off(); }
}
function progressText(p, ids) {
  for (const id of ids) {
    const s = live.get(id); if (!s) continue;
    if (s.phase === 'download') return `Loading the speech model${s.size ? ` (${Math.round(s.loaded / 1e6)} of ${Math.round(s.size / 1e6)} MB)` : ''}`;
    if (s.phase === 'decode') return 'Reading the audio';
    return `Listening to your clip${s.total ? ` (${Math.round((s.done / s.total) * 100)}%)` : ''}`;
  }
  return 'Listening to your clip';
}

// The captions of the YouTube video this project was made from (Connect YouTube), when this clip is that video:
// same length to within 2 s. Then the creator's captions are the transcript and nothing needs to listen.
export function captionsFor(p, m) {
  const c = p.source?.type === 'youtube' && p.source.captions;
  if (!c?.segments?.length || (m.type !== 'video' && m.type !== 'audio') || !(Math.abs((m.duration || 0) - c.seconds) <= 2)) return null;
  return transcriptFromCaptions(c, SPEECH_LANGS);
}

export function transcribeMedia(p, m, lang = p.settings.speechLang || 'auto', { useCaptions = true } = {}) {
  if (live.has(m.id)) return live.get(m.id).promise;
  const yt = useCaptions && captionsFor(p, m);
  if (yt) { apply(p, m.id, yt); return Promise.resolve(yt); }
  const st = { phase: 'decode', engine: null, done: 0, total: 0 };
  live.set(m.id, st); emit(m.id);
  st.promise = (async () => {
    try {
      const blob = await mediaStore.get(m.id);
      if (!blob) throw Object.assign(new Error('The file isn’t on this device yet.'), { code: 'missing' });
      if (blob.size > 1.5e9) throw new Error('This file is too large to transcribe in the browser (max 1.5 GB).');
      const audio = await decode16k(blob);
      const segs = speechSegments(audio);
      st.engine = engineFor(lang, segs.reduce((n, s) => n + s.end - s.start, 0));
      st.phase = 'transcribe'; st.total = segs.length; emit(m.id);
      const out = [];
      if (st.engine === 'deepseek') {
        let charged = 0;
        await pool(segs, 3, async s => {
          const r = await transcribeAudio(wav16(audio.subarray(Math.floor(s.start * SR), Math.ceil(s.end * SR))));
          charged += r.credits?.charged || 0;
          if (r.text?.trim()) out.push({ start: s.start, end: s.end, text: r.text.trim() });
          st.done++; emit(m.id);
        });
        st.charged = charged;
      } else {
        for (const s of segs) {
          const r = await whisper(audio.subarray(Math.floor(s.start * SR), Math.ceil(s.end * SR)), lang, st, m.id);
          if (r.chunks?.length) for (const c of r.chunks) out.push({ start: +(s.start + c.start).toFixed(2), end: +(s.start + (c.end ?? (s.end - s.start))).toFixed(2), text: c.text });
          else if (r.text) out.push({ start: s.start, end: s.end, text: r.text });
          st.done++; emit(m.id);
        }
      }
      out.sort((a, b) => a.start - b.start);
      const t = { status: 'done', lang, engine: st.engine, segments: out, text: out.map(s => s.text).join(' '), seconds: +segs.reduce((n, s) => n + s.end - s.start, 0).toFixed(1), credits: st.charged ? +st.charged.toFixed(2) : 0, at: Date.now() };
      apply(p, m.id, t);
      return t;
    } catch (e) {
      console.warn('transcription failed', e);
      if (e.code === 'missing') return null; // try again once the file has downloaded
      const noAudio = /decod|audio/i.test(e?.message || '') && !/large|device/.test(e.message);
      apply(p, m.id, { status: noAudio ? 'none' : 'error', lang, message: noAudio ? 'No speech or audio track found.' : e.message, code: e.code, at: Date.now() });
      return null;
    } finally {
      live.delete(m.id); emit(m.id);
    }
  })();
  return st.promise;
}
function apply(p, id, t) {
  const m = mediaOf(p, id); if (!m) return;
  m.transcript = t;
  // captions are rebuilt from the transcript (silent: not an undo step of its own)
  import('./ai.js').then(({ syncCaptions }) => {
    if (S.project === p) { commit('Captions from speech', pp => syncCaptions(pp), { silent: true }); bus.emit('change', { label: 'transcript' }); }
    else { syncCaptions(p); saveProject(p); } // the user moved on to another project meanwhile
  });
}

export function retranscribe(p, id, lang) {
  const m = mediaOf(p, id); if (!m || live.has(id)) return;
  p.settings.speechLang = lang;
  delete m.transcript;
  return transcribeMedia(p, m, lang, { useCaptions: false });
}

async function pool(items, n, fn) {
  let i = 0, err = null;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length && !err) { const it = items[i++]; try { await fn(it); } catch (e) { err = e; } }
  }));
  if (err) throw err;
}

// ---------------------------------------------------------------- audio
async function decode16k(blob) {
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  let buf;
  try { buf = await ac.decodeAudioData(await blob.arrayBuffer()); }
  catch { throw new Error('Could not decode the audio track.'); }
  finally { ac.close(); }
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * SR)), SR); // mono, 16 kHz
  const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
  return (await off.startRendering()).getChannelData(0);
}

// Speech segments of ~1–12 s (roughly one phrase each), split at pauses, so captions get real timing and each request stays small.
// Voiced runs [start, end] in seconds; a pause longer than 250 ms ends a run. Used to cut dead air out of an edit.
export function voicedRuns(x) {
  const F = 320, n = Math.floor(x.length / F); if (!n) return [];
  const e = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * F, k = j + F; j < k; j++) s += x[j] * x[j]; e[i] = Math.sqrt(s / F); }
  const sorted = Float32Array.from(e).sort();
  const noise = sorted[Math.floor(n * 0.1)], peak = sorted[Math.floor(n * 0.95)];
  const thr = Math.max(noise * 2.5, noise + (peak - noise) * 0.06, 0.003);
  const runs = [];
  for (let i = 0; i < n; i++) { if (e[i] <= thr) continue; const last = runs[runs.length - 1]; if (last && i - last[1] <= 12) last[1] = i; else runs.push([i, i]); }
  return runs.filter(([a, b]) => b - a >= 6).map(([a, b]) => [+(a * 0.02).toFixed(2), +((b + 1) * 0.02).toFixed(2)]);
}
// m.speech = voiced runs of a clip, measured once
export async function ensureSpeech(m) {
  if (m.speech || (m.type !== 'video' && m.type !== 'audio') || m.hasAudio === false) return;
  const blob = await mediaStore.get(m.id); if (!blob || blob.size > 1.5e9) return;
  m.speech = voicedRuns(await decode16k(blob));
}

export function speechSegments(x) {
  const F = 320, n = Math.floor(x.length / F); // 20 ms frames
  if (!n) return [];
  const e = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * F, k = j + F; j < k; j++) s += x[j] * x[j]; e[i] = Math.sqrt(s / F); }
  const sorted = Float32Array.from(e).sort();
  const noise = sorted[Math.floor(n * 0.1)], peak = sorted[Math.floor(n * 0.95)];
  const thr = Math.max(noise * 2.5, noise + (peak - noise) * 0.06, 0.003);
  // voiced runs, bridging gaps under 250 ms (pauses inside a phrase); longer pauses start a new phrase
  const runs = [];
  for (let i = 0; i < n; i++) {
    if (e[i] <= thr) continue;
    const last = runs[runs.length - 1];
    if (last && i - last[1] <= 12) last[1] = i; else runs.push([i, i]);
  }
  // fold phrases shorter than 1.2 s into the next one (if it follows within 0.8 s), keeping segments ≤ 12 s,
  // so every segment has its own start/end: the AI cuts on these timestamps
  const segs = [];
  for (const r of runs) {
    const last = segs[segs.length - 1];
    if (last && last[1] - last[0] < 60 && r[0] - last[1] <= 40 && r[1] - last[0] <= 600) last[1] = r[1]; else segs.push([...r]);
  }
  // split anything still longer than 12 s at its quietest frame
  const out = [];
  const split = (a, b) => {
    if (b - a <= 600) { out.push([a, b]); return; }
    let q = a + 150, qe = Infinity;
    for (let i = a + 150; i < Math.min(b - 50, a + 600); i++) if (e[i] < qe) { qe = e[i]; q = i; }
    split(a, q); split(q + 1, b);
  };
  for (const [a, b] of segs) if (b - a >= 10) split(a, b); // drop blips under 200 ms
  const dur = x.length / SR;
  return out.map(([a, b]) => ({ start: +Math.max(0, a * 0.02 - 0.1).toFixed(2), end: +Math.min(dur, (b + 1) * 0.02 + 0.1).toFixed(2) }));
}

// 16-bit PCM mono WAV
function wav16(x) {
  const b = new ArrayBuffer(44 + x.length * 2), v = new DataView(b);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 0x7fff, true);
  return new Blob([b], { type: 'audio/wav' });
}

// ---------------------------------------------------------------- Whisper in a worker
let worker = null, seq = 0;
const waiting = new Map();
function whisper(audio, lang, st, mediaId) {
  if (!worker) {
    worker = new Worker(new URL('./whisper-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id);
      if (data.type === 'progress' && data.phase === 'download') { for (const [, x] of waiting) { if (x.st) { x.st.phase = 'download'; x.st.loaded = data.loaded; x.st.size = data.total; emit(x.mediaId); } } return; }
      if (!w) return;
      if (data.type === 'status' && data.phase === 'transcribe' && w.st.phase === 'download') { w.st.phase = 'transcribe'; emit(w.mediaId); }
      if (data.type === 'done') { waiting.delete(data.id); w.res(data); }
      if (data.type === 'error') { waiting.delete(data.id); w.rej(new Error(data.message)); }
    };
    worker.onerror = e => { for (const [, w] of waiting) w.rej(new Error(e.message || 'Speech model failed to load.')); waiting.clear(); worker = null; };
  }
  return new Promise((res, rej) => {
    const id = ++seq;
    waiting.set(id, { res, rej, st, mediaId });
    const copy = audio.slice(); // transferable copy
    worker.postMessage({ id, audio: copy, language: lang === 'auto' ? null : lang, model: WHISPER_MODEL }, [copy.buffer]);
  });
}
