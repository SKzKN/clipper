// A drawn scene: things (js/props.js) that stand somewhere, move and do something exactly when it is said.
// It is stored on a graphic as draw = { type: 'scene', place, hand, words, wordsAt, back, floor, low, face, actors: [...] }.
//   place: 'full'   the whole frame, while the voice carries on
//          'beside' the lower (or, with `low`, the upper) half; the speaker keeps the other half, edge to edge
//          'over'   straight on the footage, in the room beside the face, with nothing behind it
//          'low'    on a table along the bottom of the frame, in front of the speaker
//   hand:  'flat' solid shapes · 'line' a marker line that draws itself · 'paper' cut-outs moved by hand, frame by frame
// An actor: { is, x, y, size, at, enter, say, color, does: [{ at, do, … }], … }. x, y: the middle of its underside, in a canvas
// 100 wide (CANVAS); size: its longest side; for text the height of the letters. at: seconds into the scene.
import { clamp, lerp, easeOut, easeInOut } from './util.js';
import { contrast, mix, hexOf, readable, paper, accentSpans, wrapWords, fitWord, drawWords } from './graphics.js';
import { PROPS, propName } from './props.js';

export const CANVAS = { full: [100, 100], beside: [100, 70], over: [100, 42], low: [100, 26] };
export const MARKS = ['loop', 'stroke', 'tick', 'cross', 'arrow']; // drawn on or beside a thing, never alone
const MOVES = ['move', 'turn', 'size', 'shake', 'beat', 'leave'];
const ENTER = ['pop', 'drop', 'rise', 'left', 'right', 'grow', 'fade', 'type', 'none'];
const ROLE = ['bg', 'ink', 'accent', 'accent2', 'paper', 'card', 'muted', 'red', 'green', 'yellow', 'blue', 'white', 'black'];

// ---------------------------------------------------------------- checking what the AI sent
const n = (v, d, a, b) => { const x = typeof v === 'string' ? parseFloat(v) : v; return clamp(typeof x === 'number' && isFinite(x) ? x : d, a, b); };
const str = (v, m) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, m);
const colourOf = v => (ROLE.includes(v) ? v : hexOf(v) || undefined);
const pathOf = d => (typeof d === 'string' && d.length <= 900 && /^\s*[Mm][MmLlHhVvCcSsQqTtAaZz0-9\s,.\-+e]+$/.test(d) ? d.trim() : null);
const isScene = d => d?.type === 'scene' && Array.isArray(d.actors);
function actorOf(q, view) {
  if (!q || typeof q !== 'object') return null;
  const is = propName(q.is ?? q.type ?? q.name); if (!is) return null;
  const a = { is, x: n(q.x, 50, -30, 130), y: n(q.y, view[1] * (is === 'text' ? 0.5 : 0.92), -30, view[1] + 30), size: n(q.size, is === 'text' ? 12 : 40, 3, is === 'text' ? 60 : 130), at: n(q.at, 0, 0, 600) };
  if (is === 'text') { a.say = str(q.say ?? q.text, 60); if (!a.say) return null; if (q.w != null) a.w = n(q.w, 92, 12, 100); if (['left', 'right'].includes(q.align)) a.align = q.align; } else if (q.say != null && str(q.say, 48)) a.say = str(q.say, 48);
  if (is === 'shape') { const parts = (Array.isArray(q.parts) ? q.parts : [q]).map(p => ({ d: pathOf(p?.d), color: colourOf(p?.color ?? p?.fill) || 'accent', ...(p?.line ? { line: n(p.line === true ? 5 : p.line, 5, 1, 24) } : {}) })).filter(p => p.d).slice(0, 14); if (!parts.length) return null; a.parts = parts; }
  if (ENTER.includes(q.enter)) a.enter = q.enter;
  if (colourOf(q.color) && is !== 'shape') a.color = colourOf(q.color);
  if (n(q.turn, 0, -180, 180)) a.turn = n(q.turn, 0, -180, 180); if (q.flip === true) a.flip = true;
  const inside = q.inside && propName(typeof q.inside === 'object' ? q.inside.is : q.inside); if (inside && inside !== 'text' && inside !== 'shape' && inside !== is) a.inside = inside;
  for (const k of ['from', 'to', 'level', 'value', 'left', 'right', 'top']) if (q[k] != null && typeof q[k] !== 'object') a[k] = str(q[k], 18);
  for (const [k, list] of [['shape', ['up', 'down', 'flat', 'waver', 'waverup', 'dip', 'climb']], ['mood', ['sad', 'glad']], ['heavy', ['left', 'right']]]) if (is !== 'shape' && list.includes(q[k])) a[k] = q[k];
  if (n(q.of, 0, 0, 9) > 1) a.of = n(q.of, 1, 1, 9); if (n(q.done, 0, 0, 6)) a.done = n(q.done, 0, 0, 6); if (q.mine === true) a.mine = true; if (q.empty === true) a.empty = true; if (colourOf(q.fillColor)) a.fillColor = colourOf(q.fillColor);
  if (Array.isArray(q.lines)) a.lines = q.lines.map(v => str(typeof v === 'object' ? v?.say ?? v?.text : v, 26)).filter(Boolean).slice(0, 5);
  if (Array.isArray(q.values)) a.values = q.values.map(Number).filter(isFinite).slice(0, 5);
  a.does = (Array.isArray(q.does) ? q.does : q.does && typeof q.does === 'object' ? [q.does] : []).filter(e => e && typeof e === 'object').map(e => {
    const what = str(e.do ?? e.act, 24).toLowerCase(), move = MOVES.includes(what) ? what : e.x != null || e.y != null ? 'move' : null, r = { at: n(e.at, a.at + 0.8, 0, 600), do: move || (/^(close|shut|go out|put out|undo|back|empty again)/.test(what) ? 'undo' : 'act') };
    if (e.for != null) r.for = n(e.for, 0.6, 0.1, 6);
    if (move === 'move') { if (e.x != null) r.x = n(e.x, a.x, -60, 160); if (e.y != null) r.y = n(e.y, a.y, -60, view[1] + 60); }
    if (move === 'turn') r.deg = n(e.deg ?? e.by, 20, -720, 720); if (move === 'size') r.size = n(e.size ?? e.to, a.size * 1.4, 2, 180);
    if (move === 'leave') r.to = ['left', 'right', 'up', 'down'].includes(e.to) ? e.to : 'pop';
    return r;
  }).sort((x, y) => x.at - y.at).slice(0, 8);
  return a;
}
export function normalizeScene(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.actors)) return null;
  const place = CANVAS[d.place] ? d.place : 'full', view = CANVAS[place], actors = d.actors.map(a => actorOf(a, view)).filter(Boolean).slice(0, 14), words = str(d.words, 80);
  if (!actors.length) return null;
  const f = Array.isArray(d.face) && d.face.length === 4 && d.face.every(v => isFinite(+v)) ? [n(d.face[0], 25, 0, 95), n(d.face[1], 18, 0, 95), n(d.face[2], 50, 5, 100), n(d.face[3], 38, 5, 100)] : null;
  return { type: 'scene', place, hand: ['line', 'paper'].includes(d.hand) ? d.hand : 'flat', actors, ...(words && ['full', 'beside'].includes(place) ? { words, wordsAt: ['bottom', 'top'].includes(d.wordsAt) ? d.wordsAt : 'top', ...(d.align === 'center' ? { align: 'center' } : {}) } : {}),
    ...(['accent', 'accent2', 'card', 'ink'].includes(d.back) ? { back: d.back } : {}), ...(d.floor != null && isFinite(+d.floor) ? { floor: n(d.floor, 90, 20, view[1]) } : {}), ...(d.low === true ? { low: true } : {}), ...(d.come ? { come: ['left', 'right', 'up', 'down', 'fade', 'wipe', 'cut'].includes(d.come) ? d.come : 'up' } : {}), ...(f ? { face: f } : {}) };
}
export const sceneWords = d => (isScene(d) ? [d.words, ...d.actors.flatMap(a => [a.say, a.left, a.right, ...(a.lines || [])])].filter(Boolean).join(' ').replace(/\*/g, '') : '');

// ---------------------------------------------------------------- where things are
// The box of a thing, and of a whole scene once everything has arrived (what leaves again does not count unless all do).
// lines of a text as they will about break: [lines, letter height, width]
function setText(a) {
  const ws = String(a.say).replace(/\*/g, '').split(' '), W = a.w || 94, each = 0.54; let fs = a.size; fs = Math.min(fs, W / (Math.max(...ws.map(w => w.length)) * each)); let n = 1, cur = 0, wide = 0;
  for (const w of ws) { const add = w.length * each * fs, sp = cur ? 0.28 * fs : 0; if (cur && cur + sp + add > W) { n++; cur = add; } else cur += sp + add; wide = Math.max(wide, cur); }
  return [n, fs, wide];
}
export const boxOf = a => { if (a.is === 'text') { const [n, fs, w] = setText(a), h = n * fs * 1.02; return { x: a.x - (a.align === 'left' ? 0 : a.align === 'right' ? w : w / 2), y: a.y - h, w, h }; } const [w, h] = PROPS[a.is] || [100, 100], z = a.size / Math.max(w, h); return { x: a.x - w * z / 2, y: a.y - h * z, w: w * z, h: h * z }; };
export function restOf(a) { const r = { ...a }; for (const e of a.does) { if (e.do === 'move') { r.x = e.x ?? r.x; r.y = e.y ?? r.y; } else if (e.do === 'size') r.size = e.size; } return r; }
export function groupOf(actors) {
  const stay = actors.filter(a => !a.does.some(e => e.do === 'leave')), bs = (stay.length ? stay : actors).map(a => boxOf(restOf(a))), x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y));
  return { x, y, w: Math.max(...bs.map(b => b.x + b.w)) - x, h: Math.max(...bs.map(b => b.y + b.h)) - y };
}

// ---------------------------------------------------------------- colours
const lumOf = h => contrast(h, '#000000') * 0.05 - 0.05;
const pick = (list, ...tests) => list.find(c => c && tests.every(t => t(c)));
function colours(T, ground, hand) {
  const g = hexOf(ground) || '#1B1B1B', dark = lumOf(g) < 0.3, [ink, acc, acc2, card] = [T.ink, T.accent, T.accent2 || T.accent, T.card].map((c, i) => hexOf(c) || ['#FFFFFF', '#F5C26B', '#F5C26B', '#FFFFFF'][i]);
  const b = (dark ? pick([ink, card, '#FFF4E4'], c => contrast(c, g) >= 4) : pick([acc, acc2, ink], c => contrast(c, g) >= 2.4)) || (dark ? '#FFF4E4' : '#2A2A2E');
  const d = pick([acc, acc2, card, ink, '#FFFFFF', '#2A2A2E'], c => contrast(c, b) >= 1.4, c => contrast(c, g) >= 1.35) || readable(acc, b, 1.8);
  const k = pick([hexOf(T.paper), ink, '#26262B'], c => c && lumOf(c) < 0.09, c => dark ? contrast(c, b) >= 4 : true) || '#26262B', kk = dark && contrast(k, g) < 1.5 ? mix(k, '#FFFFFF', 0.16) : k;
  const w = '#FFFFFF', yel = '#FFD166', C = { b, b2: mix(b, k, 0.14), d, k: kk, kw: readable(k, w, 7), w: dark ? mix(w, b, 0.35) : w, w2: mix(w, k, 0.1), onD: contrast(k, d) >= 4 ? k : contrast(w, d) >= 3 ? w : readable(k, d, 4), r: dark ? '#FF6B7D' : '#E2395A', g: dark ? '#62BE8B' : '#2F8F63', y: yel, y2: mix(yel, k, 0.22), n: dark ? '#C48A5C' : '#A46A40', n2: dark ? '#A06C44' : '#82502C', u: '#6FB7EE', u2: '#22375C', skin: '#E9B896', glass: mix(g, dark ? '#FFFFFF' : '#7FA6C4', dark ? 0.14 : 0.22), ground: g };
  const named = { ink: readable(ink, g, 4.5), accent: acc, accent2: acc2, paper: hexOf(T.paper) || g, bg: hexOf(T.page) || hexOf(T.paper) || g, card, muted: hexOf(T.muted) || ink, red: C.r, green: C.g, yellow: yel, blue: C.u, white: '#FFFFFF', black: '#1B1B1F' };
  return { C, hand, g, dark, of: v => named[v] || hexOf(v) || null };
}

// ---------------------------------------------------------------- drawing
const P2 = new Map(), LEN = new Map(); let SVG;
const keep = (map, k, make) => { if (!map.has(k)) { if (map.size > 900) map.clear(); map.set(k, make()); } return map.get(k); };
const pathLen = d => keep(LEN, d, () => { SVG ||= document.createElementNS('http://www.w3.org/2000/svg', 'path'); SVG.setAttribute('d', d); try { return SVG.getTotalLength() || 1; } catch { return 1; } });
const back = v => { const c = 1.7, x = v - 1; return 1 + (c + 1) * x * x * x + c * x * x; };
const move = (ctx, m) => { if (!m) return; const px = m.px || 0, py = m.py || 0; ctx.translate(px + (m.x || 0), py + (m.y || 0)); if (m.r) ctx.rotate(m.r * Math.PI / 180); if (m.sx != null || m.sy != null) ctx.scale(m.sx ?? 1, m.sy ?? 1); ctx.translate(-px, -py); };

// One thing, standing on 0,0 in its own units. e: how far it has drawn itself (line), scale: pixels per unit.
function drawParts(ctx, parts, E, e, scale, T, pass) {
  const { C, hand } = E, line = hand === 'line', lw = 7.5 * E.u / scale;
  for (const q of parts) {
    const al = (q.alpha ?? 1) * (line && e < 1 && (q.say != null || q.solid) ? clamp(e * 3 - 2, 0, 1) : 1); if (al <= 0.01) continue;
    if (q.child !== undefined) { if (q.child && PROPS[q.child] && (q.k ?? 1) > 0.02 && !pass) { const [w, h, fn] = PROPS[q.child], z = q.z / Math.max(w, h); ctx.save(); ctx.translate(q.x || 0, q.y); ctx.scale(z, z); drawParts(ctx, fn({ k: 0, n: 0, t: E.t, a: {} }), E, e, scale * z, T); ctx.restore(); } continue; }
    if (pass && (q.say != null || q.soft || q.alpha < 0.5)) continue;
    ctx.save(); ctx.globalAlpha *= al;
    if (q.say != null) {
      const fc = `${T.hw} `, z = q.z * (/Caveat/.test(T.serif) ? 1.3 : 1), rows = q.rows || 1, shown = q.typed != null ? String(q.say).slice(0, Math.ceil(q.say.length * clamp(q.typed * 1.15, 0, 1))) : q.say;
      ctx.font = `${fc}${z}px ${T.serif}`; let ls = [String(q.say)], fs = z;
      if (q.w) { const wide = v => ctx.measureText(v).width; if (rows > 1 && wide(q.say) > q.w && /\s/.test(q.say)) { const ws = q.say.split(' '); let best = 1, bd = 1e9; for (let i = 1; i < ws.length; i++) { const dd = Math.abs(wide(ws.slice(0, i).join(' ')) - wide(ws.slice(i).join(' '))); if (dd < bd) { bd = dd; best = i; } } ls = [ws.slice(0, best).join(' '), ws.slice(best).join(' ')]; } const m = Math.max(...ls.map(wide)); if (m > q.w) fs = z * q.w / m; ctx.font = `${fc}${fs}px ${T.serif}`; }
      ctx.fillStyle = line ? C.line : C[q.c] || C.b; ctx.textAlign = q.align || 'center'; ctx.textBaseline = 'middle';
      let left = shown.length; ls.forEach((v, i) => { const s = v.slice(0, Math.max(0, left)); left -= v.length + 1; const x = q.typed != null && !q.align ? q.x - ctx.measureText(v).width / 2 : q.x; if (q.typed != null && !q.align) ctx.textAlign = 'left'; ctx.fillText(s, x, q.y + (i - (ls.length - 1) / 2) * fs * 1.12); });
      ctx.restore(); continue;
    }
    if (!q.d) { ctx.restore(); continue; }
    const path = q.dyn ? new Path2D(q.d) : keep(P2, q.d, () => new Path2D(q.d)); move(ctx, q.m); ctx.lineCap = q.butt ? 'butt' : 'round'; ctx.lineJoin = 'round';
    if (pass) { ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = (q.l ? q.w : 0) + 13 * E.u / scale; ctx.stroke(path); ctx.restore(); continue; }
    if (q.soft) { ctx.fillStyle = C[q.f]; ctx.fill(path); ctx.restore(); continue; }
    if (line) { // everything becomes one marker line; only small solid details are filled
      if (['ground', 'glass'].includes(q.f) || (q.alpha != null && q.alpha < 0.3 && !q.dyn)) { ctx.restore(); continue; }
      ctx.strokeStyle = { r: C.r, g: C.g, y: C.y, d: C.mark, u: C.u, n: C.mark }[q.f || q.l] || C.line;
      if (q.solid) { ctx.fillStyle = C.line; ctx.fill(path); ctx.restore(); continue; }
      const cut = Math.min(e, q.cut ?? 1); if (cut <= 0) { ctx.restore(); continue; }
      if (E.glass && q.f && /Z/i.test(q.d)) { ctx.save(); ctx.globalAlpha *= 0.46 * clamp(cut * 2 - 1, 0, 1); ctx.fillStyle = '#101014'; ctx.fill(path); ctx.restore(); } // a dark body, so the line is seen on any picture
      ctx.lineWidth = q.l ? Math.max(lw * 0.7, Math.min(q.w, lw * 1.5)) : lw; if (cut < 1 && !q.dyn) { const N = pathLen(q.d); ctx.setLineDash([N, N]); ctx.lineDashOffset = N * (1 - cut); } else if (q.dash) ctx.setLineDash(q.dash);
      ctx.stroke(path); ctx.restore(); continue;
    }
    if (q.f) { ctx.fillStyle = C[q.f] || q.f; ctx.fill(path); }
    else if ((q.cut ?? 1) > 0) { ctx.strokeStyle = C[q.l] || q.l; ctx.lineWidth = q.w; if ((q.cut ?? 1) < 1) { const N = pathLen(q.d); ctx.setLineDash([N, N]); ctx.lineDashOffset = N * (1 - q.cut); } else if (q.dash) ctx.setLineDash(q.dash); ctx.stroke(path); }
    ctx.restore();
  }
}
// Where an actor is and what it is doing at time t.
function stateOf(a, t, hand) {
  const lt = t - a.at; if (lt < 0) return null;
  const s = { x: a.x, y: a.y, z: a.size, r: a.turn || 0, alpha: 1, zx: 1, zy: 1, n: a.done || 0, t: lt, e: 1, c: 0 }, spec = PROPS[a.is]?.[3] || {}, acts = a.does.filter(e => e.do === 'act' || e.do === 'undo');
  for (const e of a.does) {
    const len = e.for || (e.do === 'act' || e.do === 'undo' ? spec.auto || 0.7 : e.do === 'shake' ? 0.6 : e.do === 'beat' ? 0.5 : e.do === 'leave' ? 0.4 : 0.7), q = clamp((t - e.at) / len, 0, 1); if (q <= 0) continue; const k = easeInOut(q);
    if (e.do === 'act') s.n += q; else if (e.do === 'undo') s.n = Math.max(0, s.n - q);
    else if (e.do === 'move') { s.x = lerp(s.x, e.x ?? s.x, k); s.y = lerp(s.y, e.y ?? s.y, k); } else if (e.do === 'turn') s[Math.abs(e.deg) > 60 && a.is !== 'text' ? 'c' : 'r'] += e.deg * k; // a lean goes from the foot, a spin round the middle
    else if (e.do === 'size') s.z = lerp(s.z, e.size, k);
    else if (e.do === 'shake') { if (q < 1) { s.x += Math.sin(t * 55) * 1.3 * (1 - q); s.r += Math.sin(t * 47) * 3 * (1 - q); } } else if (e.do === 'beat') { const b = 1 + 0.16 * Math.sin(q * Math.PI * 2) * (1 - q * 0.4); s.zx *= b; s.zy *= b; }
    else if (e.do === 'leave') { if (e.to === 'pop') { s.zx *= 1 - k; s.zy *= 1 - k; } else { const f = q * q * 150; s.x += e.to === 'left' ? -f : e.to === 'right' ? f : 0; s.y += e.to === 'up' ? -f : e.to === 'down' ? f : 0; } if (q >= 1) return null; }
  }
  if (!acts.length && spec.auto && !a.done) s.n = clamp((lt - 0.3) / spec.auto, 0, 1);
  s.k = clamp(s.n / (a.of || 1), 0, 1);
  const how = a.enter || (hand === 'line' ? 'draw' : hand === 'paper' ? 'drop' : a.is === 'text' ? 'rise' : 'pop'), len = hand === 'line' ? 0.75 : 0.42, v = clamp(lt / len, 0, 1);
  if (v < 1 && how !== 'none') {
    const o = easeOut(v), fast = clamp(v * 2.4, 0, 1);
    if (hand === 'line' && !['type', 'fade'].includes(how)) s.e = easeInOut(v);
    else if (how === 'pop') { s.zx *= Math.max(0.01, back(v)); s.zy *= Math.max(0.01, back(v)); s.alpha *= fast; } else if (how === 'drop') { s.y -= 46 * (1 - o); s.r += -9 * (1 - o); s.alpha *= fast; if (v > 0.6) s.zy *= 1 - 0.05 * Math.sin((v - 0.6) / 0.4 * Math.PI); }
    else if (how === 'rise') { s.y += 9 * (1 - o); s.alpha *= o; } else if (how === 'left' || how === 'right') s.x += (how === 'left' ? -120 : 120) * (1 - o); else if (how === 'grow') { s.zy *= Math.max(0.01, back(v)); s.zx *= 0.7 + 0.3 * o; } else if (how === 'fade') s.alpha *= v; else if (how === 'type') s.typed = v;
  }
  if (how === 'type') s.typed = clamp(lt / Math.max(0.4, (a.say || '').length * 0.045), 0, 1);
  return s;
}
function drawActor(ctx, a, E, T, t, i) {
  let tt = t, jr = 0, jx = 0; if (E.hand === 'paper') { const f = Math.floor(t * 9); tt = f / 9; const rnd = q => { const v = Math.sin(f * 12.9 + i * 78.2 + q * 37.7) * 43758.5; return v - Math.floor(v) - 0.5; }; jr = rnd(1) * 1.8; jx = rnd(2) * 0.4; }
  const s = stateOf(a, tt + (E.hand === 'paper' ? 1e-6 : 0), E.hand); if (!s) return;
  const own = E.of(a.color), C = own && MARKS.includes(a.is) ? { ...E.C, b: own, d: own, k: own, r: own, g: own, mark: own } : own ? { ...E.C, b: own, b2: mix(own, E.C.k, 0.16), ...(contrast(own, E.C.d) < 1.35 || contrast(E.g, E.C.d) < 1.3 ? { d: pick([E.of('accent'), E.C.b, E.of('accent2'), '#FFFFFF', '#26262B'], c => contrast(c, own) >= 1.6, c => contrast(c, E.g) >= 1.4) || E.C.d } : {}) } : E.C, U = E.scale;
  ctx.save(); ctx.translate((s.x + jx) * U, s.y * U); ctx.globalAlpha *= s.alpha;
  if (a.is === 'text') {
    const w = (a.w || 94) * U, face = z => `${T.hw} ${z}px ${T.serif}`, say = T.upper ? a.say.toUpperCase() : a.say, words = accentSpans(say, false); let fs = fitWord(ctx, words, w, s.z * U * 1.2, face), ls = wrapWords(ctx, words, w);
    const col = (own && readable(own, E.g, 2.6)) || (E.hand === 'line' ? E.C.line : E.of('ink')), hot = E.hand === 'line' ? E.C.mark : readable(E.of('accent'), E.g, 3), lh = fs * 1.02;
    ctx.translate(0, -lh * ls.length / 2); ctx.rotate((s.r + jr) * Math.PI / 180); ctx.scale(s.zx, s.zy); ctx.textBaseline = 'middle'; if (s.e < 1) ctx.globalAlpha *= clamp(s.e * 2, 0, 1);
    let left = s.typed != null ? Math.ceil(say.replace(/\*/g, '').length * s.typed) : 1e9;
    ls.forEach((l, j) => { const y = (j - (ls.length - 1) / 2) * lh, tw = l.reduce((m, q) => m + ctx.measureText(q.t).width, 0) + ctx.measureText(' ').width * (l.length - 1); const part = left >= 1e8 ? l : l.map(q => { const v = q.t.slice(0, Math.max(0, left)); left -= q.t.length + 1; return { ...q, t: v }; }); ctx.textAlign = 'left'; drawWords(ctx, part, a.align === 'left' ? 0 : a.align === 'right' ? -tw : -tw / 2, y, col, own ? col : hot); });
    ctx.restore(); return;
  }
  ctx.rotate((s.r + jr) * Math.PI / 180);
  if (a.is === 'shape') {
    const z = s.z / 100 * U; ctx.scale(z * s.zx * (a.flip ? -1 : 1), z * s.zy); ctx.translate(-50, -100);
    const parts = a.parts.map(p => (p.line ? { d: p.d, l: E.of(p.color) || E.C.d, w: p.line, cut: s.e } : { d: p.d, f: E.of(p.color) || E.C.d }));
    if (E.hand === 'paper') { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 16 * E.u; ctx.shadowOffsetY = 7 * E.u; drawParts(ctx, parts, E, 1, z, T, true); ctx.restore(); }
    drawParts(ctx, parts, E, s.e, z, T); ctx.restore(); return;
  }
  const [w, h, fn, spec = {}] = PROPS[a.is], z = s.z / Math.max(w, h) * U, live = E.hand === 'flat' && !spec.alive ? Math.sin(t * 1.5 + i * 2) * 0.5 : 0;
  if (live) ctx.rotate(live * Math.PI / 180);
  if (s.c) { ctx.translate(0, -h * z / 2); ctx.rotate(s.c * Math.PI / 180); ctx.translate(0, h * z / 2); }
  ctx.scale(z * s.zx * (a.flip ? -1 : 1), z * s.zy); const parts = fn({ k: s.k, n: s.n, t: s.t, a }), F = { ...E, C, t: s.t };
  if (E.hand === 'paper') { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 16 * E.u; ctx.shadowOffsetY = 7 * E.u; drawParts(ctx, parts, F, 1, z, T, true); ctx.restore(); }
  drawParts(ctx, parts, F, s.e, z, T); ctx.restore();
}
// The scene into a box: its canvas is fitted in and stands in the middle.
export function drawActors(ctx, b, q, T, u, t, ground, view = null) {
  const [vw, vh] = view ? [view.w, view.h] : CANVAS[q.place] || CANVAS.full, U = Math.min(b.w / vw, b.h / vh), E = { ...colours(T, ground, q.hand), u, scale: U, t };
  if (q.hand === 'line') { const onPicture = q.place === 'over' || q.place === 'low'; E.glass = onPicture; E.C = { ...E.C, line: onPicture ? '#FFFFFF' : readable(E.of('ink'), E.g, 4.5), mark: onPicture ? pick([E.of('accent'), E.of('accent2'), '#FFD166'], c => lumOf(c) > 0.28) || '#FFD166' : readable(E.of('accent'), E.g, 2.6) }; }
  const put = c => { c.save(); c.translate(b.x + (b.w - vw * U) / 2, b.y + (b.h - vh * U) * (q.place === 'low' ? 1 : 0.5)); if (view) c.translate(-view.x * U, -view.y * U); q.actors.forEach((a, i) => { c.save(); drawActor(c, a, E, T, t, i); c.restore(); }); c.restore(); };
  if (q.place !== 'over' || q.hand === 'paper') return put(ctx);
  // on the footage: one soft shadow round the whole drawing, so it stands off whatever is behind it
  const W = ctx.canvas.width, H = ctx.canvas.height; LAYER ||= document.createElement('canvas'); if (LAYER.width !== W || LAYER.height !== H) { LAYER.width = W; LAYER.height = H; }
  const lc = LAYER.getContext('2d'), m = ctx.getTransform(); lc.setTransform(1, 0, 0, 1, 0, 0); lc.clearRect(0, 0, W, H); lc.setTransform(m); put(lc);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.shadowColor = q.hand === 'line' ? 'rgba(0,0,0,.75)' : 'rgba(0,0,0,.5)'; ctx.shadowBlur = (q.hand === 'line' ? 12 : 26) * u * m.a; ctx.shadowOffsetY = (q.hand === 'line' ? 2 : 8) * u * m.a; ctx.drawImage(LAYER, 0, 0); ctx.restore();
}
let LAYER;

// ---------------------------------------------------------------- on the video
const inOut = (lt, d, o, a, b) => (o.static ? 1 : (o.after ? 1 : easeInOut(clamp(lt / a, 0, 1))) * (o.before ? 1 : 1 - easeInOut(clamp((lt - d + b) / b, 0, 1))));
const HOLD = [22, 18, 56, 36]; // where a face is when nobody said: the middle of the upper half
// The free parts of the footage round a face, in percent of the frame. cap: where the spoken words go meanwhile.
function roomsOver(face, tall) {
  const [fx, fy, fw, fh] = face || HOLD, hair = fw * 0.12, out = [], add = r => { if (r.w > 14 && r.h > 9) out.push(r); };
  add({ at: 'left', x: 5, y: tall ? 9 : 10, w: fx + hair - 6, h: tall ? 60 : 62 }); add({ at: 'right', x: fx + fw - hair + 1, y: tall ? 9 : 10, w: 94 - fx - fw + hair, h: tall ? 60 : 62 });
  if (tall) { add({ at: 'above', x: 6, y: 7, w: 88, h: fy - 8 }); const y = Math.max(fy + fh + 1.5, 44); add({ at: 'below', x: 6, y, w: 88, h: 79.5 - y, cap: 0.848 }); }
  // a face that fills the picture: rather over the forehead than over the mouth
  return out.length ? out : fy + fh > 66 ? [{ at: 'above', x: 6, y: 6, w: 88, h: Math.max(13, fy + fh * 0.24 - 6) }] : [{ at: 'below', x: 6, y: 63, w: 88, h: 16.5, cap: 0.848 }];
}
// The part where a scene can be shown largest, and how large: nothing wider than half the frame unless it holds words.
function bestRoom(q, W, H, tall) {
  const a = roomFor(q, W, H, tall), st = ['left', 'right'].includes(a.r.at) && stacked(q), b = st && roomFor(st, W, H, tall); return b && b.U > a.U * 1.15 ? b : a;
}
// things side by side, put one above the other for a narrow room; a mark goes along with the thing it is nearest to
function stacked(q) {
  const main = q.actors.filter(a => !MARKS.includes(a.is)), g = groupOf(q.actors); if (main.length < 2 || main.length > 3 || g.w < g.h * 1.1 || q.actors.some(a => a.does.some(e => e.do === 'move'))) return null;
  const list = [...main].sort((a, b) => a.at - b.at || a.x - b.x), by = new Map(); let y = 0; for (const a of list) { const b = boxOf(restOf(a)); by.set(a, [50 - (b.x + b.w / 2), y + b.h - a.y]); y += b.h + 4; }
  return { ...q, actors: q.actors.map(a => { const near = by.has(a) ? a : main.reduce((m, x) => (Math.hypot(x.x - a.x, x.y - a.y) < Math.hypot(m.x - a.x, m.y - a.y) ? x : m)), [dx, dy] = by.get(near); return { ...a, x: a.x + dx, y: a.y + dy }; }) };
}
function roomFor(q, W, H, tall) {
  const g = groupOf(q.actors), pad = 2, view = { x: g.x - pad, y: g.y - pad, w: g.w + 2 * pad, h: g.h + 2 * pad }, worded = q.actors.some(a => a.is === 'text' || (a.say && ['bubble', 'note', 'phone'].includes(a.is))), most = W * (tall ? (worded ? 0.84 : 0.56) : 0.42) / view.w; let best = null;
  for (const r of roomsOver(q.face, tall)) { const U = Math.min(r.w / 100 * W / view.w, r.h / 100 * H / view.h, most), v = U * (r.at === 'below' ? 1 : r.at === 'above' ? 0.95 : 0.9); if (!best || v > best.v) best = { v, r, U }; }
  const { r, U } = best, w = view.w * U, h = view.h * U, x = r.at === 'left' ? r.x / 100 * W + Math.max(0, (r.w / 100 * W - w) * 0.4) : r.at === 'right' ? (r.x + r.w) / 100 * W - w - Math.max(0, (r.w / 100 * W - w) * 0.4) : clamp((g.x + g.w / 2) / 100 * W - w / 2, r.x / 100 * W, (r.x + r.w) / 100 * W - w);
  return { r, U, q, view, b: { x, y: r.y / 100 * H + (r.h / 100 * H - h) * (r.at === 'left' || r.at === 'right' ? 0.42 : 0.5), w, h } };
}
function wordsIn(ctx, q, T, R, u, t, ink, hot, most) { // the line of words of a page → its height
  const words = accentSpans(T.upper ? q.words.toUpperCase() : q.words, false), face = z => `${T.hw} ${z}px ${T.serif}`; let fs = fitWord(ctx, words, R.w, most, face), ls = wrapWords(ctx, words, R.w);
  for (let i = 0; i < 10 && ls.length > 2; i++) { fs *= 0.92; ctx.font = face(fs); ls = wrapWords(ctx, words, R.w); }
  const lh = fs * 1.05, H = ls.length * lh; if (t == null) return H;
  const v = clamp(t / 0.35, 0, 1); ctx.save(); ctx.globalAlpha *= v; ctx.translate(0, (1 - easeOut(v)) * 22 * u); ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  ls.forEach((l, i) => { const w = l.reduce((m, x) => m + ctx.measureText(x.t).width, 0) + ctx.measureText(' ').width * (l.length - 1); drawWords(ctx, l, R.x + (q.align === 'center' ? (R.w - w) / 2 : 0), R.y + i * lh, ink, hot); }); ctx.restore(); return H;
}
// words and drawing share a region: the words along its top or its bottom, the drawing in what is left
function compose(ctx, q, T, R, u, t, ground, most) {
  let b = { ...R };
  if (q.words) { const h = wordsIn(ctx, q, T, R, u, null, 0, 0, most), gap = 30 * u, ink = readable(hexOf(T.ink) || '#FFFFFF', ground, 4.5), hot = readable(hexOf(T.accent) || ink, ground, 3); b = q.wordsAt === 'bottom' ? { ...R, h: R.h - h - gap } : { ...R, y: R.y + h + gap, h: R.h - h - gap }; wordsIn(ctx, q, T, q.wordsAt === 'bottom' ? { ...R, y: R.y + R.h - h } : R, u, t, ink, hot, most); }
  return b;
}
export function drawSceneGraphic(ctx, W, H, g, lt, d, T, o = {}) {
  const q = g.draw, tall = H > W * 1.1, u = Math.min(W, H) / 1080, place = o.under ? q.place : ['over', 'low'].includes(q.place) ? 'full' : q.place, face = q.face || HOLD, t = Math.max(0, lt - (o.after || o.static ? 0 : 0.12));
  if (place === 'over') {
    const { r, view, b, q: Q } = bestRoom(q, W, H, tall), v = o.static ? 1 : Math.min(clamp(lt / 0.2, 0, 1), o.before ? 1 : clamp((d - lt) / 0.22, 0, 1)), down = r.at === 'below', side = r.at === 'left' || r.at === 'right';
    ctx.save(); ctx.globalAlpha = v; // the footage steps back a little behind the drawing
    const g = side ? ctx.createLinearGradient(r.at === 'left' ? 0 : W, 0, r.at === 'left' ? Math.min(W * 0.7, b.x + b.w * 1.25) : Math.max(W * 0.3, b.x - b.w * 0.25), 0) : ctx.createLinearGradient(0, down ? H : 0, 0, down ? b.y - H * 0.06 : b.y + b.h + H * 0.06); g.addColorStop(0, `rgba(0,0,0,${q.hand === 'paper' ? 0.2 : 0.4})`); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    drawActors(ctx, b, Q, T, u, t, '#1D1D20', view); o.hit?.(b.x, b.y, b.w, b.h); ctx.restore();
    return r.cap != null && o.capsOn ? { capY: lerp(T.cap?.y ?? 0.78, r.cap, v) } : {};
  }
  if (place === 'low') {
    const k = inOut(lt, d, o, 0.45, 0.35), top = H * (tall ? 0.895 : 0.86), h = H * (tall ? 0.15 : 0.24), ground = hexOf(T.paper) || '#222222', lift = o.under ? H * clamp(Math.min(H - top, (face[1] - 4) / 100 * H) / H, 0, 0.12) : 0;
    if (lift > 0) ctx.drawImage(o.under, 0, -lift * k); ctx.save(); ctx.translate(0, (1 - k) * (H - top)); const s = ctx.createLinearGradient(0, top - h * 1.3, 0, top); s.addColorStop(0, 'rgba(0,0,0,0)'); s.addColorStop(1, 'rgba(0,0,0,.45)'); ctx.fillStyle = s; ctx.fillRect(0, top - h * 1.3, W, h * 1.3);
    ctx.fillStyle = mix(ground, '#FFFFFF', 0.1); ctx.fillRect(0, top, W, H - top); ctx.fillStyle = hexOf(T.accent) || '#FFFFFF'; ctx.fillRect(0, top, W, 7 * u);
    const w = Math.min(W * 0.92, h * CANVAS.low[0] / CANVAS.low[1]); drawActors(ctx, { x: (W - w) / 2, y: top - h, w, h }, q, T, u, t, '#1D1D20'); o.hit?.(0, top - h, W, H - top + h); ctx.restore();
    return o.capsOn ? { capY: lerp(T.cap?.y ?? 0.78, tall ? 0.715 : 0.935, k) } : {};
  }
  const role = q.back ? hexOf(T[q.back]) : null, ground = role || hexOf(T.paper) || '#FFFFFF', TT = role ? { ...T, page: T.paper, paper: role, paper2: role, texture: 'plain' } : T;
  if (place === 'beside') {
    const k = inOut(lt, d, o, 0.5, 0.42), v = o.static ? 1 : Math.min(clamp((lt - (o.after ? 0 : 0.2)) / 0.25, 0, 1), o.before ? 1 : clamp((d - 0.28 - lt) / 0.16, 0, 1)); ctx.save(); paper(ctx, 0, 0, W, H, TT, u);
    // the speaker keeps one half, edge to edge, their face in the middle of it
    const half = tall ? clamp(face[3] / 100 + 0.02, 0.46, 0.52) : 1, to = tall ? { x: 0, y: q.low ? H * (1 - half) : 0, w: W, h: H * half } : { x: q.low ? W * 0.56 : 0, y: 0, w: W * 0.44, h: H }, S = { x: lerp(0, to.x, k), y: lerp(0, to.y, k), w: lerp(W, to.w, k), h: lerp(H, to.h, k) };
    const fy = (face[1] + face[3] * 0.52) / 100 * H, fx = (face[0] + face[2] / 2) / 100 * W; ctx.beginPath(); ctx.rect(S.x, S.y, S.w, S.h); ctx.clip();
    ctx.drawImage(o.under, clamp(fx - S.w / 2, 0, W - S.w), clamp(fy - S.h * 0.5, 0, H - S.h), S.w, S.h, S.x, S.y, S.w, S.h); ctx.restore();
    const R = tall ? { x: W * 0.07, y: H * (q.low ? 0.07 : half + (o.capsOn ? 0.09 : 0.04)), w: W * 0.86, h: H * (o.capsOn ? 0.84 - half : q.low ? 0.9 - half : 0.89 - half) } : { x: q.low ? W * 0.05 : W * 0.49, y: H * 0.09, w: W * 0.46, h: H * 0.82 };
    ctx.save(); ctx.globalAlpha = v; if (v > 0) { const b = compose(ctx, q, TT, R, u, t, ground, 84 * u); floor(ctx, q, b, ground, tall ? { x: 0, y: q.low ? 0 : H * half, w: W, h: H * (1 - half) } : { x: q.low ? 0 : W * 0.44, y: 0, w: W * 0.56, h: H }); drawActors(ctx, b, q, TT, u, t, ground); } o.hit?.(R.x, R.y, R.w, R.h); ctx.restore();
    if (!o.capsOn) return {}; return tall ? /* on the drawing's side, never over the mouth */ { capY: lerp(T.cap?.y ?? 0.78, q.low ? 1 - half - 0.045 : half + 0.045, k) } : { capX: lerp(0.5, q.low ? 0.78 : 0.22, k), capW: lerp(0.86, 0.38, k) };
  }
  const come = o.under ? q.come || 'up' : 'cut', kin = o.static || o.after || come === 'cut' ? 1 : easeOut(clamp(lt / 0.36, 0, 1)), kout = o.static || o.before || come === 'cut' ? 0 : easeInOut(clamp((lt - d + 0.28) / 0.28, 0, 1)), a = 1 - kin, z = kout;
  ctx.save(); // comes in one way and carries on the same way out
  if (come === 'fade') ctx.globalAlpha = kin * (1 - kout); else if (come === 'wipe') { ctx.beginPath(); ctx.rect(z * W, 0, W * (kin - z), H); ctx.clip(); } else { const q2 = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] }[come] || [0, 0]; ctx.translate(q2[0] * (a - z) * W, q2[1] * (a - z) * H); }
  paper(ctx, 0, 0, W, H, TT, u); const R = tall ? { x: W * 0.07, y: H * 0.095, w: W * 0.86, h: H * (o.capsOn ? 0.625 : 0.8) } : { x: W * 0.08, y: H * 0.09, w: W * 0.84, h: H * (o.capsOn ? 0.68 : 0.82) }, b = compose(ctx, q, TT, R, u, t, ground, 124 * u);
  floor(ctx, q, b, ground, { x: 0, y: 0, w: W, h: H }); drawActors(ctx, b, q, TT, u, t, ground); o.hit?.(R.x, R.y, R.w, R.h); ctx.restore();
  return o.capsOn ? { capY: tall ? 0.785 : Math.max(0.87, T.cap?.y ?? 0) } : {};
}
// the ground things stand on, from its line down to the edge of the page
function floor(ctx, q, b, ground, F) {
  if (q.floor == null) return; const [vw, vh] = CANVAS[q.place], U = Math.min(b.w / vw, b.h / vh), y = b.y + (b.h - vh * U) / 2 + q.floor * U; if (y >= F.y + F.h) return;
  ctx.fillStyle = mix(ground, lumOf(ground) < 0.3 ? '#FFFFFF' : '#000000', lumOf(ground) < 0.3 ? 0.09 : 0.07); ctx.fillRect(F.x, y, F.w, F.y + F.h - y);
}
