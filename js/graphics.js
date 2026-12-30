// Editorial motion graphics that sit WITH the speaker's footage instead of replacing it: footage pages,
// statements, key points, cards, stats, quotes, article cards, bar charts, chapter cards, name lower-thirds
// and CTA end cards. One design system — an editorial "paper" look (dotted paper #FBFAF6, ink #161614,
// one red #C9281D, Source Serif 4 headlines, IBM Plex Sans body, IBM Plex Mono letter-spaced kickers, square
// corners) — plus a dark variant for the darker styles.
//
// A graphic: { kind, layout: 'full'|'split'|'overlay', kicker, headline, dek, points:[..], stat, label, source,
//              quote, name, role, data:[{label,value,hi?}], unit, unitPrefix, meta, number, url, button }
// "*word*" (or "*two words*") in headline/quote/points marks the accent.
import { clamp, easeOut, easeInOut, lerp, pageLetters } from './util.js';
import { normalizeDesign, drawDesignGraphic, speaker, pageState, makeRoom, pageMove, inOut, inRoom } from './design.js';
import { drawPicture } from './infographic.js';
import { drawSceneGraphic } from './scene.js';
import { drawCodeGraphic } from './drawn.js';
import { findFace } from './face.js';

export const GRAPHIC_KINDS = ['infographic', 'page', 'statement', 'points', 'cards', 'stat', 'quote', 'article', 'chart', 'chapter', 'lower', 'cta', 'endcard'];

const SERIF = '"Source Serif 4", "Source Serif Pro", Georgia, serif';
const SANS = '"IBM Plex Sans", Inter, "Helvetica Neue", sans-serif';
const MONO = '"IBM Plex Mono", "JetBrains Mono", Menlo, monospace';

export const THEMES = {
  paper: { paper: '#FBFAF6', dots: 'rgba(22,22,20,.16)', ink: '#161614', accent: '#C9281D', muted: '#4A4A45', card: '#FFFFFF', tint: '#F6F4EE', line: 'rgba(22,22,20,.12)', frame: '#161614', shadow: 'rgba(40,30,20,.16)', block: '#161614' },
  dark: { paper: '#101114', dots: 'rgba(255,255,255,.09)', ink: '#F4F1EA', accent: '#E0483C', muted: '#A7A39B', card: '#17191E', tint: '#1C1F25', line: 'rgba(255,255,255,.12)', frame: 'rgba(255,255,255,.85)', shadow: 'rgba(0,0,0,.5)', block: '#000000' },
};
export function themeFor(p, st) {
  if (st?.kit) { const T = kitTheme(st.kit, p.settings.brandColor); if (T.design) Object.assign(T, { brand: p.brand?.name || st.kit.client || '', logo: p.brand?.logo || '', mark: !!p.settings.mark }); return T; }
  const base = st?.light || st?.paper || !st ? THEMES.paper : THEMES.dark;
  const accent = p.settings.brandColor || (st?.paper || !st ? base.accent : st.accent);
  return { ...base, accent, serif: SERIF, sans: SANS, mono: MONO, hw: 800, r: 0, texture: 'dots', upper: false, cap: { shape: 'block', bg: base.block, text: '#FFFFFF', upper: true, font: SANS, weight: 700 } };
}

// ---------------------------------------------------------------- client styles ("kits")
// A kit is a small design system the AI writes for one client: colours, fonts, corners, texture, caption shape.
export const FONTS = {
  'Source Serif 4': { css: '"Source Serif 4", Georgia, serif', q: 'Source+Serif+4:opsz,wght@8..60,400;8..60,700;8..60,800', w: 800 },
  'IBM Plex Sans': { css: '"IBM Plex Sans", sans-serif', q: 'IBM+Plex+Sans:wght@500;600;700', w: 700 },
  'IBM Plex Mono': { css: '"IBM Plex Mono", monospace', q: 'IBM+Plex+Mono:wght@500;600', w: 600 },
  'Fraunces': { css: 'Fraunces, Georgia, serif', q: 'Fraunces:opsz,wght@9..144,600;9..144,800', w: 800 },
  'Playfair Display': { css: '"Playfair Display", Georgia, serif', q: 'Playfair+Display:wght@700;900', w: 800 },
  'DM Serif Display': { css: '"DM Serif Display", Georgia, serif', q: 'DM+Serif+Display', w: 400 },
  'Instrument Serif': { css: '"Instrument Serif", Georgia, serif', q: 'Instrument+Serif:ital@0;1', w: 400 },
  'Libre Baskerville': { css: '"Libre Baskerville", Georgia, serif', q: 'Libre+Baskerville:wght@400;700', w: 700 },
  'Lora': { css: 'Lora, Georgia, serif', q: 'Lora:wght@500;700', w: 700 },
  'Marcellus': { css: 'Marcellus, Georgia, serif', q: 'Marcellus', w: 400 },
  'Roboto Slab': { css: '"Roboto Slab", serif', q: 'Roboto+Slab:wght@500;800', w: 800 },
  'Alfa Slab One': { css: '"Alfa Slab One", serif', q: 'Alfa+Slab+One', w: 400 },
  'DM Sans': { css: '"DM Sans", sans-serif', q: 'DM+Sans:opsz,wght@9..40,500;9..40,700;9..40,900', w: 900 },
  'Inter': { css: 'Inter, sans-serif', q: 'Inter:wght@500;700;900', w: 800 },
  'Manrope': { css: 'Manrope, sans-serif', q: 'Manrope:wght@500;700;800', w: 800 },
  'Work Sans': { css: '"Work Sans", sans-serif', q: 'Work+Sans:wght@500;700;800', w: 800 },
  'Jost': { css: 'Jost, sans-serif', q: 'Jost:wght@500;700;800', w: 700 },
  'Space Grotesk': { css: '"Space Grotesk", sans-serif', q: 'Space+Grotesk:wght@500;700', w: 700 },
  'Sora': { css: 'Sora, sans-serif', q: 'Sora:wght@500;700;800', w: 800 },
  'Syne': { css: 'Syne, sans-serif', q: 'Syne:wght@600;800', w: 800 },
  'Poppins': { css: 'Poppins, sans-serif', q: 'Poppins:wght@500;700;800', w: 800 },
  'Montserrat': { css: 'Montserrat, sans-serif', q: 'Montserrat:wght@500;700;900', w: 800 },
  'Rubik': { css: 'Rubik, sans-serif', q: 'Rubik:wght@500;700;800', w: 800 },
  'Nunito': { css: 'Nunito, sans-serif', q: 'Nunito:wght@600;800;900', w: 900 },
  'Fredoka': { css: 'Fredoka, sans-serif', q: 'Fredoka:wght@500;600;700', w: 700 },
  'Baloo 2': { css: '"Baloo 2", sans-serif', q: 'Baloo+2:wght@600;800', w: 800 },
  'Archivo': { css: 'Archivo, sans-serif', q: 'Archivo:wght@500;700;900', w: 900 },
  'Bangers': { css: 'Bangers, cursive', q: 'Bangers', w: 400 },
  'Archivo Black': { css: '"Archivo Black", sans-serif', q: 'Archivo+Black', w: 400 },
  'Anton': { css: 'Anton, sans-serif', q: 'Anton', w: 400 },
  'Bebas Neue': { css: '"Bebas Neue", sans-serif', q: 'Bebas+Neue', w: 400 },
  'Oswald': { css: 'Oswald, sans-serif', q: 'Oswald:wght@500;700', w: 700 },
  'Barlow Condensed': { css: '"Barlow Condensed", sans-serif', q: 'Barlow+Condensed:wght@600;800', w: 800 },
  'League Spartan': { css: '"League Spartan", sans-serif', q: 'League+Spartan:wght@700;900', w: 900 },
  'Permanent Marker': { css: '"Permanent Marker", cursive', q: 'Permanent+Marker', w: 400 },
  'Caveat': { css: 'Caveat, cursive', q: 'Caveat:wght@600;700', w: 700 },
  'Space Mono': { css: '"Space Mono", monospace', q: 'Space+Mono:wght@400;700', w: 700 },
  'JetBrains Mono': { css: '"JetBrains Mono", monospace', q: 'JetBrains+Mono:wght@500;700', w: 700 },
  'Courier Prime': { css: '"Courier Prime", monospace', q: 'Courier+Prime:wght@400;700', w: 700 },
  'Press Start 2P': { css: '"Press Start 2P", monospace', q: 'Press+Start+2P', w: 400 },
  'VT323': { css: 'VT323, monospace', q: 'VT323', w: 400 },
  'Silkscreen': { css: 'Silkscreen, monospace', q: 'Silkscreen:wght@400;700', w: 700 },
};
// Safari answers "loaded" with an empty list while it doesn't know the letters yet (several font sheets landing at once): ask until it names one.
export async function fontHere(font, text, tries = 40) {
  if (typeof document === 'undefined') return;
  for (let n = 0; n < tries; n++) { try { if ((await document.fonts.load(font, text)).length) return; } catch { return; } await new Promise(r => setTimeout(r, 50)); }
}
const loadedFonts = new Map(); // name → when it is ready, so a second caller waits for the same download
export function loadFonts(names) {
  if (typeof document === 'undefined') return Promise.resolve();
  const all = [...new Set(names.filter(n => FONTS[n]))], want = all.filter(n => !loadedFonts.has(n));
  if (want.length) {
    const link = document.createElement('link'); link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?${want.map(n => 'family=' + FONTS[n].q).join('&')}&display=swap`;
    document.head.appendChild(link);
    const ready = new Promise(r => { link.onload = () => r(40); link.onerror = () => r(1); setTimeout(() => r(40), 4000); })
      .then(tries => Promise.all(want.map(n => fontHere(`${FONTS[n].w} 40px ${FONTS[n].css.split(',')[0]}`, undefined, tries))));
    want.forEach(n => loadedFonts.set(n, ready));
  }
  return Promise.all(all.map(n => loadedFonts.get(n)));
}
export const hexOf = c => hex(c);
const hex = c => { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '').trim()); return m ? '#' + m[1].toUpperCase() : null; };
const rgbOf = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = h => { const [r, g, b] = rgbOf(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const mix = (a, b, t) => '#' + rgbOf(a).map((v, i) => Math.round(v + (rgbOf(b)[i] - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
const rgba = (h, a) => `rgba(${rgbOf(h).join(',')},${a})`;
// keep text readable whatever the AI picked
export function readable(fg, bg, min) {
  if (contrast(fg, bg) >= min) return fg;
  const dark = lum(bg) > 0.4;
  for (let t = 0.15; t <= 1.001; t += 0.15) { const c = mix(fg, dark ? '#000000' : '#FFFFFF', t); if (contrast(c, bg) >= min) return c; }
  return dark ? '#111111' : '#FFFFFF';
}
export function normalizeKit(k = {}) {
  const c = k.colors || {};
  const bg = hex(c.bg) || '#FBFAF6';
  const dark = lum(bg) < 0.25;
  const card = hex(c.card) || (dark ? mix(bg, '#FFFFFF', 0.06) : '#FFFFFF');
  // a designed look checks every text against the pixels behind it, so its colours are kept exactly as given
  const ink = k.design ? readable(hex(c.ink) || (dark ? '#F4F1EA' : '#161614'), bg, 4.5) : readable(hex(c.ink) || (dark ? '#F4F1EA' : '#161614'), card, 7);
  const accent = k.design ? hex(c.accent) || '#C9281D' : readable(hex(c.accent) || '#C9281D', card, 3);
  const font = n => (FONTS[n] ? n : null);
  const cap = k.caption || {};
  // an outline nobody chose a colour for has to contrast with its letters, not match the light text of a dark style
  const capBg = hex(cap.bg) || (cap.shape === 'outline' ? (lum(hex(cap.text) || '#FFFFFF') > 0.4 ? '#111111' : '#FFFFFF') : ink);
  return {
    id: k.id, name: String(k.name || 'Client style').slice(0, 40), client: String(k.client || '').slice(0, 60), keywords: (Array.isArray(k.keywords) ? k.keywords : []).slice(0, 12).map(String),
    colors: { bg, bg2: hex(c.bg2) || bg, ink, accent, accent2: hex(c.accent2) || accent, card, muted: readable(hex(c.muted) || mix(ink, bg, 0.4), card, 4.5) },
    fonts: { head: font(k.fonts?.head) || 'Source Serif 4', body: font(k.fonts?.body) || 'IBM Plex Sans', label: font(k.fonts?.label) || 'IBM Plex Mono' },
    upper: !!k.upper, corners: clamp(+k.corners || 0, 0, 48), texture: ['dots', 'grid', 'lines', 'plain', 'noise', 'gradient'].includes(k.texture) ? k.texture : 'dots',
    rail: !!k.rail, frame: k.frame !== false,
    caption: { shape: ['block', 'pill', 'outline', 'plain', 'glow', 'underline'].includes(cap.shape) ? cap.shape : 'block', bg: capBg, text: readable(hex(cap.text) || (lum(capBg) > 0.4 ? '#111111' : '#FFFFFF'), capBg, 4.5), upper: cap.upper !== false && cap.case !== 'sentence', font: font(cap.font) || null, stroke: clamp(+cap.stroke || 0, 0, 0.4) || null, y: cap.y != null && isFinite(+cap.y) ? clamp(+cap.y, 0.05, 0.95) : null, ...(+cap.size ? { size: clamp(+cap.size, 3.5, 11) } : {}), ...(['left', 'right'].includes(cap.align) ? { align: cap.align } : {}), ...(hex(cap.under) ? { under: hex(cap.under) } : {}) },
    title: k.title ? { color: hex(k.title.color) || null, outline: hex(k.title.outline) || null, width: clamp(+k.title.width || 0, 0, 40), size: clamp(+k.title.size || 0, 0, 220) || null, weight: +k.title.weight || null, leading: clamp(+k.title.leading || 0, 0, 2) || null, line2: hex(k.title.line2) || null, shadow: k.title.shadow !== false } : null,
    stage: Array.isArray(k.stage?.card) && k.stage.card.length === 4 ? { card: k.stage.card.map(v => clamp(+v || 0, 0, 1)), radius: clamp(+k.stage.radius || 0, 0, 80), dim: clamp(k.stage.dim == null ? 0.45 : +k.stage.dim || 0, 0, 1), strength: clamp(k.stage.strength == null ? 0.5 : +k.stage.strength || 0, 0, 1), tint: bg,
      // a paper stage: flat colour with a faint grid, and the footage as a bordered print held by tape
      paper: !!k.stage.paper, grid: hex(k.stage.grid) || null, border: clamp(+k.stage.border || 0, 0, 60), borderColor: hex(k.stage.borderColor) || '#FFFFFF', tape: hex(k.stage.tape) || null } : null,
    end: k.end ? { label: !!k.end.label, last: hex(k.end.last) || null, chip: hex(k.end.chip) || null, logoW: clamp(+k.end.logoW || 0, 0, 900) || null, flat: !!k.end.flat } : null,
    progress: k.progress?.on ? { on: true, icon: String(k.progress.icon || '').slice(0, 4) } : { on: false },
    music: k.music && k.music !== 'none' ? k.music : null,
    // a cutaway style: full-screen footage over the voice, light changes into the cuts, its own colour grade
    cutaways: !!k.cutaways, cuts: k.cuts === 'light' ? 'light' : null, look: /^[a-z_]{2,20}$/.test(k.look || '') ? k.look : null,
    mood: String(k.mood || '').slice(0, 120), why: String(k.why || '').slice(0, 400),
    direction: String(k.direction || '').slice(0, 400), base: /^lib_[a-z_]+$/.test(k.base || '') ? k.base : null,
    ...(k.design ? { design: normalizeDesign(k.design) } : {}), // a look composed for one brand (js/design.js)
    ...(k.brand ? { brand: String(k.brand) } : {}), // laid over with a brand look (js/brand.js)
    ...(/^[a-z]{2,12}$/.test(k.way || '') ? { way: k.way } : {}), // how the video it was made for is told (js/story.js)
  };
}
export function kitTheme(k, brandColor) {
  const F = n => FONTS[n]?.css || SANS;
  const c = k.colors, dark = lum(c.bg) < 0.25;
  const accent = hex(brandColor) || c.accent;
  return {
    paper: c.bg, paper2: c.bg2, dots: rgba(c.ink, dark ? 0.12 : 0.15), ink: c.ink, accent, accent2: c.accent2, muted: c.muted, card: c.card,
    tint: mix(c.card, accent, 0.06), line: rgba(c.ink, 0.13), frame: k.frame ? c.ink : rgba(c.ink, 0.18), shadow: dark ? 'rgba(0,0,0,.5)' : rgba(mix(c.ink, '#000000', 0.5), 0.16),
    block: c.ink, serif: F(k.fonts.head), sans: F(k.fonts.body), mono: F(k.fonts.label), hw: FONTS[k.fonts.head]?.w || 800,
    r: k.corners, texture: k.texture, rail: k.rail, upper: k.upper, end: k.end || null, design: k.design || null, lw: FONTS[k.fonts.label]?.w, grid: k.stage?.paper ? k.stage.grid : null,
    // on the stage (js/board.js) a paper look keeps its taped print, its two-colour headline and its torn labels
    print: k.stage?.paper ? { border: k.stage.border, color: k.stage.borderColor, tape: k.stage.tape, line2: k.title?.line2 || accent, label: k.end?.chip || accent } : null,
    cap: { shape: k.caption.shape, bg: k.caption.bg, text: k.caption.text, upper: k.caption.upper, font: F(k.caption.font || k.fonts.body), weight: FONTS[k.caption.font || k.fonts.body]?.w || 700, y: k.caption.y ?? null, stroke: k.caption.stroke || null, size: k.caption.size || null, align: k.caption.align || null, under: k.caption.under || null, mark: accent },
  };
}
// a STYLES entry for a kit, so every part of the app can use it like a built-in style
export function kitStyle(k) {
  return {
    name: k.name, kit: k, font: FONTS[k.fonts.head]?.css, weight: FONTS[k.fonts.head]?.w || 800, upper: k.upper,
    palettes: [[k.colors.bg, k.colors.bg2, k.colors.accent]], text: k.colors.ink, accent: k.colors.accent, grain: 0,
    transition: 'cut', mood: k.music || 'chill', pace: 1, caption: 'block', light: lum(k.colors.bg) > 0.4, paper: true, noMusic: !k.music,
  };
}

// load the web fonts before the first frames are drawn with them
export const fontsReady = typeof document !== 'undefined' && document.fonts
  ? pageLetters.then(() => Promise.all(['800 40px "Source Serif 4"', '700 40px "Source Serif 4"', '600 20px "IBM Plex Sans"', '700 20px "IBM Plex Sans"', '500 20px "IBM Plex Sans"', '600 20px "IBM Plex Mono"', '500 20px "IBM Plex Mono"'].map(f => document.fonts.load(f).catch(() => {}))))
  : Promise.resolve();

// ---------------------------------------------------------------- text helpers
let UP = false; // headline case of the current theme
let LT = 0;     // local time of the graphic being drawn (for items revealed in sync with speech)
export function accentSpans(s, up = false) {
  const out = []; let on = false;
  for (const raw of String(s ?? '').split(/\s+/).filter(Boolean).map(x => (up && UP ? x.toUpperCase() : x))) {
    const starts = raw.startsWith('*'), ends = /\*[.,!?:;'"’)]*$/.test(raw);
    if (starts) on = true;
    out.push({ t: raw.replace(/\*/g, ''), acc: on });
    if (ends) on = false;
  }
  return out;
}
export const plain = s => String(s ?? '').split(/\s+/).filter(Boolean).map(t => ({ t: t.replace(/\*/g, ''), acc: false }));
export function wrapWords(ctx, words, maxW) {
  const lines = []; let cur = [], w = 0;
  const sp = ctx.measureText(' ').width;
  for (const x of words) {
    const ww = ctx.measureText(x.t).width;
    if (cur.length && w + sp + ww > maxW) { lines.push(cur); cur = [x]; w = ww; }
    else { w += (cur.length ? sp : 0) + ww; cur.push(x); }
  }
  if (cur.length) lines.push(cur);
  return lines;
}
// the size at which the longest word still fits the width, so it never runs off the edge; leaves the font set to it
export function fitWord(ctx, words, maxW, size, face) {
  ctx.font = face(size); const widest = Math.max(0, ...words.map(x => ctx.measureText(x.t).width));
  if (widest > maxW) { size *= maxW / widest * 0.995; ctx.font = face(size); }
  return size;
}
// width of the 01, 02 … column: wide letters need more of it
function numberCol(ctx, pts, ns, T, least) { ctx.font = `${T.hw} ${ns}px ${T.serif}`; return Math.max(ns * least, ...pts.map((_, i) => ctx.measureText(String(i + 1).padStart(2, '0')).width + ns * 0.3)); }
export function drawWords(ctx, line, x, y, col, acc) {
  const sp = ctx.measureText(' ').width; let cx = x;
  ctx.textAlign = 'left';
  for (const w of line) { ctx.fillStyle = w.acc ? acc : col; ctx.fillText(w.t, cx, y); cx += ctx.measureText(w.t).width + sp; }
}
export function spaced(ctx, text, x, y, spacing) { let cx = x; for (const ch of text) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + spacing; } return cx - x - spacing; }
function spacedWidth(ctx, text, spacing) { let w = 0; for (const ch of text) w += ctx.measureText(ch).width + spacing; return Math.max(0, w - spacing); }

// ---------------------------------------------------------------- surfaces
let NOISE;
export function paper(ctx, x, y, w, h, T, u, rail = false) {
  const tex = T.texture || 'dots';
  if (tex === 'gradient' && T.paper2 && T.paper2 !== T.paper) { const g = ctx.createLinearGradient(x, y, x + w * 0.4, y + h); g.addColorStop(0, T.paper); g.addColorStop(1, T.paper2); ctx.fillStyle = g; }
  else ctx.fillStyle = T.paper;
  ctx.fillRect(x, y, w, h);
  const step = 40 * u, r = Math.max(1.2, 2.4 * u), lw = Math.max(1, 1.3 * u);
  if (tex === 'dots') {
    ctx.fillStyle = T.dots;
    for (let gy = y + step / 2; gy < y + h; gy += step) for (let gx = x + step / 2; gx < x + w; gx += step) ctx.fillRect(gx - r / 2, gy - r / 2, r, r);
    // ruler ticks on the right edge, like layout paper
    ctx.fillStyle = T.line; let k = 0;
    for (let gy = y + step; gy < y + h; gy += step, k++) { const L = (k % 5 === 0 ? 30 : 16) * u; ctx.fillRect(x + w - L, gy, L, lw); }
  } else if (tex === 'grid') {
    ctx.fillStyle = T.line;
    for (let gx = x + step; gx < x + w; gx += step) ctx.fillRect(gx, y, lw, h);
    for (let gy = y + step; gy < y + h; gy += step) ctx.fillRect(x, gy, w, lw);
  } else if (tex === 'lines') {
    ctx.fillStyle = T.line;
    for (let gy = y + step * 1.5; gy < y + h; gy += step * 1.2) ctx.fillRect(x, gy, w, lw);
    ctx.fillStyle = rgbaSafe(T.accent, 0.35); ctx.fillRect(x + 110 * u, y, Math.max(1, 2 * u), h);
  } else if (tex === 'noise') {
    if (!NOISE) { NOISE = document.createElement('canvas'); NOISE.width = NOISE.height = 160; const nc = NOISE.getContext('2d'); const d = nc.createImageData(160, 160); for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 22; } nc.putImageData(d, 0, 0); }
    ctx.save(); ctx.fillStyle = ctx.createPattern(NOISE, 'repeat'); ctx.fillRect(x, y, w, h); ctx.restore();
  }
  if (rail || T.rail) { ctx.fillStyle = T.accent; ctx.fillRect(x, y, 12 * u, h); }
}
const rgbaSafe = (c, a) => (/^#[0-9a-f]{6}$/i.test(c) ? rgba(c, a) : c);
// rectangle or rounded rectangle path
export function rr(ctx, x, y, w, h, r) { ctx.beginPath(); if (r > 0) ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); else ctx.rect(x, y, w, h); }
export function framedCard(ctx, x, y, w, h, T, u, inset = true) {
  const r = (T.r || 0) * u;
  ctx.save();
  ctx.shadowColor = T.shadow; ctx.shadowBlur = 40 * u; ctx.shadowOffsetY = 14 * u;
  ctx.fillStyle = T.card; rr(ctx, x, y, w, h, r); ctx.fill();
  ctx.restore();
  const i = inset && !r ? 14 * u : 0;
  ctx.strokeStyle = T.frame; ctx.lineWidth = Math.max(1, (r ? 2 : 2.4) * u); rr(ctx, x + i, y + i, w - 2 * i, h - 2 * i, r); ctx.stroke();
}
// a picture (img/video/canvas) covering a box; fy = vertical focus (0 top .. 1 bottom)
// The strip of the footage that stays beside (or above) a page: the middle of it, unless that would cut through the face.
// Measured in the footage itself, once for each page. A page that follows another one right away keeps its strip, so the
// picture does not jump between them. → [across, down], 0 to 1: the middle of the strip
const strips = new WeakMap();
export function stripFor(g, under, lt, tall, prior) {
  const was = strips.get(g), usual = tall ? [0.5, 0.4] : [0.5, 0.5]; if (was) return was.at;
  let b = null; try { b = under && findFace(under); } catch {} if (!b) { const at = strips.get(prior)?.at || usual; if (under && lt > 0.3) strips.set(g, { at }); return at; } // looked for again while the page is still coming in
  const n = tall ? 1 : 0, half = tall ? 21 : 18, a = b[n], z = a + b[n + 2], fits = at => at && a >= at[n] * 100 - half && z <= at[n] * 100 + half;
  const at = [strips.get(prior)?.at, usual].find(fits) || (tall ? [0.5, (a + z) / 200] : [(a + z) / 200, 0.5]); strips.set(g, { at }); return at;
}
export function cover(ctx, src, x, y, w, h, fy = 0.5, filter, fx = 0.5) {
  if (!src) return false;
  const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
  if (!sw || !sh) return false;
  const s = Math.max(w / sw, h / sh), vw = w / s, vh = h / s;
  const sx = clamp(sw * fx - vw / 2, 0, sw - vw), sy = clamp(sh * fy - vh / 2, 0, sh - vh);
  ctx.save(); if (filter) ctx.filter = filter;
  ctx.drawImage(src, sx, sy, vw, vh, x, y, w, h);
  ctx.restore(); return true;
}

// ---------------------------------------------------------------- content block (laid out in a column; returns height)
// draw=false measures only. s = font scale. a(i) = reveal 0..1 for element i.
export function content(ctx, g, box, T, u, s, a, draw) {
  const { x, w } = box; let y = box.y;
  // an item with its own reveal time (g.reveal[i], seconds into the graphic) appears when it is said
  const rv = (i, k) => Array.isArray(g.reveal) && g.reveal[i] != null ? () => clamp((LT - g.reveal[i]) / 0.35, 0, 1) : k;
  const P = (k, fn) => { const v = typeof k === 'function' ? k() : a(k); if (draw && v > 0) { ctx.save(); ctx.globalAlpha *= v; ctx.translate(0, (1 - easeOut(v)) * 18 * u); fn(); ctx.restore(); } };
  const kind = g.kind;
  const hs = (kind === 'statement' ? 104 : kind === 'chapter' ? 96 : kind === 'cta' ? 84 : kind === 'article' ? 72 : kind === 'quote' ? 60 : 68) * u * s;

  if (g.kicker) {
    const ks = 26 * u * s;
    ctx.font = `600 ${ks}px ${T.mono}`;
    P(0, () => {
      ctx.fillStyle = T.accent; ctx.beginPath(); ctx.arc(x + ks * 0.32, y + ks * 0.52, ks * 0.28, 0, 7); ctx.fill();
      ctx.textBaseline = 'top'; spaced(ctx, String(g.kicker).toUpperCase(), x + ks * 1.0, y, ks * 0.26);
    });
    y += ks * 2.2;
  }

  if (kind === 'chapter' && g.number != null && g.number !== '') {
    const ns = 170 * u * s; ctx.font = `${T.hw} ${ns}px ${T.serif}`; ctx.textBaseline = 'top';
    P(1, () => { ctx.fillStyle = T.accent; ctx.fillText(String(g.number).padStart(2, '0'), x - ns * 0.04, y); });
    y += ns * 1.02;
  }

  if (kind === 'stat') {
    const raw = String(g.stat ?? ''); let ns = 210 * u * s;
    ctx.font = `${T.hw} ${ns}px ${T.serif}`;
    const sw = ctx.measureText(raw).width; if (sw > w) { ns *= w / sw; ctx.font = `${T.hw} ${ns}px ${T.serif}`; }
    ctx.textBaseline = 'top';
    P(1, () => {
      // count the number up: "$2.4T" animates its numeric part
      const m = raw.match(/^([^\d-]*)(-?[\d.,]*\d)(.*)$/); let shown = raw;
      if (m && /^\s*([%x+]|[KMBT]|bn|GW|MW|TW|k)?\+?\s*$/i.test(m[3])) { const target = parseFloat(m[2].replace(/,/g, '')); const dec = (m[2].split('.')[1] || '').length; const v = target * easeOut(clamp(a(1) * 1.25, 0, 1)); shown = m[1] + v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: m[2].includes(',') }) + m[3]; }
      ctx.fillStyle = T.accent; ctx.fillText(shown, x - ns * 0.03, y);
    });
    y += ns * 1.05;
    if (g.label) {
      const ws = accentSpans(g.label), ls = fitWord(ctx, ws, w, 46 * u * s, z => `600 ${z}px ${T.sans}`);
      const lines = wrapWords(ctx, ws, w);
      P(2, () => { ctx.textBaseline = 'top'; lines.forEach((l, i) => drawWords(ctx, l, x, y + i * ls * 1.28, T.ink, T.accent)); });
      y += lines.length * ls * 1.28 + ls * 0.4;
    }
  }

  if (kind === 'quote') {
    const qw = accentSpans(g.quote || g.headline, true), qs = fitWord(ctx, qw, w, hs, z => `${T.hw} ${z}px ${T.serif}`); ctx.font = `${T.hw} ${qs * 2.4}px ${T.serif}`; ctx.textBaseline = 'top';
    P(1, () => { ctx.fillStyle = T.accent; ctx.fillText('“', x - qs * 0.1, y - qs * 0.45); });
    y += qs * 1.25;
    ctx.font = `${T.hw} ${qs}px ${T.serif}`;
    const lines = wrapWords(ctx, qw, w);
    P(2, () => { lines.forEach((l, i) => drawWords(ctx, l, x, y + i * qs * 1.18, T.ink, T.accent)); });
    y += lines.length * qs * 1.18 + qs * 0.45;
    if (g.name) {
      const by = ('— ' + g.name + (g.role ? ', ' + g.role : '')).toUpperCase(); let ns = 26 * u * s; ctx.font = `600 ${ns}px ${T.mono}`;
      const bw = spacedWidth(ctx, by, ns * 0.18); if (bw > w) { ns *= w / bw; ctx.font = `600 ${ns}px ${T.mono}`; }
      P(3, () => { ctx.fillStyle = T.muted; ctx.textBaseline = 'top'; spaced(ctx, by, x, y, ns * 0.18); });
      y += ns * 1.8;
    }
    return y - box.y;
  }

  // headline: big serif, one red accent
  if (g.headline && kind !== 'lower') {
    const ws = accentSpans(g.headline, true), fs = fitWord(ctx, ws, w, hs, z => `${T.hw} ${z}px ${T.serif}`); ctx.textBaseline = 'top';
    const lines = wrapWords(ctx, ws, w);
    P(kind === 'stat' ? 3 : 1, () => lines.forEach((l, i) => drawWords(ctx, l, x, y + i * fs * 1.08, T.ink, T.accent)));
    y += lines.length * fs * 1.08 + fs * 0.22;
  }

  if (kind === 'points') {
    P(2, () => { ctx.fillStyle = T.frame; ctx.fillRect(x, y, w, Math.max(1, 2.4 * u)); });
    y += 44 * u * s;
    const pts = (g.points || []).slice(0, 5);
    const ns = 60 * u * s, numW = numberCol(ctx, pts, ns, T, 1.6), ts = fitWord(ctx, pts.flatMap(pt => accentSpans(pt)), w - numW, 44 * u * s, z => `600 ${z}px ${T.sans}`);
    pts.forEach((pt, i) => {
      ctx.font = `600 ${ts}px ${T.sans}`;
      const lines = wrapWords(ctx, accentSpans(pt), w - numW);
      const rowH = Math.max(ns * 1.0, lines.length * ts * 1.28);
      P(rv(i, 3 + i), () => {
        ctx.textBaseline = 'top'; ctx.font = `${T.hw} ${ns}px ${T.serif}`; ctx.fillStyle = T.accent; ctx.fillText(String(i + 1).padStart(2, '0'), x, y - ns * 0.1);
        ctx.font = `600 ${ts}px ${T.sans}`; lines.forEach((l, k) => drawWords(ctx, l, x + numW, y + ns * 0.08 + k * ts * 1.28, T.ink, T.accent));
        if (i < pts.length - 1) { ctx.fillStyle = T.line; ctx.fillRect(x + numW, y + rowH + 22 * u * s, w - numW, Math.max(1, 1.6 * u)); }
      });
      y += rowH + 46 * u * s;
    });
  }

  if (kind === 'cards') {
    y += 10 * u * s;
    const pts = (g.points || []).slice(0, 4), n = Math.max(1, pts.length);
    const vertical = box.vertical;
    const gap = 26 * u * s, ns = 62 * u * s, pad = 32 * u * s;
    const cw = vertical ? w : (w - gap * (n - 1)) / n;
    const numW = numberCol(ctx, pts, ns, T, 1.5), ts = fitWord(ctx, pts.flatMap(pt => accentSpans(pt)), vertical ? cw - pad * 2 - numW : cw - pad * 2, 40 * u * s, z => `600 ${z}px ${T.sans}`);
    ctx.font = `600 ${ts}px ${T.sans}`;
    const wrapped = pts.map(pt => wrapWords(ctx, accentSpans(pt), vertical ? cw - pad * 2 - numW : cw - pad * 2));
    const ch = vertical ? 0 : pad * 2 + ns * 1.25 + Math.max(...wrapped.map(l => l.length)) * ts * 1.3;
    pts.forEach((pt, i) => {
      const hgt = vertical ? pad * 1.8 + Math.max(ns, wrapped[i].length * ts * 1.3) : ch;
      const cx = vertical ? x : x + i * (cw + gap), cy = y;
      P(rv(i, 2 + i), () => {
        const cr = (T.r || 0) * u;
        ctx.fillStyle = T.tint; rr(ctx, cx, cy, cw, hgt, cr); ctx.fill();
        ctx.strokeStyle = T.frame; ctx.lineWidth = Math.max(1, 2 * u); rr(ctx, cx, cy, cw, hgt, cr); ctx.stroke();
        ctx.save(); rr(ctx, cx, cy, cw, hgt, cr); ctx.clip(); ctx.fillStyle = T.accent; ctx.fillRect(cx, cy, cw, 7 * u); ctx.restore();
        ctx.textBaseline = 'top'; ctx.font = `${T.hw} ${ns}px ${T.serif}`; ctx.fillStyle = T.accent;
        if (vertical) { ctx.fillText(String(i + 1).padStart(2, '0'), cx + pad, cy + pad * 0.85); ctx.font = `600 ${ts}px ${T.sans}`; wrapped[i].forEach((l, k) => drawWords(ctx, l, cx + pad + numW, cy + pad * 0.85 + ns * 0.1 + k * ts * 1.3, T.ink, T.accent)); }
        else { ctx.fillText(String(i + 1).padStart(2, '0'), cx + pad, cy + pad); ctx.font = `600 ${ts}px ${T.sans}`; wrapped[i].forEach((l, k) => drawWords(ctx, l, cx + pad, cy + pad + ns * 1.25 + k * ts * 1.3, T.ink, T.accent)); }
      });
      if (vertical) y += hgt + gap;
    });
    if (!vertical) y += ch + gap;
  }

  if (kind === 'chart') {
    const data = (g.data || []).slice(0, 7).map(d => ({ ...d, value: Number(String(d.value).replace(/[^\d.-]/g, '')) || 0 }));
    if (data.length) {
      y += 18 * u * s;
      const ls = 34 * u * s, bh = 46 * u * s, gap = 26 * u * s;
      ctx.font = `600 ${ls}px ${T.sans}`;
      const labW = Math.min(w * 0.4, Math.max(...data.map(d => ctx.measureText(String(d.label || '')).width)) + 22 * u);
      const max = Math.max(...data.map(d => Math.abs(d.value))) || 1;
      const hiIdx = data.some(d => d.hi) ? -1 : data.reduce((m, d, i) => (d.value > data[m].value ? i : m), 0);
      const fmt = v => `${g.unitPrefix || ''}${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}${g.unit || ''}`;
      ctx.font = `600 ${ls * 0.9}px ${T.mono}`;
      const valW = Math.max(...data.map(d => ctx.measureText(fmt(d.value)).width)) + 24 * u;
      data.forEach((d, i) => {
        P(2 + i, () => {
          const grow = easeOut(clamp(a(2 + i) * 1.2, 0, 1));
          const bw = Math.max(0, w - labW - valW) * (Math.abs(d.value) / max) * grow;
          ctx.textBaseline = 'middle'; ctx.font = `600 ${ls}px ${T.sans}`; ctx.fillStyle = T.ink; ctx.fillText(String(d.label || ''), x, y + bh / 2);
          ctx.fillStyle = d.hi || i === hiIdx ? T.accent : T.ink; ctx.fillRect(x + labW, y, Math.max(3 * u, bw), bh);
          ctx.font = `600 ${ls * 0.9}px ${T.mono}`; ctx.fillStyle = T.ink;
          ctx.fillText(fmt(d.value * grow), x + labW + bw + 14 * u, y + bh / 2);
        });
        y += bh + gap;
      });
    }
  }

  if (g.dek && kind !== 'lower') {
    const ds = (kind === 'article' ? 38 : 36) * u * s; ctx.font = `500 ${ds}px ${T.sans}`;
    const lines = wrapWords(ctx, plain(g.dek), w);
    y += ds * 0.2;
    P(9, () => { ctx.textBaseline = 'top'; lines.forEach((l, i) => drawWords(ctx, l, x, y + i * ds * 1.38, T.muted, T.accent)); });
    y += lines.length * ds * 1.38 + ds * 0.4;
  }

  if (kind === 'cta' && (g.url || g.button)) {
    const bs = 34 * u * s; y += bs * 0.8;
    if (g.url) {
      // the address typed into a search bar with a red cursor
      const bh = bs * 2.2, bw = w;
      P(10, () => {
        ctx.fillStyle = T.card; rr(ctx, x, y, bw, bh, Math.min(bh / 2, (T.r || 0) * u)); ctx.fill();
        ctx.strokeStyle = T.frame; ctx.lineWidth = Math.max(1, 2 * u); rr(ctx, x, y, bw, bh, Math.min(bh / 2, (T.r || 0) * u)); ctx.stroke();
        const txt = String(g.url); const n = Math.floor(txt.length * clamp((a(10) - 0.15) / 0.7, 0, 1));
        ctx.font = `500 ${bs}px ${T.mono}`; ctx.textBaseline = 'middle'; ctx.fillStyle = T.ink;
        const shown = txt.slice(0, n); ctx.fillText(shown, x + bs * 0.8, y + bh / 2);
        ctx.fillStyle = T.accent; ctx.fillRect(x + bs * 0.8 + ctx.measureText(shown).width + 4 * u, y + bh * 0.25, 3.5 * u, bh * 0.5);
      });
      y += bh + bs * 0.6;
    }
    if (g.button) {
      ctx.font = `600 ${bs}px ${T.sans}`;
      const bw = ctx.measureText(g.button + '  →').width + bs * 1.6, bh = bs * 2.1;
      P(11, () => { ctx.fillStyle = T.ink; rr(ctx, x, y, bw, bh, Math.min(bh / 2, (T.r || 0) * u)); ctx.fill(); ctx.fillStyle = T.paper; ctx.textBaseline = 'middle'; ctx.fillText(g.button + '  →', x + bs * 0.8, y + bh / 2); });
      y += bh + bs * 0.4;
    }
  }

  if ((g.source || g.meta) && kind !== 'lower') {
    const ss = 24 * u * s; ctx.font = `500 ${ss}px ${T.mono}`;
    y += ss * 0.5;
    const lines = wrapWords(ctx, plain(String(g.meta || g.source).toUpperCase()), w);
    P(12, () => { ctx.fillStyle = T.muted; ctx.textBaseline = 'top'; lines.forEach((l, i) => spaced(ctx, l.map(q => q.t).join(' '), x, y + i * ss * 1.5, ss * 0.16)); });
    y += lines.length * ss * 1.5 + ss * 0.4;
  }
  return y - box.y;
}

// biggest font scale (up to maxUp) whose block still fits maxH
export function scaleToFit(ctx, g, box, T, u, maxH, maxUp = 1) {
  const fits = s => content(ctx, g, { ...box, y: 0 }, T, u, s, () => 1, false) <= maxH;
  if (fits(maxUp)) return maxUp;
  let lo = 0.45, hi = maxUp;
  for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
  return lo;
}

// ---------------------------------------------------------------- the graphic
// opts: { under: canvas with the frame beneath (the speaker) or null, media: img/video for the page window,
//         capsOn, hit(x, y, w, h) }. Returns { capY, capX, capW } so captions can move out of the way.
export function drawGraphic(ctx, W, H, g, lt, d, T, opts = {}) {
  if (g.draw?.type === 'scene') { UP = false; LT = lt; const r = drawSceneGraphic(ctx, W, H, g, lt, d, T, opts); if (g.draw.place === 'beside' && opts.under) pageState.over = 'split'; return r; } // a drawn scene (js/scene.js)
  if (g.draw?.type === 'code') return drawCodeGraphic(ctx, W, H, g, lt, d, T, opts); // written as code by a designer (js/drawn.js)
  if (g.kind === 'infographic' && g.draw) { UP = !!T.upper; LT = lt; return drawInfographic(ctx, W, H, g, lt, d, T, opts); }
  if (T.design && g.kind !== 'lower') { UP = false; LT = lt; return drawDesignGraphic(ctx, W, H, g, lt, d, T, opts); }
  const u = Math.min(W, H) / 1080, vertical = H > W;
  UP = !!T.upper; LT = lt;
  const under = opts.under || null;
  const kind = GRAPHIC_KINDS.includes(g.kind) ? g.kind : 'statement';
  let layout = kind === 'lower' ? 'overlay' : kind === 'page' || kind === 'cta' ? 'full' : (g.layout || 'full');
  if (!under && layout !== 'full') layout = 'full';
  const ain = easeOut(clamp(lt / 0.4, 0, 1)), aout = clamp((d - lt) / 0.28, 0, 1);
  // staged reveal: kicker, headline, rule, then items one by one across the first part of the shot
  const items = Math.max(1, g.points?.length || g.data?.length || 1);
  const stepT = clamp((d - 1.4) / (items + 2), 0.2, 0.9);
  const bare = !g.kicker && !g.headline; // nothing above the list: its first line comes with the page, so it is never empty
  const a = i => clamp((lt - 0.2 - (i <= 2 ? i * 0.12 : i >= 9 ? 0.5 + items * stepT * 0.6 : bare ? (i - 3) * stepT : 0.36 + (i - 2) * stepT)) / 0.35, 0, 1);
  const res = {};

  ctx.save();
  if (kind === 'lower') { drawLower(ctx, W, H, g, T, u, vertical, Math.min(ain, aout)); ctx.restore(); return res; }
  if (kind === 'endcard') { drawEndcard(ctx, W, H, g, T, u, lt, opts.media, opts.hit); ctx.restore(); return res; }

  if (layout === 'overlay') {
    // a framed card floating over the speaker, kept clear of the face (lower part of the frame)
    const panel = vertical ? { x: W * 0.05, y: H * 0.5, w: W * 0.9, h: H * 0.44 } : { x: W * 0.52, y: H * 0.1, w: W * 0.43, h: H * 0.8 };
    ctx.globalAlpha = Math.min(ain, aout); ctx.translate(0, (1 - ain) * 40 * u);
    const pad = 56 * u, box = { x: panel.x + pad, w: panel.w - pad * 2, vertical: true };
    const s = scaleToFit(ctx, g, box, T, u, panel.h - pad * 2, 1.25);
    const h = content(ctx, g, { ...box, y: 0 }, T, u, s, () => 1, false);
    const ch = h + pad * 2, cy = vertical ? panel.y + panel.h - ch : panel.y + (panel.h - ch) / 2;
    framedCard(ctx, panel.x, cy, panel.w, ch, T, u);
    content(ctx, g, { ...box, y: cy + pad }, T, u, s, a, true);
    opts.hit?.(panel.x, cy, panel.w, ch);
    if (vertical) res.capY = (cy - 70 * u) / H; else { res.capX = 0.26; res.capW = 0.46; }
    ctx.restore(); return res;
  }

  if (layout === 'split') {
    // the speaker keeps a strip of the frame, the slide takes the rest
    const k = inOut(lt, d, opts, 0.5, 0.4); // stays open between two pages
    let spk;
    if (vertical) spk = { x: 0, y: 0, w: W, h: lerp(H, H * 0.42, k) };
    else spk = { x: 0, y: 0, w: lerp(W, W * 0.36, k), h: H };
    paper(ctx, 0, 0, W, H, T, u);
    const [fx, fy] = stripFor(g, under, lt, vertical, opts.prior); cover(ctx, under, spk.x, spk.y, spk.w, spk.h, fy, undefined, fx);
    ctx.fillStyle = T.accent;
    if (vertical) ctx.fillRect(0, spk.y + spk.h - 4 * u, W, 8 * u); else ctx.fillRect(spk.x + spk.w - 4 * u, 0, 8 * u, H);
    ctx.globalAlpha = Math.min(clamp((lt - 0.25) / 0.3, 0, 1), aout);
    if (ctx.globalAlpha > 0) {
      const full = vertical ? { x: 0, y: H * 0.42, w: W, h: H * 0.58 } : { x: W * 0.36, y: 0, w: W * 0.64, h: H };
      if (kind === 'article') drawArticle(ctx, full, g, T, u, true, a, opts.media);
      else cardIn(ctx, g, full, T, u, a, kind, true, opts.hit);
    }
    if (vertical) res.capY = 0.355; else { res.capX = 0.18; res.capW = 0.32; }
    ctx.restore(); return res;
  }

  // full: a paper page slides in over the speaker and out again
  const slideIn = opts.static || !under || opts.after ? 0 : 1 - easeOut(clamp(lt / 0.38, 0, 1)), slideOut = opts.static || !under || opts.before ? 0 : easeInOut(clamp((lt - d + 0.3) / 0.3, 0, 1));
  ctx.translate(slideIn * W - slideOut * W, 0);
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 50 * u; ctx.fillStyle = T.paper; ctx.fillRect(0, 0, W, H); ctx.restore();
  paper(ctx, 0, 0, W, H, T, u, kind !== 'page' && kind !== 'cta');
  // the spoken words sit under the page: higher in vertical, where an app's own buttons cover the bottom. Glow captions take two lines.
  const capY = vertical ? 0.78 : Math.max(0.87, T.cap?.y ?? 0), low = vertical ? 0.7 : T.cap?.shape === 'glow' ? 0.77 : 0.805;
  const top = vertical ? H * 0.05 : opts.capsOn ? H * 0.08 : 0, bottom = H * (opts.capsOn ? low : 0.95);
  const area = { x: 0, y: top, w: W, h: bottom - top };
  if (kind === 'page') drawPage(ctx, W, H, g, T, u, vertical, a, opts, lt);
  else if (kind === 'article') drawArticle(ctx, area, g, T, u, vertical, a, opts.media);
  else cardIn(ctx, g, area, T, u, a, kind, vertical, opts.hit, !vertical && opts.capsOn);
  if (opts.capsOn) res.capY = capY;
  ctx.restore(); return res;
}

// A moving picture (js/infographic.js) with at most a label and one line of words above it. `full` fills the frame like
// b-roll while the voice carries on, `split` sits under (or beside) the speaker, `overlay` is a card over the lower part.
function drawInfographic(ctx, W, H, g, lt, d, T, opts) {
  const u = Math.min(W, H) / 1080, tall = H > W, room = tall && opts.under && T.design, under = opts.under && T.design && !room ? speaker(opts.under, T.design, W, H) : opts.under, layout = under ? g.layout || 'split' : 'full';
  const k = room ? inOut(lt, d, opts) : inOut(lt, d, opts, 0.45, 0.35), v = room ? inRoom(lt, d, opts) : opts.static ? 1 : Math.min(clamp((lt - 0.2) / 0.3, 0, 1), clamp((d - lt) / 0.25, 0, 1)), t = Math.max(0, lt - (opts.after ? 0 : 0.2));
  const big = T.design ? 1.4 : 1; // a designed look speaks louder
  const fill = (R, TT, side) => {
    const small = contrast(hexOf(TT.muted) || TT.ink, TT.paper) >= 4 ? TT.muted : TT.ink; let y = R.y; const a = i => clamp((t - i * 0.12) / 0.35, 0, 1);
    if (g.kicker) { const ks = 25 * u * big, kt = String(g.kicker).toUpperCase(); ctx.save(); ctx.globalAlpha *= a(0); ctx.font = `600 ${ks}px ${TT.mono}`; ctx.textBaseline = 'top'; ctx.fillStyle = TT.accent; ctx.fillRect(R.x, y + ks * 0.18, ks * 0.6, ks * 0.6); ctx.fillStyle = small; spaced(ctx, kt, R.x + ks, y, Math.min(ks * 0.16, Math.max(0, (R.w - ks - ctx.measureText(kt).width) / kt.length))); ctx.restore(); y += ks * 1.9; }
    if (g.headline) {
      const words = accentSpans(g.headline, true), face = z => `${TT.hw} ${z}px ${TT.serif}`, hot = readable(hexOf(TT.accent) || TT.accent, hexOf(TT.paper) || '#FFFFFF', 3); let fs = fitWord(ctx, words, R.w, (side ? 62 : 84) * u * big, face), ls = wrapWords(ctx, words, R.w);
      for (let i = 0; i < 8 && ls.length > 2; i++) { fs *= 0.9; ctx.font = face(fs); ls = wrapWords(ctx, words, R.w); }
      const q = a(1); ctx.save(); ctx.globalAlpha *= q; ctx.translate(0, (1 - easeOut(q)) * 18 * u); ctx.textBaseline = 'top'; ls.forEach((l, i) => drawWords(ctx, l, R.x, y + i * fs * 1.04, TT.ink, hot)); ctx.restore(); y += ls.length * fs * 1.04 + 26 * u;
    }
    const meta = String(g.meta || g.source || '').replace(/\*/g, ''), ms = 23 * u, foot = meta ? ms * 1.9 : 0;
    drawPicture(ctx, { x: R.x, y, w: R.w, h: R.y + R.h - y - foot }, g.draw, TT, u, t, d - 0.4, g.reveal?.map(x => (x == null ? null : Math.max(0.2, x - 0.2))));
    if (meta) { ctx.save(); ctx.globalAlpha *= a(5); ctx.font = `500 ${ms}px ${TT.mono}`; ctx.textBaseline = 'top'; ctx.fillStyle = small; ctx.fillText(meta.toUpperCase(), R.x, R.y + R.h - ms, R.w); ctx.restore(); }
  };
  ctx.save(); const capY = room && layout !== 'full' ? makeRoom(ctx, under, W, H, T, k, lt) : 0; if (capY && k > 0.3) pageState.over = 'split';
  if (layout === 'overlay') {
    const P = tall ? { x: W * 0.05, y: H * 0.52, w: W * 0.9, h: H * 0.4 } : { x: W * 0.52, y: H * 0.1, w: W * 0.43, h: H * 0.8 }, p = 44 * u;
    ctx.globalAlpha = room ? v : k; ctx.translate(0, (1 - (room ? easeOut(v) : k)) * 60 * u); framedCard(ctx, P.x, P.y, P.w, P.h, T, u); opts.hit?.(P.x, P.y, P.w, P.h);
    const ink = contrast(T.ink, T.card) >= 4.5 ? T.ink : contrast('#111111', T.card) > 4.5 ? '#111111' : '#FFFFFF'; fill({ x: P.x + p, y: P.y + p, w: P.w - 2 * p, h: P.h - 2 * p }, { ...T, ink, paper: T.card, accent: readable(T.accent, T.card, 3), muted: mix(ink, T.card, 0.35) }, true);
    ctx.restore(); return tall ? { capY: capY || 0.48 } : { capX: 0.26, capW: 0.46 };
  }
  if (room && layout === 'split') {
    const R = { x: W * 0.065, y: H * 0.52, w: W * 0.87, h: H * 0.41 }; ctx.globalAlpha = v; ctx.translate(0, (1 - easeOut(v)) * 40 * u);
    if (v > 0) fill(R, T, true); opts.hit?.(R.x, R.y, R.w, R.h); ctx.restore(); return { capY };
  }
  if (layout === 'split') {
    const S = tall ? { x: 0, y: 0, w: W, h: lerp(H, H * 0.42, k) } : { x: 0, y: 0, w: lerp(W, W * 0.36, k), h: H };
    const [fx, fy] = stripFor(g, under, lt, tall, opts.prior); paper(ctx, 0, 0, W, H, T, u); cover(ctx, under, S.x, S.y, S.w, S.h, fy, undefined, fx); ctx.fillStyle = T.accent; tall ? ctx.fillRect(0, S.h - 4 * u, W, 8 * u) : ctx.fillRect(S.w - 4 * u, 0, 8 * u, H);
    const R = tall ? { x: W * 0.065, y: H * 0.45, w: W * 0.87, h: H * 0.475 } : { x: W * 0.4, y: H * 0.08, w: W * 0.56, h: H * 0.84 }; ctx.beginPath(); tall ? ctx.rect(0, S.h + 4 * u, W, H) : ctx.rect(S.w + 4 * u, 0, W, H); ctx.clip(); ctx.translate(tall ? 0 : S.w - W * 0.36, tall ? S.h - H * 0.42 : 0);
    ctx.globalAlpha = v; if (v > 0) fill(R, T, true); opts.hit?.(R.x, R.y, R.w, R.h);
    ctx.restore(); if (k > 0.3) pageState.over = 'split'; return tall ? { capY: 0.365 } : { capX: 0.18, capW: 0.32 };
  }
  // full: cuts in like b-roll and keeps drifting
  if (T.design && under) pageMove(ctx, T.design.motion.enter, inOut(lt, d, opts, 0.45, 0.35), W, H); // the way this look brings in its other pages
  else ctx.globalAlpha = opts.static || !under ? 1 : Math.min(opts.after ? 1 : clamp(lt / 0.16, 0, 1), opts.before ? 1 : clamp((d - lt) / 0.16, 0, 1));
  paper(ctx, 0, 0, W, H, T, u); const z = 1 + 0.035 * clamp(lt / Math.max(3, d), 0, 1); ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2);
  const top = tall ? H * 0.1 : H * 0.07, R = { x: W * 0.07, y: top, w: W * 0.86, h: H * (opts.capsOn ? (tall ? 0.71 : 0.8) : 0.9) - top }; fill(R, T, !tall); opts.hit?.(R.x, R.y, R.w, R.h);
  ctx.restore(); return opts.capsOn ? { capY: tall ? 0.78 : Math.max(0.87, T.cap?.y ?? 0) } : {};
}

// content centred in an area, on a white framed card for list-like kinds, straight on the paper for big type
function cardIn(ctx, g, area, T, u, a, kind, narrow, hit, tight) { // tight: a low frame that already gave up its lower part to the spoken words
  const onCard = ['points', 'cards', 'chart', 'quote'].includes(kind);
  const mx = area.w * (narrow ? 0.06 : 0.09);
  const card = { x: area.x + mx, w: area.w - mx * 2 };
  const padX = onCard ? 64 * u : 20 * u, padY = onCard ? 60 * u : 0;
  const inner = { x: card.x + padX, w: card.w - padX * 2, vertical: narrow || card.w < 1000 * u };
  const s = scaleToFit(ctx, g, inner, T, u, area.h * (tight ? (onCard ? 0.94 : 0.82) : onCard ? 0.8 : 0.7) - padY * 2, 1.7);
  const h = content(ctx, g, { ...inner, y: 0 }, T, u, s, () => 1, false);
  const ch = h + padY * 2, cy = area.y + (area.h - ch) / 2;
  if (onCard) framedCard(ctx, card.x, cy, card.w, ch, T, u);
  content(ctx, g, { ...inner, y: cy + padY }, T, u, s, a, true);
  hit?.(card.x, cy, card.w, ch);
}

// The footage page: a window cut into the paper with real footage (or the speaker, or a drawn visual),
// ONE serif take line under it and one mono source/date label.
function drawPage(ctx, W, H, g, T, u, vertical, a, opts, lt) {
  let win, tx, ty, tw;
  if (vertical) { win = { x: 80 * u, y: 150 * u, w: W - 160 * u, h: opts.capsOn ? Math.min(690 * u, H * 0.7 - 475 * u) : 690 * u }; tx = 80 * u; ty = win.y + win.h + 140 * u; tw = W - 160 * u; }
  else if (W < H * 1.3) { win = { x: 80 * u, y: 110 * u, w: W - 160 * u, h: (opts.capsOn ? 450 : 600) * u }; tx = 80 * u; ty = win.y + win.h + 115 * u; tw = W - 160 * u; } // square: the words go under the window
  else { win = { x: W * 0.06, y: H * 0.14, w: W * 0.5, h: W * 0.5 * 0.5625 }; tx = W * 0.61; tw = W * 0.33; ty = H * 0.4; }
  // white mat + ink frame, then what's inside the window
  const m = 16 * u;
  const wr = (T.r || 0) * u;
  ctx.save(); ctx.shadowColor = T.shadow; ctx.shadowBlur = 30 * u; ctx.shadowOffsetY = 10 * u; ctx.fillStyle = T.card; rr(ctx, win.x - m, win.y - m, win.w + 2 * m, win.h + 2 * m, wr ? wr + m : 0); ctx.fill(); ctx.restore();
  ctx.save(); rr(ctx, win.x, win.y, win.w, win.h, wr); ctx.clip();
  let drew = false;
  const visual = g.stat != null && g.stat !== '' || g.data?.length || g.points?.length;
  if (opts.media || (!visual && opts.under)) {
    const z = 1.0 + 0.04 * clamp(lt / 6, 0, 1); // slow push-in
    ctx.translate(win.x + win.w / 2, win.y + win.h / 2); ctx.scale(z, z); ctx.translate(-(win.x + win.w / 2), -(win.y + win.h / 2));
    drew = cover(ctx, opts.media || opts.under, win.x, win.y, win.w, win.h, opts.media ? 0.45 : 0.4);
  }
  if (!drew && visual) {
    ctx.fillStyle = T.card; ctx.fillRect(win.x, win.y, win.w, win.h);
    const inner = { x: win.x + 56 * u, w: win.w - 112 * u, vertical: true };
    const sub = { kind: g.data?.length ? 'chart' : g.stat != null && g.stat !== '' ? 'stat' : 'points', stat: g.stat, label: g.label, data: g.data, unit: g.unit, unitPrefix: g.unitPrefix, points: g.points };
    const s = scaleToFit(ctx, sub, inner, T, u, win.h - 110 * u, 1.3);
    const h = content(ctx, sub, { ...inner, y: 0 }, T, u, s, () => 1, false);
    content(ctx, sub, { ...inner, y: win.y + (win.h - h) / 2 }, T, u, s, i => a(i + 1), true);
    drew = true;
  }
  if (!drew) { ctx.fillStyle = T.tint; ctx.fillRect(win.x, win.y, win.w, win.h); }
  ctx.restore();
  ctx.strokeStyle = T.frame; ctx.lineWidth = Math.max(1, 2.4 * u); rr(ctx, win.x, win.y, win.w, win.h, wr); ctx.stroke();
  opts.hit?.(win.x, win.y, win.w, win.h);
  // the take
  const take = g.headline || g.take || '';
  if (take) {
    const words = accentSpans(take, true), face = z => `${T.hw} ${z}px ${T.serif}`;
    let fs = fitWord(ctx, words, tw, (vertical ? 92 : 78) * u, face);
    let lines = wrapWords(ctx, words, tw);
    if (lines.length > 2) { fs *= 0.8; ctx.font = face(fs); lines = wrapWords(ctx, words, tw); }
    const v = a(1);
    ctx.save(); ctx.globalAlpha *= v; ctx.translate(0, (1 - easeOut(v)) * 20 * u); ctx.textBaseline = 'alphabetic';
    lines.forEach((l, i) => drawWords(ctx, l, tx, ty + i * fs * 1.06, T.ink, T.accent));
    ctx.restore();
    ty += (lines.length - 1) * fs * 1.06 + 66 * u;
  }
  const label = g.meta || g.source || (visual ? null : g.label);
  if (label) {
    const ls = 26 * u; ctx.font = `600 ${ls}px ${T.mono}`;
    const v = a(2); ctx.save(); ctx.globalAlpha *= v; ctx.fillStyle = T.accent; ctx.textBaseline = 'alphabetic';
    spaced(ctx, String(label).toUpperCase(), tx, ty, ls * 0.2); ctx.restore();
  }
}

function drawArticle(ctx, area, g, T, u, vertical, a, img) {
  const pad = (vertical ? 70 : 100) * u;
  const ga = { ...g, kind: 'article' };
  if (vertical || !img) {
    const iw = area.w - pad * 2, ih = img ? Math.min(iw * 0.62, area.h * 0.42) : 0;
    const box = { x: area.x + pad, w: iw, vertical: true };
    const s = scaleToFit(ctx, ga, box, T, u, (area.h - ih - pad * 1.6 - (img ? 60 * u : 0)) * 0.8, 1.6);
    const h = content(ctx, ga, { ...box, y: 0 }, T, u, s, () => 1, false);
    let y = area.y + (area.h - (ih + (img ? 60 * u : 0) + h)) / 2;
    if (img) { photo(ctx, img, area.x + pad, y, iw, ih, T, u, a(1)); y += ih + 60 * u; }
    content(ctx, ga, { ...box, y }, T, u, s, a, true);
  } else {
    const iw = area.w * 0.46, ih = iw * 0.56;
    const ix = area.x + pad, iy = area.y + (area.h - ih) / 2;
    photo(ctx, img, ix, iy, iw, ih, T, u, a(1));
    const tx = ix + iw + 70 * u;
    const box = { x: tx, w: area.x + area.w - tx - pad, vertical: true };
    const s = scaleToFit(ctx, ga, box, T, u, area.h * 0.7, 1.5);
    const h = content(ctx, ga, { ...box, y: 0 }, T, u, s, () => 1, false);
    content(ctx, ga, { ...box, y: area.y + (area.h - h) / 2 }, T, u, s, a, true);
  }
}
function photo(ctx, img, x, y, w, h, T, u, v) {
  ctx.save(); ctx.globalAlpha *= v;
  const b = 16 * u;
  ctx.save(); ctx.shadowColor = T.shadow; ctx.shadowBlur = 36 * u; ctx.shadowOffsetY = 12 * u; ctx.fillStyle = '#fff'; ctx.fillRect(x - b, y - b, w + 2 * b, h + 2 * b); ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); cover(ctx, img, x, y, w, h, 0.45, 'grayscale(1) contrast(1.08)'); ctx.restore();
  ctx.strokeStyle = T.frame; ctx.lineWidth = 2 * u; ctx.strokeRect(x, y, w, h);
  ctx.restore();
}
function drawLower(ctx, W, H, g, T, u, vertical, vis) {
  const ns = (vertical ? 46 : 40) * u, rs = (vertical ? 24 : 22) * u;
  const name = String(g.name || g.headline || '').replace(/\*/g, ''), role = String(g.role || g.dek || '').toUpperCase();
  ctx.font = `700 ${ns}px ${T.sans}`; const nw = ctx.measureText(name).width;
  ctx.font = `500 ${rs}px ${T.mono}`; const rw = spacedWidth(ctx, role, rs * 0.18);
  const w = Math.max(nw, rw) + 92 * u, h = ns * 1.2 + (role ? rs * 1.9 : 0) + 44 * u;
  const x = vertical ? (W - w) / 2 : W * 0.06, y = vertical ? H * 0.58 : H * 0.72;
  const slide = (1 - vis) * -40 * u;
  ctx.globalAlpha = vis;
  ctx.save(); ctx.shadowColor = T.shadow; ctx.shadowBlur = 30 * u; ctx.shadowOffsetY = 10 * u; ctx.fillStyle = T.card; rr(ctx, x + slide, y, w, h, (T.r || 0) * u); ctx.fill(); ctx.restore();
  ctx.save(); rr(ctx, x + slide, y, w, h, (T.r || 0) * u); ctx.clip(); ctx.fillStyle = T.accent; ctx.fillRect(x + slide, y, 10 * u, h); ctx.restore();
  ctx.textBaseline = 'top'; ctx.fillStyle = T.ink; ctx.font = `700 ${ns}px ${T.sans}`; ctx.fillText(name, x + slide + 46 * u, y + 22 * u);
  if (role) { ctx.fillStyle = T.accent; ctx.font = `500 ${rs}px ${T.mono}`; spaced(ctx, role, x + slide + 46 * u, y + 22 * u + ns * 1.2 + 4 * u, rs * 0.18); }
}

// End card: the client's logo, a kicker, the title of the full video and a chip, centred on the style's background.
// Faint graph-paper lines over an already filled background.
export function paperGrid(ctx, W, H, u, color) {
  if (!color) return;
  ctx.save(); ctx.fillStyle = color; const step = 36 * u, lw = Math.max(1, 1.5 * u);
  ctx.globalAlpha = 0.1; for (let x = step; x < W; x += step) ctx.fillRect(x, 0, lw, H); for (let y = step; y < H; y += step) ctx.fillRect(0, y, W, lw);
  ctx.restore();
}
function drawEndcard(ctx, W, H, g, T, u, lt, media, hitFn) {
  const E = T.end || {}; // a client style can restyle the card: small label, flat lettering, coloured last line and chip
  ctx.fillStyle = T.paper; ctx.fillRect(0, 0, W, H); paperGrid(ctx, W, H, u, T.grid);
  const a = i => clamp((lt - 0.07 * i) / 0.28, 0, 1), maxW = W * 0.88, cx = W / 2;
  const face = s => `${T.hw} ${s}px ${T.serif}`, labelFace = s => `900 ${s}px ${T.mono}`;
  const fit = (txt, s, f = face) => { ctx.font = f(s); const w = ctx.measureText(txt).width; return w > maxW ? s * maxW / w : s; };
  const mw = media ? (media.naturalWidth || media.videoWidth || 0) : 0, mh = media ? (media.naturalHeight || media.videoHeight || 0) : 0;
  const lw = mw ? (E.logoW || 380) * u : 0, lh = mw ? lw * mh / mw : 0;
  const clean = v => String(v || '').replace(/\*/g, '').trim(), chip = clean(g.button);
  const kicker = E.label ? clean(g.kicker).toUpperCase() : clean(g.kicker);
  let lines = String(g.headline || '').replace(/\*/g, '').split('\n').map(s => s.trim()).filter(Boolean);
  let ts = (E.flat ? 92 : 74) * u;
  if (lines.length === 1) { // one long line: wrap it
    ctx.font = face(ts); const words = lines[0].split(/\s+/); lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (cur && ctx.measureText(t).width > maxW) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
  }
  for (const l of lines) ts = Math.min(ts, fit(l, ts));
  const chipFace = E.label ? labelFace : face;
  const ks = kicker ? (E.label ? 40 * u : fit(kicker, 96 * u)) : 0, cs = chip ? fit(chip, (E.label ? 44 : 52) * u, chipFace) : 0, chipH = cs * 1.7;
  const total = (lh ? lh + 70 * u : 0) + (ks ? ks * (E.label ? 2.2 : 1.3) : 0) + lines.length * ts * 1.2 + (cs ? 44 * u + chipH : 0);
  let y = H * 0.47 - total / 2; const top = y;
  const row = (i, fn) => { const v = a(i); if (v <= 0) return; ctx.save(); ctx.globalAlpha = v; ctx.translate(0, (1 - easeOut(v)) * 16 * u); fn(); ctx.restore(); };
  const text = (txt, s, yy, fill, f = face) => { ctx.font = f(s); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; if (!E.flat) { ctx.lineJoin = 'round'; ctx.lineWidth = s * 0.16; ctx.strokeStyle = '#000'; ctx.strokeText(txt, cx, yy); } ctx.fillStyle = fill; ctx.fillText(txt, cx, yy); };
  if (lh) { row(0, () => ctx.drawImage(media, cx - lw / 2, y, lw, lh)); y += lh + 70 * u; }
  if (ks) {
    const yy = y + ks * 0.6;
    row(1, () => { if (E.label) { try { ctx.letterSpacing = `${ks * 0.12}px`; } catch {} text(kicker, ks, yy, T.ink, labelFace); try { ctx.letterSpacing = '0px'; } catch {} } else text(kicker, ks, yy, T.accent); });
    y += ks * (E.label ? 2.2 : 1.3);
  }
  lines.forEach((l, i) => { const yy = y + ts * 0.6, last = i === lines.length - 1 && lines.length > 1; row(2, () => text(l, ts, yy, E.flat ? (last && E.last ? E.last : T.ink) : T.accent2 || T.ink)); y += ts * 1.2; });
  if (cs) {
    y += 44 * u; ctx.font = chipFace(cs); const bw = ctx.measureText(chip).width + cs * 1.3, yy = y;
    row(3, () => { ctx.fillStyle = E.chip || T.accent; rr(ctx, cx - bw / 2, yy, bw, chipH, 10 * u); ctx.fill(); ctx.font = chipFace(cs); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = E.chip ? '#111111' : T.paper; ctx.fillText(chip, cx, yy + chipH * 0.54); });
    y += chipH;
  }
  hitFn?.(cx - maxW / 2, top, maxW, y - top);
}

// Keywords in the captions (settings.keywords = [{text, color}]): a colour name or null for each word of a line.
export const GLOW = { red: '#FF3B3B', blue: '#22B8FF', green: '#3DFF4E', orange: '#FF9A2E', purple: '#D77BFF', yellow: '#FFE93B' };
const bare = w => String(w).toLowerCase().replace(/[^\p{L}\p{N}%$€]/gu, '');
export function markWords(words, keywords) {
  const ws = words.map(bare), out = words.map(() => null), ids = words.map(() => -1);
  [...(keywords || [])].map(k => ({ c: k.color, t: String(k.text || '').split(/\s+/).map(bare).filter(Boolean) })).filter(k => k.t.length)
    .sort((a, b) => b.t.length - a.t.length) // the longer phrase wins
    .forEach((k, n) => {
      for (let i = 0; i + k.t.length <= ws.length; i++) if (k.t.every((t, j) => ws[i + j] === t && !out[i + j])) k.t.forEach((_, j) => { out[i + j] = k.c; ids[i + j] = n * 1000 + i; });
    });
  return { colors: out, ids };
}
// "Glow" captions: heavy white caps on a soft shadow, the key words in a glowing colour; long lines break in two.
// The middle of the subtitles, moved up or down as asked, and never off the frame
export const capLine = (y, half, H, up = 0) => (up ? clamp(y - up * H, half + H * 0.02, H * 0.98 - half) : y);
export function drawGlowCaption(ctx, W, H, text, lt, T, keywords, pos = {}) {
  const C = T.cap, words = String(text || '').split(/\s+/).filter(Boolean); if (!words.length) return null;
  const { colors, ids } = markWords(words, keywords), u = Math.min(W, H) / 1080;
  const ws = words.map((w, i) => ({ t: C.upper ? w.toUpperCase() : w, c: GLOW[colors[i]] || null, id: ids[i] }));
  let fs = (W > H ? 60 : 76) * u * (pos.size || 1); const maxW = W * 0.86, weight = Math.max(C.weight, 800);
  ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const face = () => { ctx.font = `${weight} ${fs}px ${C.font}`; }; face();
  const wide = l => l.reduce((n, w) => n + ctx.measureText(w.t).width, 0) + ctx.measureText(' ').width * (l.length - 1);
  let lines = [ws];
  if (wide(ws) > W * 0.8 && ws.length > 1) { // break where the two lines come out most even, never inside a key phrase
    const split = whole => { let b = null; for (let i = 1; i < ws.length; i++) { if (whole && ws[i].c && ws[i].id === ws[i - 1].id) continue; const m = Math.max(wide(ws.slice(0, i)), wide(ws.slice(i))); if (!b || m < b.m) b = { i, m }; } return b; };
    let best = split(true); if (!best || best.m > maxW * 1.15) best = split(false); // (unless the phrase alone is too long for a line)
    if (best) lines = [ws.slice(0, best.i), ws.slice(best.i)];
  }
  const over = Math.max(...lines.map(wide)) / maxW; if (over > 1) { fs /= over; face(); }
  const sp = ctx.measureText(' ').width, lh = fs * 1.12, cx = (pos.capX ?? 0.5) * W, cy = capLine((pos.capY ?? C.y ?? 0.68) * H, lh * lines.length / 2, H, pos.up), k = clamp(lt / 0.1, 0, 1), pop = 0.9 + 0.1 * (1 - (1 - k) ** 3);
  ctx.translate(cx, cy); ctx.scale(pop, pop); let maxL = 0;
  const each = fn => lines.forEach((l, n) => { const lw = wide(l); maxL = Math.max(maxL, lw); let x = -lw / 2; const y = (n - (lines.length - 1) / 2) * lh; for (const w of l) { fn(w, x, y); x += ctx.measureText(w.t).width + sp; } });
  ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = 30 * u; ctx.fillStyle = '#FFFFFF'; each((w, x, y) => ctx.fillText(w.t, x, y));
  ctx.shadowBlur = 7 * u; ctx.shadowOffsetY = 3 * u; each((w, x, y) => ctx.fillText(w.t, x, y)); ctx.shadowOffsetY = 0;
  each((w, x, y) => {
    if (!w.c) return;
    ctx.fillStyle = w.c; ctx.shadowColor = w.c; ctx.shadowBlur = 40 * u; ctx.fillText(w.t, x, y); ctx.shadowBlur = 18 * u; ctx.fillText(w.t, x, y);
    ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = 9 * u; ctx.fillText(w.t, x, y); ctx.fillText(w.t, x, y); // a dark edge keeps the word crisp inside its own glow
    const g = ctx.createLinearGradient(0, y - fs * 0.4, 0, y + fs * 0.4); g.addColorStop(0, mix(w.c, '#FFFFFF', 0.45)); g.addColorStop(1, w.c);
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.fillStyle = g; ctx.fillText(w.t, x, y);
  });
  ctx.restore();
  return { x: cx - maxL / 2, y: cy - lh * lines.length / 2, w: maxL, h: lh * lines.length };
}

// "Ink block" captions: white caps on a black block (the house caption look). Returns the block's box.
export function drawBlockCaption(ctx, W, H, text, lt, T, pos = {}) {
  const u = Math.min(W, H) / 1080;
  const C = T?.cap || { shape: 'block', bg: '#161614', text: '#FFFFFF', upper: true, font: SANS, weight: 700 };
  let line = String(text || '').split(/\s+/).filter(Boolean).join(' '); if (!line) return null;
  if (C.upper && !pos._line) line = line.toUpperCase();
  const maxW = (pos.capW || 0.86) * W, place = pos.capY ?? (W > H && C.y != null ? Math.max(C.y, 0.82) : C.y) ?? (W > H ? 0.86 : 0.76);
  let fs = pos._line || (C.size ? C.size / 100 * Math.min(W, H) : (W > H ? 58 : 66) * u) * (pos.size || 1);
  ctx.save();
  ctx.font = `${C.weight} ${fs}px ${C.font}`;
  let tw = ctx.measureText(line).width;
  if (pos.wrap && !pos._line && tw > (maxW - fs) * 1.15 && line.includes(' ')) { // beside the small speaker: two lines rather than tiny type
    const ws = line.split(' '); let k = 1, best = 1e9; for (let i = 1; i < ws.length; i++) { const d = Math.abs(ctx.measureText(ws.slice(0, i).join(' ')).width - ctx.measureText(ws.slice(i).join(' ')).width); if (d < best) { best = d; k = i; } }
    const ls = [ws.slice(0, k).join(' '), ws.slice(k).join(' ')], z = Math.min(fs, fs * (maxW - fs) / Math.max(...ls.map(x => ctx.measureText(x).width)));
    ctx.restore(); const dy = z * 0.78 / H, y = capLine(place * H, z * 1.5, H, pos.up) / H, a = drawBlockCaption(ctx, W, H, ls[0], lt, T, { ...pos, up: 0, capY: y - dy, _line: z }), b = drawBlockCaption(ctx, W, H, ls[1], lt, T, { ...pos, up: 0, capY: y + dy, _line: z });
    return { x: Math.min(a.x, b.x), y: a.y, w: Math.max(a.w, b.w), h: b.y + b.h - a.y };
  }
  if (tw > maxW - fs) { fs *= (maxW - fs) / tw; ctx.font = `${C.weight} ${fs}px ${C.font}`; tw = ctx.measureText(line).width; }
  const cy = capLine(place * H, fs * 0.73, H, pos.up);
  const bw = tw + fs * (C.shape === 'pill' ? 1.3 : 0.9), bh = fs * 1.45;
  const cx = pos.capX != null ? pos.capX * W : C.align === 'left' ? W * 0.07 + bw / 2 : C.align === 'right' ? W * 0.93 - bw / 2 : W / 2;
  ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  let ink = C.text;
  if (C.shape === 'plain') {
    if (pos.on && contrast(ink, pos.on) < 3.2) ink = readable('#1A1714', pos.on, 4.5); // light words on a light picture turn dark
    else if (T?.design && lum(C.text) > 0.4) { ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = 18 * u; } // bare light words stay readable on footage
  } else if (C.shape === 'underline') { // bare words on a soft shadow, with a bar in the accent colour under them
    ctx.fillStyle = C.mark; ctx.fillRect(cx - tw / 2, cy + fs * 0.5, tw * easeOut(clamp(lt / 0.18, 0, 1)), fs * 0.13); ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 16 * u;
  } else if (C.shape === 'outline') {
    ctx.lineJoin = 'round'; ctx.lineWidth = fs * (C.stroke || 0.2); ctx.strokeStyle = C.bg; ctx.strokeText(line, cx, cy + fs * 0.04);
  } else {
    const r = C.shape === 'pill' ? bh / 2 : (T?.r ? Math.min(T.r, 14) * u : 0);
    if (C.under) { ctx.fillStyle = C.under; rr(ctx, cx - bw / 2, cy - bh / 2 + fs * 0.16, bw, bh, r); ctx.fill(); } // a second plate in another colour, peeking out below
    ctx.fillStyle = C.bg; rr(ctx, cx - bw / 2, cy - bh / 2, bw, bh, r); ctx.fill();
  }
  const marks = T?.print && C.shape === 'plain' && pos.keywords?.length ? markWords(line.split(' '), pos.keywords).ids : [];
  if (marks.some(i => i >= 0)) { ctx.textAlign = 'left'; let x = cx - tw / 2; const sp = ctx.measureText(' ').width; line.split(' ').forEach((w, i) => { ctx.fillStyle = marks[i] >= 0 ? C.mark : ink; ctx.fillText(w, x, cy + fs * 0.04); x += ctx.measureText(w).width + sp; }); } // bare words: the key ones in the accent colour
  else { ctx.fillStyle = ink; ctx.fillText(line, cx, cy + fs * 0.04); }
  ctx.restore();
  return { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
}

// Progress bar along the top of the frame, with an optional emoji riding it (a kit's signature animation)
export function drawProgress(ctx, W, H, t, dur, T, icon) {
  if (!dur) return;
  const u = Math.min(W, H) / 1080, y = (H > W ? 0.05 : 0.06) * H, x0 = W * 0.07, x1 = W * 0.93, f = clamp(t / dur, 0, 1), bh = 12 * u;
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,.35)'; rr(ctx, x0, y - bh / 2, x1 - x0, bh, bh / 2); ctx.fill();
  ctx.fillStyle = T.accent; rr(ctx, x0, y - bh / 2, Math.max(bh, (x1 - x0) * f), bh, bh / 2); ctx.fill();
  // the icon trots along the bar (flipped to face forward)
  if (icon) { const s = 76 * u, ix = x0 + (x1 - x0) * f; ctx.translate(ix, y - s * 0.42 - Math.abs(Math.sin(t * 8)) * 6 * u); ctx.scale(-1, 1); ctx.font = `${s}px "Apple Color Emoji","Segoe UI Emoji",sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(icon, 0, 0); }
  ctx.restore();
}
