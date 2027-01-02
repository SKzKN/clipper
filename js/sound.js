// Opening the sound of a clip.
// Safari, and so every browser on an iPhone, won't decode the sound of a video straight from the camera (.mov), and
// reading a whole video into memory for it is too much for a phone. So the sound alone is copied out of the file: its
// AAC frames, each with the small ADTS header that makes them a sound file any browser opens.
import { PHONE } from './util.js';
const chars = async (blob, a, b) => String.fromCharCode(...new Uint8Array(await blob.slice(a, b).arrayBuffer()));

// → AudioBuffer. ctx: makes the audio context to decode with. The clip itself is never changed.
export async function openSound(blob, ctx) {
  const whole = async () => ctx().decodeAudioData(await blob.arrayBuffer());
  const alone = async () => {
    const s = await soundOnly(blob); if (!s) throw new Error('no AAC sound found');
    const b = await ctx().decodeAudioData(s.data.buffer);
    // the encoder starts with a moment of silence that the video skips; without this the words would come late
    const drop = Math.round(Math.min(s.skip, Math.max(0, b.duration - s.length)) * b.sampleRate); if (!drop) return b;
    const out = new AudioBuffer({ length: b.length - drop, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
    for (let c = 0; c < b.numberOfChannels; c++) out.copyToChannel(b.getChannelData(c).subarray(drop), c);
    return out;
  };
  const renamed = async () => ctx().decodeAudioData(await new Blob([blob.slice(0, 8), 'mp42', blob.slice(12)]).arrayBuffer());
  const camera = await chars(blob, 4, 12) === 'ftypqt  ', why = [];
  for (const [name, open] of camera ? [['alone', alone], ['whole', whole], ['renamed', renamed]] : [['whole', whole], ['alone', alone]]) {
    try { return await open(); } catch (e) { why.push(`${name}: ${e?.name || ''} ${e?.message || e}`); }
  }
  throw new Error(why.join(' · ').slice(0, 400));
}

// The boxes an MP4 or MOV is made of
export function boxes(d, a, z) {
  const out = [];
  for (let o = a; o + 8 <= z;) {
    let size = d.getUint32(o), head = 8; if (size === 1 && o + 16 <= z) { size = Number(d.getBigUint64(o + 8)); head = 16; } if (!size) size = z - o;
    if (size < head) break;
    out.push({ type: String.fromCharCode(d.getUint8(o + 4), d.getUint8(o + 5), d.getUint8(o + 6), d.getUint8(o + 7)), a: o + head, z: Math.min(z, o + size) }); o += size;
  }
  return out;
}
// where the index of the file is → { at, size } or null
export async function findMoov(blob) {
  for (let at = 0; at + 8 <= blob.size;) {
    const d = new DataView(await blob.slice(at, at + 16).arrayBuffer()), type = await chars(blob, at + 4, at + 8);
    let size = d.getUint32(0); if (size === 1 && d.byteLength === 16) size = Number(d.getBigUint64(8)); if (!size) size = blob.size - at;
    if (size < 8 || (!at && !['ftyp', 'moov', 'wide', 'mdat', 'free', 'skip'].includes(type))) return null;
    if (type === 'moov') return { at, size };
    at += size;
  }
  return null;
}
// The first AAC track of an MP4 or MOV: where each of its frames lies and at which second of the clip it plays → or null.
// Only the index is read here, not the sound.
export async function soundIndex(blob) {
  const m = await findMoov(blob); if (!m) return null;
  const buf = await blob.slice(m.at, m.at + m.size).arrayBuffer(), d = new DataView(buf), u = new Uint8Array(buf);
  const get = (b, ...path) => path.reduce((x, t) => x && boxes(d, x.a, x.z).find(k => k.type === t), b), top = boxes(d, 8, buf.byteLength);
  for (const trak of top.filter(b => b.type === 'trak')) {
    const h = get(trak, 'mdia', 'hdlr'); if (!h || d.getUint32(h.a + 8) !== 0x736F756E) continue; // 'soun'
    const st = get(trak, 'mdia', 'minf', 'stbl'), [sd, sz, sc, tt] = ['stsd', 'stsz', 'stsc', 'stts'].map(t => get(st, t)), co = get(st, 'stco') || get(st, 'co64');
    if (!sd || !sz || !sc || !co || d.getUint32(sd.a + 12) !== 0x6D703461) continue; // 'mp4a'
    // the two bytes that say which AAC it is: in esds, descriptor 3 > 4 > 5
    let e = sd.a; while (e < sd.z && d.getUint32(e) !== 0x65736473) e++; if (e + 12 > sd.z) continue;
    e += 8; const tag = () => { const t = u[e++]; while (u[e] & 128) e++; e++; return t; };
    if (tag() !== 3) continue; e += 3; if (tag() !== 4) continue; e += 13; if (tag() !== 5) continue;
    const type = u[e] >> 3, rate = (u[e] & 7) << 1 | u[e + 1] >> 7, ch = u[e + 1] >> 3 & 15; if (type < 1 || type > 4 || rate > 12 || !ch || ch > 7) continue;
    const n = d.getUint32(sz.a + 8), fixed = d.getUint32(sz.a + 4), nsc = d.getUint32(sc.a + 4), nco = d.getUint32(co.a + 4), at = new Float64Array(n), size = new Uint32Array(n);
    let i = 0, k = 0;
    for (let c = 0; c < nco && i < n; c++) {
      while (k + 1 < nsc && d.getUint32(sc.a + 8 + (k + 1) * 12) <= c + 1) k++;
      let o = co.type === 'co64' ? Number(d.getBigUint64(co.a + 8 + c * 8)) : d.getUint32(co.a + 8 + c * 4);
      for (const to = Math.min(n, i + d.getUint32(sc.a + 12 + k * 12)); i < to; i++) { at[i] = o; o += size[i] = fixed || d.getUint32(sz.a + 12 + i * 4); }
    }
    if (!i) continue;
    const mh = get(trak, 'mdia', 'mdhd'), long = u[mh.a] === 1, scale = d.getUint32(mh.a + (long ? 20 : 12)), all = (long ? Number(d.getBigUint64(mh.a + 24)) : d.getUint32(mh.a + 16)) / scale;
    const el = get(trak, 'edts', 'elst'), start = el && u[el.a] === 0 && d.getUint32(el.a + 4) === 1 ? d.getInt32(el.a + 12) : 0, skip = start > 0 ? start / scale : 0, mv = top.find(b => b.type === 'mvhd');
    return { blob, n: i, at, size, type, rate, ch, skip, length: all - skip, scale, d, tt, edits: editsOf(d, el, d.getUint32(mv.a + (u[mv.a] === 1 ? 20 : 12)), scale) };
  }
  return null;
}
// Frames a to b, each with the small header that makes them a sound file
async function frames({ blob, at, size, type, rate, ch }, a, b) {
  let total = 0; for (let i = a; i < b; i++) total += size[i] + 7;
  const data = new Uint8Array(total);
  for (let i = a, w = 0; i < b;) {
    let to = i + 1; while (to < b && to - i < 5000 && at[to] === at[to - 1] + size[to - 1]) to++; // those that lie side by side are read at once
    const chunk = new Uint8Array(await blob.slice(at[i], at[to - 1] + size[to - 1]).arrayBuffer());
    for (let r = 0; i < to; i++) {
      const s = size[i], l = s + 7; data.set([255, 241, (type - 1) << 6 | rate << 2 | ch >> 2, (ch & 3) << 6 | l >> 11, l >> 3 & 255, (l & 7) << 5 | 31, 252], w);
      data.set(chunk.subarray(r, r + s), w + 7); r += s; w += l;
    }
  }
  return data;
}
// A file can say that only a part of a track is played, or several one after the other (a clip that was cut and joined without making it anew).
// el: that list · v1: how it is written · movie, scale: ticks per second of the file and of the track → [{ from, at, long }], in seconds: from second
// `from` of the clip on, `long` seconds are played that begin at second `at` of the track
export function editsOf(d, el, movie, scale) {
  const v1 = el && d.getUint8(el.a) === 1, out = []; let from = 0;
  for (let i = 0, n = el ? d.getUint32(el.a + 4) : 0; i < n; i++) {
    const [long, at] = v1 ? [Number(d.getBigUint64(el.a + 8 + i * 20)), Number(d.getBigInt64(el.a + 16 + i * 20))] : [d.getUint32(el.a + 8 + i * 12), d.getInt32(el.a + 12 + i * 12)];
    if (at >= 0) out.push({ from, at: at / scale, long: long / movie }); from += long / movie; // at < 0: nothing for so long, because the other track begins earlier
  }
  if (!out.length) out.push({ from, at: 0, long: Infinity }); else if (out.length === 1) out[0].long = Infinity; // the end is known from the clip
  return out;
}
// The second of the track at which each frame begins, and the last one ends → or null when the index is broken
const HZ = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
function findStarts({ n, d, tt, scale }) {
  const out = new Float64Array(n + 1); let i = 0, t = 0;
  for (let k = 0; k < d.getUint32(tt.a + 4) && i < n; k++) for (let j = d.getUint32(tt.a + 8 + k * 8); j && i < n; j--) { out[i++] = t / scale; t += d.getUint32(tt.a + 12 + k * 8); }
  out[n] = t / scale; return i < n ? null : out;
}
const startsOf = x => x.starts ??= (x.tt && findStarts(x)) || false;
// A part of a clip's sound, opened by itself → { buffer, at }, at: the second of the clip at which the buffer begins; or null when the
// sound in it does not run evenly (a hole, or a recorder whose clock went a little wrong): then smaller parts have to do
export async function openPart(x, from, to, ctx) {
  const parts = []; for (const e of x.edits) if (x.edits.length === 1 || (e.from < to && e.from + e.long > from)) { const p = await openRun(x, e, Math.max(from, x.edits.length === 1 ? from : e.from), Math.min(to, e.from + e.long), ctx); if (!p) return null; parts.push([e, p]); }
  if (x.edits.length === 1 || !parts.length) return parts[0]?.[1] || null;
  const { sampleRate: sr, numberOfChannels: ch } = parts[0][1].buffer, n = Math.ceil((to - from) * sr), out = new AudioBuffer({ length: n, numberOfChannels: ch, sampleRate: sr }); // joined: each where it belongs
  for (const [e, p] of parts) { const a = Math.max(0, Math.round((Math.max(from, e.from, p.at) - from) * sr)), skip = Math.max(0, Math.round((from - p.at) * sr) + a), m = Math.min(n, Math.round((e.from + e.long - from) * sr)) - a; for (let c = 0; c < ch && m > 0; c++) out.copyToChannel(p.buffer.getChannelData(Math.min(c, p.buffer.numberOfChannels - 1)).subarray(skip, skip + m), c, a); }
  return { buffer: out, at: from };
}
// … within one run of the track; from, to: seconds of the clip
async function openRun(x, e, from, to, ctx) {
  const t = startsOf(x), shift = e.from - e.at; if (!t) return null; from -= shift; to -= shift;
  let a = 0, b = x.n; for (let z = x.n; a < z;) { const m = (a + z + 1) >> 1; if (t[m] <= from) a = m; else z = m - 1; }
  for (let z = a; z < b;) { const m = (z + b) >> 1; if (t[m] >= to) b = m; else z = m + 1; }
  a = Math.max(0, a - 3); b = Math.min(x.n, b + 2); // a frame needs the ones before it to sound right
  const secs = (b - a) * 1024 / HZ[x.rate]; if (to - from > 0.3 && Math.abs(t[b] - t[a] - secs) > 0.02) return null;
  const buffer = await ctx.decodeAudioData((await frames(x, a, b)).buffer);
  return { buffer, at: shift + t[a] + Math.max(0, secs - buffer.duration) }; // what a browser leaves out, it leaves out at the beginning
}
// → { data: Uint8Array, skip, length } (seconds), or null
export async function soundOnly(blob) {
  const x = await soundIndex(blob); return x && { data: await frames(x, 0, x.n), skip: x.skip, length: x.length };
}

// Is there a sound track in the file at all? → true, false, or null when this kind of file can't be told
export async function hasSound(blob) {
  const head = new DataView(await blob.slice(0, 12).arrayBuffer()); if (head.byteLength < 12) return null;
  if (head.getUint32(0) === 0x1A45DFA3) return /A_(OPUS|VORBIS|AAC|MPEG|PCM|FLAC|AC3)/.test(new TextDecoder('latin1').decode(await blob.slice(0, 65536).arrayBuffer())); // WebM
  const m = await findMoov(blob); if (!m) return null;
  return /hdlr[^]{8}soun/.test(new TextDecoder('latin1').decode(await blob.slice(m.at, m.at + m.size).arrayBuffer()));
}

// ---------------------------------------------------------------- the sound of an export
// A player in the page starts a little late, each time differently, and in Safari it can stop for a moment after it has started. So for an
// export the sound of every clip is read out of its file and put on the sound card's own clock, exactly where it belongs, and the picture
// goes by that clock too. A sound that can't be read this way stays with its player.
const AHEAD = PHONE ? 60 : 180, WHOLE = PHONE ? 240 : 900, LONG = 30, SOFT = 0.004; // seconds: read in advance · the longest sound opened in one piece · the longest part · the soft edge at a cut
export const STILL = 250;
// falls silent within a few thousandths of a second, so that nothing clicks
const hush = p => { if (!p?.node) return; const { node, gain } = p, t = gain.context.currentTime; p.node = p.gain = null; try { gain.gain.cancelScheduledValues(t); gain.gain.setTargetAtTime(0, t, SOFT / 2); node.stop(t + SOFT * 5); } catch {} };
let quiet; const QUIET = () => quiet ||= new OfflineAudioContext(1, 1, 48000); // opens sounds before there is a sound card to play them on
export class Placed {
  // file(mediaId) → its Blob · out(trackId) → where the sound of that track goes
  constructor(ac, file, out) { Object.assign(this, { ac, file, out, open: new Map(), bits: [], parts: new Map(), bad: new Set(), queue: null, zero: null, now: 0, still: 0, saw: Infinity, looked: false }); }
  has(c) { return c.type === 'audio' && this.open.has(c.mediaId) && !this.bad.has(c.id) && (c.speed || 1) === 1; }
  // How a clip's sound is opened: a function (from, to) → { buffer, at }; or nothing when it has to stay with its player
  async way(id, secs) {
    try {
      const blob = await this.file(id), x = blob && await soundIndex(blob), dec = () => this.ac || QUIET(); if (!blob) return;
      if (x && startsOf(x)) { x.d = x.tt = null; return (a, b) => openPart(x, a, b, dec()).catch(async () => { x.blob = await this.file(id); return openPart(x, a, b, dec()); }); } // after a sleep a phone may ask to have the file handed over anew
      if (secs(id) <= this.whole() && blob.size < this.whole() * 5e5) { const buffer = await openSound(blob, dec); return async () => ({ buffer, at: 0 }); }
    } catch (e) { console.warn('this sound stays with its player', e?.message); }
    return null;
  }
  whole() { return WHOLE; }
  // Looks into the files. secs(mediaId) → how long each is
  async look(clips, secs) {
    const open = new Map();
    for (const id of new Set(clips.map(c => c.mediaId))) { const way = await this.way(id, secs); if (way) open.set(id, way); }
    this.looked = true; if (this.zero !== null) return; // nobody waited for it: the players are at work already
    this.open = open; this.take(clips);
  }
  // The clips that sound. Called again when the edit has changed: what is gone falls silent, what is new is read.
  take(clips) {
    const all = new Map(clips.filter(c => !c.disabled && this.has(c)).map(c => [[c.id, c.mediaId, c.in, c.start, c.duration, c.trackId].join(), c]));
    const had = new Set(this.bits.map(b => b.key)); this.bits = this.bits.filter(b => all.has(b.key) || (hush(this.parts.get(b.id)), this.parts.delete(b.id), false));
    for (const [key, c] of all) if (!had.has(key)) for (let a = 0; a < c.duration; a += LONG) this.bits.push({ id: key + ' ' + a, key, c: { ...c }, loud: c.volume ?? 1, in: c.in + a, start: c.start + a, duration: Math.min(LONG, c.duration - a) });
    for (const b of this.bits) { const v = all.get(b.key).volume ?? 1; if (v === (b.loud ?? 1)) continue; b.loud = v; this.parts.get(b.id)?.loud?.gain.setTargetAtTime(v, this.ac.currentTime, 0.02); }
    this.bits.sort((a, b) => a.start - b.start); this.read();
  }
  // Reads what is needed in the next while, the nearest first, and lets go of what has been
  next() { return this.bits.find(b => !this.parts.has(b.id) && !this.bad.has(b.c.id) && this.near(b)); }
  near(b) { return b.start < this.now + AHEAD && b.start + b.duration > this.now - 1; }
  past(b) { return b.start + b.duration < this.now - 1; }
  read() {
    for (const b of this.bits) if (this.past(b)) this.parts.delete(b.id);
    if (!this.queue && this.next()) this.queue = (async () => {
      for (let b; (b = this.next());) {
        let p, lost = false; try { p = await this.open.get(b.c.mediaId)(b.in, b.in + b.duration + SOFT); } catch { lost = true; }
        const i = this.bits.indexOf(b), half = b.duration / 2; if (i < 0) continue; // the edit has changed meanwhile
        if (p) { this.parts.set(b.id, p); this.place(b, p); }
        else if (!lost && half > 0.1) this.bits.splice(i, 1, { ...b, id: b.id + '<', duration: half }, { ...b, id: b.id + '>', in: b.in + half, start: b.start + half, duration: half });
        else {
          console.warn('a part of the sound can’t be read: its clip stays with its player'); this.bad.add(b.c.id);
          for (const o of this.bits) if (o.key === b.key) { hush(this.parts.get(o.id)); this.parts.delete(o.id); }
        }
      }
    })().finally(() => { this.queue = null; });
  }
  // Is everything for the first while at hand? Does the sound card run: has its clock moved since it was last asked?
  ready() { this.read(); return this.looked && !this.queue; }
  runs() { const a = this.ac.currentTime, moves = a > this.saw; this.saw = a; return moves && a > 0.05 && this.ac.state === 'running'; }
  // The clock begins: it is second t of the edit now (before 0: the edit begins that much later)
  start(t) {
    for (const p of this.parts.values()) hush(p);
    this.zero = this.ac.currentTime - t; this.now = t; this.card = null; this.still = 0; this.tick = performance.now();
    this.read(); for (const b of this.bits) this.place(b, this.parts.get(b.id));
  }
  place(b, p) {
    if (this.zero === null || !p || p.node) return;
    const when = this.zero + b.start, stop = when + b.duration, from = Math.max(when + Math.max(0, p.at - b.in), this.ac.currentTime + 0.005); if (from >= stop) return;
    const s = p.node = this.ac.createBufferSource(), g = p.gain = this.ac.createGain(), l = g.gain, loud = p.loud = this.ac.createGain(); loud.gain.value = b.loud; s.buffer = p.buffer; s.connect(g); g.connect(loud); loud.connect(this.out(b.c.trackId));
    l.setValueAtTime(0, from); l.linearRampToValueAtTime(1, from + SOFT); l.setValueAtTime(1, stop); l.linearRampToValueAtTime(0, stop + SOFT); // each part melts into the next: no click
    s.start(from, Math.max(0, b.in + from - when - p.at), stop + SOFT - from);
  }
  stop() { this.zero = null; this.now = this.still = 0; for (const p of this.parts.values()) hush(p); }
  // The second of the edit that sounds now; t: the second it would be by the page's own clock. The card's clock moves in steps, so it is
  // followed softly. Should it stand still (this.still: for how many ms; a call, headphones gone), the page's clock goes on alone.
  time(t) {
    const a = this.ac.currentTime, now = performance.now(), since = now - this.tick; this.tick = now;
    if (a !== this.card) { this.card = a; this.still = 0; } else if ((this.still += since) > STILL) return this.now = t;
    const q = a - this.zero; this.now = Math.abs(q - t) > 0.12 ? q : t + (q - t) * 0.1;
    this.read(); return this.now;
  }
}

// ---------------------------------------------------------------- the sound of an export that is not played
// The same parts, put together without a sound card and faster than they sound (js/frames.js). A clip that runs faster or slower keeps
// its voice, as it does in a player.
export const HEAR = 48000;
export class Mixed extends Placed {
  constructor(file) { super(null, file, id => this.outs[id]); this.outs = {}; this.until = 0; }
  has(c) { return c.type === 'audio' && this.open.has(c.mediaId) && !this.bad.has(c.id); }
  near(b) { return b.start < this.until && b.start + b.duration > this.now; }
  past(b) { return b.start + b.duration < this.now; }
  take(clips) {
    const plain = clips.filter(c => (c.speed || 1) === 1); super.take(plain);
    for (const c of clips) if (!c.disabled && !plain.includes(c) && this.has(c)) { // in pieces that are each opened and stretched by themselves
      const open = this.open.get(c.mediaId), v = c.speed, key = 'x' + c.id; this.open.set(key, async (a, b) => { // a, b: as if the clip ran at its usual speed from c.in on
        const from = c.in + (a - c.in) * v, p = await open(Math.max(0, from - 0.1), c.in + (b - c.in) * v + 0.1); if (!p) return null;
        const skip = Math.round((from - p.at) * p.buffer.sampleRate); return { buffer: stretch(p.buffer, Math.max(0, skip), v, b - a), at: a + Math.max(0, -skip) / p.buffer.sampleRate / v };
      });
      for (let a = 0; a < c.duration; a += LONG) this.bits.push({ id: key + ' ' + a, key, c: { ...c, mediaId: key }, loud: c.volume ?? 1, in: c.in + a, start: c.start + a, duration: Math.min(LONG, c.duration - a) });
    }
  }
  // Seconds a to b of the edit. pre: it begins that much earlier, and what that gives is thrown away. wires(ac, at, from, to) → the way out of each
  // track, { id: AudioNode }; at(t) → when second t of the edit is there
  async part(a, b, pre, wires) {
    this.stop(); this.ac = null; this.now = a - pre; this.until = b; this.read(); while (this.queue) { await this.queue; this.read(); }
    if (this.bad.size) throw Object.assign(new Error('a sound can’t be read by itself'), { never: true });
    const ac = this.ac = new OfflineAudioContext(2, Math.round((b - a + pre) * HEAR), HEAR); this.outs = wires(ac, t => Math.max(0, t - a + pre), a - pre, b);
    this.start(a - pre); const all = await ac.startRendering(); this.stop(); this.ac = null;
    const from = Math.round(pre * HEAR), out = new AudioBuffer({ length: all.length - from, numberOfChannels: 2, sampleRate: HEAR }); for (let c = 0; c < 2; c++) out.copyToChannel(all.getChannelData(c).subarray(from), c); return out;
  }
  rest() { this.stop(); this.parts.clear(); this.bits = []; this.open.clear(); }
}
// Faster or slower without changing the voice: short pieces of the sound are laid over each other, each moved a little to where it goes on
// best from the one before (WSOLA). from: the sample to begin with · v: how much faster · secs: how long the result is
function stretch(buf, from, v, secs) {
  const sr = buf.sampleRate, n = Math.ceil(secs * sr), H = Math.round(sr * 0.015), far = Math.round(sr * 0.01), C = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c)), len = buf.length, mono = C.length > 1 ? C[0].map((x, i) => x + C[1][i]) : C[0];
  const out = new AudioBuffer({ length: n, numberOfChannels: C.length, sampleRate: sr }), O = C.map((_, c) => out.getChannelData(c)); let was = from; // was: what would have come next
  for (let k = 0; k * H < n; k++) {
    const goal = Math.round(from + k * H * v); let best = goal, most = -Infinity;
    if (k) for (let d = -far; d <= far; d += 4) { let s = 0; const q = goal + d; if (q < 0) continue; for (let i = 0; i < H; i += 4) s += (mono[q + i] || 0) * (mono[was + i] || 0); if (s > most) { most = s; best = q; } }
    for (let c = 0; c < C.length; c++) for (let i = 0, o = k * H; i < H && o < n; i++, o++) { const w = k ? i / H : 1; O[c][o] = (C[c][best + i] || 0) * w + (C[c][was + i] || 0) * (1 - w); }
    was = best + H; if (was >= len) break;
  }
  return out;
}

// ---------------------------------------------------------------- the sound while playing in the app
// The same for playing. In Safari's engine a player of sound comes up to 0.4 s late, and moving it forward makes it late again: the sound
// stuttered at every cut, and in long shots too. Here all has to start at a tap, so what comes next is read while nothing plays.
// An iPhone whose page can't ask for it would be silent with its switch on silent: there the sound stays with the players.
export const LIVE = typeof OfflineAudioContext === 'function' && (!/iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform)) || !!navigator.audioSession);
export class Live extends Placed {
  constructor(file, out) { super(null, file, out); this.found = new Map(); this.asked = new Set(); this.looking = 0; this.all = true; this.began = 0; }
  whole() { return 120; } // a sound that can only be opened whole stays in memory for as long as the project is open
  near(b) { return this.all || super.near(b); }
  past(b) { return !this.all && (super.past(b) || b.start > this.now + 2 * AHEAD); }
  // t: where playing would begin. Clips already looked into are not looked into again
  async look(clips, secs, t) {
    this.looking++;
    for (const id of new Set(clips.map(c => c.mediaId))) {
      if (this.asked.has(id)) continue; this.asked.add(id);
      const way = await this.way(id, secs); if (way) this.found.set(id, way); else if (way === undefined) this.asked.delete(id); // it is not on this device yet
    }
    this.looking--; if (this.zero !== null) return; // it plays already; from the next time on
    this.now = t; this.take(clips);
  }
  take(clips) {
    if (this.zero === null) this.open = new Map(this.found);
    this.all = clips.reduce((n, c) => n + (c.type === 'audio' && !c.disabled ? c.duration : 0), 0) <= AHEAD * 1.5; // a short video is kept whole, so it can start again at once
    super.take(clips);
  }
  // Are there clips whose sound may be readable, but has not been looked into to the end?
  lacks(clips) { return clips.some(c => c.type === 'audio' && !c.disabled && !this.found.has(c.mediaId) && (this.looking || !this.asked.has(c.mediaId))); }
  // The tap on play, then asked at every picture: is there still something to wait for, a file, the sound card or the first words? Not for long.
  begin(ac, t) { this.ac = ac; this.now = t; this.began = performance.now(); this.saw = Infinity; this.read(); }
  waits(t) { return performance.now() - this.began < 500 && (this.looking || !this.runs() || this.bits.some(b => t >= b.start && t < b.start + b.duration && !this.parts.has(b.id) && !this.bad.has(b.c.id))); }
  // When the card has stood still and runs again, all is placed anew from here
  time(t) { if (this.still > STILL && this.ac.currentTime !== this.card) { this.start(t); return t; } return super.time(t); }
  rest() { this.stop(); this.parts.clear(); this.bits = []; }
}
