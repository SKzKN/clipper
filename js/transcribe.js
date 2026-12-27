// Speech to text for uploaded clips.
// The audio is cut into speech segments (split at pauses), then each segment is transcribed by
//   • DeepSeek on the Zhorts server (signed in, language supported, enough credits),
//   • TalTech's Estonian model on our own speech server (signed in, enough credits; see server/estonian-speech), or
//   • Whisper running in this browser (free; used for the other languages DeepSeek doesn't support).
// On "Auto-detect" a few phrases go first: if they don't read like a real language (speech-check.js), the Estonian model
// listens to half a minute; if that reads as Estonian it does the rest, otherwise we stop and ask.
// Results live on the media item as m.transcript = { status, lang, engine, segments:[{start,end,text}], text }.
import { serverAIAvailable, transcribeAudio, transcribeEstonian, creditsNow } from './cloud.js';
import { checkSpeech, maybeEstonian, readsEstonian } from './speech-check.js';
import { openSound, hasSound } from './sound.js';
import { S, mediaStore, mediaOf, commit, saveProject, clipLoad, clipsHere } from './store.js';
import { bus } from './util.js';
import { note, doing, clean } from './journal.js';
import { overSleep, online } from './awake.js';

export const SPEECH_LANGS = {
  auto: 'Auto-detect', en: 'English', et: 'Estonian', fi: 'Finnish', ru: 'Russian', lv: 'Latvian', lt: 'Lithuanian',
  de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', pt: 'Portuguese', pl: 'Polish', nl: 'Dutch', sv: 'Swedish',
  no: 'Norwegian', da: 'Danish', uk: 'Ukrainian', tr: 'Turkish', ar: 'Arabic', hi: 'Hindi', ja: 'Japanese', ko: 'Korean', zh: 'Chinese',
};
// languages DeepSeek's speech API lists (api-docs.deepseek.com/guides/asr)
const DEEPSEEK_LANGS = new Set(['zh', 'yue', 'en', 'ja', 'ko', 'de', 'fr', 'es', 'pt', 'it', 'ru', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'ms', 'fil', 'pl', 'hu']);
const WHISPER_MODEL = 'onnx-community/whisper-small';
export const WHISPER_DOWNLOAD_MB = 250;
const CREDITS_PER_MIN = 0.116 / 60 * 5 * 100; // list price × 5 margin (SPEECH_CREDIT_MARGIN), in credits; Estonian is priced the same
const SR = 16000;

export function engineFor(lang, seconds) {
  if (!serverAIAvailable()) return 'whisper';
  if (lang !== 'auto' && lang !== 'et' && !DEEPSEEK_LANGS.has(lang)) return 'whisper';
  const c = creditsNow();
  if (c && c.total < estimateCredits(seconds) * (lang === 'et' ? 1.2 : 1)) return 'whisper'; // not enough credits: do it for free in the browser
  return lang === 'et' ? 'taltech' : 'deepseek';
}
export const estimateCredits = seconds => Math.ceil(seconds / 60 * CREDITS_PER_MIN * 10) / 10;

// ---------------------------------------------------------------- live status (not saved)
const live = new Map(); // mediaId -> { phase, engine, done, total, loaded, size, promise }
export const txStatus = id => live.get(id) || null;
const emit = id => bus.emit('transcript', { id });

// An automatic transcript that reads like nonsense: the user has to say which language it is → { guess } or null
export function askLanguage(m) {
  const t = m.transcript; if (!t || t.sure || t.lang !== 'auto' || live.has(m.id)) return null;
  if (t.status === 'ask') return { guess: t.guess };
  if (t.status !== 'done' || t.engine !== 'deepseek') return null;
  const c = checkSpeech(t.segments.map(s => s.raw ?? s.text)); // the polish step smooths nonsense over: judge what was heard
  return c.ok ? null : { guess: c.guess };
}

// Sound that couldn't be opened is tried again in another browser, or by a newer version of js/sound.js (count EARS up when
// it learns to open more). 'none' without `checked` is from when such clips were called "no speech".
const EARS = 2, BY = `${EARS} ${navigator.userAgent}`;
const tryAgain = t => (t.status === 'none' && !t.checked) || (t.status === 'error' && t.code === 'sound' && t.by !== BY);
export const needsTranscript = m => (m.type === 'video' || m.type === 'audio') && m.hasAudio !== false && (!m.transcript || tryAgain(m.transcript)) && !live.has(m.id);

// Clips with sound we could not turn into words, unless the user chose to go on without them (transcript.skip, a button in the chat)
export const unheard = p => p.media.filter(m => m.transcript?.status === 'error' && !m.transcript.skip && !live.has(m.id));

// Start (or join) transcription of every clip in the project that has none yet.
// One that was heard on "Auto-detect" and may be Estonian gets the Estonian model, once.
export function ensureTranscripts(p) {
  for (const m of p.media) {
    if (['loading', 'failed'].includes(clipLoad(m.id)?.state)) continue; // its turn comes when it is here
    const ask = askLanguage(m);
    if (needsTranscript(m)) transcribeMedia(p, m);
    else if (ask && !m.transcript.tried && serverAIAvailable() && maybeEstonian(ask)) transcribeMedia(p, m, 'auto', false, true);
  }
}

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
    if (s.phase === 'warm') return 'Starting the Estonian speech server';
    return `Listening to your clip${s.total ? ` (${Math.round((s.done / s.total) * 100)}%)` : ''}`;
  }
  return 'Listening to your clip';
}

export function transcribeMedia(p, m, lang = p.settings.speechLang || 'auto', sure = false, guess = false) {
  if (live.has(m.id)) return live.get(m.id).promise;
  const st = { phase: 'decode', engine: null, done: 0, total: 0 };
  live.set(m.id, st); emit(m.id);
  const over = doing('transcribe'), since = Date.now(), about = { p: p.id };
  const facts = t => ({ id: m.id, engine: st.engine, asked: lang, clip: Math.round(m.duration || 0), took: Math.round((Date.now() - since) / 1000), parts: `${st.done}/${st.total}`, credits: +(st.charged || 0).toFixed(2), ...t });
  st.promise = (async () => {
    try {
      await clipsHere({ media: [m] });
      const blob = await mediaStore.get(m.id);
      if (!blob) throw Object.assign(new Error('The file isn’t on this device yet.'), { code: 'missing' });
      if (blob.size > 1.5e9) throw new Error('This file is too large to transcribe in the browser (max 1.5 GB).');
      const audio = await overSleep(() => decode16k(blob), 45000);
      m.speech ||= voicedRuns(audio); // the cut needs it later: reading a long clip twice takes time and memory
      const heard = heardBefore(m.id, lang), segs = speechSegments(audio), seconds = segs.reduce((n, s) => n + s.end - s.start, 0);
      st.engine = engineFor(lang, seconds);
      st.phase = 'transcribe'; st.total = segs.length; emit(m.id);
      let out = [], tried = false;
      // → true when the Estonian model heard Estonian; it is asked for the first half minute before it does the rest
      const asEstonian = async () => {
        if (engineFor('et', seconds) !== 'taltech') return false;
        const before = { engine: st.engine, charged: st.charged || 0 }, et = [];
        Object.assign(st, { engine: 'taltech', charged: 0, done: 0 });
        const good = texts => { if (readsEstonian(texts)) lang = 'et'; else tried = true; return lang === 'et'; };
        const ok = await estonian(audio, segs, et, st, m.id, heardBefore(m.id, 'et'), good).catch(e => { if (lang === 'et') throw e; console.warn('could not try Estonian', e.message); return false; });
        st.charged += before.charged;
        if (ok) out = et; else { st.engine = before.engine; st.full = false; }
        return ok;
      };
      if (guess) {
        if (!await asEstonian()) { if (tried && m.transcript) { m.transcript.tried = true; saveProject(p); } return m.transcript || null; }
      } else if (st.engine === 'deepseek') {
        let charged = 0;
        const hear = async s => {
          const was = heard.get(s.start, s.end), r = was != null ? { text: was } : await patient(signal => transcribeAudio(wav16(audio.subarray(Math.floor(s.start * SR), Math.ceil(s.end * SR))), signal));
          charged += r.credits?.charged || 0; heard.set(s.start, s.end, r.text || '');
          if (r.text?.trim()) out.push({ start: s.start, end: s.end, text: r.text.trim() });
          st.done++; st.charged = charged; emit(m.id);
        };
        const first = lang === 'auto' && !sure ? probe(segs) : [];
        let c = { ok: true };
        const judge = () => { if (lang === 'auto' && !sure) c = checkSpeech(out.map(s => s.text)); };
        if (first.length) { await pool(first, 3, hear); judge(); }
        const early = !c.ok;
        if (!early) { await pool(segs.filter(s => !first.includes(s)), 5, hear); judge(); }
        if (!(maybeEstonian(c) && await asEstonian()) && early) {
          const t = { status: 'ask', lang, engine: 'deepseek', guess: c.guess, segments: [], text: '', credits: +(st.charged || 0).toFixed(2), ...(tried ? { tried } : {}), at: Date.now() };
          apply(p, m.id, t); note('heard', facts({ how: 'language unclear' }), 'warn', about);
          return t;
        }
      } else if (st.engine === 'taltech' && await estonian(audio, segs, out, st, m.id, heardBefore(m.id, 'et'))) { /* done */ }
      else {
        const full = st.engine === 'taltech' && st.full; // no free machine for the Estonian model
        st.engine = 'whisper'; st.phase = 'transcribe'; st.done = 0; emit(m.id);
        if (full) st.note = 'busy';
        for (const s of segs) {
          const r = await whisper(audio.subarray(Math.floor(s.start * SR), Math.ceil(s.end * SR)), lang, st, m.id);
          if (r.chunks?.length) for (const c of r.chunks) out.push({ start: +(s.start + c.start).toFixed(2), end: +(s.start + (c.end ?? (s.end - s.start))).toFixed(2), text: c.text });
          else if (r.text) out.push({ start: s.start, end: s.end, text: r.text });
          st.done++; emit(m.id);
        }
      }
      out.sort((a, b) => a.start - b.start);
      const t = { status: 'done', lang, engine: st.engine, segments: out, text: out.map(s => s.text).join(' '), seconds: +seconds.toFixed(1), credits: st.charged ? +st.charged.toFixed(2) : 0, ...(st.note ? { note: st.note } : {}), ...(sure ? { sure } : {}), ...(tried ? { tried } : {}), at: Date.now() };
      apply(p, m.id, t); note('heard', facts({ how: 'done', phrases: out.length, speech: Math.round(seconds), ...(st.note ? { note: st.note } : {}) }), out.length ? 'info' : 'warn', about);
      return t;
    } catch (e) {
      console.warn('transcription failed', e);
      if (e.code === 'missing') return null; // try again once the file has downloaded
      const silent = e.code === 'silent';
      note('heard', facts({ how: silent ? 'silent' : 'failed', in: st.phase, error: clean(e.message), ...(e.why ? { why: clean(e.why) } : {}), ...(e.code ? { code: e.code } : {}) }), silent ? 'info' : 'error', about);
      apply(p, m.id, { status: silent ? 'none' : 'error', lang, message: e.message, code: e.code, ...(silent ? { checked: true } : {}), ...(e.code === 'sound' ? { by: BY, why: e.why } : {}), at: Date.now() });
      return null;
    } finally {
      over(); live.delete(m.id); emit(m.id);
    }
  })();
  return st.promise;
}
// What was already heard of a clip, kept until all of it is: a page thrown away halfway does not pay for it twice.
const HEARD = id => 'zhorts.heard.' + id;
function heardBefore(id, lang) {
  let all = {}; try { all = JSON.parse(localStorage.getItem(HEARD(id))) || {}; } catch { /* nothing yet */ }
  const mine = (all[lang] ||= {}), key = (a, b) => `${a.toFixed(2)}-${b.toFixed(2)}`;
  return { get: (a, b) => mine[key(a, b)], set(a, b, v) { mine[key(a, b)] = v; try { localStorage.setItem(HEARD(id), JSON.stringify(all)); } catch { /* full: it is heard again */ } } };
}
function apply(p, id, t) {
  if (t.status !== 'error') localStorage.removeItem(HEARD(id));
  const m = mediaOf(p, id); if (!m) return;
  m.transcript = t;
  // captions are rebuilt from the transcript (silent: not an undo step of its own)
  import('./ai.js').then(({ syncCaptions }) => {
    if (S.project === p) { commit('Captions from speech', pp => syncCaptions(pp), { silent: true }); bus.emit('change', { label: 'transcript' }); }
    else { syncCaptions(p); saveProject(p); } // the user moved on to another project meanwhile
  });
}

// sure: the user said "Auto-detect" is right for this clip, so don't ask again
export function retranscribe(p, id, lang, sure = false) {
  const m = mediaOf(p, id); if (!m || live.has(id)) return;
  if (sure && m.transcript?.status === 'done') { m.transcript.sure = true; saveProject(p); emit(id); return; } // it's all there already
  p.settings.speechLang = lang;
  delete m.transcript;
  return transcribeMedia(p, m, lang, sure);
}

// A few longer phrases from all over the clip, enough to tell whether the language is one the service knows.
export function probe(segs, n = 8) {
  if (segs.length <= n * 2) return []; // a short clip costs little more than the check itself; it is judged when done
  return Array.from({ length: n }, (_, i) => segs.slice(Math.floor(i * segs.length / n), Math.floor((i + 1) * segs.length / n))
    .reduce((a, b) => (Math.abs(b.end - b.start - 5) < Math.abs(a.end - a.start - 5) ? b : a)));
}

// ---------------------------------------------------------------- Estonian
// This model needs to hear whole sentences, so phrases go out together, long pauses shortened. It listens in
// windows of 30 s and can skip speech where one ends, so a piece is never longer than one window; it is cut at the
// longest pause in its second half. The answer is timed words, which are put back on the phrase they were said in.
export function packSpeech(x, segs, max = 28, gap = 0.6) {
  const pause = i => Math.min(gap, Math.max(0, segs[i].start - segs[i - 1].end)), packs = [];
  for (let from = 0; from < segs.length;) {
    const at = [0]; let len = segs[from].end - segs[from].start, to = from + 1;
    for (; to < segs.length; to++) {
      const next = len + pause(to) + segs[to].end - segs[to].start; if (next > max) break;
      at.push(len + pause(to)); len = next;
    }
    if (to < segs.length) {
      let cut = to, best = segs[to].start - segs[to - 1].end;
      for (let i = to - 1; i > from && at[i - from] > max / 2; i--) if (segs[i].start - segs[i - 1].end > best) { best = segs[i].start - segs[i - 1].end; cut = i; }
      to = cut;
    }
    const parts = segs.slice(from, to).map((seg, i) => ({ seg, at: at[i] })), last = parts[parts.length - 1];
    const audio = new Float32Array(Math.ceil((last.at + last.seg.end - last.seg.start) * SR));
    parts.forEach(({ seg, at }) => { const o = Math.round(at * SR); audio.set(x.subarray(Math.floor(seg.start * SR), Math.floor(seg.start * SR) + Math.min(audio.length - o, Math.ceil((seg.end - seg.start) * SR))), o); });
    packs.push({ audio, parts }); from = to;
  }
  return packs;
}
// words: [[start, end, text], …] in seconds of the piece
export function unpackWords(pack, words) {
  const said = pack.parts.map(() => []), at = pack.parts.map(() => []);
  for (const [a, b, text] of words) {
    const mid = (a + b) / 2, off = pack.parts.map(({ seg, at }) => Math.max(at - mid, mid - at - (seg.end - seg.start), 0));
    const i = off.indexOf(Math.min(...off)), { seg, at: from } = pack.parts[i], ws = String(text).split(/\s+/).filter(Boolean);
    said[i].push(...ws); ws.forEach((_, k) => at[i].push(+Math.min(seg.end, Math.max(seg.start, at[i][at[i].length - 1] || 0, seg.start + a - from + (b - a) * k / ws.length)).toFixed(2)));
  }
  return pack.parts.map(({ seg }, i) => ({ start: seg.start, end: seg.end, text: said[i].join(' '), at: at[i] })).filter(s => s.text); // at: when each word is said
}
// → false when our server isn't set up or has no free machine, so the browser does it instead. The browser's small
// model is slow and weak in Estonian: a clip with a lot of speech gets a clear "try again" rather than an hour of that.
const BROWSER_MAX = 600;
async function estonian(audio, segs, out, st, id, heard, good) {
  const packs = packSpeech(audio, segs); let charged = 0;
  const send = async k => {
    for (let tries = 0; ; tries++) {
      try {
        const a = k.parts[0].seg.start, b = k.parts[k.parts.length - 1].seg.end, was = heard.get(a, b), r = was ? { words: was } : await patient(signal => transcribeEstonian(wav16(k.audio), signal));
        charged += r.credits?.charged || 0; st.charged = charged; heard.set(a, b, r.words || []);
        out.push(...unpackWords(k, r.words || []));
        st.phase = 'transcribe'; st.done += k.parts.length; emit(id);
        return;
      } catch (e) { if (e.code !== 'warming' || tries >= (st.done ? 3 : 1)) throw e; } // the server sleeps between clips and takes a moment to wake
    }
  };
  if (!packs.length) return true;
  st.phase = 'warm'; emit(id);
  try { await send(packs[0]); } catch (e) { 
    if (e.code === 'not_ready') { st.phase = 'transcribe'; return false; }
    if (e.code !== 'warming') throw e;
    if (segs.reduce((n, s) => n + s.end - s.start, 0) > BROWSER_MAX) throw Object.assign(new Error('Every Estonian speech server is busy right now. Nothing was charged. Press Retry in a few minutes.'), { code: 'busy' });
    st.full = true; return false;
  }
  if (good && !good(out.map(s => s.text))) return false; // a first listen, to find out whether this is Estonian
  await pool(packs.slice(1), 2, send);
  return true;
}

// A long clip is hundreds of requests: one that fails must not throw away all the others.
async function patient(call) {
  for (let tries = 0; ; tries++) {
    try { return await overSleep(call, 8000); }
    catch (e) { if (e.lost) await online(); if (tries >= 3 || ['no_credits', 'not_ready', 'warming'].includes(e.code) || /log in/i.test(e.message)) throw e; await new Promise(r => setTimeout(r, 1500 * 2 ** tries)); }
  }
}
async function pool(items, n, fn) {
  let i = 0, err = null;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length && !err) { const it = items[i++]; try { await fn(it); } catch (e) { err = e; } }
  }));
  if (err) throw err;
}

// ---------------------------------------------------------------- audio
// → mono, 16 kHz. Decoding straight to 16 kHz keeps an hour of sound at a third of the memory it takes at 48 kHz.
async function decode16k(blob) {
  try {
    const b = await openSound(blob, () => new OfflineAudioContext(1, 1, SR));
    if (b.sampleRate === SR) {
      const x = b.getChannelData(0), n = b.numberOfChannels;
      for (let c = 1; c < n; c++) { const y = b.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += y[i]; }
      if (n > 1) for (let i = 0; i < x.length; i++) x[i] /= n;
      return x;
    }
  } catch (e) { console.warn('decoding at 16 kHz failed, trying the usual way', e.message); }
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  let buf;
  try { buf = await openSound(blob, () => ac); }
  catch (e) {
    if (await hasSound(blob).catch(() => null) === false) throw Object.assign(new Error('This clip has no sound.'), { code: 'silent' });
    throw Object.assign(new Error('This browser couldn’t open the sound of this clip.'), { code: 'sound', why: e.message });
  }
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
