// Designed looks: a video look the AI composes from scratch for one brand. Instead of colours on a fixed template, a
// design says where everything sits: background shapes, the text of each kind of page, the footage window, the captions,
// the logo and how it all moves. Positions are percent of the frame (drawn up for 9:16, carried over to other formats).
//
// The AI only proposes. What makes it safe is here: every value is clamped, text is sized to fit its box, boxes are moved
// off the captions, the logo and each other, and text colours are checked against the pixels really behind them.
import { clamp, easeOut, easeInOut, lerp, bus } from './util.js';
import { FONTS, contrast, mix, hexOf, readable, rr, cover, content, scaleToFit, paper, stripFor } from './graphics.js';

export const PAGES = ['hook', 'point', 'list', 'stat', 'quote', 'photo', 'end'];
const SHAPES = ['rect', 'circle', 'ring', 'line', 'triangle', 'polygon', 'arc', 'stripes', 'grid', 'dots', 'wave', 'text', 'frame', 'noise'];
const ROLES = ['bg', 'ink', 'accent', 'accent2', 'card', 'muted'];
const MOVES = ['none', 'drift', 'grow', 'slide', 'spin', 'pulse'];
const ENTERS = ['left', 'right', 'up', 'down', 'wipe', 'fade', 'zoom', 'cut'];
const TEXT_IN = ['rise', 'words', 'pop', 'fade', 'wipe'];
const LISTS = ['number', 'tile', 'line', 'check', 'big'];
const ACCENTS = ['color', 'highlight', 'underline'];

const num = (v, d, a, b) => { const n = typeof v === 'string' ? parseFloat(v) : v; return clamp(typeof n === 'number' && isFinite(n) ? n : d, a, b); };
const one = (v, list, d) => (list.includes(v) ? v : d);
const colour = (v, d) => (ROLES.includes(v) ? v : hexOf(v) || d);
const r1 = v => Math.round(v * 10) / 10;

// ---------------------------------------------------------------- cleaning what the AI wrote
function fillOf(v, d) {
  if (v && typeof v === 'object' && !Array.isArray(v) && (v.from || v.to)) return { from: colour(v.from, 'bg'), to: colour(v.to, 'accent'), angle: num(v.angle, 180, -360, 360) };
  return v === 'none' ? null : colour(v, d);
}
function layerOf(l) {
  if (!l || !SHAPES.includes(l.shape)) return null;
  const o = {
    shape: l.shape, x: r1(num(l.x, 0, -80, 160)), y: r1(num(l.y, 0, -80, 160)), w: r1(num(l.w, 20, 0.2, 260)), h: r1(num(l.h, 20, 0.1, 260)),
    fill: fillOf(l.fill, l.stroke ? null : 'accent'), rot: num(l.rot, 0, -360, 360), alpha: num(l.alpha, 1, 0.03, 1),
    on: (Array.isArray(l.on) ? l.on : typeof l.on === 'string' && l.on !== 'all' ? [l.on] : PAGES).filter(x => PAGES.includes(x) || x === 'footage'), move: one(l.move, MOVES, 'none'),
  };
  if (!o.on.length) o.on = [...PAGES];
  if (l.stroke) { o.stroke = colour(l.stroke, 'ink'); o.sw = num(l.sw, 0.5, 0.1, 12); }
  if (l.r) o.r = num(l.r, 0, 0, 50);
  if (['stripes', 'grid', 'dots', 'wave'].includes(l.shape)) o.gap = num(l.gap, 6, 1.2, 40);
  if (l.shape === 'polygon') { o.points = (Array.isArray(l.points) ? l.points : []).filter(q => Array.isArray(q) && q.length === 2).slice(0, 12).map(q => q.map(v => r1(num(v, 0, -80, 180)))); if (o.points.length < 3) return null; }
  if (l.shape === 'text') { o.text = String(l.text || '').slice(0, 40); if (!o.text) return null; o.font = one(l.font, ['head', 'body', 'label'], 'head'); }
  return o;
}
const DEF = {
  hook: { headline: { x: 8, y: 22, w: 84, h: 34, size: 15 }, sub: { x: 8, y: 58, w: 76, h: 9, size: 4.4 } },
  point: { headline: { x: 8, y: 24, w: 84, h: 28, size: 12 }, sub: { x: 8, y: 54, w: 80, h: 12, size: 4.6 } },
  list: { headline: { x: 8, y: 12, w: 84, h: 14, size: 9 }, list: { x: 8, y: 29, w: 84, h: 42, size: 5.4 } },
  stat: { stat: { x: 8, y: 24, w: 84, h: 24, size: 30 }, sub: { x: 8, y: 50, w: 80, h: 12, size: 5.6 } },
  quote: { headline: { x: 8, y: 22, w: 84, h: 38, size: 9 }, sub: { x: 8, y: 62, w: 80, h: 6, size: 3.8 } },
  photo: { media: { x: 8, y: 12, w: 84, h: 38 }, headline: { x: 8, y: 53, w: 84, h: 14, size: 9 }, sub: { x: 8, y: 67, w: 80, h: 6, size: 3.8 } },
  end: { logo: { x: 30, y: 16, w: 40, h: 12 }, headline: { x: 8, y: 34, w: 84, h: 24, size: 11 }, button: { x: 20, y: 62, w: 60, h: 7, size: 4.8 }, sub: { x: 10, y: 72, w: 80, h: 6, size: 4 } },
};
// the least a page can do with: type that reads on a phone, in boxes with room for it
const LEAST = { hook: { headline: { size: 13, h: 22 }, sub: { size: 4.4, h: 5 } }, point: { headline: { size: 9, h: 14 }, sub: { size: 4.4, h: 5 } }, list: { headline: { size: 7.5, h: 8 }, list: { size: 6, h: 32 } }, stat: { stat: { size: 36, h: 24 }, sub: { size: 5, h: 6 } }, quote: { headline: { size: 7.5, h: 20 }, sub: { size: 4.2, h: 5 } }, photo: { headline: { size: 7.5, h: 8 }, sub: { size: 4.2, h: 5 } }, end: { headline: { size: 9, h: 12 }, button: { size: 4.8, h: 6.5 }, sub: { size: 4.2, h: 5 } } };
const SLOTS = { hook: ['kicker', 'headline', 'sub', 'number'], point: ['kicker', 'number', 'headline', 'sub'], list: ['kicker', 'headline', 'list'], stat: ['kicker', 'stat', 'sub'], quote: ['kicker', 'headline', 'sub'], photo: ['media', 'kicker', 'headline', 'sub'], end: ['logo', 'kicker', 'headline', 'button', 'sub'] };
function slotOf(s, d, name) {
  s = s && typeof s === 'object' ? s : {}; d = d || { x: 8, y: 12, w: 60, h: 4, size: 2.8 };
  const x = num(s.x, d.x, 0, 92), y = num(s.y, d.y, 0, 94), bleed = name === 'media';
  const o = { x: bleed ? x : Math.max(4, x), y: bleed ? y : Math.max(4, y) };
  o.w = r1(num(s.w, d.w, 6, (bleed ? 100 : 96) - o.x)); o.h = r1(num(s.h, d.h, 1.5, (bleed ? 100 : 96) - o.y)); o.x = r1(o.x); o.y = r1(o.y);
  if (name === 'media') { o.r = num(s.r, 0, 0, 50); return o; }
  if (name === 'logo') return o;
  const least = { headline: 5, stat: 10, list: 3.6, button: 3.4, number: 3, kicker: 3.8 }[name] || 2.6;
  o.size = num(s.size, d.size || 4, least, name === 'stat' || name === 'number' ? 60 : 34);
  o.align = one(s.align, ['left', 'center', 'right'], 'left'); o.valign = one(s.valign, ['top', 'middle', 'bottom'], 'top');
  o.font = one(s.font, ['head', 'body', 'label'], ['headline', 'stat', 'number'].includes(name) ? 'head' : name === 'kicker' ? 'label' : 'body');
  o.color = colour(s.color, name === 'kicker' || name === 'stat' || name === 'number' ? 'accent' : 'ink');
  if (s.upper != null) o.upper = !!s.upper;
  o.leading = num(s.leading, o.font === 'head' ? 1.02 : 1.3, 0.82, 1.7); o.tracking = num(s.tracking, 0, -0.08, 0.4);
  if (s.rot) o.rot = num(s.rot, 0, -14, 14);
  if (s.outline && ['headline', 'stat', 'number'].includes(name)) o.outline = true;
  const box = s.box && typeof s.box === 'object' ? s.box : typeof s.box === 'string' ? { fill: s.box } : name === 'button' ? {} : null;
  if (box && box.fill !== 'none') o.box = { fill: colour(box.fill, name === 'button' ? 'accent' : 'card'), r: num(box.r, name === 'button' ? 50 : 0, 0, 50) };
  return o;
}
// Type is fitted to its box, so a big size in a small box would stay small. The box grows with the size, away from the edge
// the words hang on, and the lines around it make way. Words on a panel keep to their panel.
function roomForType(pg, o, layers) {
  if (!['hook', 'point', 'quote', 'end'].includes(pg)) return;
  const m = o.headline, cx = m.x + m.w / 2, cy = m.y + m.h / 2;
  if (m.box || layers.some(l => ['rect', 'frame', 'circle'].includes(l.shape) && l.on.includes(pg) && l.w < 95 && l.h < 75 && cx > l.x && cx < l.x + l.w && cy > l.y && cy < l.y + l.h)) return;
  const w = Math.min(88, Math.max(m.w, m.size * 4.6)), h = Math.min(42, Math.max(m.h, m.size * 1.75));
  if (w > m.w) { m.x = r1(clamp(m.align === 'right' ? m.x + m.w - w : m.align === 'center' ? cx - w / 2 : m.x, 5, 95 - w)); m.w = r1(w); }
  if (h > m.h) {
    const g = h - m.h, up = m.valign === 'bottom' ? g : m.valign === 'middle' ? g / 2 : 0, y = clamp(m.y - up, 5, 95 - h), rise = m.y - y, drop = g - rise;
    for (const [n, b] of Object.entries(o)) { if (b === m || n === 'bg' || !b) continue; if (b.y + b.h <= m.y + 1) b.y = r1(Math.max(4, b.y - rise)); else if (b.y >= m.y + m.h - 1) b.y = r1(Math.min(96 - b.h, b.y + drop)); }
    m.y = r1(y); m.h = r1(h);
  }
}
// The speaker's window is only there while someone speaks. Designers forget that and leave its empty frame on text pages,
// or keep the words in the strip beside it. Words move into an empty frame, and a thin column becomes a full one.
function useWholePage(pg, o, layers) {
  const main = pg === 'stat' ? 'stat' : 'headline', mid = b => [b.x + b.w / 2, b.y + b.h / 2], holds = (l, b) => { const [x, y] = mid(b); return x > l.x && x < l.x + l.w && y > l.y && y < l.y + l.h; };
  const words = ['headline', 'stat', 'list', 'sub', 'kicker', 'button', 'number'].filter(n => o[n]);
  if (pg === 'photo') {
    const m = o.media, h = o.headline; if (h.w >= 34 && !holds(m, h)) return;
    m.h = r1(Math.min(m.h, 70 - m.y)); if (m.h < 24) { m.y = 12; m.h = 50; }
    Object.assign(h, { x: 8, w: 84, y: r1(m.y + m.h + 3), h: 11 }); if (o.sub) Object.assign(o.sub, { x: 8, w: 84, y: r1(h.y + 12), h: 6, align: h.align });
    return;
  }
  const frame = layers.filter(l => ['rect', 'frame'].includes(l.shape) && l.on.includes(pg) && l.alpha > 0.5 && !l.rot && l.w >= 50 && l.x >= 0 && l.x + l.w <= 100 && l.h >= 25 && l.y >= 10 && l.y + l.h <= 86 && !words.some(n => holds(l, o[n]))).sort((a, b) => a.w * a.h - b.w * b.h)[0];
  if (frame) {
    const x = Math.max(6, frame.x + 5), w = Math.min(94, frame.x + frame.w - 5) - x, box = { x: r1(x), y: r1(frame.y + 4), w: r1(w), h: r1(frame.h - 8) };
    if (pg === 'end') Object.assign(o.logo, { x: r1(x + w * 0.12), w: r1(w * 0.76), y: r1(frame.y + frame.h / 2 - 9), h: 18 });
    else { const n = pg === 'list' ? 'list' : main; Object.assign(o[n], box, n === 'list' ? {} : { valign: 'middle', size: Math.max(o[n].size, n === 'stat' ? 44 : 15) }); }
    return;
  }
  const m = o[main]; if (m.w >= 48) return;
  const [cx] = mid(m), w = 64, x = cx > 58 ? 94 - w : cx < 42 ? Math.min(m.x, 30) : 50 - w / 2, was = m.x;
  for (const n of words) if (o[n].w < w && Math.abs(o[n].x - was) < 8) Object.assign(o[n], { x: r1(x), w });
  if (pg === 'end' && o.logo && Math.abs(o.logo.x - was) < 8) Object.assign(o.logo, { x: r1(x), w: Math.max(o.logo.w, 40) });
}
export function normalizeDesign(d) {
  if (!d || typeof d !== 'object') return null;
  const pages = {};
  for (const pg of PAGES) {
    const src = d.pages?.[pg] || {}, o = pages[pg] = {};
    const main = pg === 'stat' ? 'stat' : 'headline', given = src[main] && typeof src[main] === 'object';
    for (const s of SLOTS[pg]) if (src[s] || DEF[pg][s]) o[s] = slotOf(src[s], DEF[pg][s], s);
    for (const [s, v] of Object.entries(LEAST[pg] || {})) if (o[s]) { o[s].size = Math.max(o[s].size, v.size); if (o[s].h < v.h) o[s].h = r1(Math.min(v.h, 96 - o[s].y)); }
    // a line the designer left out follows the headline: same edge, same alignment, right under it (or above when there is no room)
    for (const s of ['button', 'sub']) if (given && o[s] && !(src[s] && typeof src[s] === 'object')) {
      const m = o[main], h = s === 'button' ? 7 : 6, under = pg === 'end' && s === 'sub' && o.button ? o.button : m, y = under.y + under.h + 2;
      Object.assign(o[s], { x: m.x, w: m.w, h, align: m.align, y: r1(y + h < 94 ? y : Math.max(4, m.y - h - 1.5)) });
    }
    if (pg === 'list') o.list.style = one(src.list?.style, LISTS, 'number');
    if (src.bg) o.bg = fillOf(src.bg, 'bg');
  }
  // the window for the person on camera is never smaller than a face needs; it grows around its own middle
  const f = d.footage || {}, grow = (at, size, least) => { const a = num(at, 0, -50, 95), n = num(size, 100, 5, 150), b = Math.min(100, a + n), s = Math.max(0, a), q = Math.max(b - s, least), x = clamp((s + b) / 2 - q / 2, 0, 100 - q); return [r1(b - s >= least ? s : x), r1(q)]; };
  const [fx, fw] = grow(f.x, f.w, 62), [fy, fh] = grow(f.y, f.h, 46), pn = d.panel || {}, lg = d.logo || {}, m = d.motion || {};
  const layers = (Array.isArray(d.layers) ? d.layers : []).slice(0, 22).map(layerOf).filter(Boolean);
  for (const pg of PAGES) { roomForType(pg, pages[pg], layers); useWholePage(pg, pages[pg], layers); }
  // a pattern running behind words stays a whisper
  for (const l of layers) if (['grid', 'stripes', 'dots', 'wave'].includes(l.shape) && l.on.some(pg => Object.entries(pages[pg] || {}).some(([n, b]) => !['media', 'logo', 'bg'].includes(n) && b && !b.box && hits(l, b)))) { l.alpha = Math.min(l.alpha, l.shape === 'grid' || l.shape === 'dots' ? 0.2 : 0.3); if (l.sw) l.sw = Math.min(l.sw, 0.5); }
  return {
    layers, pages,
    footage: { x: fx, y: fy, w: fw, h: fh, r: num(f.r, 0, 0, 20), border: num(f.border, 0, 0, 4), color: colour(f.color, 'ink') },
    panel: { fill: colour(pn.fill, 'card'), r: num(pn.r, 0, 0, 10), border: num(pn.border, 0, 0, 1.5), color: colour(pn.color, 'ink'), side: one(pn.side, ['none', 'left', 'top', 'bottom'], 'none') },
    logo: { x: num(lg.x, 38, 2, 90), y: num(lg.y, 5, 2, 94), w: num(lg.w, 24, 8, 40) },
    motion: { enter: one(m.enter, ENTERS, 'up'), text: one(m.text, TEXT_IN, 'rise') }, accent: one(d.accent, ACCENTS, 'color'),
  };
}

// ---------------------------------------------------------------- drawing helpers
const col = (v, T) => ({ bg: T.paper, ink: T.ink, accent: T.accent, accent2: T.accent2, card: T.card, muted: T.muted })[v] || (hexOf(v) || T.ink);
const faceOf = (f, T) => (f === 'head' ? { css: T.serif, w: T.hw } : f === 'label' ? { css: T.mono, w: T.lw || 600 } : { css: T.sans, w: 600 });
const paintOf = (ctx, v, T, x, y, w, h) => {
  if (!v || typeof v === 'string') return v ? col(v, T) : null;
  const a = (v.angle - 90) * Math.PI / 180, cx = x + w / 2, cy = y + h / 2, L = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h) / 2;
  const g = ctx.createLinearGradient(cx - Math.cos(a) * L, cy - Math.sin(a) * L, cx + Math.cos(a) * L, cy + Math.sin(a) * L);
  g.addColorStop(0, col(v.from, T)); g.addColorStop(1, col(v.to, T)); return g;
};
let GRAIN;
function grainOf(ctx) {
  if (!GRAIN) { GRAIN = document.createElement('canvas'); GRAIN.width = GRAIN.height = 180; const c = GRAIN.getContext('2d'), d = c.createImageData(180, 180); let s = 7; for (let i = 0; i < d.data.length; i += 4) { s = (s * 16807) % 2147483647; const v = s % 256; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 60; } c.putImageData(d, 0, 0); }
  return ctx.createPattern(GRAIN, 'repeat');
}
const fillTokens = (s, v) => String(s).replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

// A circle is as wide as the page says, so in a frame wider than 9:16 it would grow down into the words. It keeps its share
// of the height there, unless the words stand on it: then it stays large enough to carry them.
const carries = (l, page, D) => [page === 'stat' ? 'stat' : 'headline', 'number'].some(k => { const b = D.pages[page]?.[k]; if (!b) return false; const r = l.w / 2, cx = l.x + r, cy = l.y + l.w * 9 / 32; let n = 0; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) if (Math.hypot(b.x + b.w * (i + 0.5) / 5 - cx, (b.y + b.h * (j + 0.5) / 5 - cy) * 16 / 9) < r) n++; return n >= 15; });
const capAt = (T, ar) => 100 * (ar > 1 ? Math.max(T.cap.y ?? 0.86, 0.82) : T.cap.y ?? 0.76); // where drawBlockCaption puts the spoken words, in percent
const capHalf = ar => (ar > 0.7 ? 5 : 4); // half the height the spoken words need, in percent: more of it in a lower frame
function drawLayer(ctx, l, R, T, lt, vars, page) {
  const S = Math.min(R.w, R.h), px = v => v / 100 * S, low = v => v / 100 * Math.min(S, R.h * 9 / 16), t = Math.max(0, lt), e = easeOut(clamp(t / 0.6, 0, 1));
  const round = ['circle', 'ring', 'arc'].includes(l.shape);
  let x = R.x + l.x / 100 * R.w, y = R.y + l.y / 100 * R.h, w = l.w / 100 * R.w, h = l.h / 100 * R.h;
  if (round) { const d = carries(l, page, T.design) ? px(l.w) : low(l.w), cx = R.x + (l.x + l.w / 2) / 100 * R.w, cy = R.y + (l.y + l.w * 9 / 32) / 100 * R.h; x = cx - d / 2; y = cy - d / 2; w = h = d; }
  const cx = x + w / 2, cy = y + h / 2;
  ctx.save(); ctx.globalAlpha *= l.alpha; ctx.translate(cx, cy);
  if (l.move === 'drift') ctx.translate(Math.sin(t * 0.7 + l.x) * px(1.6), Math.cos(t * 0.55 + l.y) * px(1.6));
  if (l.move === 'slide') ctx.translate((1 - e) * (cx < R.x + R.w / 2 ? -1 : 1) * R.w * 0.6, 0);
  if (l.move === 'grow') ctx.scale(Math.max(0.001, e), Math.max(0.001, e));
  if (l.move === 'pulse') { const k = 1 + Math.sin(t * 2.4) * 0.025; ctx.scale(k, k); }
  ctx.rotate((l.rot + (l.move === 'spin' ? t * 9 : 0)) * Math.PI / 180); ctx.translate(-cx, -cy);
  const fill = paintOf(ctx, l.fill, T, x, y, w, h), sw = l.stroke ? Math.max(1, px(l.sw)) : 0;
  const paint = () => { if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (sw) { ctx.strokeStyle = col(l.stroke, T); ctx.lineWidth = sw; ctx.stroke(); } };
  switch (l.shape) {
    case 'rect': rr(ctx, x, y, w, h, l.r ? l.r / 100 * Math.min(w, h) : 0); paint(); break;
    case 'frame': ctx.strokeStyle = col(l.stroke || (typeof l.fill === 'string' ? l.fill : 'ink'), T); ctx.lineWidth = sw || px(0.5); rr(ctx, x, y, w, h, l.r ? l.r / 100 * Math.min(w, h) : 0); ctx.stroke(); break;
    case 'circle': ctx.beginPath(); ctx.arc(cx, cy, w / 2, 0, 7); paint(); break;
    case 'ring': ctx.beginPath(); ctx.arc(cx, cy, w / 2, 0, 7); ctx.strokeStyle = l.stroke ? col(l.stroke, T) : fill || T.accent; ctx.lineWidth = sw || px(2); ctx.stroke(); break;
    case 'arc': ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, w / 2, 0, Math.PI); ctx.closePath(); paint(); break;
    case 'line': ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y + h); ctx.strokeStyle = l.stroke ? col(l.stroke, T) : fill || T.ink; ctx.lineWidth = sw || px(0.5); ctx.stroke(); break;
    case 'triangle': ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w / 2, y); ctx.closePath(); paint(); break;
    case 'polygon': ctx.beginPath(); l.points.forEach(([a, b], i) => ctx[i ? 'lineTo' : 'moveTo'](R.x + a / 100 * R.w, R.y + b / 100 * R.h)); ctx.closePath(); paint(); break;
    case 'noise': ctx.beginPath(); ctx.rect(x, y, w, h); ctx.globalCompositeOperation = 'overlay'; ctx.fillStyle = grainOf(ctx); ctx.fill(); break;
    case 'stripes': case 'grid': case 'dots': {
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.fillStyle = fill || col(l.stroke || 'ink', T); const g = px(l.gap), lw = sw || (l.shape === 'stripes' ? g / 2 : px(0.2));
      if (l.shape === 'dots') { const r = sw || g * 0.14; for (let a = y + g / 2; a < y + h; a += g) for (let b = x + g / 2; b < x + w; b += g) { ctx.beginPath(); ctx.arc(b, a, r, 0, 7); ctx.fill(); } }
      else { for (let b = x; b < x + w; b += g) ctx.fillRect(b, y, lw, h); if (l.shape === 'grid') for (let a = y; a < y + h; a += g) ctx.fillRect(x, a, w, lw); }
      break;
    }
    case 'wave': { // a filled area with a wavy top edge
      const g = low(l.gap), a = g * 0.35; ctx.beginPath(); ctx.moveTo(x, y + h); for (let b = 0; b <= w + 1; b += Math.max(2, w / 80)) ctx.lineTo(x + b, y + a + Math.sin(b / g * Math.PI + (l.move === 'drift' ? t : 0)) * a); ctx.lineTo(x + w, y + h); ctx.closePath(); paint(); break;
    }
    case 'text': {
      let s = fillTokens(l.text, vars).trim(); if (!s) break; if (T.upper) s = s.toUpperCase();
      const f = faceOf(l.font, T); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'center'; ctx.font = `${f.w} 100px ${f.css}`;
      const m = ctx.measureText(s), th = (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) || 72, k = Math.min(w / m.width, h / th); ctx.font = `${f.w} ${100 * k}px ${f.css}`;
      const by = cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) * k / 2;
      if (fill) { ctx.fillStyle = fill; ctx.fillText(s, cx, by); } if (sw) { ctx.lineJoin = 'round'; ctx.strokeStyle = col(l.stroke, T); ctx.lineWidth = sw; ctx.strokeText(s, cx, by); }
    }
  }
  ctx.restore();
}
function drawGround(ctx, R, page, T, lt, vars) {
  const D = T.design; ctx.save(); ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip();
  if (page !== 'footage' || inset(D)) { ctx.fillStyle = paintOf(ctx, D.pages[page]?.bg || 'bg', T, R.x, R.y, R.w, R.h); ctx.fillRect(R.x, R.y, R.w, R.h); }
  for (const l of D.layers) if (l.on.includes(page)) drawLayer(ctx, l, R, T, lt, vars, page);
  ctx.restore();
}
// The footage window in this format: drawn up for 9:16, it gets taller in wider frames so a face still fits.
function windowOf(D, W, H) {
  const f = D.footage; if (!inset(D) || H > W * 1.4) return f;
  const h = Math.max(f.h, W > H * 1.2 ? 80 : 66), y = clamp(f.y + f.h / 2 - h / 2, 0, 100 - h); return { ...f, y, h };
}
const inset = D => D.footage.w < 97 || D.footage.h < 97;

// ---------------------------------------------------------------- settling a page: free boxes, readable colours
const CACHE = new WeakMap();
const hits = (a, b, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
// Move a box off a blocked area, keeping it on the side where most of it already is.
function dodge(s, z) {
  if (!hits(s, z, 0.5)) return;
  const above = z.y - 1 - s.y, below = s.y + s.h - (z.y + z.h + 1);
  if (above >= below && above > 3) s.h = above;
  else if (below > 3) { s.y = z.y + z.h + 1; s.h = below; }
  else if (z.y - 1 - s.h > 4 && s.y + s.h / 2 < z.y + z.h / 2) s.y = z.y - 1 - s.h;
  else if (z.y + z.h + 1 + s.h < 97) s.y = z.y + z.h + 1;
  else s.y = Math.max(3, z.y - 1 - s.h);
}
export const logoBox = (D, ratio = 0.4) => ({ x: D.logo.x, y: D.logo.y, w: Math.min(D.logo.w, 97 - D.logo.x), h: Math.min(7, D.logo.w * ratio * 9 / 16) });
// The page's background without words, small, kept per look: reading the video's own canvas every frame would be slow.
const pixels = (x, cw, ch, s) => { const X = clamp(Math.floor(s.x / 100 * cw), 0, cw - 2), Y = clamp(Math.floor(s.y / 100 * ch), 0, ch - 2), W = clamp(Math.ceil(s.w / 100 * cw), 1, cw - X), H = clamp(Math.ceil(s.h / 100 * ch), 1, ch - Y), d = x.getImageData(X, Y, W, H).data, out = [], step = Math.max(1, Math.floor(W * H / 400)) * 4; for (let i = 0; i < d.length; i += step) out.push('#' + [d[i], d[i + 1], d[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('')); return out; };
function smallGround(page, T, ar) {
  const ch = 240, cw = Math.max(40, Math.round(ch * ar)), c = document.createElement('canvas'); c.width = cw; c.height = ch; const x = c.getContext('2d', { willReadFrequently: true });
  drawGround(x, { x: 0, y: 0, w: cw, h: ch }, page, T, 2, { brand: T.brand || '', n: '01', total: '04' }); return s => pixels(x, cw, ch, s);
}
function remember(D, key, make) { let m = CACHE.get(D); if (!m) CACHE.set(D, m = new Map()); if (!m.has(key)) { if (m.size > 60) m.clear(); m.set(key, make()); } return m.get(key); }
const paint = T => [T.paper, T.ink, T.accent, T.accent2, T.card, T.muted, T.brand].join('|');
const groundUnder = (page, T, ar, s) => remember(T.design, ['logo', page, ar.toFixed(2), paint(T), s.x, s.y, s.w].join('|'), () => smallGround(page, T, ar)(s));
function settle(page, T, o) {
  const key = [page, o.ar.toFixed(2), o.caps ? T.cap.y : '', o.logo ? 1 : 0, paint(T)].join('|');
  return remember(T.design, key, () => settleNow(page, T, o));
}
function settleNow(page, T, o) {
  const D = T.design;
  const slots = JSON.parse(JSON.stringify(D.pages[page])); delete slots.bg;
  const blocked = []; if (o.caps) blocked.push({ x: 0, w: 100, y: capAt(T, o.ar) - capHalf(o.ar), h: 2 * capHalf(o.ar) }); if (o.logo && page !== 'end') blocked.push(logoBox(D));
  const names = Object.keys(slots);
  for (const n of names) for (const z of blocked) dodge(slots[n], z);
  // boxes that share space: the lower one gives way
  const order = names.sort((a, b) => slots[a].y - slots[b].y);
  order.forEach((n, i) => { for (const q of order.slice(0, i)) { const a = slots[q], b = slots[n]; if (!hits(a, b)) continue; const over = a.y + a.h - b.y; if (over < a.h * 0.6) a.h = Math.max(1.5, b.y - a.y - 0.6); else { b.y = a.y + a.h + 0.8; b.h = Math.max(2, Math.min(b.h, 96 - b.y)); } } });
  // what is really behind each box
  const behind = smallGround(page, T, o.ar);
  for (const n of names) {
    const s = slots[n]; if (n === 'media') continue;
    const part = page === 'stat' && s.align === 'center' ? Math.min(1, 1 / o.ar) : 1; // a figure never fills the width of a wide frame
    const back = s.box ? [col(s.box.fill, T)] : behind(part < 1 ? { ...s, x: s.x + s.w * (1 - part) / 2, w: s.w * part } : s);
    const worst = h => { const v = back.map(b => contrast(h, b)).sort((a, b) => a - b); return v[Math.floor(v.length * 0.03)]; }; // the hardest 3 % of the area decides
    if (n === 'logo') { s.back = back; continue; }
    const need = ['headline', 'stat', 'number'].includes(n) ? 3 : 4.5, opts = [T.ink, T.paper, T.card, '#FFFFFF', '#111111'];
    const pick = (want, min) => { const h = col(want, T); if (worst(h) >= min) return h; return opts.map(q => [worst(q), q]).sort((a, b) => b[0] - a[0])[0][1]; };
    s.ink = pick(s.color, need);
    if (worst(s.ink) < Math.min(need, 3)) { // too busy for any colour: lay a plate under it
      s.box = { fill: contrast(s.ink, T.paper) >= 4.5 ? 'bg' : contrast(s.ink, T.card) >= 4.5 ? 'card' : contrast(s.ink, '#111111') > contrast(s.ink, '#FFFFFF') ? '#111111' : '#FFFFFF', r: 0 }; back.length = 0; back.push(col(s.box.fill, T)); s.ink = pick(s.color, need);
    }
    s.acc = [T.accent, T.accent2, s.ink].find(h => h !== s.ink && worst(h) >= 2.6) || s.ink;
    s.mark = [T.accent, T.accent2, T.ink, T.paper].find(h => worst(h) >= 1.5) || T.accent; s.onMark = contrast(T.ink, s.mark) > contrast(T.paper, s.mark) ? T.ink : T.paper; if (contrast(s.onMark, s.mark) < 4.5) s.onMark = contrast('#111111', s.mark) > contrast('#FFFFFF', s.mark) ? '#111111' : '#FFFFFF';
    s.dim = readable(mix(s.ink, back[Math.floor(back.length / 2)].toUpperCase(), 0.3), back[Math.floor(back.length / 2)].toUpperCase(), 4.5);
  }
  return slots;
}

// ---------------------------------------------------------------- text
function words(s) {
  const out = []; let on = false;
  for (const raw of String(s ?? '').split(/\s+/).filter(Boolean)) { if (raw.startsWith('*')) on = true; out.push({ t: raw.replace(/\*/g, ''), acc: on }); if (/\*[^\w]*$/.test(raw)) on = false; }
  return out;
}
function setFace(ctx, s, f, fs) { ctx.font = `${f.w} ${fs}px ${f.css}`; try { ctx.letterSpacing = `${(s.tracking || 0) * fs}px`; } catch {} }
function fitText(ctx, ws, s, f, W, H, max) {
  let fs = max, lines = [];
  for (let n = 0; n < 40; n++) {
    setFace(ctx, s, f, fs); const sp = ctx.measureText(' ').width; lines = []; let cur = [], w = 0, wide = 0;
    for (const q of ws) { const ww = ctx.measureText(q.t).width; if (cur.length && w + sp + ww > W) { lines.push({ ws: cur, w }); cur = []; w = 0; } cur.push({ ...q, w: ww }); w += (cur.length > 1 ? sp : 0) + ww; wide = Math.max(wide, ww); }
    if (cur.length) lines.push({ ws: cur, w });
    if (wide <= W && lines.length * fs * s.leading <= H + fs * 0.12) break;
    fs *= 0.94;
  }
  return { fs, lines, h: lines.length * fs * s.leading };
}
const clipIn = (ctx, x, y, w, h, v) => { ctx.beginPath(); ctx.rect(x, y, w * v, h); ctx.clip(); };
// Draw text in a box; returns the box it really used.
function drawSlot(ctx, s, text, B, T, v, accent = 'color') {
  const ws = words(text); if (!ws.length) return null;
  const D = T.design, f = faceOf(s.font, T), up = s.upper ?? (s.font === 'head' && T.upper), S = B.S; if (up) ws.forEach(w => { w.t = w.t.toUpperCase(); });
  const pad = s.box ? Math.min(B.h * 0.2, S * 0.03) : 0, iw = B.w - pad * 2.4, ih = B.h - pad * 2;
  const t = fitText(ctx, ws, s, f, iw, ih, Math.min(s.size / 100 * S, ih / s.leading)), maxL = Math.max(...t.lines.map(l => l.w));
  const bw = s.box ? maxL + pad * 2.4 : maxL, bh = t.h + pad * 2, x0 = s.align === 'center' ? B.x + (B.w - bw) / 2 : s.align === 'right' ? B.x + B.w - bw : B.x, y0 = s.valign === 'bottom' ? B.y + B.h - bh : s.valign === 'middle' ? B.y + (B.h - bh) / 2 : B.y;
  const box = { x: x0, y: y0, w: bw, h: bh, fs: t.fs }; if (v <= 0) return box;
  const mode = D.motion.text, e = easeOut(v), count = t.lines.reduce((n, l) => n + l.ws.length, 0);
  ctx.save();
  if (s.rot) { ctx.translate(x0 + bw / 2, y0 + bh / 2); ctx.rotate(s.rot * Math.PI / 180); ctx.translate(-x0 - bw / 2, -y0 - bh / 2); }
  if (mode === 'rise') { ctx.globalAlpha *= v; ctx.translate(0, (1 - e) * t.fs * 0.35); }
  else if (mode === 'pop') { ctx.globalAlpha *= v; const k = 0.82 + 0.18 * e; ctx.translate(x0 + bw / 2, y0 + bh / 2); ctx.scale(k, k); ctx.translate(-x0 - bw / 2, -y0 - bh / 2); }
  else if (mode === 'fade') ctx.globalAlpha *= v; else if (mode === 'wipe') clipIn(ctx, x0 - t.fs * 0.2, y0 - t.fs * 0.3, bw + t.fs * 0.4, bh + t.fs * 0.6, e);
  if (s.box) { ctx.fillStyle = col(s.box.fill, T); rr(ctx, x0, y0, bw, bh, s.box.r / 100 * Math.min(bw, bh)); ctx.fill(); }
  setFace(ctx, s, f, t.fs); ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const sp = ctx.measureText(' ').width; let n = 0;
  t.lines.forEach((l, i) => {
    let x = s.align === 'center' ? x0 + (bw - l.w) / 2 : s.align === 'right' ? x0 + bw - (s.box ? pad * 1.2 : 0) - l.w : x0 + (s.box ? pad * 1.2 : 0); const y = y0 + pad + (i + 0.5) * t.fs * s.leading;
    l.ws.forEach((w, j) => {
      const show = mode !== 'words' || v * (count + 1) > n; n++;
      if (show) {
        const acc = w.acc && s.ink, last = j === l.ws.length - 1 || !l.ws[j + 1].acc, first = !j || !l.ws[j - 1].acc;
        if (acc && accent === 'highlight') { ctx.fillStyle = s.mark; ctx.fillRect(x - (first ? t.fs * 0.1 : 0), y - t.fs * 0.5, w.w + (last ? t.fs * 0.1 : sp) + (first ? t.fs * 0.1 : 0), t.fs * 0.98); }
        ctx.fillStyle = ctx.strokeStyle = acc ? (accent === 'highlight' ? s.onMark : s.acc) : s.ink;
        if (s.outline && !acc) { ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(1, t.fs * 0.03); ctx.strokeText(w.t, x, y); } else ctx.fillText(w.t, x, y);
        if (acc && accent === 'underline') { ctx.fillStyle = s.mark; ctx.fillRect(x, y + t.fs * 0.43, w.w + (last ? 0 : sp), t.fs * 0.09); }
      }
      x += w.w + sp;
    });
  });
  ctx.restore(); try { ctx.letterSpacing = '0px'; } catch {}
  return box;
}
// The items of a list page, in the look's own way of listing.
function drawList(ctx, s, items, B, T, a) {
  const S = B.S, f = faceOf('body', T), hf = faceOf('head', T), st = s.style, n = items.length; if (!n) return;
  let fs = s.size / 100 * S * (st === 'big' ? 1.5 : 1), rows, gap, lead; const face = () => { ctx.font = `${st === 'big' ? hf.w : f.w} ${fs}px ${st === 'big' ? hf.css : f.css}`; };
  const up = st === 'big' && T.upper, its = items.map(q => words(q).map(w => ({ ...w, t: up ? w.t.toUpperCase() : w.t })));
  for (let k = 0; k < 40; k++) {
    face(); const sp = ctx.measureText(' ').width; lead = { number: 2.1, check: 1.7, tile: 2.6, line: 0, big: 0 }[st] * fs; const W = B.w - lead - (st === 'tile' ? fs * 0.9 : 0); gap = { number: 0.9, check: 0.8, tile: 0.5, line: 1.1, big: 0.35 }[st] * fs;
    rows = its.map(ws => { const ls = []; let cur = [], w = 0; for (const q of ws) { const ww = ctx.measureText(q.t).width; if (cur.length && w + sp + ww > W) { ls.push(cur); cur = []; w = 0; } cur.push({ ...q, w: ww }); w += ww + sp; } ls.push(cur); return { ls, h: ls.length * fs * 1.16 + (st === 'tile' ? fs * 1.3 : 0) }; });
    const total = rows.reduce((q, r) => q + r.h, 0) + gap * (n - 1), wide = Math.max(...rows.flatMap(r => r.ls.flat().map(w => w.w)));
    if (total <= B.h && wide <= W) break; fs *= 0.94;
  }
  const total = rows.reduce((q, r) => q + r.h, 0) + gap * (n - 1), spare = Math.min((B.h - total) / Math.max(1, n), fs * 1.2); let y = B.y + (s.valign === 'middle' ? (B.h - total - spare * (n - 1)) / 2 : s.valign === 'bottom' ? B.h - total - spare * (n - 1) : 0);
  const tileInk = contrast(T.ink, T.card) >= 4.5 ? T.ink : contrast('#111111', T.card) > 4.5 ? '#111111' : '#FFFFFF';
  rows.forEach((r, i) => {
    const v = a(i), e = easeOut(v);
    if (v > 0) {
      ctx.save(); ctx.globalAlpha *= v; ctx.translate((1 - e) * -fs * 0.8, 0); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      let ink = s.ink; const acc = st === 'tile' ? readable(T.accent, T.card, 3) : s.acc, mid = y + (st === 'tile' ? r.h / 2 : fs * 0.58);
      if (st === 'tile') { ctx.fillStyle = T.card; rr(ctx, B.x, y, B.w, r.h, Math.min(r.h / 2, T.design.panel.r / 100 * S)); ctx.fill(); ink = tileInk; ctx.strokeStyle = contrast(T.card, T.paper) < 1.2 ? mix(T.card, tileInk, 0.2) : 'transparent'; ctx.lineWidth = Math.max(1, S * 0.002); ctx.stroke(); }
      if (st === 'number' || st === 'tile') { ctx.font = `${hf.w} ${fs * 1.25}px ${hf.css}`; ctx.fillStyle = acc; ctx.fillText(String(i + 1).padStart(st === 'tile' ? 1 : 2, '0'), B.x + (st === 'tile' ? fs * 0.9 : 0), mid); }
      if (st === 'check') { ctx.fillStyle = s.mark; ctx.beginPath(); ctx.arc(B.x + fs * 0.55, mid, fs * 0.55, 0, 7); ctx.fill(); ctx.strokeStyle = s.onMark; ctx.lineWidth = fs * 0.13; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(B.x + fs * 0.3, mid + fs * 0.02); ctx.lineTo(B.x + fs * 0.48, mid + fs * 0.2); ctx.lineTo(B.x + fs * 0.82, mid - fs * 0.2); ctx.stroke(); }
      face(); const sp = ctx.measureText(' ').width, top = y + (st === 'tile' ? fs * 0.65 : 0);
      r.ls.forEach((l, k) => { let x = B.x + lead; for (const w of l) { ctx.fillStyle = w.acc ? acc : ink; ctx.fillText(w.t, x, top + (k + 0.5) * fs * 1.16); x += w.w + sp; } });
      if (st === 'line' && i < n - 1) { ctx.fillStyle = s.ink; ctx.globalAlpha *= 0.3; ctx.fillRect(B.x, y + r.h + (gap + spare) / 2, B.w * e, Math.max(1, S * 0.002)); }
      ctx.restore();
    }
    y += r.h + gap + spare;
  });
}

// ---------------------------------------------------------------- logo
const LOGOS = new Map();
export function brandLogo(src) {
  if (!src || typeof Image === 'undefined') return null;
  let o = LOGOS.get(src);
  if (!o) {
    LOGOS.set(src, o = { img: new Image(), tone: null });
    o.img.onload = () => { try { const c = document.createElement('canvas'); c.width = c.height = 24; const x = c.getContext('2d'); x.drawImage(o.img, 0, 0, 24, 24); const d = x.getImageData(0, 0, 24, 24).data; o.tones = []; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 140) o.tones.push('#' + [d[i], d[i + 1], d[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()); } catch {} bus.emit('fonts'); };
    o.img.src = src;
  }
  return o.img.complete && o.img.naturalWidth ? o : null;
}
function putLogo(ctx, o, x, y, w, h, align, back, T) {
  const r = o.img.naturalHeight / o.img.naturalWidth, lw = Math.min(w, h / r), lh = lw * r, lx = align === 'left' ? x : align === 'right' ? x + w - lw : x + (w - lw) / 2, ly = y + (h - lh) / 2;
  ctx.save(); ctx.imageSmoothingQuality = 'high';
  const faint = !back && o.tones?.some(t => contrast(t, '#333333') < 2.2); // over footage, which is usually dark: only a light logo can stand on its own
  if (!back && !faint) { ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = Math.max(2, lh * 0.2); }
  else if (faint) { const p = lh * 0.28, best = [T.card, T.paper, '#FFFFFF'].map(q => [o.tones.filter(t => contrast(t, q) < 1.35).length, q]).sort((a, b) => a[0] - b[0])[0]; ctx.fillStyle = best[1]; rr(ctx, lx - p, ly - p, lw + 2 * p, lh + 2 * p, p * 0.6); ctx.fill(); }
  else if (o.tones?.length) { // part of the logo would disappear into the page: give it a plate it shows up on
    const bg = back[Math.floor(back.length / 2)].toUpperCase(), lost = q => o.tones.filter(t => contrast(t, q) < 1.35).length / o.tones.length;
    if (lost(bg) > 0.08) { const best = [T.paper, T.card, T.ink, '#FFFFFF', '#111111'].map(q => [lost(q), q]).sort((a, b) => a[0] - b[0])[0]; if (best[0] < lost(bg) - 0.05) { const p = lh * 0.28; ctx.fillStyle = best[1]; rr(ctx, lx - p, ly - p, lw + 2 * p, lh + 2 * p, p * 0.6); ctx.fill(); } }
  }
  ctx.drawImage(o.img, lx, ly, lw, lh); ctx.restore();
}
// The small logo that stays on screen. `over`: 'footage' or the page beneath it.
export function drawDesignLogo(ctx, W, H, T, src, over) {
  const o = brandLogo(src); if (!o || over === 'end') return;
  const b0 = T.design.logo; if (over === 'split') { if (H > W && (b0.y > 35 || (b0.x + b0.w > 32 && b0.x < 68))) return; over = 'footage'; } // it would sit on the face or the words
  const b = logoBox(T.design, o.img.naturalHeight / o.img.naturalWidth), cx = b.x + b.w / 2, S = Math.min(W, H), w = b.w / 100 * S, h = Math.max(b.h / 100 * H, S * 0.05);
  const x = clamp(W > H && cx > 60 ? W - (100 - b.x - b.w) / 100 * S - w : W > H && cx >= 40 ? (W - w) / 2 : b.x / 100 * S, 0, W - w), y = b.y / 100 * H; const plain = over === 'footage' && (!inset(T.design) || hits({ x: b.x, y: b.y, w: b.w, h: b.h }, windowOf(T.design, W, H)));
  const back = plain ? null : groundUnder(over, T, W / H, { x: x / W * 100, y: y / H * 100, w: w / W * 100, h: h / H * 100 });
  putLogo(ctx, o, x, y, w, h, cx < 40 ? 'left' : cx > 60 ? 'right' : 'center', back, T);
}

// on the stage (js/board.js) the headline has the top, so the logo signs off under the panel
export function drawStageLogo(ctx, W, H, T, src) { const o = brandLogo(src); if (o) putLogo(ctx, o, W * 0.35, H * 0.845, W * 0.3, H * 0.04, 'center', T.paper, T); }

// ---------------------------------------------------------------- pages
const same = (a, b) => { const n = q => String(q || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); return n(a) === n(b); };
function pageOf(g, o) {
  if (g.kind === 'cta' || g.kind === 'endcard' || g.button || g.url) return 'end';
  if (g.kind === 'stat' || (g.kind === 'page' && g.stat != null && g.stat !== '')) return 'stat';
  if (g.data?.length || g.points?.length) return 'list';
  if (g.kind === 'quote') return 'quote';
  if (o.media || (g.kind === 'page' && o.under)) return 'photo';
  return o.first ? 'hook' : o.last ? 'end' : 'point';
}
export const pageState = { over: 'footage' }; // what the last full page drawn in this frame was, for the small logo
export function drawDesignPage(ctx, R, g, lt, d, T, o = {}) {
  const D = T.design, page = pageOf(g, o), whole = R.x === 0 && R.y === 0 && !o.part; if (whole) pageState.over = page;
  if (page === 'hook' && o.static) lt += 0.6; // the very first frame already shows the headline: it is also the cover
  const src = T.logo, slots = settle(page, T, { ar: R.w / R.h, caps: whole && o.capsOn, logo: whole && src && T.mark }), S = Math.min(R.w, R.h);
  const vars = { brand: T.brand || '', n: o.index ? String(o.index).padStart(2, '0') : '', total: o.count ? String(o.count).padStart(2, '0') : '' };
  drawGround(ctx, R, page, T, lt, vars);
  const B = s => ({ x: R.x + s.x / 100 * R.w, y: R.y + s.y / 100 * R.h, w: s.w / 100 * R.w, h: s.h / 100 * R.h, S });
  const items = Math.max(1, g.points?.length || g.data?.length || 1), step = clamp((d - 1.4) / (items + 2), 0.15, 0.8);
  const a = i => clamp((lt - 0.12 - i * 0.13) / 0.4, 0, 1), ai = i => (Array.isArray(g.reveal) && g.reveal[i] != null ? clamp((lt - g.reveal[i]) / 0.35, 0, 1) : clamp((lt - 0.45 - i * step) / 0.35, 0, 1));
  const put = (n, text, i, accent) => { if (!slots[n] || !text) return null; const b = drawSlot(ctx, slots[n], text, B(slots[n]), T, a(i), accent); if (b) o.hit?.(b.x, b.y, b.w, b.h, n); return b; };
  ctx.save(); ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip();
  if (slots.media) { const b = B(slots.media), v = easeOut(clamp(lt / 0.5, 0, 1)), pic = o.media || o.under; ctx.save(); ctx.globalAlpha *= v; rr(ctx, b.x, b.y, b.w, b.h, slots.media.r / 100 * Math.min(b.w, b.h)); ctx.clip(); if (!pic || !cover(ctx, pic, b.x, b.y, b.w, b.h, 0.45)) { ctx.fillStyle = T.card; ctx.fillRect(b.x, b.y, b.w, b.h); } ctx.restore(); }
  if (page === 'end' && src) { const l = brandLogo(src); if (l && slots.logo) { const b = B(slots.logo); ctx.save(); ctx.globalAlpha *= a(0); putLogo(ctx, l, b.x, b.y, b.w, b.h, slots.headline.align, slots.logo.back, T); ctx.restore(); } }
  const main = page === 'stat' ? 'stat' : 'headline', head = page === 'stat' ? String(g.stat ?? '') : g.quote || g.headline || g.take || '';
  if (slots.number && (g.number || vars.n)) put('number', g.number ? String(g.number).padStart(2, '0') : vars.n, 0);
  const hb = put(main, head, 1, D.accent);
  // lines that belong to the headline stay next to it when it turns out shorter than its box
  const reads = (q, n) => { if (Object.entries(slots).some(([k, v]) => k !== n && k !== main && hits(q, v))) return false; if (q.box) return true; const f = page === 'stat' && q.align === 'center' ? Math.min(1, R.h / R.w) : 1, v = groundUnder(page, T, R.w / R.h, { x: q.x + q.w * (1 - f) / 2, y: r1(q.y), w: q.w * f, h: Math.min(q.h, 8) }).map(b => contrast(q.ink, b)).sort((a, b) => a - b); return v[Math.floor(v.length * 0.06)] >= 3 && v[Math.floor(v.length * 0.94)] < v[Math.floor(v.length * 0.06)] * 2.2; }; // readable, and not across the edge of a shape
  const line = whole && o.capsOn ? capAt(T, R.w / R.h) - capHalf(R.w / R.h) : 1000, clear = q => { if (q.y >= line + 2 * capHalf(R.w / R.h) || q.y + q.h <= line) return q; const h = line - q.y - 0.5; return h >= (R.w / R.h > 0.7 ? 6 : 4) ? { ...q, h } : null; }; // a line pulled up to its headline must not land on the spoken words
  const near = (n, dir) => { const s = slots[n], m = slots[main]; if (!s || !hb || s.rot || m.rot || s.x + s.w < m.x || s.x > m.x + m.w) return; const gap = Math.max(1.4, Math.min(4, dir > 0 ? s.y - (m.y + m.h) : m.y - (s.y + s.h))); if (dir > 0 && s.y >= m.y + m.h - 0.5 && s.valign === 'top') { const q = clear({ ...s, y: Math.min(s.y, (hb.y + hb.h + (D.accent === 'highlight' ? hb.fs * 0.1 : 0) - R.y) / R.h * 100 + gap) }); if (q && reads(q, n)) slots[n] = q; } if (dir < 0 && s.y + s.h <= m.y + 0.5) { const q = { ...s, y: Math.max(s.y, (hb.y - R.y) / R.h * 100 - gap - s.h), valign: 'bottom' }; if (reads(q, n)) slots[n] = q; } };
  const keep = { sub: slots.sub, kicker: slots.kicker }; near('sub', 1); near('kicker', -1);
  put('kicker', g.kicker, 0); put('sub', page === 'stat' ? g.label || g.headline || g.dek : page === 'quote' ? [g.name, g.role].filter(Boolean).join(', ') : page === 'end' ? [g.url, g.dek, g.meta].find(q => q && !same(q, g.button) && !same(q, head)) : g.dek || g.label || g.meta || g.source, 2);
  Object.assign(slots, keep); if (!keep.kicker) delete slots.kicker; if (!keep.sub) delete slots.sub;
  if (page === 'end') put('button', g.button, 3);
  if (page === 'list') {
    const s = slots.list, b = B(s); o.hit?.(b.x, b.y, b.w, b.h, 'list');
    if (s.box) { const q = S * 0.035; ctx.save(); ctx.globalAlpha *= a(1); ctx.fillStyle = col(s.box.fill, T); rr(ctx, b.x - q, b.y - q, b.w + 2 * q, b.h + 2 * q, D.panel.r / 100 * S); ctx.fill(); ctx.restore(); }
    if (g.data?.length) { const u = S / 1080, TT = { ...T, ink: s.ink, accent: s.acc, upper: false }, gg = { kind: 'chart', data: g.data, unit: g.unit, unitPrefix: g.unitPrefix }, bx = { x: b.x, w: b.w, vertical: true }, k = scaleToFit(ctx, gg, bx, TT, u, b.h, 1.6); content(ctx, gg, { ...bx, y: b.y }, TT, u, k, i => ai(Math.max(0, i - 2)), true); }
    else drawList(ctx, s, g.points.slice(0, 5).map(q => (typeof q === 'string' ? q : q?.title || q?.text || '')), b, T, ai);
  }
  ctx.restore();
  return page;
}

// Only the footage out of a frame where it sits in a window.
let CROP;
export function speaker(under, D, W, H) {
  if (!inset(D)) return under;
  const f = windowOf(D, W, H), w = Math.max(2, Math.round(f.w / 100 * W)), h = Math.max(2, Math.round(f.h / 100 * H)), i = Math.round(Math.min(w, h) * Math.min(0.12, f.r / 100 * 0.6)); // inside the rounded corners
  CROP ||= document.createElement('canvas'); if (CROP.width !== w - 2 * i || CROP.height !== h - 2 * i) { CROP.width = w - 2 * i; CROP.height = h - 2 * i; }
  CROP.getContext('2d').drawImage(under, -Math.round(f.x / 100 * W) - i, -Math.round(f.y / 100 * H) - i); return CROP;
}
// How far a graphic is in: 0 → 1 → 0. Where it follows or is followed by another one (o.after, o.before) the change is a
// straight cut: the frame doesn't open up again in between.
export const inOut = (lt, d, o = {}, a = 0.5, b = 0.42) => (o.static ? 1 : (o.after ? 1 : easeInOut(clamp(lt / a, 0, 1))) * (o.before ? 1 : 1 - easeInOut(clamp((lt - d + b) / b, 0, 1))));
// What stands in the room the speaker made: there once they have moved, gone before they come back.
export const inRoom = (lt, d, o = {}) => (o.static ? 1 : Math.min(clamp((lt - (o.after ? 0 : 0.22)) / (o.after ? 0.16 : 0.3), 0, 1), o.before ? 1 : clamp((d - 0.3 - lt) / 0.16, 0, 1)));
// The speaker makes room: from where they are (their window, or the whole frame) they glide up into a smaller window over
// the picture or card below, whole face in view, and back again. under: the frame as it is without the graphic.
// → where the spoken words go, on the lower edge of that window
export function makeRoom(ctx, under, W, H, T, k, lt) {
  const D = T.design, f = inset(D) ? windowOf(D, W, H) : { x: 0, y: 0, w: 100, h: 100, r: 0, border: 0 }, S = Math.min(W, H), u = S / 1080;
  const from = { x: f.x / 100 * W, y: f.y / 100 * H, w: f.w / 100 * W, h: f.h / 100 * H }, h = H * 0.42, w = Math.min(W * 0.84, h * from.w / from.h / 0.72), to = { x: (W - w) / 2, y: H * 0.045, w, h };
  const R = { x: lerp(from.x, to.x, k), y: lerp(from.y, to.y, k), w: lerp(from.w, to.w, k), h: lerp(from.h, to.h, k) }, z = R.w / from.w, r = inset(D) ? f.r / 100 * S * z : D.panel.r / 100 * W * k, b = inset(D) ? f.border / 100 * S : 0;
  if (inset(D)) drawGround(ctx, { x: 0, y: 0, w: W, h: H }, 'footage', T, lt, { brand: T.brand || '', n: '', total: '' });
  ctx.save(); if (inset(D)) ctx.globalAlpha *= k; paper(ctx, 0, 0, W, H, T, u); ctx.restore();
  if (b) { ctx.fillStyle = col(f.color, T); rr(ctx, R.x - b, R.y - b, R.w + 2 * b, R.h + 2 * b, r ? r + b : 0); ctx.fill(); }
  const sh = Math.min(from.h, R.h / z), sy = from.y + clamp(from.h * 0.42 - sh / 2, 0, from.h - sh);
  ctx.save(); rr(ctx, R.x, R.y, R.w, R.h, r); ctx.clip(); ctx.drawImage(under, from.x, sy, from.w, sh, R.x, R.y, R.w, R.h); ctx.restore();
  return lerp(T.cap?.y ?? 0.76, (to.y + to.h) / H, k);
}
// How a full page comes in over the footage in this look, and leaves. k: 0 = away, 1 = there
export function pageMove(ctx, go, k, W, H) {
  const q = 1 - k;
  if (go === 'left') ctx.translate(q * W, 0); else if (go === 'right') ctx.translate(-q * W, 0); else if (go === 'up') ctx.translate(0, q * H); else if (go === 'down') ctx.translate(0, -q * H);
  else if (go === 'fade') ctx.globalAlpha *= k; else if (go === 'zoom') { ctx.globalAlpha *= k; const z = 1 + q * 0.12; ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2); } else if (go === 'wipe') clipIn(ctx, 0, 0, W, H, k);
}
// A graphic over footage: a full page that comes in over it, a page beside the speaker, or a card on top.
export function drawDesignGraphic(ctx, W, H, g, lt, d, T, o) {
  const D = T.design, full = { x: 0, y: 0, w: W, h: H }, tall = H > W, u = Math.min(W, H) / 1080;
  const layout = !o.under || ['cta', 'endcard', 'page'].includes(g.kind) ? 'full' : g.layout || 'full';
  if (o.static) { drawDesignPage(ctx, full, g, lt, d, T, o); return {}; }
  const last = g.kind === 'endcard' || g.kind === 'cta', kin = o.after && !last ? 1 : easeOut(clamp(lt / 0.4, 0, 1)), kout = last || o.before ? 0 : easeInOut(clamp((lt - d + 0.3) / 0.3, 0, 1)), k = o.under ? kin * (1 - kout) : 1; // with nothing beneath it, a page is simply there: no black
  ctx.save();
  if (layout === 'overlay') {
    const m = 0.05 * W, P = tall ? { x: m, w: W - 2 * m, bottom: H * 0.94, max: H * 0.42 } : { x: W * 0.54, w: W * 0.42, bottom: H * 0.9, max: H * 0.8 }, pad = 54 * u;
    const win = windowOf(D, W, H), above = tall && inset(D) && win.y >= 30; if (above) { P.bottom = (win.y + 5) / 100 * H; P.max = P.bottom - 0.12 * H; }
    const up = tall && !above ? makeRoom(ctx, o.under, W, H, T, inOut(lt, d, o), lt) : null, kc = up == null ? k : inRoom(lt, d, o);
    const fill = col(D.panel.fill, T), ink = contrast(T.ink, fill) >= 4.5 ? T.ink : contrast(T.paper, fill) >= 4.5 ? T.paper : contrast('#111111', fill) > 4.5 ? '#111111' : '#FFFFFF';
    const TT = { ...T, ink, card: fill, accent: readable(T.accent, fill, 3), muted: readable(mix(ink, fill, 0.35), fill, 4.5), tint: mix(fill, ink, 0.06), frame: mix(fill, ink, 0.25), line: mix(fill, ink, 0.15) }, box = { x: P.x + pad, w: P.w - 2 * pad, vertical: true };
    const s = scaleToFit(ctx, g, box, TT, u, P.max - 2 * pad, 1.2), h = content(ctx, g, { ...box, y: 0 }, TT, u, s, () => 1, false) + 2 * pad, y = tall ? P.bottom - h : P.bottom - (P.max + h) / 2, r = D.panel.r / 100 * W;
    ctx.globalAlpha = kc; ctx.translate(0, (up == null ? 1 - kin : 1 - easeOut(kc)) * 60 * u);
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 40 * u; ctx.fillStyle = fill; rr(ctx, P.x, y, P.w, h, r); ctx.fill(); ctx.restore();
    if (D.panel.border) { ctx.strokeStyle = col(D.panel.color, T); ctx.lineWidth = D.panel.border / 100 * W; rr(ctx, P.x, y, P.w, h, r); ctx.stroke(); }
    if (D.panel.side !== 'none') { ctx.save(); rr(ctx, P.x, y, P.w, h, r); ctx.clip(); ctx.fillStyle = T.accent; const q = 14 * u; D.panel.side === 'left' ? ctx.fillRect(P.x, y, q, h) : ctx.fillRect(P.x, D.panel.side === 'top' ? y : y + h - q, P.w, q); ctx.restore(); }
    const n = Math.max(1, g.points?.length || g.data?.length || 1), st = clamp((d - 1.4) / (n + 2), 0.2, 0.9);
    content(ctx, g, { ...box, y: y + pad }, TT, u, s, i => clamp((lt - 0.2 - (i <= 2 ? i * 0.12 : i >= 9 ? 0.5 + n * st * 0.6 : !g.kicker && !g.headline ? (i - 3) * st : 0.36 + (i - 2) * st)) / 0.35, 0, 1), true);
    o.hit?.(P.x, y, P.w, h); ctx.restore(); if (up != null && kc > 0.3) pageState.over = 'split'; return above ? {} : tall ? { capY: up } : { capX: 0.27, capW: 0.46 };
  }
  if (layout === 'split') {
    // the speaker keeps a strip, the page takes the rest
    if (tall && inset(D)) { // from their own window: the page slides in under them
      const kk = inOut(lt, d, o), capY = makeRoom(ctx, o.under, W, H, T, kk, lt), R = { x: 0, y: H * 0.5, w: W, h: H * 0.5 };
      ctx.beginPath(); ctx.rect(0, R.y, W, R.h); ctx.clip(); ctx.translate(0, (1 - kk) * R.h);
      drawDesignPage(ctx, R, g, lt - 0.15, d, T, { ...o, part: true }); ctx.restore(); if (kk > 0.3) pageState.over = 'split';
      return { capY };
    }
    const R = tall ? { x: 0, y: H * 0.42, w: W, h: H * 0.58 } : { x: W * 0.36, y: 0, w: W * 0.64, h: H };
    ctx.translate(tall ? 0 : (1 - k) * R.w, tall ? (1 - k) * R.h : 0);
    const sp = tall ? { x: 0, y: -(1 - k) * R.h, w: W, h: H * 0.42 + (1 - k) * R.h } : { x: -(1 - k) * R.w, y: 0, w: W * 0.36 + (1 - k) * R.w, h: H };
    const film = speaker(o.under, D, W, H), [fx, fy] = stripFor(g, film, lt, tall, o.prior); cover(ctx, film, sp.x, sp.y, sp.w, sp.h, tall ? fy : 0.4, undefined, fx); let top = 1e9; drawDesignPage(ctx, R, g, lt - 0.15, d, T, { ...o, part: true, hit: (x, y, w, h, n) => { top = Math.min(top, y); o.hit?.(x, y, w, h, n); } });
    ctx.restore(); if (k > 0.3) pageState.over = 'split';
    if (!tall) return { capX: 0.18, capW: 0.32 };
    // spoken words go just under the strip, off the mouth, when the page leaves that line free and they can be read there
    const pg = pageOf(g, o), free = (top - R.y) / R.h >= 0.115;
    const seen = ['block', 'pill'].includes(T.cap.shape) || groundUnder(pg, T, R.w / R.h, { x: 12, y: 3, w: 76, h: 7 }).every(b => contrast(T.cap.text, b) >= 3);
    return { capY: free && seen ? 0.457 : 0.388 };
  }
  pageMove(ctx, D.motion.enter, k, W, H);
  drawDesignPage(ctx, full, g, lt, d, T, o); ctx.restore(); return {};
}

// ---------------------------------------------------------------- footage
// src fills the frame with the look's shapes on top, or sits in the look's window on its own background.
export function drawDesignFootage(ctx, W, H, T, paint, lt) {
  const D = T.design, f = windowOf(D, W, H), vars = { brand: T.brand || '', n: '', total: '' }, R = { x: 0, y: 0, w: W, h: H };
  if (!inset(D)) { paint(0, 0, W, H); drawGround(ctx, R, 'footage', T, lt, vars); return; }
  const x = f.x / 100 * W, y = f.y / 100 * H, w = f.w / 100 * W, h = f.h / 100 * H, S = Math.min(W, H), r = f.r / 100 * S, b = f.border / 100 * S;
  drawGround(ctx, R, 'footage', T, lt, vars);
  if (b) { ctx.fillStyle = col(f.color, T); rr(ctx, x - b, y - b, w + 2 * b, h + 2 * b, r ? r + b : 0); ctx.fill(); }
  ctx.save(); rr(ctx, x, y, w, h, r); ctx.clip(); paint(x, y, w, h); ctx.restore();
}
export const designFonts = k => [k.fonts.head, k.fonts.body, k.fonts.label, k.caption?.font].filter(n => FONTS[n]);
