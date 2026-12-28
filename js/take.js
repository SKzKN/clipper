// The clip on the public pages. Someone talks to the camera for eighteen seconds, and the same take runs through the whole site: raw,
// and after each request. The person and the week are drawn here (js/film.js puts a filmed one in the first video); the layout is the one Zhorts really
// uses: a two-line headline on top, the speaker in a frame, captions, and a drawing that takes the frame while the speaker moves to
// the corner. Its words are in English here and go through tr() when they are drawn.
import { drawBlockCaption, fontHere } from './graphics.js';
import { tr } from './i18n.js';
import { pageLetters } from './util.js';

export const calm = matchMedia('(prefers-reduced-motion: reduce)');
const HUE = { pink: '#FF4F8B', orange: '#FF8A3D', ink: '#0b0b0d', pale: '#EDEDF1' }; // the logo's colours, black and one grey
const BG = '"Bricolage Grotesque", sans-serif';

// ---------------------------------------------------------------- playing
// The site's own letters: a picture painted before they are here would keep stand-in letters, so wait (at most 3.5 s), and paint the stills again when they come later than that.
let lettersOnce = null;
export const letters = () => lettersOnce ||= (() => {
  const real = pageLetters.then(() => Promise.all([500, 750, 800].map(w => fontHere(`${w} 40px "Bricolage Grotesque"`, 'Aõž')))); let late = false;
  real.then(() => { if (late) for (const it of Live.items) if (it.drawn && !it.playing) it.redraw(); });
  return Promise.race([real, new Promise(r => setTimeout(() => { late = true; r(); }, 3500))]);
})();
// Every small video on a page: only what is on screen is painted, all of them in one loop. A page clears its own when it goes.
export const Live = (() => {
  const items = new Set(); let raf = 0;
  const seen = new IntersectionObserver(es => es.forEach(e => { const it = e.target._live; if (!it) return; it.seen = e.isIntersecting; it.eye?.(it.seen); if (it.seen) { if (!it.drawn && !(it.eye && it.playing)) it.still(); kick(); } }), { rootMargin: '120px' });
  const sized = new ResizeObserver(es => es.forEach(e => { const it = e.target._live; if (it?.fit()) it.redraw(); }));
  const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };
  function tick(now) {
    raf = 0; let any = false;
    for (const it of items) { if (!it.seen || !it.playing || !it.ready) continue; any = true; if (now - it.last < it.gap) continue; it.last = now; it.frame(now); }
    if (any) raf = requestAnimationFrame(tick);
  }
  // o: show() → the pieces in order [{ d: seconds, … }], draw(x, W, H, it, i, lt), still: [piece, seconds] for a picture that stands,
  // play: false for one that waits, fps, from: where a playing one starts, ratio: height by width ('box' = fills its box), on(it, i, t) after every frame,
  // film: a filmed speaker (js/film.js), whose own time the video follows while it plays
  function add(canvas, o) {
    const it = { canvas, x: canvas.getContext('2d'), playing: false, seen: false, ready: false, drawn: false, last: 0, t: 0, from: 0, gap: 1000 / (o.fps || 30) - 2, eye: o.film?.see };
    const before = i => it.show.slice(0, i).reduce((n, p) => n + p.d, 0);
    it.build = () => { it.show = o.show(); it.total = before(it.show.length); };
    it.fit = () => {
      const cw = canvas.clientWidth || canvas.getBoundingClientRect().width; if (!cw) return false;
      const w = Math.round(cw * Math.min(2, Math.max(1, devicePixelRatio || 1))), h = Math.round(w * (o.ratio === 'box' ? canvas.clientHeight / cw : o.ratio || 16 / 9));
      if (!h || (canvas.width === w && canvas.height === h)) return false;
      canvas.width = w; canvas.height = h; return true;
    };
    it.paint = (i, lt) => { o.draw(it.x, canvas.width, canvas.height, it, i, lt); it.drawn = true; };
    it.where = t => { let i = 0; while (i < it.show.length - 1 && t >= it.show[i].d) { t -= it.show[i].d; i++; } return [i, t]; };
    it.still = () => { if (!it.ready) return; it.fit(); const i = Math.max(0, it.show.findIndex(p => p.i >= o.still[0])); it.t = before(i) + o.still[1]; it.paint(i, o.still[1]); o.on?.(it, i, it.t); };
    it.redraw = () => { if (!it.ready) return; if (it.playing || it.drawn) it.paint(...it.where(it.t)); else it.still(); };
    it.frame = now => { const led = o.film?.clock(); if (led != null) it.from = now - led * 1000; else if (!it.from) it.from = now - it.t * 1000; it.t = ((now - it.from) / 1000) % it.total; const [i, lt] = it.where(it.t); it.paint(i, lt); o.on?.(it, i, it.t); };
    it.seek = t => { it.playing = false; it.t = cl(t, 0, it.total - .001); const [i, lt] = it.where(it.t); if (it.ready) it.paint(i, lt); o.on?.(it, i, it.t); };
    it.to = (i, lt) => { const t = before(i) + lt; if (it.playing) { it.t = t; it.from = 0; } else it.seek(t); };
    it.dispose = () => { it.gone = true; o.film?.end(); items.delete(it); seen.unobserve(canvas); sized.unobserve(canvas); canvas._live = null; };
    canvas._live = it; items.add(it); seen.observe(canvas); sized.observe(canvas);
    it.build(); it.playing = o.play !== false && !calm.matches; it.t = it.playing ? o.from || 0 : 0;
    Promise.all([letters(), o.film?.first]).then(() => { if (it.gone) return; it.ready = true; if (it.playing) kick(); else if (it.seen) it.still(); });
    return it;
  }
  return { add, items, clear(root) { for (const it of [...items]) if (root.contains(it.canvas)) it.dispose(); } };
})();

// ---------------------------------------------------------------- the take
export const TAKE = [
  { k: 'out', d: 2.4, t: 'Um, so… okay' }, { k: 'keep', d: 3.0, t: 'Most people plan their week backwards.' }, { k: 'out', d: 2.2, t: '(long pause)', quiet: true },
  { k: 'keep', d: 3.4, t: 'They start with meetings and hope for time.' }, { k: 'out', d: 3.0, t: 'wait, let me say that again' }, { k: 'keep', d: 3.6, t: 'Block two hours for the real work first.' },
].map((p, i, a) => ({ ...p, i, raw: a.slice(0, i).reduce((n, q) => n + q.d, 0), at: a.slice(0, i).reduce((n, q) => n + (q.k === 'keep' ? q.d : 0), 0), nth: a.slice(0, i).filter(q => q.k === 'keep').length }));
const KEPT = TAKE.filter(p => p.k === 'keep');
export const LONG = 17.6, SHORT = 10; // seconds, before and after
const MAN = { wall: '#DCDCE2', sun: '#E6E6EB', sun2: '#F0F0F3', shelf: '#BDBDC7', books: ['#A9A9B5', '#CFCFD7', '#F0F0F3', '#A9A9B5'], floor: '#CBCBD3', leaf: '#A3A3B0', knit: '#17171A', fold: '#3A3A41', roll: '#26262B', hair: '#19171C', skin: '#F1B797', skin2: '#E3A281', skin3: '#D18F6F', blush: '#EE8470', ear: '#17171A', mic: '#F4F4F6', mesh: '#C9C9D1', band: '#8E8E98' };
const mixN = (a, b, k) => a + (b - a) * k, cl = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), out3 = k => 1 - (1 - cl(k)) ** 3;
export const soft = k => { k = cl(k); return k * k * (3 - 2 * k); };
const back = k => { k = cl(k); return 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2; };
const box = (x, X, Y, W, H, r) => { x.beginPath(); x.roundRect(X, Y, W, H, Math.min(r, W / 2, H / 2)); };
const line = (x, c, w, pts) => { x.strokeStyle = c; x.lineWidth = w; x.lineCap = x.lineJoin = 'round'; x.beginPath(); pts.forEach((p, i) => (i ? (p.length === 4 ? x.quadraticCurveTo(...p) : x.lineTo(...p)) : x.moveTo(...p))); x.stroke(); };
const disc = (x, c, X, Y, r, r2 = r) => { x.fillStyle = c; x.beginPath(); x.ellipse(X, Y, r, r2, 0, 0, 7); x.fill(); };

// the person, in a frame of 540 by 960. t: seconds, p: the piece of the take (what they are doing), says: the sentence with a "two" in it
export function person(x, t, p, says = 2) {
  const talk = !p.quiet, ask = p.k === 'out', f = Math.floor(t * 11), n = Math.abs(Math.sin(f * 12.9898) * 43758.5) % 1, open = talk ? (n < .18 ? 0 : .25 + n * .75) : 0, two = p.nth === says && p.k === 'keep';
  const nod = talk ? Math.sin(t * 2.6) * 5 + Math.sin(t * 6.1) * 2 : 0, lean = Math.sin(t * .9) * .02 + (p.quiet ? -.05 : ask && p.t.startsWith('wait') ? Math.sin(t * 7) * .035 : 0), blink = t % 2.9 < .11, gaze = p.quiet ? [9, -3] : ask ? [5, -5] : [0, 0];
  // the room: one grey in four depths, so the person stands out
  x.fillStyle = MAN.wall; x.fillRect(0, 0, 540, 960); disc(x, MAN.sun, 452, 196, 138); disc(x, MAN.sun2, 452, 196, 92);
  x.fillStyle = MAN.shelf; box(x, -20, 372, 158, 13, 5); x.fill(); [[8, 86, 24], [36, 112, 20], [60, 70, 28], [92, 98, 20]].forEach(([a, h, w], i) => { x.fillStyle = MAN.books[i]; box(x, a, 372 - h, w, h, 4); x.fill(); });
  x.fillStyle = MAN.floor; x.fillRect(0, 812, 540, 148);
  // the plant
  x.fillStyle = MAN.leaf; for (const [a, l] of [[-.95, 150], [-.5, 196], [-.08, 222], [.36, 190], [.8, 140]]) { x.save(); x.translate(482, 800); x.rotate(a + Math.sin(t * .7 + a * 4) * .015); x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(-34, -l * .55, 0, -l); x.quadraticCurveTo(34, -l * .55, 0, 0); x.fill(); x.restore(); }
  x.save(); x.translate(270, 960); x.rotate(lean * .5); x.translate(-270, -960);
  // body: a roll-neck
  x.fillStyle = MAN.knit; x.beginPath(); x.moveTo(6, 970); x.bezierCurveTo(14, 780, 60, 712, 186, 672); x.bezierCurveTo(214, 662, 222, 650, 224, 628); x.lineTo(316, 628); x.bezierCurveTo(318, 650, 326, 662, 354, 672); x.bezierCurveTo(480, 712, 526, 780, 534, 970); x.fill();
  line(x, MAN.fold, 9, [[112, 846], [124, 900, 120, 966]]); line(x, MAN.fold, 9, [[428, 846], [416, 900, 420, 966]]);
  x.save(); x.translate(270, 640); x.rotate(lean); x.translate(-270, -640 + nod);
  // neck, hair behind
  x.fillStyle = MAN.skin3; x.beginPath(); x.roundRect(226, 500, 88, 140, 30); x.fill(); disc(x, MAN.hair, 270, 246, 66, 62); x.fillStyle = MAN.hair; x.beginPath(); x.ellipse(270, 384, 124, 132, 0, 0, 7); x.fill();
  // ears, earrings, face
  for (const s of [-1, 1]) { disc(x, MAN.skin2, 270 + s * 108, 432, 24, 29); disc(x, MAN.ear, 270 + s * 116, 480, 15); }
  x.fillStyle = MAN.skin; x.beginPath(); x.moveTo(166, 384); x.bezierCurveTo(164, 500, 204, 578, 270, 578); x.bezierCurveTo(336, 578, 376, 500, 374, 384); x.bezierCurveTo(374, 300, 332, 268, 270, 268); x.bezierCurveTo(208, 268, 166, 300, 166, 384); x.fill();
  x.save(); x.clip(); x.globalAlpha = .5; for (const s of [-1, 1]) disc(x, MAN.blush, 270 + s * 70, 494, 24, 19); x.restore();
  // fringe
  x.fillStyle = MAN.hair; x.beginPath(); x.moveTo(152, 424); x.bezierCurveTo(138, 290, 196, 244, 270, 244); x.bezierCurveTo(346, 244, 402, 290, 388, 424); x.bezierCurveTo(380, 376, 362, 346, 336, 330); x.bezierCurveTo(300, 372, 222, 380, 184, 362); x.bezierCurveTo(166, 378, 156, 400, 152, 424); x.fill();
  // eyes, glasses, brows
  const gx = gaze[0], gy = gaze[1], lift = talk ? open * 5 : p.quiet ? -3 : 0;
  for (const s of [-1, 1]) { const ex = 270 + s * 47; x.fillStyle = 'rgba(255,255,255,.34)'; x.beginPath(); x.arc(ex, 440, 38, 0, 7); x.fill(); if (blink) line(x, MAN.hair, 7, [[ex - 11, 442], [ex, 448, ex + 11, 442]]); else { disc(x, MAN.hair, ex + gx - s * 2, 441 + gy, 10.5, 13); disc(x, '#fff', ex + gx - s * 2 + 4, 436 + gy, 3.6); } x.strokeStyle = HUE.ink; x.lineWidth = 8; x.beginPath(); x.arc(ex, 440, 38, 0, 7); x.stroke(); line(x, MAN.hair, 9, [[ex - 20, 390 - lift + (s < 0 ? 4 : 0)], [ex, 381 - lift, ex + 20, 390 - lift + (s > 0 ? 4 : 0)]]); }
  line(x, HUE.ink, 8, [[261, 434], [270, 426, 279, 434]]);
  line(x, MAN.skin3, 8, [[270, 462], [258, 492, 275, 496]]);
  // mouth: a new shape eleven times a second, as in drawn animation
  if (open) { const w = 21 + (Math.abs(Math.sin(f * 78.233) * 43758.5) % 1) * 13, h = 5 + open * 17; x.save(); x.fillStyle = '#6E1B35'; box(x, 270 - w, 530 - h * .7, w * 2, h * 1.7, h); x.fill(); x.clip(); x.fillStyle = '#fff'; x.fillRect(270 - w, 530 - h * .7, w * 2, Math.min(9, h * .5)); disc(x, '#F4667F', 270, 530 + h * 1.05, w * .8, h * .55); x.restore(); }
  else line(x, '#6E1B35', 8, p.quiet ? [[250, 532], [270, 528, 292, 534]] : [[240, 526], [270, 546, 300, 526]]);
  x.restore();
  // roll-neck collar in front of the neck
  x.fillStyle = MAN.roll; box(x, 212, 606, 116, 54, 22); x.fill(); x.restore();
  // microphone
  x.save(); x.translate(424, 742); line(x, MAN.mic, 15, [[150, 210], [70, 150], [8, 62]]); x.rotate(-.5); x.fillStyle = MAN.mic; box(x, -44, -76, 88, 146, 44); x.fill(); x.fillStyle = MAN.mesh; box(x, -33, -65, 66, 62, 31); x.fill(); x.fillStyle = MAN.band; x.fillRect(-44, 6, 88, 11); x.restore();
  // two fingers for the "two"
  const up = two ? back((t - .35) / .4) * (1 - soft((t - 3.2) / .35)) : 0;
  if (up > .01) { x.save(); x.translate(112, 1010 - up * 262); x.rotate(-.1 + Math.sin(t * 3) * .025); line(x, MAN.roll, 86, [[-14, 330], [4, 96]]); line(x, MAN.skin, 27, [[-14, 6], [-30, -92]]); line(x, MAN.skin, 27, [[16, 6], [26, -98]]); x.fillStyle = MAN.skin; box(x, -40, -8, 82, 84, 30); x.fill(); disc(x, MAN.skin2, 34, 14, 15, 17); disc(x, MAN.skin2, 14, 18, 14, 17); line(x, MAN.skin, 25, [[-28, 44], [2, 30]]); line(x, MAN.skin3, 5, [[-22, 58], [6, 46]]); x.restore(); }
}

// the week, drawn while it is talked about. T: seconds into the Short (0 to 10)
const WEEK = [[2, 1, 1], [1, 2], [1, 1, 1, 1], [1, 1, 2], [2, 1, 1]]; // how the meetings pile up, Monday to Friday; Tuesday has a gap
function week(x, r, T) {
  x.save(); x.translate(r.x, r.y); x.fillStyle = HUE.pale; box(x, 0, 0, r.w, r.h, 26); x.fill(); x.clip();
  const pad = 24, gap = 10, top = 58, cw = (r.w - pad * 2 - gap * 4) / 5, ch = r.h - top - pad, push = soft((T - 7.1) / .45), bar = push * ch * .36, unit = (ch - bar - (push ? 6 * push : 0)) / 4;
  x.textAlign = 'center'; x.textBaseline = 'middle'; let n = 0; const order = [4, 3, 2, 1, 0]; // Friday first: backwards
  order.forEach(c => {
    const X = pad + c * (cw + gap), on = back((T - 1.35 - (4 - c) * .07) / .35); if (on <= 0) return;
    x.fillStyle = HUE.ink; x.font = `800 27px ${BG}`; x.globalAlpha = cl(on); x.fillText(tr('MTWTF')[c], X + cw / 2, 33); x.globalAlpha = 1; x.fillStyle = '#fff'; box(x, X, top + ch * (1 - cl(on)), cw, ch * cl(on), 13); x.fill();
    let y = ch; WEEK[c].forEach(u => {
      const t0 = 2.1 + n * .19; n++; const k = cl((T - t0) / .32), h = u * unit; y -= h; if (k <= 0) return; const drop = (1 - out3(k)) * -(top + y + h + 20);
      x.fillStyle = HUE.pink; box(x, X + 5, top + y + 4 + drop, cw - 10, h - 6, 9); x.fill(); x.fillStyle = HUE.ink; x.globalAlpha = .9; box(x, X + 14, top + y + 15 + drop, (cw - 28) * (u > 1 ? .8 : .56), 6, 3); x.fill(); if (u > 1 && unit > 50) { box(x, X + 14, top + y + 27 + drop, (cw - 28) * .5, 6, 3); x.fill(); } x.globalAlpha = 1;
    });
    if (c === 1) { const q = soft((T - 5.3) / .3) * (1 - push); if (q > 0) { x.globalAlpha = q * (.55 + .45 * Math.abs(Math.sin(T * 5))); x.setLineDash([9, 8]); x.strokeStyle = HUE.ink; x.lineWidth = 4; box(x, X + 6, top + 7, cw - 12, unit - 12, 9); x.stroke(); x.setLineDash([]); x.fillStyle = HUE.ink; x.font = `800 22px ${BG}`; x.fillText(tr('time?'), X + cw / 2, top + unit / 2 + 1); x.globalAlpha = 1; } }
  });
  if (push > 0) { const k = back((T - 7.15) / .5), w = r.w - pad * 2 + 8; x.fillStyle = HUE.ink; x.save(); x.translate((1 - k) * -r.w, 0); box(x, pad - 4, top - 4, w, ch * .36 + 2, 15); x.fill(); x.fillStyle = '#fff'; x.textAlign = 'left'; const s = Math.min(96, ch * .27); x.font = `800 ${s}px ${BG}`; x.letterSpacing = '-3px'; const two = tr('2 h'); x.fillText(two, pad + 18, top + ch * .18 + 2); const a = x.measureText(two).width; x.letterSpacing = '-.5px'; x.font = `750 ${s * .37}px ${BG}`; x.fillText(tr('for the real'), pad + 34 + a, top + ch * .18 - s * .19); x.fillText(tr('work, first'), pad + 34 + a, top + ch * .18 + s * .24); x.letterSpacing = '0px'; x.restore(); }
  x.restore();
}

// why people scroll past, drawn while it is talked about: how many still watch, from the first second to the last. T as above
const LOST = [1, .74, .5, .46, .43, .4, .22, .16, .12], KEPT_ON = [1, .98, .96, .95, .93, .92, .91, .9, .89];
function leaving(x, r, T) {
  x.save(); x.translate(r.x, r.y); x.fillStyle = HUE.pale; box(x, 0, 0, r.w, r.h, 26); x.fill(); x.clip();
  const pad = 24, gap = 9, top = 58, ch = r.h - top - pad, cw = (r.w - pad * 2 - gap * 8) / 9, push = soft((T - 7.1) / .45), bar = push * ch * .36, room = ch - bar - 6 * push;
  x.textBaseline = 'middle'; x.textAlign = 'left'; x.fillStyle = HUE.ink; x.font = `800 27px ${BG}`; x.globalAlpha = soft((T - 1.35) / .3); x.fillText(tr('Viewers'), pad + 2, 33); x.globalAlpha = 1;
  LOST.forEach((lost, i) => {
    const X = pad + i * (cw + gap), on = cl(back((T - 1.35 - i * .05) / .35)); if (on <= 0) return;
    const h = room * on * mixN(mixN(1, lost, soft((T - 2.1 - i * .07) / .45)), KEPT_ON[i], soft((T - 7.2 - i * .05) / .5));
    x.fillStyle = '#fff'; box(x, X, top + ch - room * on, cw, room * on, 11); x.fill(); if (h > 9) { x.fillStyle = HUE.pink; box(x, X + 4, top + ch - h + 4, cw - 8, h - 8, 8); x.fill(); }
  });
  // the two reasons, each over the place where people go
  [['Slow start', 3.1, 2, 0, 0], ['Silence', 4.75, 6, 1, 1]].forEach(([t, t0, i, right, row]) => {
    const k = back((T - t0) / .35) * (1 - push); if (k <= 0) return; x.font = `800 32px ${BG}`;
    const w = x.measureText(t = tr(t)).width + 74, X = right ? r.w - pad - w : pad + i * (cw + gap), Y = top + 10 + row * 66, px = pad + i * (cw + gap) + cw / 2, to = top + ch * (1 - LOST[i]) - 8;
    x.save(); x.globalAlpha = cl(k); line(x, HUE.ink, 6, [[px, Y + 30], [px, Math.max(Y + 58, to - 8)]]); disc(x, HUE.ink, px, Math.max(Y + 58, to - 8), 8);
    x.translate(X + w / 2, Y + 27); x.scale(k, k); x.fillStyle = HUE.ink; box(x, -w / 2, -27, w, 54, 14); x.fill(); x.fillStyle = HUE.pink; x.fillText(String(row + 1), -w / 2 + 18, 2); x.fillStyle = '#fff'; x.fillText(t, -w / 2 + 52, 2); x.restore();
  });
  if (push > 0) { // in the middle: on a wide screen the requests lie over the left edge
    const k = back((T - 7.15) / .5), t = tr('They stay'); let s = Math.min(84, ch * .24); x.save(); x.translate((1 - k) * -r.w, 0); x.fillStyle = HUE.ink; box(x, pad - 4, top - 4, r.w - pad * 2 + 8, ch * .36 + 2, 15); x.fill();
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.letterSpacing = '-2px'; x.font = `800 ${s}px ${BG}`; const w = x.measureText(t).width; if (w > 356) x.font = `800 ${s * 356 / w}px ${BG}`; x.fillText(t, r.w / 2, top + ch * .18); x.letterSpacing = '0px'; x.restore();
  }
  x.restore();
}
// What the filmed speaker in the first video says: two fingers in the first sentence, a laugh with a hand on the head in the second.
export const SCROLL = { title: ['Why people', 'scroll past'], lines: ['People scroll past for two reasons.', 'A slow start and long silences.', 'Start strong and cut the pauses.'], sketch: leaving, two: 0 };

// "why bees dance" from "Make me a short about why bees dance, 20 seconds", in English or Estonian: the visitor's own words as a title
export function gist(s) {
  s = String(s || '').replace(/\s+/g, ' ').trim()
    .replace(/^(please\s+)?(can you\s+)?(make|create|do|build|give)\s+(me\s+)?((a|an|the|my)\s+)?([\w-]+\s+){0,3}?(short|video|clip|reel|teaser|explainer|recap)s?\s+(about|on|of|for|from|with)\s+/i, '')
    .replace(/^(palun\s+)?(tee|loo|tehke|koosta)\s+(mulle\s+)?([\p{L}\d-]+\s+){0,2}?(lühivideo|videoklipp|video|klipp|short|zhort)\s+(teemal|sellest,?|selle kohta,?)\s+/iu, '')
    .replace(/[,.]?\s*\b\d+\s*(s|sec|secs|seconds?|minutes?|min|sekundit|sek|minutit)\b\.?$/i, '');
  if (s.length > 54) s = s.slice(0, 54).replace(/\s+\S*$/, '') + '…';
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

// two lines for a headline: the punch goes on the coloured bar
function twoLines(s) {
  const w = String(s || '').replace(/\*/g, '').split(/\s+/).filter(Boolean); if (w.length < 2) return ['', w.join(' ')];
  let best = 1, d = 1e9; for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(' ').length, b = w.slice(i).join(' ').length, q = Math.abs(a - b * 1.15); if (q < d) { d = q; best = i; } } return [w.slice(0, best).join(' '), w.slice(best).join(' ')];
}
const CAPT = { r: 14, cap: { shape: 'block', bg: HUE.ink, text: '#FFFFFF', upper: true, font: BG, weight: 800, size: 8.2 } };
const FULL = { x: 0, y: 0, w: 540, h: 960, r: 0 }, REST = { x: 22, y: 222, w: 496, h: 716, r: 26 }, PIP = { x: 22, y: 690, w: 190, h: 248, r: 22 };
const mixR = (a, b, k) => ({ x: mixN(a.x, b.x, k), y: mixN(a.y, b.y, k), w: mixN(a.w, b.w, k), h: mixN(a.h, b.h, k), r: mixN(a.r, b.r, k) });
// st: { cut, caps, hook, draw } each 0 to 1 (between = on its way in), words: the visitor's own headline, look: other caption colours
function paintTake(x, W, H, st, p, lt) {
  const T = p.at + (p.k === 'keep' ? lt : 0), own = st.words, dv = st.draw * soft((T - 1.15) / .45) * (1 - soft((T - 9.35) / .4)), hv = st.hook, frame = mixR(mixR(FULL, REST, hv), PIP, dv);
  x.save(); x.scale(W / 540, H / 960); x.fillStyle = '#fff'; x.fillRect(0, 0, 540, 960);
  if (dv > 0) { const r = { x: 22, y: mixN(22, 222, hv), w: 496, h: mixN(646, 446, hv) }; x.save(); x.globalAlpha = cl(dv * 2); x.translate(270, r.y + r.h / 2); x.scale(.9 + .1 * dv, .9 + .1 * dv); x.translate(-270, -r.y - r.h / 2); (st.sketch || week)(x, r, T); x.restore(); }
  // the speaker, cropped to the frame. With the pauses gone every sentence is a little closer or further away, as an editor would cut it
  const near = (st.cut ? [1, 1.16, 1.05][p.nth] || 1 : 1) * (st.near || 1), wide = Math.max(frame.w / 540, frame.h / 960), z = mixN(wide, 190 / 372, dv) * mixN(near, 1, dv);
  x.save(); box(x, frame.x, frame.y, frame.w, frame.h, frame.r); x.clip();
  if (!st.film?.draw(x, p, frame, z)) { x.translate(frame.x + frame.w / 2, frame.y + frame.h * mixN(mixN(.47, .5, hv), .53, dv)); x.scale(z, z); x.translate(-270, -mixN(mixN(451, 480, hv), 418, dv)); person(x, p.k === 'keep' ? lt : p.raw + lt, p, st.two); }
  x.restore();
  if (hv > 0) headline(x, own ? twoLines(own) : (st.title || ['Your week is', 'backwards']).map(tr), hv);
  if (st.caps > 0 && !p.quiet) { const w = (own || tr((p.k === 'keep' && st.lines?.[p.nth]) || p.t)).replace(/[.,…]+$/, '').split(' '), n = Math.max(1, Math.round(w.length / 2.6)), i = Math.min(n - 1, Math.floor(lt / p.d * n)), s = Math.ceil(w.length / n), t = lt - i * p.d / n, words = w.slice(i * s, i * s + s).join(' '), pop = Math.min(1, .72 + .28 * back(t / .16)) * (.4 + .6 * back(st.caps));
    const cy = mixN(mixN(.79, .87, hv), .853, dv) * 960, cx = mixN(270, 372, dv); x.save(); x.globalAlpha = cl(st.caps * 2); x.translate(cx, cy); x.scale(pop, pop); x.translate(-cx, -cy); drawBlockCaption(x, 540, 960, words, t, st.look ? { ...CAPT, cap: { ...CAPT.cap, ...st.look } } : CAPT, { capY: cy / 960, capX: cx / 540, capW: mixN(.9, .56, dv), wrap: dv > .5 }); x.restore(); }
  x.restore();
}
function headline(x, [a, b], v) {
  x.save(); x.textBaseline = 'alphabetic'; x.textAlign = 'center'; x.letterSpacing = '-2.5px'; const fit = (s, z) => { x.font = `800 ${z}px ${BG}`; const w = x.measureText(s).width; return w > 452 ? z * 452 / w : z; };
  const s1 = a ? fit(a, 74) : 0, s2 = fit(b, 80), bh = s2 * 1.22, tot = s1 * .86 + (a ? 12 : 0) + bh; let y = 113 - tot / 2;
  if (a) { x.globalAlpha = cl(v * 2 - 1); x.fillStyle = HUE.ink; x.font = `800 ${s1}px ${BG}`; x.fillText(a, 270, y + s1 * .74 + (1 - soft(v * 2 - 1)) * 22); y += s1 * .86 + 12; }
  x.globalAlpha = 1; x.font = `800 ${s2}px ${BG}`; const w = x.measureText(b).width + s2 * .56, k = soft((v - .55) / .45); if (k > 0) { x.beginPath(); x.rect(270 - w / 2, y - 4, w * k, bh + 8); x.clip(); x.fillStyle = HUE.pink; box(x, 270 - w / 2, y, w, bh, 14); x.fill(); x.fillStyle = HUE.ink; x.fillText(b, 270, y + bh * .5 + s2 * .3); }
  x.restore();
}
// a ring drawn by hand around something in the frame, k: 0 to 1 while it is being drawn
export function pen(x, W, k, cx, cy, rx, ry, alpha = 1) {
  if (k <= 0 || alpha <= 0) return; x.save(); x.scale(W / 540, W / 540); x.globalAlpha = alpha; x.strokeStyle = HUE.pink; x.lineWidth = 11; x.lineCap = x.lineJoin = 'round'; x.beginPath();
  for (let i = 0, n = Math.ceil(cl(k) * 60); i <= n; i++) { const a = -2.2 + i / 60 * 6.75, q = 1 + Math.sin(a * 2.3) * .035 + i / 60 * .07; x[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rx * q, cy + Math.sin(a) * ry * q); } x.stroke(); x.restore();
}

// A video of the take. on: what is already done to it; set() switches one thing, and the picture moves there by itself.
export const DONE = { cut: 1, caps: 1, hook: 1, draw: 1 }, LOUD = { bg: HUE.orange, text: HUE.ink, size: 11 };
// Three Shorts out of one long video: one opens with a title, one is all captions, one has a drawing.
export const THREE = [
  { on: { cut: 1, caps: 1, hook: 1 }, title: ['Stop work', 'at four'], lines: ['I stop working at four.', 'The last hour is never the good one.', 'Go home and sleep on it.'], still: [1, 1.8] },
  { on: { cut: 1, caps: 1 }, look: LOUD, lines: ['Nobody needs a longer list.', 'You need fewer things on it.', 'Pick one and protect it.'], still: [3, .5] },
  { on: DONE, still: [5, 2.4] },
];
export function takeVideo(c, o = {}) {
  const want = { cut: 0, caps: 0, hook: 0, draw: 0, short: 0, ...o.on }, run = { ...want }, st = { ...want, words: gist(o.words), look: o.look || null, title: o.title, lines: o.lines, sketch: o.sketch, two: o.two, film: o.film }; let last = 0;
  const aim = k => (st.words && k !== 'caps' ? +(k === 'hook') : want[k]); // with someone's own words the title is on, and the drawing would not fit
  const it = Live.add(c, { film: o.film, play: o.play, fps: o.fps || 60, from: o.from, ratio: o.ratio, on: o.time, still: o.still || [5, 2.4], show: () => (!want.cut ? TAKE : want.short ? KEPT.filter(p => p.nth !== 1) : KEPT),
    draw: (x, W, H, it, i, lt) => {
    const now = performance.now(), dt = Math.min(.05, (now - last) / 1000); last = now; st.cut = want.cut;
    for (const k of ['caps', 'hook', 'draw']) { const a = aim(k); run[k] = it.playing && !calm.matches ? run[k] + Math.sign(a - run[k]) * Math.min(dt / .45, Math.abs(a - run[k])) : a; st[k] = soft(run[k]); }
    paintTake(x, W, H, st, it.show[i], lt); o.over?.(x, W, H, st, it.show[i], lt);
  } });
  const to = (piece, lt = 0) => { it.to(Math.max(0, it.show.findIndex(p => p.i >= piece)), lt); o.film?.go(...o.film.place()); };
  if (o.film) o.film.place = () => { const [i, lt] = it.where(it.t); return [it.t, !!want.cut, it.total, it.show[i].d - lt]; };
  const set = (k, v) => { const [i, lt] = it.where(it.t), p = it.show[i]; want[k] = +v; if (k === 'cut' || k === 'short') { it.build(); const same = it.show.some(q => q.i === p.i); to(p.i, same ? lt : 0); } else if (!it.playing) it.redraw(); };
  return { it, st, want, aim, set, to, all: v => { Object.assign(want, v); it.build(); }, words: w => { st.words = gist(w); if (!it.playing) it.redraw(); } };
}
// A still of the take, for the small frames
export const stillTake = (c, st, i, lt) => letters().then(() => { paintTake(c.getContext('2d'), c.width, c.height, { words: '', ...st }, TAKE[i], lt); });
