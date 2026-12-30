// Subtitle themes: ready-made looks for the spoken words, each with its own type, colour and motion.
// Word by word: a word lands when it is said (its time is estimated from its length inside the line).
import { FONTS, loadFonts, contrast, readable, mix, markWords, capLine } from './graphics.js';
import { clamp, lerp, easeOut, easeInOut, bus } from './util.js';

// font/accentFont: names from FONTS · size: × the normal caption size · show: word (as spoken) | line (all at once)
// anim: blur rise pop drop stamp slide type letters · on: what the word being said gets (color box under swipe fill)
export const CAPTION_THEMES = {
  softblur: { name: 'Soft blur', use: 'calm, premium, cinematic', font: 'Archivo', weight: 700, anim: 'blur', time: 0.34 },
  mixed: { name: 'Mixed serif', use: 'trendy titles: big sans words with one green italic serif word', font: 'League Spartan', weight: 700, key: { font: 'Instrument Serif', italic: true, color: '#2BE86B', size: 1.3 }, stack: 'mixed', anim: 'rise', time: 0.3 },
  wide: { name: 'Wide reveal', use: 'film titles, luxury, trailers', font: 'Archivo', weight: 700, upper: true, size: 0.74, track: 0.2, anim: 'letters', show: 'line' },
  violet: { name: 'Violet sweep', use: 'tech, apps, AI', font: 'Archivo', weight: 900, grad: ['#FFFFFF', '#A98BFF'], anim: 'rise', on: 'color', onColor: '#B9A0FF' },
  italic: { name: 'Elegant italic', use: 'stories, weddings, fashion, quotes', font: 'Instrument Serif', weight: 400, italic: true, size: 1.28, anim: 'blur', time: 0.45 },
  typewriter: { name: 'Typewriter', use: 'documentary, history, true crime', font: 'Courier Prime', weight: 700, size: 0.84, color: '#1B1A17', plate: '#F3EDDD', anim: 'type', show: 'line', caret: '#B3261E' },
  cutout: { name: 'Paper cutout', use: 'explainers, history, collage look', font: 'Playfair Display', weight: 900, size: 0.94, scraps: [['#FBF7EA', '#1A1814'], ['#1A1814', '#FBF7EA'], ['#F2C230', '#1A1814']], anim: 'stamp' },
  highlighter: { name: 'Highlighter', use: 'education, how-to, finance', font: 'DM Sans', weight: 800, size: 0.9, color: '#15161A', plate: '#FFFFFF', radius: 0.18, show: 'line', on: 'swipe', onColor: '#FFE45C' },
  oneword: { name: 'One word', use: 'hype, sport, very fast speech', font: 'Anton', weight: 400, upper: true, size: 1.75, single: true, stroke: 0.1, anim: 'pop', key: { color: '#FFE14D' } },
  comic: { name: 'Comic', use: 'funny, gaming, reactions', font: 'Bangers', weight: 400, upper: true, size: 1.22, color: '#FFE14D', stroke: 0.2, tilt: -3, anim: 'pop', on: 'color', onColor: '#FFFFFF' },
  outline: { name: 'Outline fill', use: 'fitness, streetwear, music', font: 'Archivo', weight: 900, upper: true, show: 'line', on: 'fill' },
  bigstack: { name: 'Big stack', use: 'bold statements, motivation', font: 'Anton', weight: 400, upper: true, size: 1.1, stack: 'justify', key: { color: '#FF4B3E' }, anim: 'stamp' },
  bubble: { name: 'Bubbles', use: 'kids, food, friendly brands', font: 'Fredoka', weight: 700, size: 0.9, scraps: [['#FFFFFF', '#2B2350'], ['#FFD84D', '#2B2350'], ['#8DE3C4', '#12382C'], ['#FFB3CE', '#4A1230']], round: true, anim: 'pop' },
  podcast: { name: 'Podcast', use: 'interviews, calm talking heads', font: 'DM Sans', weight: 800, show: 'line', dim: 0.4 },
  underline: { name: 'Underline', use: 'business, coaching', font: 'Manrope', weight: 800, show: 'line', on: 'under', onColor: '#FF8A3D' },
  news: { name: 'News bar', use: 'news, politics, markets', font: 'Barlow Condensed', weight: 800, upper: true, size: 1.02, color: '#111317', plate: '#FFFFFF', bar: '#D7261E', show: 'line', anim: 'slide' },
  glitch: { name: 'Glitch', use: 'tech, gaming, cyber', font: 'Space Grotesk', weight: 700, upper: true, glitch: true, anim: 'stamp' },
  gold: { name: 'Gold', use: 'luxury, property, awards', font: 'Playfair Display', weight: 900, size: 1.05, grad: ['#FFF3C4', '#C9962E'], anim: 'rise', time: 0.4 },
  terminal: { name: 'Terminal', use: 'coding, data, security', font: 'JetBrains Mono', weight: 700, size: 0.74, color: '#56F08A', plate: '#0B0F0C', radius: 0.2, prompt: '> ', anim: 'type', show: 'line', caret: '#56F08A' },
  marker: { name: 'Marker pen', use: 'vlogs, personal, behind the scenes', font: 'Permanent Marker', weight: 400, size: 0.98, tilt: -2, anim: 'drop' },
  arcade: { name: 'Arcade', use: 'retro games, 8-bit', font: 'Press Start 2P', weight: 400, upper: true, size: 0.56, hard: '#E0218A', anim: 'drop', on: 'color', onColor: '#6BF3FF' },
  template: { name: 'Template colours', use: 'fonts and accent colour of the current template', own: true, size: 0.95, on: 'box' },
};

const asked = new Map();
export function themeFonts(id) { // ready when every face this theme needs is in
  const C = CAPTION_THEMES[id]; if (!C || typeof document === 'undefined' || C.own) return Promise.resolve();
  if (!asked.has(id)) {
    const faces = [[C.font, C.italic, C.weight], C.key?.font && [C.key.font, C.key.italic, 400]].filter(Boolean);
    asked.set(id, loadFonts(faces.map(f => f[0])).then(() => Promise.all(faces.map(([n, it, w]) => document.fonts.load(`${it ? 'italic ' : ''}${w} 40px ${FONTS[n].css.split(',')[0]}`).catch(() => {})))).then(() => bus.emit('fonts')));
  }
  return asked.get(id);
}

// Breaks words into at most `max` lines of even width.
function breakLines(ws, width, maxW, max) {
  if (max < 2 || ws.length < 2 || width(ws) <= maxW) return [ws];
  let k = 1, best = Infinity; for (let i = 1; i < ws.length; i++) { const m = Math.max(width(ws.slice(0, i)), width(ws.slice(i))); if (m < best) { best = m; k = i; } }
  return [ws.slice(0, k), ws.slice(k)];
}
const backOut = v => 1 + 2.2 * (v - 1) ** 3 + 1.2 * (v - 1) ** 2;

// Draws the line and returns its box. pos = { capX, capY, capW, wrap, ground } on the stage (js/board.js); T = the project's theme.
export function drawThemedCaption(ctx, W, H, id, text, lt, dur, T, keywords, pos = {}) {
  const C = CAPTION_THEMES[id], raw = String(text || '').split(/\s+/).filter(Boolean); if (!C || !raw.length) return null;
  themeFonts(id);
  const u = Math.min(W, H) / 1080, stage = pos.capY != null && pos.ground, ground = stage ? pos.ground : null, maxW = (pos.capW ?? 0.86) * W * (C.plate ? 0.93 : 1);
  const face = C.own ? T?.cap?.font || 'Inter, sans-serif' : FONTS[C.font].css, weight = C.own ? T?.cap?.weight || 700 : C.weight, upper = C.own ? T?.cap?.upper : C.upper;
  // bare words on the stage stand on the template's colour, not on footage: keep them readable there
  const bare = !C.plate && !C.scraps, see = (c, min = 3) => (ground && bare && !C.stroke ? readable(c, ground, min) : c);
  const plain = C.color || '#FFFFFF', own = /^#[0-9a-f]{6}$/i.test(T?.ink || '') ? T.ink : '#111111', base = ground && bare && !C.stroke && contrast(plain, ground) < 3 ? readable(own, ground, 4.5) : plain;
  const accent = C.own ? T?.accent || '#FF4B3E' : C.onColor;
  // when is each word said
  const len = raw.map(w => w.length + 2), all = len.reduce((a, b) => a + b, 0), span = Math.max(0.1, dur) * 0.9; let run = 0;
  const marked = markWords(raw, keywords).ids; let key = marked.findIndex(i => i >= 0); if (key < 0) key = raw.reduce((b, w, i) => (w.length >= raw[b].length ? i : b), 0);
  let ws = raw.map((w, i) => { const at = (run / all) * span; run += len[i]; return { i, t: upper ? w.toUpperCase() : w, at, k: C.key && i === key && (raw.length > 1 || C.single) ? C.key : null }; });
  const active = ws.reduce((a, w) => (w.at <= lt ? w.i : a), 0);
  if (C.prompt) ws[0].t = C.prompt + ws[0].t;
  if (C.single) ws = [ws[active]];
  let fs = (W > H ? 62 : 76) * u * (C.size || 1) * (pos.size || 1);
  const track = C.track || 0, font = (w, z) => `${(w.k?.font ? w.k.italic : C.italic) ? 'italic ' : ''}${w.k?.font ? 400 : weight} ${z * (w.k?.size || 1)}px ${w.k?.font ? FONTS[w.k.font].css : face}`;
  ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const wide = (w, z = fs) => { ctx.font = font(w, z); return ctx.measureText(w.t).width + track * z * w.t.length; };
  const gap = C.scraps ? 0.2 : C.own || C.on === 'box' ? 0.38 : track ? 0.55 : 0.27, width = l => l.reduce((n, w) => n + wide(w), 0) + gap * fs * (l.length - 1);
  const padW = C.scraps ? 0.5 : 0, full = l => width(l) + padW * fs * l.length;
  // lay the words out: one or two lines, or a stack of sizes where there is room for one
  const stack = !stage && C.stack && ws.length > 1 ? C.stack : null; let lines;
  if (stack) { lines = ws.length <= 3 ? ws.map(w => [w]) : breakLines(ws, full, 0, 2).flatMap(l => (l.length > 2 ? [l.slice(0, 1), l.slice(1)] : [l])); }
  else lines = breakLines(ws, full, maxW * (stage && !pos.wrap ? 1.2 : 1), 2);
  const step = C.scraps ? 1.6 : C.plate ? 1.32 : 1.24; if (stage && lines.length > 1) fs = Math.min(fs, 160 * u * Math.max(1, pos.size || 1) / (2 * step)); // two lines still fit between the speaker and the panel
  const scale = lines.map((l, n) => {
    const w = full(l);
    if (stack === 'justify') return clamp((Math.min(maxW, 620 * u)) / w, 0.6, 2.1);
    if (stack === 'mixed') return Math.min(l.some(x => x.k) ? 1.2 : n === 0 ? 1.5 : 1, maxW / w);
    return 1;
  });
  if (stack) { const lh = stack === 'mixed' ? 0.98 : 1.14, h = scale.reduce((a, b) => a + b, 0) * fs * lh, most = 350 * u * Math.max(1, pos.size || 1); if (h > most) fs *= most / h; } // a stack never towers over the face
  else { const over = Math.max(...lines.map(full)) / maxW; if (over > 1) fs /= over; }
  const lead = fs * (stack === 'mixed' ? 0.98 : stack ? 1.14 : step), hs = scale.map(s => lead * s), tall = hs.reduce((a, b) => a + b, 0);
  let cy = capLine((pos.capY ?? (W > H ? 0.84 : 0.72)) * H, tall / 2, H, pos.up); cy = Math.min(cy, H * (stack ? 0.93 : 0.97) - tall / 2);
  const cx = (pos.capX ?? 0.5) * W, boxW = Math.max(...lines.map((l, n) => full(l) * scale[n])), intro = easeOut(clamp(lt / 0.2, 0, 1));
  ctx.translate(cx, cy); if (C.tilt) ctx.rotate(C.tilt * Math.PI / 180);
  if (C.anim === 'slide') { ctx.translate((intro - 1) * 60 * u, 0); ctx.globalAlpha = intro; }
  // a plate behind the whole line
  if (C.plate) {
    const pw = boxW + fs * 0.9, ph = tall + fs * 0.3; ctx.fillStyle = C.plate; ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 18 * u; ctx.shadowOffsetY = 5 * u;
    ctx.beginPath(); ctx.roundRect(-pw / 2, -ph / 2, pw, ph, (C.radius || 0) * fs); ctx.fill(); ctx.restore();
    if (C.bar) { ctx.fillStyle = C.bar; ctx.fillRect(-pw / 2 - fs * 0.2, -ph / 2, fs * 0.2, ph); }
  }
  const soft = bare && !ground && !C.stroke; // bare words over footage need a shadow to stand on
  const letters = ws.reduce((n, w) => n + w.t.length + 1, 0), typed = C.anim === 'type' ? Math.floor(lt / Math.min(0.045, (span * 0.75) / letters)) : 0; let seen = 0, caret = null, top = -tall / 2;
  lines.forEach((l, n) => {
    const z = fs * scale[n], lw = full(l) * scale[n], y = top + hs[n] / 2; top += hs[n];
    let x = -lw / 2; if (stack === 'mixed') x += (n % 2 ? 1 : -1) * Math.min((maxW - lw) / 2, 46 * u);
    l.forEach(w => {
      const ww = wide(w, z), pad = padW * z / 2, start = C.show === 'line' ? w.i * 0.035 : w.at, v = C.anim && !['type', 'slide', 'letters'].includes(C.anim) ? clamp((lt - start) / (C.time || 0.2), 0, 1) : 1, e = easeOut(v), said = w.at <= lt, now = w.i === active;
      x += pad; const mx = x + ww / 2; ctx.save(); ctx.translate(mx, y);
      if (v <= 0) { ctx.restore(); x += ww + pad + gap * z; return; }
      if (C.anim === 'blur') { ctx.globalAlpha *= e; if (v < 1) ctx.filter = `blur(${((1 - e) * 16 * u).toFixed(1)}px)`; }
      if (C.anim === 'rise') { ctx.globalAlpha *= e; ctx.translate(0, (1 - e) * z * 0.45); if (v < 1) ctx.filter = `blur(${((1 - e) * 7 * u).toFixed(1)}px)`; }
      if (C.anim === 'pop') { const s = lerp(0.55, 1, backOut(v)); ctx.globalAlpha *= clamp(v * 3, 0, 1); ctx.scale(s, s); }
      if (C.anim === 'stamp') { const s = lerp(1.45, 1, e); ctx.globalAlpha *= clamp(v * 2, 0, 1); ctx.scale(s, s); }
      if (C.anim === 'drop') { ctx.globalAlpha *= clamp(v * 2, 0, 1); ctx.translate(0, (1 - backOut(v)) * -z * 0.6); }
      let ink = w.k?.color ? see(w.k.color) : base;
      if (C.scraps) { // every word on its own piece
        const [bg, fg] = C.scraps[(w.i * 7 + raw[0].length) % C.scraps.length], hw = ww / 2 + pad * 0.9, hh = z * 0.68; ink = fg; ctx.fillStyle = bg;
        if (C.round) { ctx.beginPath(); ctx.roundRect(-hw, -hh, hw * 2, hh * 2, hh); ctx.fill(); }
        else { const j = k => (Math.sin((w.i + 1) * 12.9 + k * 78.2) * 0.5) * z * 0.09; ctx.rotate(Math.sin((w.i + 1) * 5.3) * 0.045); ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 10 * u; ctx.shadowOffsetY = 5 * u; ctx.beginPath(); ctx.moveTo(-hw + j(1), -hh + j(2)); ctx.lineTo(-hw * 0.2, -hh + j(3)); ctx.lineTo(hw + j(4), -hh + j(5)); ctx.lineTo(hw + j(6), hh + j(7)); ctx.lineTo(hw * 0.3, hh + j(8)); ctx.lineTo(-hw + j(9), hh + j(10)); ctx.closePath(); ctx.fill(); ctx.restore(); }
      }
      const g = easeInOut(clamp((lt - w.at) / 0.18, 0, 1));
      if (C.on === 'swipe' && said) { ctx.fillStyle = accent; ctx.globalAlpha *= now ? 1 : 0.45; ctx.fillRect(-ww / 2 - z * 0.08, -z * 0.42, (ww + z * 0.16) * g, z * 0.86); ctx.globalAlpha = 1; }
      if (C.on === 'under' && now) { ctx.fillStyle = see(accent); ctx.beginPath(); ctx.roundRect(-ww / 2, z * 0.5, ww * g, z * 0.12, z * 0.06); ctx.fill(); }
      if (C.on === 'box' && now) { const on = ground || '#333333', bg = contrast(accent, on) < 1.6 ? readable('#FFFFFF', on, 4.5) : accent; ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(-ww / 2 - z * 0.17, -z * 0.62, ww + z * 0.34, z * 1.24, Math.min(T?.r || 0, 16) * u); ctx.fill(); ink = readable('#FFFFFF', bg, 4.5); }
      if (C.on === 'color' && now) ink = see(accent);
      if (C.dim && !said) ctx.globalAlpha *= C.dim;
      ctx.font = font(w, z); ctx.lineJoin = 'round';
      const put = (dx = 0, dy = 0, how = 'fillText') => {
        if (!track && !C.anim?.match(/type|letters/)) return ctx[how](w.t, -ww / 2 + dx, z * 0.04 + dy);
        let px = -ww / 2 + dx; const a = ctx.globalAlpha;
        for (const [k, ch] of [...w.t].entries()) { // letter by letter
          const at = seen + k, cw = ctx.measureText(ch).width;
          if (C.anim === 'type') { if (at < typed) { ctx[how](ch, px, z * 0.04 + dy); caret = [mx + px + cw, y, z]; } }
          else { const q = easeOut(clamp((lt - at * 0.022) / 0.4, 0, 1)); ctx.globalAlpha = a * q; if (q < 1) ctx.filter = `blur(${((1 - q) * 10 * u).toFixed(1)}px)`; if (q > 0) ctx[how](ch, px + (1 - q) * z * 0.25, z * 0.04 + dy); ctx.filter = 'none'; }
          px += cw + track * z;
        }
        ctx.globalAlpha = a;
      };
      if (C.stroke) { ctx.lineWidth = z * C.stroke; ctx.strokeStyle = '#0B0B0D'; put(0, z * 0.03, 'strokeText'); }
      if (C.hard) { ctx.fillStyle = ground ? readable(C.hard, ground, 1.5) : C.hard; put(z * 0.1, z * 0.1); }
      if (soft) { ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 16 * u; ctx.shadowOffsetY = 2 * u; }
      if (C.glitch) { const s = 0.02 + 0.16 * (1 - clamp((lt - w.at) / 0.3, 0, 1)), dx = s * z * (Math.sin(lt * 90 + w.i) > 0 ? 1 : -1); ctx.globalAlpha *= 0.85; ctx.fillStyle = '#FF2E63'; put(-dx, 0); ctx.shadowColor = 'transparent'; ctx.fillStyle = '#1FE0FF'; put(dx, 0); ctx.globalAlpha = 1; }
      if (C.on === 'fill' && !said) { ctx.shadowColor = 'transparent'; ctx.lineWidth = Math.max(1.5, 3 * u); ctx.strokeStyle = base; put(0, 0, 'strokeText'); }
      else {
        ctx.fillStyle = ink;
        if (C.grad && !(C.on === 'color' && now)) { const gr = ctx.createLinearGradient(0, -z * 0.45, 0, z * 0.45); C.grad.forEach((c, i) => gr.addColorStop(i, see(c, 2.6))); ctx.fillStyle = gr; }
        put();
      }
      ctx.restore(); seen += w.t.length + 1; x += ww + pad + gap * z;
    });
  });
  if (C.caret && caret && (typed < letters || lt % 0.8 < 0.45)) { ctx.fillStyle = C.caret; ctx.fillRect(caret[0] + caret[2] * 0.08, caret[1] - caret[2] * 0.42, caret[2] * 0.1, caret[2] * 0.84); }
  ctx.restore();
  const bw = boxW + fs * 0.6, bh = tall + fs * 0.2; return { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
}
