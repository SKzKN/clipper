// The stage: the steady composition a vertical talking-head video is built on. A two-line headline stays on top, the
// speaker sits in a frame under it, the captions have their own line, and what is said builds in a panel below
// (checks, counters, bars) or takes the frame as a picture while the speaker shrinks into the corner.
// Nothing slides over the whole frame, so it never turns into a slideshow. Drawn with the theme object T, in every look.
import { clamp, lerp, easeOut, easeInOut } from './util.js';
import { paper, rr, cover, contrast, readable, mix, hexOf, accentSpans, wrapWords, fitWord, drawWords, spaced, plain, framedCard } from './graphics.js';
import { drawPicture } from './infographic.js';

const R = (x, y, w, h) => ({ x, y, w, h });
const REST = R(0.04, 0.185, 0.92, 0.5), SMALL = R(0.04, 0.185, 0.92, 0.325), PIC = R(0.04, 0.185, 0.92, 0.405), PIP = R(0.05, 0.612, 0.28, 0.178), PANEL = R(0.055, 0.6, 0.89, 0.212);
const CAP = { rest: { capY: 0.735, capX: 0.5, capW: 0.9 }, panel: { capY: 0.547, capX: 0.5, capW: 0.9 }, picture: { capY: 0.7, capX: 0.665, capW: 0.6, wrap: true } };
// a paper look has no bar behind its headline and no logo under the panel, so the print and the panel take that room
const P_REST = R(0.04, 0.185, 0.92, 0.54), P_PANEL = R(0.07, 0.605, 0.86, 0.235), P_CAP = { ...CAP, rest: { ...CAP.rest, capY: 0.772 }, panel: { ...CAP.panel, capY: 0.551 } };
const MOVE = 0.45, JOIN = 0.4; // how long the frame takes to move; graphics closer together than JOIN keep it where it is
const WHOLE = new Set(['cta', 'endcard', 'page']);

export const boardFits = (W, H) => H / W >= 1.2;
export const modeOf = c => { const g = c?.graphic; return !g || WHOLE.has(g.kind) || c.atEnd ? null : g.kind === 'lower' ? 'rest' : (g.kind === 'infographic' && g.draw) || c.mediaId ? 'picture' : 'panel'; };
const mixR = (a, b, k) => R(lerp(a.x, b.x, k), lerp(a.y, b.y, k), lerp(a.w, b.w, k), lerp(a.h, b.h, k));

// Where the speaker's frame is at time t, from the graphics around it.
export function boardAt(clips, t, print) {
  const FRAME = { rest: print ? P_REST : REST, panel: SMALL, picture: PIP }, CAPS = print ? P_CAP : CAP;
  const gs = clips.filter(c => modeOf(c)).sort((a, b) => a.start - b.start), stop = c => c.start + c.duration;
  const i = gs.findIndex(c => t >= c.start && t < stop(c)), before = j => { const a = gs[j - 1]; return a && gs[j].start - stop(a) < JOIN ? modeOf(a) : 'rest'; };
  let from = 'rest', to = 'rest', k = 1;
  if (i >= 0) { from = before(i); to = modeOf(gs[i]); k = (t - gs[i].start) / MOVE; }
  else {
    const j = gs.findIndex(c => c.start > t), last = gs[(j < 0 ? gs.length : j) - 1], next = j < 0 ? null : gs[j];
    if (last) { from = modeOf(last); if (next && next.start - stop(last) < JOIN) to = from; else k = (t - stop(last)) / MOVE; }
  }
  k = easeInOut(clamp(k, 0, 1));
  const A = CAPS[from], Z = CAPS[to], cap = { capY: lerp(A.capY, Z.capY, k), capX: lerp(A.capX, Z.capX, k), capW: lerp(A.capW, Z.capW, k), wrap: to === 'picture' ? k > 0.5 : from === 'picture' && k < 0.5 };
  // on paper the print is carried across the caption's place, so the caption steps aside and comes back at the far end
  if (print && k < 1 && from !== to && (from === 'picture' || to === 'picture')) Object.assign(cap, CAPS[k < 0.5 ? from : to], { wrap: !!CAPS[k < 0.5 ? from : to].wrap, fade: clamp(Math.abs(k - 0.5) * 5 - 1.5, 0, 1) });
  return { frame: mixR(FRAME[from], FRAME[to], k), cap, mode: to, k, pip: (from === 'picture' ? 1 - k : 0) + (to === 'picture' ? k : 0) };
}
const px = (r, W, H) => R(r.x * W, r.y * H, r.w * W, r.h * H);

// ------------------------------------------------------------------ a paper look: the picture is a print held by tape
const inner = (b, W, H, T) => { const f = px(b.frame, W, H), i = (T.print?.border || 0) * (W / 1080); return R(f.x + i, f.y + i, f.w - 2 * i, f.h - 2 * i); };
function tapes(ctx, f, T, u) {
  if (!T.print?.tape) return; const tw = 104 * u, th = 32 * u;
  for (const [cx, cy, rot] of [[f.x + 4 * u, f.y + 4 * u, -0.62], [f.x + f.w - 4 * u, f.y + 4 * u, 0.62]]) { ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.globalAlpha *= 0.88; ctx.fillStyle = T.print.tape; ctx.shadowColor = 'rgba(40,30,10,.2)'; ctx.shadowBlur = 6 * u; ctx.fillRect(-tw / 2, -th / 2, tw, th); ctx.restore(); }
}
function sheet(ctx, f, T, u) { ctx.save(); ctx.shadowColor = 'rgba(40,30,10,.32)'; ctx.shadowBlur = 24 * u; ctx.shadowOffsetY = 9 * u; ctx.fillStyle = T.print.color; ctx.fillRect(f.x, f.y, f.w, f.h); ctx.restore(); }
// a torn strip of paper with capitals on it, pulled in from the left
function torn(ctx, cx, cy, text, T, u, t, fill = T.print.label, rot = -0.03) {
  const q = easeOut(clamp(t / 0.3, 0, 1)); if (q <= 0) return; const s = 46 * u, tx = String(text).toUpperCase(); ctx.save(); ctx.font = `900 ${s}px ${T.mono}`;
  const w = ctx.measureText(tx).width + s * 1.7, h = s * 2.05, rag = i => Math.sin(i * 12.9898 + tx.length * 3.1) * 4 * u; ctx.translate(cx, cy); ctx.rotate(rot); ctx.beginPath(); ctx.rect(-w / 2 - 20 * u, -h, (w + 40 * u) * q, h * 2); ctx.clip();
  ctx.beginPath(); const n = Math.max(6, Math.round(w / (34 * u))); for (let i = 0; i <= n; i++) ctx.lineTo(-w / 2 + w * i / n, -h / 2 + rag(i)); for (let i = 1; i < 4; i++) ctx.lineTo(w / 2 + rag(i + 40) * 1.8, -h / 2 + h * i / 4); for (let i = n; i >= 0; i--) ctx.lineTo(-w / 2 + w * i / n, h / 2 + rag(i + 70)); for (let i = 3; i > 0; i--) ctx.lineTo(-w / 2 + rag(i + 90) * 1.8, -h / 2 + h * i / 4); ctx.closePath();
  ctx.shadowColor = 'rgba(40,30,10,.3)'; ctx.shadowBlur = 10 * u; ctx.shadowOffsetY = 4 * u; ctx.fillStyle = fill; ctx.fill(); ctx.shadowColor = 'transparent'; ctx.fillStyle = onColor(fill, T); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(tx, 0, s * 0.06); ctx.restore();
}

// ------------------------------------------------------------------ the speaker
export function drawBoardGround(ctx, W, H, T) {
  const u = W / 1080; paper(ctx, 0, 0, W, H, { ...T, rail: false }, u);
  const g = ctx.createRadialGradient(W / 2, H * 0.4, W * 0.3, W / 2, H * 0.45, H * 0.75), dark = hexOf(T.paper) ? contrast('#FFFFFF', T.paper) > 4 : true;
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, dark ? 'rgba(0,0,0,.38)' : 'rgba(0,0,0,.07)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}
export function boardClip(ctx, W, H, b, T) { if (T.print) { const f = inner(b, W, H, T); rr(ctx, f.x, f.y, f.w, f.h, 0); return f; } const f = px(b.frame, W, H); rr(ctx, f.x, f.y, f.w, f.h, (T.r || 0) * (W / 1080)); return f; }
export function drawBoardFootage(ctx, W, H, b, T, el, zoom = 1, crop = null) {
  const f = boardClip(ctx, W, H, b, T); ctx.clip(); ctx.fillStyle = '#111'; ctx.fillRect(f.x, f.y, f.w, f.h); if (!el) return;
  ctx.translate(f.x + f.w / 2, f.y + f.h * 0.42); ctx.scale(zoom, zoom); ctx.translate(-f.x - f.w / 2, -f.y - f.h * 0.42);
  const sw = el.videoWidth || el.naturalWidth || 1, sh = el.videoHeight || el.naturalHeight || 1;
  if (crop?.length === 4 && crop[2] > 0 && crop[3] > 0) { // the part of the picture to keep in view, whatever shape the frame has
    const ar = f.w / f.h; let w = crop[2] * sw, h = crop[3] * sh; if (w / h < ar) w = h * ar; else h = w / ar; const k = Math.min(1, sw / w, sh / h); w *= k; h *= k;
    return void ctx.drawImage(el, clamp((crop[0] + crop[2] / 2) * sw - w / 2, 0, sw - w), clamp((crop[1] + crop[3] / 2) * sh - h / 2, 0, sh - h), w, h, f.x, f.y, f.w, f.h);
  }
  cover(ctx, el, f.x, f.y, f.w, f.h, sh > sw ? 0.38 : 0.46);
}
export function drawBoardEdge(ctx, W, H, b, T) {
  const u = W / 1080; if (T.print) { const f = px(b.frame, W, H); ctx.save(); ctx.globalCompositeOperation = 'destination-over'; sheet(ctx, f, T, u); ctx.restore(); return tapes(ctx, f, T, u); }
  ctx.save(); boardClip(ctx, W, H, b, T); ctx.strokeStyle = T.accent; ctx.lineWidth = 5 * u; ctx.stroke(); ctx.restore();
}

// ------------------------------------------------------------------ type
const onColor = (bg, T) => [hexOf(T.paper), '#FFFFFF', '#111111'].filter(Boolean).sort((a, b) => contrast(b, bg) - contrast(a, bg))[0];
// words that come in one by one out of a soft blur
function softWords(ctx, line, x, y, col, acc, t, u, i0 = 0, step = 0.07) {
  const sp = ctx.measureText(' ').width; let cx = x;
  line.forEach((w, i) => {
    const q = clamp((t - (i0 + i) * step) / 0.42, 0, 1), e = easeOut(q), ww = ctx.measureText(w.t).width;
    if (q > 0) { ctx.save(); ctx.globalAlpha *= e; if (q < 0.9) ctx.filter = `blur(${((1 - e) * 14 * u).toFixed(1)}px)`; ctx.fillStyle = w.acc ? acc : col; ctx.fillText(w.t, cx, y + (1 - e) * 22 * u); ctx.restore(); }
    cx += ww + sp;
  });
}
const lineW = (ctx, l) => l.reduce((a, w) => a + ctx.measureText(w.t).width, 0) + ctx.measureText(' ').width * (l.length - 1);

// The headline band: line one plain, line two on a bar in the accent colour. A repeated first line stays put.
export function drawBoardTitle(ctx, W, H, T, ti, t) {
  if (!ti) return; if (T.print && !ti.at) t += 0.9; // the first frame is also the cover: its headline is already there
  const u = W / 1080, up = s => (T.upper ? String(s).toUpperCase() : String(s)), maxW = W * 0.9, face = z => `${T.hw} ${z}px ${T.serif}`;
  const l1 = up(ti.l1 || '').replace(/\*/g, ''), l2 = up(ti.l2 || '').replace(/\*/g, ''), lt = t - ti.at, size = (s, z) => { ctx.font = face(z); const w = ctx.measureText(s).width; return w > maxW ? z * maxW / w : z; };
  ctx.save(); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  const f1 = l1 ? size(l1, 88 * u) : 0, f2 = l2 ? size(l2 + 'nn', 78 * u) : 0, bh = f2 * 1.3, gap = l1 && l2 ? 16 * u : 0, tot = f1 * 0.82 + gap + bh;
  let y = H * 0.1125 - tot / 2;
  if (l1) { ctx.font = face(f1); const ws = plain(l1); softWords(ctx, ws, (W - lineW(ctx, ws)) / 2, y + f1 * 0.78, T.ink, T.accent, ti.keep ? 9 : lt, u); y += f1 * 0.82 + gap; }
  if (l2 && T.print) { // marker on paper: the second line in the second colour, underlined by hand
    const z = Math.min(f2 * 1.12, size(l2, 96 * u)), lead = ti.keep ? 0 : 0.18; ctx.font = face(z); const ws = plain(l2), w = lineW(ctx, ws), x = (W - w) / 2, by = y + z * 0.9; softWords(ctx, ws, x, by, T.print.line2, T.print.line2, lt - lead, u);
    const q = easeInOut(clamp((lt - lead - 0.3) / 0.4, 0, 1)); if (q > 0) { ctx.strokeStyle = T.print.line2; ctx.lineWidth = 7 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, by + z * 0.2); for (let i = 1; i <= 20; i++) { const k = (i / 20) * q; ctx.lineTo(x + w * k, by + z * 0.2 + Math.sin(k * 5 + w) * 5 * u - k * 6 * u); } ctx.stroke(); }
  } else if (l2) {
    ctx.font = face(f2); const w = ctx.measureText(l2).width + f2 * 0.6, q = easeOut(clamp((lt - (ti.keep ? 0 : 0.22)) / 0.35, 0, 1)), x = (W - w) / 2;
    ctx.beginPath(); ctx.rect(x, y, w * q, bh); ctx.clip(); ctx.fillStyle = T.accent; rr(ctx, x, y, w, bh, Math.min(T.r || 0, 16) * u); ctx.fill(); ctx.fillStyle = onColor(hexOf(T.accent) || '#111111', T); ctx.fillText(l2, x + f2 * 0.3, y + bh * 0.5 + f2 * 0.355);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ the panel
function kicker(ctx, B, T, u, text, t) {
  if (!text) return 0; const s = (T.print ? 38 : 31) * u, k = String(text).toUpperCase(); ctx.save(); ctx.globalAlpha *= easeOut(clamp(t / 0.3, 0, 1)); ctx.font = `700 ${s}px ${T.mono}`; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  ctx.fillStyle = T.accent; ctx.fillRect(B.x, B.y + s * 0.1, s * 0.65, s * 0.65); ctx.fillStyle = T.ink; spaced(ctx, k, B.x + s * 1.05, B.y, Math.min(s * 0.12, Math.max(0, (B.w - s * 1.1 - ctx.measureText(k).width) / k.length))); ctx.restore(); return s * 1.75;
}
const textOf = x => (typeof x === 'string' ? x : [x?.title, x?.text].filter(Boolean).join(': ') || '');
function checks(ctx, B, g, T, u, t) {
  const items = (g.points || []).map(textOf).filter(Boolean).slice(0, 5), n = Math.max(3, items.length), rh = Math.min(B.h / n, (T.print ? 136 : 118) * u), box = rh * 0.56, bad = g.mark === 'x', tile = bad ? '#E5383B' : T.accent, ic = onColor(hexOf(tile) || '#111111', T);
  let fs = rh * (T.print ? 0.54 : 0.46); ctx.font = `${T.hw} ${fs}px ${T.serif}`; const wide = Math.max(...items.map(s => ctx.measureText(s.replace(/\*/g, '')).width)), room = B.w - box * 1.45; if (wide > room) fs *= room / wide;
  items.forEach((s, i) => {
    const lt = t - (g.reveal?.[i] != null ? g.reveal[i] : 0.25 + i * 0.35); if (lt <= 0) return;
    const q = clamp(lt / 0.32, 0, 1), pop = q < 1 ? 1 + Math.sin(q * Math.PI) * 0.22 - (1 - q) * 0.5 : 1, y = B.y + i * rh + rh / 2;
    if (T.print) { // a box and a tick drawn with the marker
      const a = box * 0.42, p1 = clamp(lt / 0.2, 0, 1), p2 = clamp((lt - 0.15) / 0.25, 0, 1); ctx.save(); ctx.translate(B.x + box / 2, y); ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = T.ink; ctx.lineWidth = 6 * u; ctx.globalAlpha *= p1; ctx.beginPath(); ctx.moveTo(-a, -a * 0.94); ctx.lineTo(a * 1.04, -a); ctx.lineTo(a * 0.96, a); ctx.lineTo(-a * 1.03, a * 0.95); ctx.closePath(); ctx.stroke();
      ctx.strokeStyle = T.print.line2; ctx.lineWidth = 12 * u; ctx.beginPath(); const P = bad ? [[-a * 0.7, -a * 0.7], [a * 0.8, a * 0.8], [a * 0.8, -a * 0.8], [-a * 0.7, a * 0.8]] : [[-a * 0.65, -a * 0.05], [-a * 0.1, a * 0.6], [a * 1.25, -a * 1.25]]; if (p2 > 0) { const n = P.length - 1, at = p2 * n; ctx.moveTo(...P[0]); for (let j = 1; j <= n; j++) { const k = clamp(at - j + 1, 0, 1); if (k <= 0) break; const x = lerp(P[j - 1][0], P[j][0], k), yy = lerp(P[j - 1][1], P[j][1], k); bad && j === 2 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy); } ctx.stroke(); } ctx.restore();
    } else {
    ctx.save(); ctx.translate(B.x + box / 2, y); ctx.scale(pop, pop); ctx.fillStyle = tile; rr(ctx, -box / 2, -box / 2, box, box, Math.max(T.r ? 12 * u : 0, 0)); ctx.fill();
    ctx.strokeStyle = ic; ctx.lineWidth = box * 0.13; ctx.lineCap = ctx.lineJoin = 'round'; const p = clamp((lt - 0.12) / 0.25, 0, 1), a = box * 0.24; ctx.beginPath();
    if (bad) { ctx.moveTo(-a, -a); ctx.lineTo(-a + 2 * a * p, -a + 2 * a * p); if (p > 0.5) { ctx.moveTo(a, -a); ctx.lineTo(a - 2 * a * p, -a + 2 * a * p); } }
    else { ctx.moveTo(-a, 0); const p1 = clamp(p / 0.4, 0, 1), p2 = clamp((p - 0.4) / 0.6, 0, 1); ctx.lineTo(-a + a * 0.75 * p1, a * 0.8 * p1); if (p2) ctx.lineTo(-a * 0.25 + a * 1.4 * p2, a * 0.8 - a * 1.6 * p2); } ctx.stroke(); ctx.restore();
    }
    ctx.save(); ctx.font = `${T.hw} ${fs}px ${T.serif}`; ctx.textBaseline = 'middle'; softWords(ctx, accentSpans(s, true), B.x + box * 1.45, y + fs * 0.04, T.ink, T.accent, lt - 0.06, u, 0, 0.04); ctx.restore();
  });
}
// counts up to the figure, keeping its own punctuation and units, then a ring is drawn round it
function counter(ctx, B, g, T, u, t) {
  const s = String(g.stat || ''), m = /\d[\d,.\s]*\d|\d/.exec(s); let show = s; const q = easeOut(clamp((t - 0.1) / 0.9, 0, 1));
  if (m && q < 1) { const raw = m[0], dec = (/[.](\d+)$/.exec(raw) || [])[1]?.length, d = dec && dec !== 3 ? dec : 0, v = parseFloat(d ? raw.replace(/[,\s]/g, '') : raw.replace(/[,.\s]/g, '')) * q, sep = (/[,.\s](?=\d{3}\b)/.exec(raw) || [''])[0]; let out = v.toFixed(d); if (sep) { const [a, b] = out.split('.'); out = a.replace(/\B(?=(\d{3})+(?!\d))/g, sep) + (b ? '.' + b : ''); } show = s.slice(0, m.index) + out + s.slice(m.index + raw.length); }
  const label = String(g.label || g.headline || '').replace(/\*/g, ''), lh = label ? B.h * 0.26 : 0; let fs = Math.min((B.h - lh) * 0.98, 300 * u); ctx.save(); ctx.font = `${T.hw} ${fs}px ${T.serif}`; const w0 = ctx.measureText(s).width; if (w0 > B.w * 0.88) { fs *= B.w * 0.88 / w0; ctx.font = `${T.hw} ${fs}px ${T.serif}`; }
  const w = ctx.measureText(s).width, cx = B.x + B.w / 2, cy = B.y + (B.h - lh) / 2, pop = 1 + Math.sin(clamp((t - 0.95) / 0.25, 0, 1) * Math.PI) * 0.07;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.globalAlpha *= clamp(t / 0.2, 0, 1); ctx.save(); ctx.translate(cx, cy); ctx.scale(pop, pop); ctx.fillStyle = T.accent; ctx.fillText(show, 0, fs * 0.36); ctx.restore();
  const r = easeInOut(clamp((t - 1.15) / 0.45, 0, 1)); if (r > 0) { ctx.strokeStyle = T.ink; ctx.lineWidth = 7 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(cx - w / 2, cy + fs * 0.5); ctx.quadraticCurveTo(cx - w / 2 + w * r * 0.5, cy + fs * 0.44, cx - w / 2 + w * r, cy + fs * 0.49); ctx.stroke(); }
  if (label) { let ls = 46 * u; ctx.font = `700 ${ls}px ${T.sans}`; const lw = ctx.measureText(label).width; if (lw > B.w) { ls *= B.w / lw; ctx.font = `700 ${ls}px ${T.sans}`; } ctx.globalAlpha *= clamp((t - 0.35) / 0.3, 0, 1); ctx.fillStyle = T.ink; ctx.fillText(label, cx, B.y + B.h - ls * 0.15); } ctx.restore();
}
function bars(ctx, B, g, T, u, t) {
  const d = (g.data || []).slice(0, 5), num = x => parseFloat(String(x?.value ?? x?.v ?? '').replace(/[^\d.-]/g, '')) || 0, max = Math.max(1e-9, ...d.map(x => Math.abs(num(x)))), rh = Math.min(B.h / Math.max(2, d.length), 130 * u);
  d.forEach((x, i) => {
    const q = easeOut(clamp((t - 0.2 - i * 0.18) / 0.7, 0, 1)), y = B.y + i * rh, s = Math.min(rh * 0.32, 38 * u), top = i === d.findIndex(z => Math.abs(num(z)) === max); if (q <= 0) return; ctx.save(); ctx.globalAlpha *= clamp(q * 3, 0, 1);
    ctx.font = `700 ${s}px ${T.sans}`; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = T.ink; ctx.textAlign = 'left'; ctx.fillText(String(x.label || ''), B.x, y + s, B.w * 0.7); ctx.textAlign = 'right'; ctx.fillText(String(x.text ?? x.value ?? ''), B.x + B.w, y + s);
    const by = y + s * 1.3, bh = rh * 0.38; ctx.globalAlpha *= 0.18; ctx.fillStyle = T.ink; rr(ctx, B.x, by, B.w, bh, T.r ? bh / 2 : 0); ctx.fill(); ctx.globalAlpha /= 0.18; ctx.fillStyle = top ? T.accent : T.ink; rr(ctx, B.x, by, Math.max(bh * 0.5, B.w * Math.abs(num(x)) / max * q), bh, T.r ? bh / 2 : 0); ctx.fill(); ctx.restore();
  });
}
// one claim in stacked lines of different sizes, the stressed word largest and in the accent colour
function stacked(ctx, B, text, T, u, t) {
  const ws = accentSpans(text, true); if (!ws.length) return; const face = z => `${T.hw} ${z}px ${T.serif}`, lines = []; let cur = [];
  for (const w of ws) { if (cur.length && (w.acc !== cur[0].acc || cur.length >= 3)) { lines.push(cur); cur = []; } cur.push(w); } if (cur.length) lines.push(cur);
  while (lines.length > 3) { let j = 0, best = 1e9; for (let i = 0; i < lines.length - 1; i++) { const n = lines[i].concat(lines[i + 1]).reduce((a, w) => a + w.t.length, 0); if (n < best) { best = n; j = i; } } lines.splice(j, 2, lines[j].concat(lines[j + 1])); }
  const size = l => (l.some(w => w.acc) ? 1 : 0.66); let k = Math.min(B.h / (lines.reduce((a, l) => a + size(l) * 1.06, 0)), 210 * u);
  for (const l of lines) { ctx.font = face(k * size(l)); const w = lineW(ctx, l); if (w > B.w) k *= B.w / w; }
  let y = B.y + (B.h - lines.reduce((a, l) => a + size(l) * k * 1.06, 0)) / 2, n = 0; ctx.save(); ctx.textBaseline = 'alphabetic';
  for (const l of lines) { const s = k * size(l); ctx.font = face(s); softWords(ctx, l, B.x + (B.w - lineW(ctx, l)) / 2, y + s * 0.83, T.ink, T.accent, t, u, n, 0.11); y += s * 1.06; n += l.length; } ctx.restore();
}
function tag(ctx, cx, cy, text, T, u, t, rot = -0.045) {
  const q = clamp(t / 0.28, 0, 1); if (q <= 0) return; const s = 34 * u; ctx.save(); ctx.font = `800 ${s}px ${T.sans}`; const tx = String(text).toUpperCase(), w = ctx.measureText(tx).width + s * 1.2; ctx.translate(cx, cy); ctx.rotate(rot); const k = 0.6 + 0.4 * easeOut(q) + Math.sin(q * Math.PI) * 0.12; ctx.scale(k, k);
  ctx.fillStyle = T.accent; rr(ctx, -w / 2, -s * 0.85, w, s * 1.7, T.r ? 12 * u : 0); ctx.fill(); ctx.fillStyle = onColor(hexOf(T.accent) || '#111111', T); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(tx, 0, s * 0.05); ctx.restore();
}

// a line under a headline only earns its place when it says something the headline does not
const stems = s => new Set(String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 3).map(w => w.slice(0, 5)));
const echoes = (a, b) => { const A = stems(a), B = stems(b); return !!A.size && [...A].filter(x => B.has(x)).length >= A.size * 0.5; };
export function drawBoardGraphic(ctx, W, H, g, lt, d, T, b, o = {}) {
  const u = W / 1080, out = clamp((d - lt) / 0.22, 0, 1), mode = g.kind === 'lower' ? 'lower' : g.draw || o.media ? 'picture' : 'panel';
  ctx.save(); ctx.globalAlpha = out;
  if (mode === 'lower' && T.print) { const f = px(b.frame, W, H), x = f.x + f.w * (g.side === 'left' ? 0.3 : 0.68); torn(ctx, x, f.y + f.h - 4 * u, g.name || g.headline || '', T, u, lt); }
  else if (mode === 'lower') {
    const f = px(b.frame, W, H), q = easeOut(clamp(lt / 0.4, 0, 1)), n = String(g.name || g.headline || '').replace(/\*/g, ''), r = String(g.role || g.dek || ''), s = 50 * u; ctx.font = `${T.hw} ${s}px ${T.serif}`; const w = Math.min(f.w * 0.9, Math.max(ctx.measureText(n).width, r ? r.length * 17 * u : 0) + s * 1.2), h = s * (r ? 2.4 : 1.6), x = f.x + 22 * u, y = f.y + f.h - h - 22 * u;
    ctx.beginPath(); ctx.rect(x, y, w * q, h); ctx.clip(); ctx.fillStyle = T.card; ctx.fillRect(x, y, w, h); ctx.fillStyle = T.accent; ctx.fillRect(x, y, 12 * u, h); ctx.textBaseline = 'alphabetic'; const ink = onColor(hexOf(T.card) || '#FFFFFF', T); ctx.fillStyle = ink; ctx.fillText(n, x + s * 0.6, y + s * 1.12, w - s); if (r) { ctx.font = `600 ${s * 0.56}px ${T.sans}`; ctx.globalAlpha *= 0.75; ctx.fillText(r, x + s * 0.6, y + s * 1.92, w - s); } o.hit?.(x, y, w, h);
  } else if (mode === 'picture') {
    const P = px(PIC, W, H), q = easeInOut(clamp(lt / MOVE, 0, 1)), f = px(b.frame, W, H);
    if (f.y < P.y + P.h) { ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.roundRect(f.x, f.y, f.w, f.h, (T.r || 0) * u); ctx.clip('evenodd'); } // the speaker stays in front while shrinking
    ctx.globalAlpha *= clamp(lt / 0.18, 0, 1); ctx.translate(W / 2, P.y + P.h / 2); ctx.scale(0.94 + 0.06 * q, 0.94 + 0.06 * q); ctx.translate(-W / 2, -P.y - P.h / 2);
    const media = o.media, card = hexOf(T.card) || '#FFFFFF';
    if (media) { ctx.save(); rr(ctx, P.x, P.y, P.w, P.h, (T.r || 0) * u); ctx.clip(); ctx.fillStyle = card; ctx.fillRect(P.x, P.y, P.w, P.h); const z = 1 + 0.07 * clamp(lt / d, 0, 1); ctx.translate(W / 2, P.y + P.h / 2); ctx.scale(z, z); ctx.translate(-W / 2, -P.y - P.h / 2); cover(ctx, media, P.x, P.y, P.w, P.h, 0.45); ctx.restore(); ctx.strokeStyle = T.accent; ctx.lineWidth = 5 * u; rr(ctx, P.x, P.y, P.w, P.h, (T.r || 0) * u); ctx.stroke(); if (g.kicker) tag(ctx, P.x + P.w * 0.5, P.y + P.h - 60 * u, g.kicker, T, u, lt - 0.5); }
    else {
      if (T.print) { sheet(ctx, P, T, u); tapes(ctx, P, T, u); } else framedCard(ctx, P.x, P.y, P.w, P.h, T, u); const ink = contrast(hexOf(T.ink) || '#111111', card) >= 4.5 ? T.ink : contrast('#111111', card) > 4.5 ? '#111111' : '#FFFFFF', p = 50 * u, TT = { ...T, ink, paper: card, accent: readable(hexOf(T.accent) || ink, card, 3), muted: mix(ink, card, 0.35) }, B = R(P.x + p, P.y + p, P.w - 2 * p, P.h - 2 * p);
      const used = kicker(ctx, B, TT, u, g.kicker, lt - 0.25); drawPicture(ctx, { x: B.x, y: B.y + used, w: B.w, h: B.h - used }, g.draw, TT, u, Math.max(0, lt - 0.25), d - 0.4, g.reveal?.map(x => (x == null ? null : Math.max(0.2, x - 0.25))));
    }
    o.hit?.(P.x, P.y, P.w, P.h);
  } else {
    const B = px(T.print ? P_PANEL : PANEL, W, H), t0 = lt - 0.15, t = t0 - 0.22; // the caption line has to be past the panel before anything is written there
    o.hit?.(B.x, B.y, B.w, B.h); const list = ['points', 'cards'].includes(g.kind) && g.points?.length, used = list || g.kind === 'stat' || g.kind === 'chart' ? kicker(ctx, B, T, u, g.kicker || (list ? String(g.headline || '').replace(/\*/g, '') : ''), t) : 0, C = R(B.x, B.y + used, B.w, B.h - used);
    if (list) checks(ctx, C, g, T, u, t0); else if (g.kind === 'stat' && g.stat) counter(ctx, C, g, T, u, t); else if (g.kind === 'chart' && g.data?.length) bars(ctx, C, g, T, u, t);
    else { const main = g.headline || g.label || '', m = [g.meta, g.dek, g.kind === 'quote' ? g.name : ''].map(x => String(x || '')).find(x => x && (g.quote || !echoes(x, main))) || '', foot = m ? 84 * u : 0; stacked(ctx, R(C.x, C.y, C.w, C.h - foot), g.quote ? `“${g.quote}”` : g.headline || g.dek || g.label || '', T, u, t); if (foot && m.length <= 34) tag(ctx, W / 2, B.y + B.h - 38 * u, m, T, u, t - 0.7); else if (foot) { ctx.font = `600 ${34 * u}px ${T.sans}`; ctx.fillStyle = T.ink; ctx.textAlign = 'center'; ctx.globalAlpha *= clamp((t - 0.6) / 0.3, 0, 1); ctx.fillText(m, W / 2, B.y + B.h - 26 * u, B.w); } }
  }
  ctx.restore();
}
