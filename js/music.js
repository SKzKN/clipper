// Procedural music bed (WebAudio). Same scheduler is used for live playback and offline WAV render.
const C = n => 440 * Math.pow(2, (n - 69) / 12);

export const MOOD_DEF = {
  chill:  { bpm: 92,  prog: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], kick: [0, 10], snare: [8], hat: [2, 6, 10, 14], open: [], arp: false, pad: 'triangle', bassWave: 'sine' },
  upbeat: { bpm: 122, prog: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]], kick: [0, 4, 8, 12], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], open: [2, 6, 10, 14], arp: true, pad: 'sawtooth', bassWave: 'triangle' },
  epic:   { bpm: 80,  prog: [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]], kick: [0, 8, 11], snare: [12], hat: [], open: [], arp: false, pad: 'sawtooth', bassWave: 'sawtooth', boom: true },
  dark:   { bpm: 100, prog: [[52, 55, 59], [48, 52, 55], [45, 48, 52], [47, 51, 54]], kick: [0, 6, 8, 14], snare: [4, 12], hat: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], open: [], arp: true, pad: 'sawtooth', bassWave: 'sawtooth' },
  lofi:   { bpm: 78,  prog: [[50, 53, 57, 60], [55, 59, 62, 65], [48, 52, 55, 59], [45, 48, 52, 55]], kick: [0, 7, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], open: [], arp: false, pad: 'triangle', bassWave: 'sine', swing: 0.12 },
};

function noise(ctx) {
  if (ctx._noise) return ctx._noise;
  const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return (ctx._noise = b);
}

function env(ctx, g, t, a, peak, dec) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
}

function kick(ctx, out, t, big) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(big ? 120 : 150, t);
  o.frequency.exponentialRampToValueAtTime(big ? 35 : 45, t + 0.14);
  env(ctx, g, t, 0.004, big ? 1.1 : 0.9, big ? 0.6 : 0.35);
  o.connect(g).connect(out); o.start(t); o.stop(t + 0.8);
}
function snare(ctx, out, t) {
  const s = ctx.createBufferSource(); s.buffer = noise(ctx);
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.8;
  const g = ctx.createGain(); env(ctx, g, t, 0.002, 0.45, 0.18);
  s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 0.5); s.stop(t + 0.3);
}
function hat(ctx, out, t, open, vol = 1) {
  const s = ctx.createBufferSource(); s.buffer = noise(ctx);
  const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
  const g = ctx.createGain(); env(ctx, g, t, 0.001, 0.12 * vol, open ? 0.22 : 0.045);
  s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 0.5); s.stop(t + 0.35);
}
function tone(ctx, out, t, note, dur, wave, vol, cutoff = 1400, attack = 0.02) {
  const o = ctx.createOscillator(); o.type = wave; o.frequency.value = C(note);
  const o2 = ctx.createOscillator(); o2.type = wave; o2.frequency.value = C(note) * 1.004;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.setValueAtTime(vol, t + Math.max(attack, dur - 0.12));
  g.gain.linearRampToValueAtTime(0.0001, t + dur);
  o.connect(f); o2.connect(f); f.connect(g).connect(out);
  o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
}

// Schedule every note whose music-time is in [from, to). ctxT0 = context time at music time 0.
export function scheduleRange(ctx, out, ctxT0, from, to, settings) {
  const m = MOOD_DEF[settings.mood] || MOOD_DEF.chill;
  const bpm = settings.bpm || m.bpm;
  const step = 60 / bpm / 4;
  let k = Math.ceil(from / step - 1e-9);
  for (; k * step < to; k++) {
    const s = k % 16, bar = Math.floor(k / 16);
    const chord = m.prog[bar % m.prog.length];
    let t = ctxT0 + k * step;
    if (m.swing && s % 2 === 1) t += step * m.swing;
    if (t < ctx.currentTime) continue;
    if (m.kick.includes(s)) kick(ctx, out, t, m.boom && s === 0);
    if (m.snare.includes(s)) snare(ctx, out, t);
    if (m.hat.includes(s)) hat(ctx, out, t, m.open.includes(s), m.hat.length > 8 ? 0.55 : 1);
    if (s === 0) {
      chord.forEach(n => tone(ctx, out, t, n, step * 16, m.pad, 0.035, m.pad === 'sawtooth' ? 1100 : 2200, 0.25));
      tone(ctx, out, t, chord[0] - 24, step * 7.5, m.bassWave, 0.22, 500, 0.01);
    }
    if (s === 8) tone(ctx, out, t, chord[0] - 24, step * 7.5, m.bassWave, 0.2, 500, 0.01);
    if (m.arp && s % 2 === 0) tone(ctx, out, t, chord[(s / 2) % chord.length] + 12, step * 1.6, 'square', 0.025, 2600, 0.005);
  }
}

// How loud the bed is at a moment, 0–1: settings.quiet lists the parts [from, to, level] where it steps back, with soft edges.
const EDGE = 0.6;
export function musicLevel(settings, t) {
  return (settings.quiet || []).reduce((v, [from, to, level]) => {
    const inside = Math.min(1, Math.max(0, (t - from) / EDGE), Math.max(0, (to - t) / EDGE));
    return Math.min(v, 1 - inside * (1 - level));
  }, 1);
}

export class MusicPlayer {
  start(ctx, dest, fromMusicTime, settings, maxTime) {
    this.stop();
    this.ctx = ctx; this.settings = settings; this.max = maxTime;
    this.bus = ctx.createGain(); this.bus.connect(dest);
    this.t0 = ctx.currentTime + 0.06 - fromMusicTime;
    this.next = Math.max(0, fromMusicTime);
    const tick = () => {
      const now = ctx.currentTime - this.t0;
      const until = Math.min(this.max, now + 0.3);
      if (until > this.next) { scheduleRange(ctx, this.bus, this.t0, this.next, until, settings); this.next = until; }
    };
    tick();
    this.timer = setInterval(tick, 60);
  }
  stop() {
    clearInterval(this.timer); this.timer = null;
    if (this.bus) {
      const b = this.bus;
      try { b.gain.setValueAtTime(0, this.ctx.currentTime); } catch {}
      setTimeout(() => b.disconnect(), 200);
      this.bus = null;
    }
  }
}

export async function renderMusicWav(settings, duration) {
  const sr = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(sr * (duration + 0.5)), sr);
  const g = ctx.createGain(); g.gain.value = settings.volume ?? 0.6;
  const q = ctx.createGain(); g.connect(q); q.connect(ctx.destination);
  if (settings.quiet?.length) for (let t = 0; t <= duration; t += 0.05) q.gain.setValueAtTime(musicLevel(settings, t), t);
  // fade out
  g.gain.setValueAtTime(settings.volume ?? 0.6, Math.max(0, duration - 1.5));
  g.gain.linearRampToValueAtTime(0, duration);
  scheduleRange(ctx, g, 0, 0, duration, settings);
  const buf = await ctx.startRendering();
  return encodeWav(buf);
}

export function encodeWav(buf) {
  const ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate;
  const data = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const w = (o, s) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); data.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true);
  data.setUint32(24, sr, true); data.setUint32(28, sr * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true);
  w(36, 'data'); data.setUint32(40, len * ch * 2, true);
  const chans = [...Array(ch)].map((_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) {
    const v = Math.max(-1, Math.min(1, chans[c][i])); data.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2;
  }
  return new Blob([data], { type: 'audio/wav' });
}
