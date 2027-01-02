// The export, picture by picture.
//
// A recording of the video while it plays (js/export.js) is only as good as the computer is fast: where a player was not ready at a
// cut, a frozen picture or the small still of the clip went into the file. Here nothing plays. Every picture of the video is asked
// for in turn, the clips it needs are decoded up to exactly that moment, it is drawn, and it goes into the file; the sound is put
// together by itself. So the file is the same on every computer, and a slow one only takes longer. Not every browser can do this,
// and not every clip can be read this way: then an error with never = true says so, and the video is recorded after all.
import { end, mediaOf, mediaStore, roleTrack, timelineDuration } from './store.js';
import { clamp, PHONE, SAFARI } from './util.js';
import { filmIndex } from './pictures.js';
import { Mixed, HEAR } from './sound.js';
import { scheduleRange, musicLevel } from './music.js';
import { themeFonts } from './captions.js';
import { fontsReady } from './graphics.js';
import { brandLogo } from './design.js';
import { isDrawn, warm } from './drawn.js';

const nap = ms => new Promise(r => setTimeout(r, ms));
const never = why => Object.assign(new Error(why), { never: true });
// Lets the page breathe: a click on “Cancel” gets its turn. Unlike a timer it is not slowed down in a tab that nobody looks at.
const breath = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
// Waits for a decoder or an encoder to say something. When it has been silent for long it is given up. Counted in turns and not by
// the clock, so that a phone that slept in between is not taken for one that hangs.
class Bell {
  constructor(what, turns = 100) { Object.assign(this, { what, turns, n: 0, go: null }); }
  ring() { this.n = 0; this.go?.(); }
  async wait() { await new Promise(r => { const t = setTimeout(r, 250); this.go = () => { clearTimeout(t); r(); }; }); this.go = null; if (++this.n > this.turns) throw new Error(`${this.what} stopped answering`); }
}

// ---------------------------------------------------------------- the pictures of a clip, one after the other
const AHEAD = PHONE ? 3 : 8, SKIP = PHONE ? 6 : 24; // how many pictures are under way at once: to be shown, and on the way to the first one. One of a 4K clip takes up to 25 MB, and a phone has little
const SIDE = PHONE ? 1920 : 3840; // no picture is kept larger than this
const READ = PHONE ? 1e6 : 4e6; // bytes of the file read at a time
// Which picture is shown when: { when: seconds of the clip, what: the number of the picture }, one after the other
function shownOf({ n, pts, scale, edits }) {
  const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => pts[a] - pts[b]), when = [], what = [];
  for (const e of edits) for (let k = 0; k < n; k++) {
    const at = pts[order[k]] / scale - e.at, last = k + 1 === n || pts[order[k + 1]] / scale - e.at > 1e-5; if (at >= e.long - 1e-5) break; if (at <= 0 && !last) continue;
    when.push(e.from + Math.max(0, at)); what.push(order[k]);
  }
  return { when, what, long: (pts[order[n - 1]] - pts[order[0]]) / scale / Math.max(1, n - 1) };
}
class Reel {
  constructor(id, blob, x, soft) {
    Object.assign(this, { id, blob, x, soft, dec: null, got: [], spare: null, next: 0, fed: 0, out: 0, on: -1, want: 0, depth: AHEAD, error: null, data: null, bell: new Bell('the decoder') });
    if (!x.shown) x.shown = shownOf(x);
    this.el = document.createElement('canvas'); this.cx = this.el.getContext('2d', { alpha: false }); // takes the place of a player: whoever draws it asks for videoWidth
  }
  us(i) { return Math.round(this.x.pts[i] / this.x.scale * 1e6); }
  // Which picture is on screen at second t of the clip (its place in the order they are shown in). step: seconds of the clip from one picture of
  // the video to the next, when it goes on from the one before. Where the two meet on the edge between two pictures, a hair would decide each time
  // anew, and the motion would jerk; so as long as it is right within a quarter of a picture, it goes on evenly.
  find(t, step) {
    const { when, long } = this.x.shown, n = when.length; let a = 0, z = n - 1; while (a < z) { const m = (a + z + 1) >> 1; if (when[m] <= t + 1e-5) a = m; else z = m - 1; }
    const s = Math.round(step / long), b = this.place + s;
    return step && s >= 1 && Math.abs(step / long - s) < 0.02 && b < n && when[b] <= t + long / 4 && (b + 1 >= n || when[b + 1] > t - long / 4) ? b : a;
  }
  // the last picture before it that can be opened by itself
  key(i) { const { keys, pts } = this.x; return keys.findLast(k => pts[k] <= pts[i]) ?? keys[0]; }
  // Can this one go on to second t without starting anew?
  goesOn(t) { return this.follows(this.x.shown.what[this.find(t)]); }
  follows(i) { return this.dec?.state === 'configured' && !this.error && this.on >= 0 && this.us(i) >= this.us(this.on) && this.key(i) <= this.next; }
  begin(from) {
    this.drop(); this.error = null;
    if (!this.dec || this.dec.state === 'closed') this.dec = new VideoDecoder({
      output: f => { this.out++; if (f.timestamp < this.want - 500) { this.spare?.close(); this.spare = f; } else this.got.push(f); this.bell.ring(); },
      error: e => { this.error = e; this.bell.ring(); },
    }); else this.dec.reset();
    this.dec.configure({ ...this.x.conf, ...(this.soft ? { hardwareAcceleration: 'prefer-software' } : {}) });
    this.start = this.next = from; this.fed = this.out = 0; this.on = -1; this.over = this.flushing = false; this.depth = AHEAD;
  }
  drop() { for (const f of this.got) f.close(); this.got = []; this.spare?.close(); this.spare = null; }
  has(i) { const a = this.x.at[i], d = this.data; return d && a >= d.a && a + this.x.size(i) <= d.a + d.u.length; }
  async read(i) { const a = this.x.at[i]; this.data = { a, u: new Uint8Array(await this.blob.slice(a, a + Math.max(READ, this.x.size(i))).arrayBuffer()) }; if (!this.has(i)) throw new Error('the clip ends too early'); }
  room() { const far = this.next < this.x.n && this.us(this.next) < this.want, way = this.fed - this.out; return far ? way < Math.max(SKIP, this.depth) : way + this.got.length < this.depth; }
  // hands the decoder what is at hand; false when the next part of the file has to be read first
  feed() {
    const { x } = this;
    while (this.next < x.n && this.room()) {
      const i = this.next; if (i > this.start && x.pts[i] < x.pts[this.start]) { this.next++; continue; } // shown before the picture it started from, and may lean on one that was not read
      if (!this.has(i)) return false;
      const a = x.at[i] - this.data.a; this.dec.decode(new EncodedVideoChunk({ type: i === this.start || this.isKey(i) ? 'key' : 'delta', timestamp: this.us(i), data: this.data.u.subarray(a, a + x.size(i)) }));
      this.next++; this.fed++;
    }
    if (this.next >= x.n && !this.flushing) { this.flushing = true; const d = this.dec, turn = this.start; d.flush().then(() => { if (this.dec === d && this.start === turn) { this.over = true; this.bell.ring(); } }, () => {}); }
    return true;
  }
  isKey(i) { return (this.x.isKey ||= new Set(this.x.keys)).has(i); }
  // Puts the picture of second t on this.el
  async to(t, step) {
    const place = this.find(t, step), i = this.x.shown.what[place]; this.place = place; if (i === this.on && !this.error) return;
    const on = this.follows(i), want = this.want = this.us(i); if (!on) this.begin(this.key(i));
    for (this.bell.n = 0; ;) {
      if (this.error) throw this.error;
      while (this.got.length && this.got[0].timestamp < want - 500) { this.spare?.close(); this.spare = this.got.shift(); }
      const f = this.got[0];
      if (f && f.timestamp <= want + 500) { this.got.shift(); this.paint(f); f.close(); break; }
      if (f || this.over) { const g = this.spare || f; if (!g) throw new Error('a clip gave no picture'); this.paint(g); break; } // that one can't be opened: its neighbour
      if (!this.feed()) { await this.read(this.next); continue; }
      const out = this.out; await this.bell.wait();
      if (out === this.out && !this.dec?.decodeQueueSize) this.depth += 4; // it wants to see more before it gives the first one
    }
    this.on = i; if (!this.over) this.feed();
  }
  paint(f) {
    const { turn, wide } = this.x, r = f.visibleRect, k = Math.min(1, SIDE / Math.max(r.width * wide, r.height)), W = r.width * wide * k, H = r.height * k, side = turn % 2 !== 0, w = Math.round(side ? H : W), h = Math.round(side ? W : H), { el, cx } = this;
    if (el.width !== w || el.height !== h) { el.width = el.videoWidth = w; el.height = el.videoHeight = h; el.readyState = 4; }
    cx.setTransform(1, 0, 0, 1, 0, 0); if (turn) { cx.translate(w / 2, h / 2); cx.rotate(turn * Math.PI / 2); cx.translate(-W / 2, -H / 2); } cx.drawImage(f, 0, 0, side ? W : w, side ? H : h);
  }
  close() { this.drop(); if (this.dec && this.dec.state !== 'closed') this.dec.close(); this.dec = this.data = null; this.el.width = this.el.height = 0; }
}

// ---------------------------------------------------------------- the clips on screen
const filmed = (p, c) => !c.disabled && (c.type === 'video' || (c.type === 'graphic' && !!c.mediaId && mediaOf(p, c.mediaId)?.type === 'video'));
class Shots {
  constructor(p, soft) { Object.assign(this, { p, soft, files: new Map(), reels: [], last: -1 }); this.hidden = new Set(p.tracks.filter(t => t.hidden).map(t => t.id)); }
  async open() {
    for (const id of new Set(this.p.clips.filter(c => filmed(this.p, c) && !this.hidden.has(c.trackId)).map(c => c.mediaId))) {
      const blob = await mediaStore.get(id); if (!blob) continue; // it is offline, and is shown as that
      const x = await filmIndex(blob); if (!x) throw never('a clip can’t be read picture by picture');
      this.files.set(id, { blob, x });
    }
  }
  at(t) { // a transition still shows the end of the shot before
    const now = this.p.clips.filter(c => this.files.has(c.mediaId) && filmed(this.p, c) && !this.hidden.has(c.trackId) && t >= c.start && t < end(c));
    for (const c of [...now]) if (c.type === 'video' && c.transition?.type && c.transition.type !== 'cut' && t - c.start < c.transition.duration) { const b = this.p.clips.find(x => x !== c && x.type === 'video' && !x.disabled && x.trackId === c.trackId && Math.abs(end(x) - c.start) < 0.05 && this.files.has(x.mediaId)); if (b) now.push(b); }
    return now;
  }
  async to(t) {
    const now = this.at(t), busy = new Set(now.map(c => c.id));
    await Promise.all(now.map(c => {
      const at = Math.max(0, (c.in || 0) + (t - c.start) * (c.speed || 1)); let r = this.reels.find(r => r.clip === c.id);
      if (!r) { // after a cut in the same clip the one that was at work only has to go on
        const idle = this.reels.filter(r => !busy.has(r.clip) && r.id === c.mediaId); r = idle.find(r => r.goesOn(at)) || idle[0];
        if (!r) this.reels.push(r = new Reel(c.mediaId, this.files.get(c.mediaId).blob, this.files.get(c.mediaId).x, this.soft)); r.clip = c.id;
      }
      const on = r.used === this.last && r.was === c.id; r.used = t; r.was = c.id; return r.to(at, on ? (t - this.last) * (c.speed || 1) : 0);
    }));
    this.last = t;
    for (const r of this.reels.filter(r => !busy.has(r.clip)).sort((a, b) => b.used - a.used).slice(PHONE ? 0 : 2)) { r.close(); this.reels.splice(this.reels.indexOf(r), 1); }
  }
  of(c) { return this.reels.find(r => r.clip === c.id && r.on >= 0)?.el; }
  close() { for (const r of this.reels) r.close(); this.reels = []; }
}

// ---------------------------------------------------------------- the sound
const LONG = 30, AAC = 1024, TALK = { codec: 'mp4a.40.2', sampleRate: HEAR, numberOfChannels: 2 }, SAYS = new Uint8Array([0x11, 0x90]); // SAYS: AAC-LC, 48000, stereo, as a decoder wants to hear it
// An AAC encoder begins with a moment of silence, each browser's with another one, and the file has to say how long it is or the
// sound comes late. So a short chirp goes there and back first. → samples
async function headStart(config) {
  const N = HEAR / 4, at = HEAR / 10, L = 480, data = new Float32Array(N * 2); for (let i = 0; i < L; i++) data[at + i] = data[N + at + i] = Math.sin(i * i * 0.0008) * Math.sin(Math.PI * i / L) * 0.8;
  const packs = [], heard = []; let bad = null, enc, dec;
  try {
    enc = new AudioEncoder({ output: c => packs.push(c), error: e => { bad = e; } }); enc.configure(config); const a = new AudioData({ format: 'f32-planar', sampleRate: HEAR, numberOfFrames: N, numberOfChannels: 2, timestamp: 0, data }); enc.encode(a); a.close(); await enc.flush();
    dec = new AudioDecoder({ output: a => { const b = new Float32Array(a.numberOfFrames); a.copyTo(b, { planeIndex: 0, format: 'f32-planar' }); heard.push(b); a.close(); }, error: e => { bad = e; } }); dec.configure({ ...TALK, description: SAYS }); for (const c of packs) dec.decode(c); await dec.flush();
  } finally { for (const x of [enc, dec]) if (x && x.state !== 'closed') x.close(); }
  if (bad) throw bad;
  const all = new Float32Array(heard.reduce((n, b) => n + b.length, 0)); let n = 0; for (const b of heard) { all.set(b, n); n += b.length; }
  let best = 0, most = 0; for (let d = 0; d < 4800 && at + d + L < n; d++) { let s = 0; for (let i = 0; i < L; i++) s += data[at + i] * all[at + d + i]; if (s > most) { most = s; best = d; } }
  if (most < 10) throw new Error('the sound encoder gives nothing back'); return best;
}
async function soundOf(p, secs, check, onPart) {
  const config = { ...TALK, bitrate: 192000 }; if (!(await AudioEncoder.isConfigSupported(config).catch(() => null))?.supported) throw never('no encoder for the sound');
  const delay = await headStart(config), tracks = p.tracks.filter(t => t.kind === 'audio'), solo = tracks.some(t => t.solo), loud = t => (t.mute || (solo && !t.solo) ? 0 : t.volume ?? 1);
  const mt = roleTrack(p, 'music'), mc = mt && p.settings.music?.on ? p.clips.find(c => c.trackId === mt.id && c.type === 'music' && !c.disabled) : null, clips = p.clips.filter(c => c.type === 'audio' && !c.disabled);
  const mix = new Mixed(id => mediaStore.get(id)); await mix.look(clips, id => mediaOf(p, id)?.duration || Infinity);
  if (clips.some(c => !mix.has(c) && mediaOf(p, c.mediaId)?.hasAudio !== false)) for (const id of new Set(clips.filter(c => !mix.has(c)).map(c => c.mediaId))) if (await mediaStore.get(id)) throw never('a sound can’t be read by itself');
  const wires = (ac, at, a, b) => {
    const all = ac.createGain(), outs = {}; all.gain.value = p.masterVolume ?? 1; all.connect(ac.destination);
    for (const t of tracks) { const g = outs[t.id] = ac.createGain(); g.gain.value = loud(t); g.connect(all); }
    if (mc && outs[mc.trackId] && a < end(mc) && b > mc.start) {
      const g = ac.createGain(), S = p.settings.music, level = t => { const lt = t - mc.start; return (S.volume ?? 0.6) * (mc.volume ?? 1) * clamp(lt / 0.8, 0, 1) * clamp((mc.duration - lt) / 1.5, 0, 1) * musicLevel(S, t); }; g.connect(outs[mc.trackId]);
      g.gain.setValueAtTime(level(a), 0); for (let t = a + 0.05; t < b; t += 0.05) g.gain.linearRampToValueAtTime(level(t), at(t));
      scheduleRange(ac, g, at(mc.start), Math.max(0, a - mc.start), Math.min(mc.duration, b - mc.start), S);
    }
    return outs;
  };
  const pile = new Pile(Math.round(HEAR / AAC)), bell = new Bell('the sound encoder'); let bad = null;
  const enc = new AudioEncoder({ output: c => { const u = new Uint8Array(c.byteLength); c.copyTo(u); pile.add(u); bell.ring(); }, error: e => { bad = e; bell.ring(); } }); enc.configure(config);
  const put = async (chans, at) => { for (let i = 0, n = chans[0].length; i < n; i += HEAR / 2) {
    const m = Math.min(HEAR / 2, n - i), data = new Float32Array(m * 2); data.set(chans[0].subarray(i, i + m)); data.set(chans[1].subarray(i, i + m), m);
    const a = new AudioData({ format: 'f32-planar', sampleRate: HEAR, numberOfFrames: m, numberOfChannels: 2, timestamp: Math.round((at + i) / HEAR * 1e6), data }); enc.encode(a); a.close();
    while (enc.encodeQueueSize > 8 && !bad) await bell.wait(); if (bad) throw bad;
  } };
  try {
    let n = 0;
    for (let a = 0; a < secs; a += LONG) { // music rings on over the edge of a part: it is heard from some seconds before it on
      const b = Math.min(secs, a + LONG), u = await mix.part(a, b, mc && a ? 8 : 0.05, wires); check(); await put([u.getChannelData(0), u.getChannelData(1)], n); n += u.length; onPart(b / secs); await breath();
    }
    const rest = new Float32Array(delay + AAC * 2); await put([rest, rest], n); await enc.flush(); if (bad) throw bad; // so that the last word is pushed out of the encoder
  } finally { if (enc.state !== 'closed') enc.close(); mix.rest(); }
  return { pile, delay };
}

// ---------------------------------------------------------------- the file
// What the encoder gives, in pieces of a second; a finished piece goes to the browser to keep, so it takes no memory here
class Pile {
  constructor(per) { Object.assign(this, { per, sizes: [], chunks: [], open: [], bytes: 0 }); }
  add(u) { this.sizes.push(u.length); this.open.push(u); this.bytes += u.length; if (this.open.length >= this.per) this.shut(); }
  shut() { if (this.open.length) this.chunks.push({ n: this.open.length, size: this.open.reduce((n, u) => n + u.length, 0), blob: new Blob(this.open) }); this.open = []; }
}
const num = (v, n = 4) => { const u = new Uint8Array(n); if (v < 0) v += 256 ** n; for (let i = n - 1; i >= 0; i--) { u[i] = v % 256; v = Math.floor(v / 256); } return u; };
const nums = (a, n = 4) => { const u = new Uint8Array(a.length * n), d = new DataView(u.buffer); a.forEach((v, i) => (n === 8 ? d.setBigUint64(i * 8, BigInt(v)) : d.setUint32(i * 4, v))); return u; };
const text = s => Uint8Array.from(s, c => c.charCodeAt(0)), none = n => new Uint8Array(n);
const box = (type, ...parts) => { const size = parts.reduce((n, p) => n + p.length, 8), u = new Uint8Array(size); u.set(num(size)); u.set(text(type), 4); let o = 8; for (const p of parts) { u.set(p, o); o += p.length; } return u; };
const full = (type, flags, ...parts) => box(type, num(flags), ...parts);
const runs = a => { const out = []; for (const v of a) { const l = out.at(-1); if (l && l[1] === v) l[0]++; else out.push([1, v]); } return out; };
const FLAT = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
const code = (table, v) => +(Object.entries(table).find(([, name]) => name === v)?.[0] ?? 2);
// video: { pile, frames: which picture of the video each packet is, w, h, fps, conf } · sound: { pile, delay } · secs → Blob
function toMp4(video, sound, secs) {
  const time = Math.round(secs * HEAR), step = 1000, vt = Math.round(video.fps * step), { frames } = video, n = frames.length;
  // Packets come in the order they are decoded. Shown is each at the time of its picture; an encoder may also have left one out.
  const shown = Float64Array.from(frames).sort(), wait = frames.reduce((m, f, i) => Math.max(m, shown[i] - f), 0), total = Math.round(secs * video.fps);
  const stts = runs([...shown].map((f, i) => ((i + 1 < n ? shown[i + 1] : Math.max(total, f + 1)) - f) * step)), off = runs(frames.map((f, i) => (f - shown[i] + wait) * step)), ctts = wait ? [full('ctts', 0, num(off.length), nums(off.flat()))] : [];
  const cs = video.conf.colorSpace, colr = cs?.primaries && cs.transfer && cs.matrix ? [box('colr', text('nclx'), num(code({ 1: 'bt709', 5: 'bt470bg', 6: 'smpte170m', 9: 'bt2020', 12: 'smpte432' }, cs.primaries), 2), num(code({ 1: 'bt709', 6: 'smpte170m', 13: 'iec61966-2-1' }, cs.transfer), 2), num(code({ 1: 'bt709', 5: 'bt470bg', 6: 'smpte170m', 9: 'bt2020-ncl' }, cs.matrix), 2), num(cs.fullRange ? 128 : 0, 1))] : [];
  const avc = box('avc1', none(6), num(1, 2), none(16), num(video.w, 2), num(video.h, 2), num(0x480000), num(0x480000), none(4), num(1, 2), none(32), num(24, 2), num(0xFFFF, 2), box('avcC', video.conf.description), ...colr);
  const tag = (t, ...p) => { const size = p.reduce((n, x) => n + x.length, 0); return Uint8Array.from([t, 128, 128, 128, size, ...p.flatMap(x => [...x])]); };
  const mp4a = box('mp4a', none(6), num(1, 2), none(8), num(2, 2), num(16, 2), none(4), num(HEAR * 65536), full('esds', 0, tag(3, num(2, 2), num(0, 1), tag(4, num(0x40, 1), num(0x15, 1), num(0, 3), num(192000), num(192000), tag(5, SAYS)), tag(6, num(2, 1)))));
  // one second of pictures, one of sound, and so on
  const order = []; for (let i = 0; i < Math.max(video.pile.chunks.length, sound.pile.chunks.length); i++) for (const t of [video, sound]) if (t.pile.chunks[i]) order.push([t, t.pile.chunks[i]]);
  const bytes = video.pile.bytes + sound.pile.bytes, big = bytes > 4e9, kind = text('isom'), ftyp = box('ftyp', kind, num(512), kind, text('iso2'), text('avc1'), text('mp41')), head = big ? [num(1), text('mdat'), num(bytes + 16, 8)] : [num(bytes + 8), text('mdat')];
  const trak = (id, t, from, offs) => {
    const V = t === video, pile = t.pile, many = V ? total * step : pile.sizes.length * AAC, perChunk = pile.chunks.map(c => c.n), stsc = []; perChunk.forEach((c, i) => { if (stsc.at(-1)?.[1] !== c) stsc.push([i + 1, c, 1]); });
    const keys = V ? [full('stss', 0, num(t.keys.length), nums(t.keys.map(k => k + 1)))] : [];
    return box('trak',
      full('tkhd', 3, none(8), num(id), none(4), num(time), none(8), none(4), num(V ? 0 : 0x100, 2), none(2), nums(FLAT), num(V ? t.w * 65536 : 0), num(V ? t.h * 65536 : 0)),
      box('edts', full('elst', 0, num(1), num(time), num(from), num(0x10000))),
      box('mdia', full('mdhd', 0, none(8), num(V ? vt : HEAR), num(many), num(0x55C4, 2), none(2)), full('hdlr', 0, none(4), text(V ? 'vide' : 'soun'), none(12), text(V ? 'Video\0' : 'Sound\0')),
        box('minf', V ? full('vmhd', 1, none(8)) : full('smhd', 0, none(4)), box('dinf', full('dref', 0, num(1), full('url ', 1))),
          box('stbl', full('stsd', 0, num(1), V ? avc : mp4a), V ? full('stts', 0, num(stts.length), nums(stts.flat())) : full('stts', 0, num(1), num(pile.sizes.length), num(AAC)), ...(V ? ctts : []), ...keys,
            full('stsc', 0, num(stsc.length), nums(stsc.flat())), full('stsz', 0, num(0), num(pile.sizes.length), nums(pile.sizes)), full(big ? 'co64' : 'stco', 0, num(offs.length), nums(offs, big ? 8 : 4)),
            ...(V ? [] : [box('sgpd', num(0x1000000), text('roll'), num(2), num(1), num(-1, 2)), full('sbgp', 0, text('roll'), num(1), num(pile.sizes.length), num(1))]))))); // without these two Apple's players take the silence at the beginning away a second time
  };
  const moov = at => { const offs = new Map([[video, []], [sound, []]]); for (const [t, c] of order) { offs.get(t).push(at); at += c.size; } return box('moov', full('mvhd', 0, none(8), num(HEAR), num(time), num(0x10000), num(0x100, 2), none(10), nums(FLAT), none(24), num(3)), trak(1, video, wait * step, offs.get(video)), trak(2, sound, sound.delay, offs.get(sound))); };
  const start = ftyp.length + moov(0).length + (big ? 16 : 8); // the index comes first, so a player can begin before it has the whole file
  return new Blob([ftyp, moov(start), ...head, ...order.map(([, c]) => c.blob)], { type: 'video/mp4' });
}

// ---------------------------------------------------------------- everything together
// An H.264 that every phone opens, as good as this browser makes it. What an encoder says it can do is not always so: Safari's gives nothing back
// unless it is told to hurry ('realtime'), and some graphics cards fail at an upright video. So each is tried out on a few pictures first.
async function encoderFor(cv, w, h, fps, bitrate, soft) {
  const blocks = Math.ceil(w / 16) * Math.ceil(h / 16), level = [[1620, 40500, 30], [3600, 108000, 31], [8192, 245760, 40], [8704, 522240, 42], [22080, 589824, 50], [36864, 983040, 51], [36864, 2073600, 52]].find(([a, b]) => blocks <= a && blocks * fps <= b)?.[2]; if (!level) throw never('too big for the encoder');
  const calm = SAFARI ? ['realtime'] : ['quality', 'realtime'], cards = soft ? ['prefer-software', 'no-preference'] : ['no-preference', 'prefer-software'];
  for (const latencyMode of calm) for (const hardwareAcceleration of cards) for (const kind of ['6400', '4d00', '42e0']) {
    const config = { codec: `avc1.${kind}${level.toString(16)}`, width: w, height: h, bitrate, framerate: fps, hardwareAcceleration, latencyMode, avc: { format: 'avc' } };
    if ((await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported && await works(config, cv)) return config;
  }
  throw never('no encoder for the picture');
}
async function works(config, cv) {
  let n = 0, over = false, bad = null; const enc = new VideoEncoder({ output: () => { n++; }, error: e => { bad = e; } });
  try {
    enc.configure(config); for (let i = 0; i < 8; i++) { const f = shot(cv, i, config); enc.encode(f, { keyFrame: !i }); f.close(); }
    enc.flush().then(() => { over = true; }, e => { bad ||= e; }); for (let i = 0, was = 0; !over && !bad && i < 100; i++) { await nap(40); if (n !== was) { was = n; i = 0; } }
  } catch (e) { bad = e; } finally { if (enc.state !== 'closed') enc.close(); }
  return over && !bad && n > 6;
}
const shot = (cv, i, { width, height, framerate }) => new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / framerate), duration: Math.round(1e6 / framerate), alpha: 'discard', ...(width !== cv.width || height !== cv.height ? { visibleRect: { x: 0, y: 0, width, height } } : {}) });
// Everything that loads only when it is drawn for the first time (pictures, logos, letters) is drawn once, very small, and waited for
async function dress(engine, p) {
  const c = document.createElement('canvas'), W = engine.canvas.width, H = engine.canvas.height; c.width = Math.round(W / 12); c.height = Math.round(H / 12); const x = c.getContext('2d');
  for (const k of p.clips) if (!k.disabled && !['video', 'audio', 'music', 'caption'].includes(k.type)) { try { engine.renderFrame(x, c.width, c.height, k.start + k.duration / 2); } catch (e) { console.warn('a picture can’t be drawn', e); } }
  if (p.settings.mark?.mediaId) engine.imgFor(p.settings.mark.mediaId); const logo = p.brand?.logo; if (logo) engine.logoImg(logo);
  const late = nap(8000); await Promise.race([late, Promise.all([fontsReady, themeFonts(p.settings.captions?.style), document.fonts?.ready, ...[...Object.values(engine.imgs), engine._logo?.img].filter(Boolean).map(im => im.decode().catch(() => {}))])]);
  for (let i = 0; logo && !brandLogo(logo) && i < 20; i++) await nap(100);
}
// Makes the video of the project that is open in the engine, at the size its canvas has. soft: without the graphics card, when that failed.
// onProgress(0…1) → { done: a promise of { blob }, cancel() }
export function filmVideo(engine, { bitrate = 12e6, soft = false, onProgress } = {}) {
  let off = false; const p = engine.p, check = () => { if (off || engine.p !== p) throw new Error('cancelled'); };
  const make = async () => {
    const fps = p.settings.fps, n = Math.max(1, Math.round(timelineDuration(p) * fps)), secs = n / fps, cv = engine.canvas, w = cv.width & ~1, h = cv.height & ~1, shots = new Shots(p, soft), bell = new Bell('the encoder', 160); let enc = null, bad = null, room = PHONE ? 2 : 3;
    try {
      for (let i = 0; i < 60 && engine.ctx.isContextLost?.(); i++) await nap(100); // the graphics card is starting anew
      const config = await encoderFor(cv, w, h, fps, bitrate, soft); await shots.open(); check();
      for (const id in engine.els) engine.close(id); // no players are needed now, and a phone has little memory
      engine.film = shots;
      const sound = await soundOf(p, secs, check, f => onProgress?.(f * 0.04)); check();
      await dress(engine, p); check();
      const video = { pile: new Pile(Math.round(fps)), frames: [], keys: [], w, h, fps, conf: null };
      enc = new VideoEncoder({ output: (c, m) => { if (m?.decoderConfig) video.conf = m.decoderConfig; const u = new Uint8Array(c.byteLength); c.copyTo(u); if (c.type === 'key') video.keys.push(video.frames.length); video.frames.push(Math.round(c.timestamp * fps / 1e6)); video.pile.add(u); bell.ring(); }, error: e => { bad = e; bell.ring(); } });
      enc.configure(config);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / fps; // the middle of the picture's time: never right on a cut, where a hair decides which shot it is
        await shots.to(t);
        for (const c of p.clips) if (isDrawn(c) && !c.disabled && c.start < t + 1 && end(c) > t) { const a = Math.max(0, t - c.start); warm(c.graphic.draw, a + (c.in || 0), 1); if (c.start <= t) { const w = engine.drawings(a < 0.6 ? [t, c.start - 1 / 30] : [t]); if (w) await Promise.race([w, nap(20000)]); } }
        check(); if (bad) throw bad;
        engine.t = t; engine.renderFrame(engine.ctx, cv.width, cv.height, t);
        if (engine.ctx.isContextLost?.()) throw new Error('the graphics card started anew');
        const f = shot(cv, i, config);
        try { enc.encode(f, { keyFrame: i % Math.round(fps * 2) === 0 }); } finally { f.close(); }
        bell.n = 0; while (enc.encodeQueueSize > room && !bad) { const gave = video.frames.length; await bell.wait(); if (gave === video.frames.length && room < 16) room += 4; } if (bad) throw bad; // one may want to see several before it gives the first
        onProgress?.(0.04 + 0.95 * (i + 1) / n); await breath();
      }
      let over = false; const last = enc.flush().then(() => { over = true; bell.ring(); }); last.catch(() => {}); bell.n = 0; while (!over && !bad) await bell.wait(); if (bad) throw bad;
      check(); if (!video.conf?.description || video.frames.length < n * 0.9) throw new Error(`the encoder gave ${video.frames.length} of ${n} pictures`);
      video.pile.shut(); sound.pile.shut(); video.conf = { ...video.conf, description: new Uint8Array(ArrayBuffer.isView(video.conf.description) ? video.conf.description.buffer.slice(video.conf.description.byteOffset, video.conf.description.byteOffset + video.conf.description.byteLength) : video.conf.description) };
      return { blob: toMp4(video, sound, secs) };
    } finally { engine.film = null; shots.close(); if (enc && enc.state !== 'closed') enc.close(); }
  };
  return { done: make(), cancel: () => { off = true; } };
}
