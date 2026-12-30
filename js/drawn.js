// Pictures an AI designer wrote as code ("drawn from scratch", js/designer.js), played on the footage.
//
// The code is a stranger's: it comes from a model, and with an imported project it can come from anybody. So it never runs in
// this page. It runs in a worker inside a sandboxed frame that has no network, no storage and no way to reach the page, and it
// is given a pretend canvas that only writes down what it is asked to do. That list of strokes (numbers and short texts, from
// a fixed set of canvas calls) comes back, and the page paints it with the real footage at full size. Code that never ends is
// stopped by throwing the frame away.
//
// It is stored on a graphic as draw = { type: 'code', code, w, h, secs, words: [[word, start, end], …], … }:
//   code   the body of function (c, t, k), one picture at second t   w, h  the canvas it was written for
//   words  what is said in it, in its own seconds                    say   { 'text as drawn': 'text instead' }
//   warp   [[clip second, drawing second, speed], …] after a later cut   strip  [[second, '#RRGGBB'], …] behind the subtitles
//   by     the model that wrote it   part, of   which part of the video   idea  one sentence about it   texts  [[text, second], …] it writes
//   soft   1: it does not begin on the plain footage, 2: it does not end on it
// A clip that was trimmed or split begins at clip.in seconds of it, like any other clip.
import { bus, clamp } from './util.js';

// ---------------------------------------------------------------- fonts a designer may use
// name → what Google Fonts is asked for; cyr: has Cyrillic letters. The names are what the code writes.
export const FACES = {
  'Fraunces': { q: 'Fraunces:ital,wght@0,400..900;1,400..900', about: '400-900, italic, a soft old serif' },
  'Instrument Serif': { q: 'Instrument+Serif:ital@0;1', about: '400, italic, an elegant narrow serif' },
  'Playfair Display': { q: 'Playfair+Display:ital,wght@0,400..900;1,400..900', cyr: true, about: '400-900, italic, a high-contrast serif' },
  'Anton': { q: 'Anton', about: '400, heavy and condensed' },
  'Oswald': { q: 'Oswald:wght@300..700', cyr: true, about: '300-700, condensed' },
  'Unbounded': { q: 'Unbounded:wght@300..900', cyr: true, about: '300-900, wide and round' },
  'Syne': { q: 'Syne:wght@400..800', about: '400-800, wide and odd' },
  'Bricolage Grotesque': { q: 'Bricolage+Grotesque:wght@300..800', about: '300-800, a grotesque with character' },
  'DM Sans': { q: 'DM+Sans:ital,wght@0,400..900;1,400..900', about: '400-900, italic, plain' },
  'Manrope': { q: 'Manrope:wght@300..800', cyr: true, about: '300-800, plain' },
  'Space Grotesk': { q: 'Space+Grotesk:wght@300..700', about: '300-700, technical' },
  'JetBrains Mono': { q: 'JetBrains+Mono:wght@400..700', cyr: true, about: '400-700, typewriter' },
  'Caveat': { q: 'Caveat:wght@400..700', cyr: true, about: '400-700, handwritten' },
};
const facesIn = code => { const f = Object.keys(FACES).filter(n => code.includes(n)); return f.length ? f : ['DM Sans']; };
const asked = new Map(); // face → when it is ready
function loadFaces(names, sample) {
  const want = names.filter(n => !asked.has(n));
  if (want.length) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = `https://fonts.googleapis.com/css2?${want.map(n => 'family=' + FACES[n].q).join('&')}&display=swap`;
    const ready = new Promise(r => { link.onload = r; link.onerror = r; setTimeout(r, 5000); }); document.head.appendChild(link); want.forEach(n => asked.set(n, ready));
  }
  const slow = new Promise(r => setTimeout(r, 6000)); // an answer that never comes must not hold the picture back for ever
  return Promise.race([slow, Promise.all(names.map(n => asked.get(n).then(() => Promise.all((FACES[n].q.includes('ital') ? ['', 'italic '] : ['']).map(i => document.fonts.load(`${i}${n === 'Unbounded' || !/wght/.test(FACES[n].q) ? 400 : 700} 40px "${n}"`, sample).catch(() => {})))))) ]);
}
// The box has no fonts, so it is told how wide everything is: every text in the code, and every letter for what it puts together.
let ruler = null;
function widths(code, faces, more = []) { // more: words that were changed
  ruler ||= document.createElement('canvas').getContext('2d'); const out = {}, texts = new Set(more);
  for (const m of code.matchAll(/'((?:[^'\\\n]|\\.){1,80})'|"((?:[^"\\\n]|\\.){1,80})"|`((?:[^`\\]|\\.){1,80})`/g)) { const s = (m[1] ?? m[2] ?? m[3]).replace(/\\(.)/g, '$1'); if (/[\p{L}\p{N}]/u.test(s) && !/^(#|rgba?\(|hsla?\()/.test(s)) { texts.add(s); s.split(/\s+/).forEach(w => w && texts.add(w)); } }
  const letters = new Set([...' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?:;-–—…%€$&+/()\'"“”„’', ...[...texts].flatMap(s => [...s, ...s.toUpperCase(), ...s.toLowerCase()])]), list = [...letters, ...[...texts].slice(0, 160)];
  for (const f of faces) for (const it of FACES[f].q.includes('ital') ? [0, 1] : [0]) for (const w of /wght/.test(FACES[f].q) ? [300, 400, 500, 600, 700, 800, 900] : [400]) {
    ruler.font = `${it ? 'italic ' : ''}${w} 100px "${f}"`; const t = {}; for (const s of list) t[s] = Math.round(ruler.measureText(s).width * 10) / 1000; out[`${it}|${w}|${f}`] = t;
  }
  return out;
}

// ---------------------------------------------------------------- the list of strokes
// Everything the code can ask for, by number. A stroke is written as: number, how many values follow, the values. Texts are
// numbers too: their place in a list that goes with the picture.
const DO = ['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arc', 'arcTo', 'ellipse', 'rect', 'roundRect', 'fillRect', 'strokeRect', 'clearRect', 'translate', 'rotate', 'scale', 'transform', 'setTransform', 'resetTransform',
  'fill', 'stroke', 'clip', 'fillText', 'strokeText', 'setLineDash', 'num', 'str', 'paint', 'linear', 'radial', 'conic', 'stop', 'path', 'pathFrom', 'pathDo', 'pathAdd', 'film', 'grain'];
const NUM = ['globalAlpha', 'lineWidth', 'miterLimit', 'lineDashOffset', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY'];
const STR = ['lineCap', 'lineJoin', 'textAlign', 'textBaseline', 'font', 'letterSpacing', 'wordSpacing', 'shadowColor', 'filter', 'globalCompositeOperation', 'direction', 'fontKerning', 'fontStretch', 'fontVariantCaps', 'textRendering'];
const MOST = 30000; // strokes in one picture

// The inside of the box. It is sent there as text, so it uses nothing from this file.
function inside(DO, NUM, STR, MOST) {
  const code = Object.fromEntries(DO.map((n, i) => [n, i])), reels = new Map(); let N = new Float32Array(1 << 15), n = 0, S = [], sx = new Map(), many = 0, made = 0, st, stack, fonts = {}, seed = 1;
  const text = s => { s = String(s).slice(0, 400); let i = sx.get(s); if (i == null) { i = S.length; S.push(s); sx.set(s, i); } return i; };
  const put = (op, ...v) => { if (++many > MOST) throw new Error('too many strokes in one picture'); if (n + v.length + 2 > N.length) { const b = new Float32Array(N.length * 2); b.set(N); N = b; } N[n++] = op; N[n++] = v.length; for (const x of v) N[n++] = x; };
  const num = v => +v, fresh = () => ({ globalAlpha: 1, lineWidth: 1, miterLimit: 10, lineDashOffset: 0, shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, lineCap: 'butt', lineJoin: 'miter', textAlign: 'start', textBaseline: 'alphabetic', font: '10px sans-serif', letterSpacing: '0px', wordSpacing: '0px', shadowColor: 'rgba(0, 0, 0, 0)', filter: 'none', globalCompositeOperation: 'source-over', direction: 'ltr', fontKerning: 'auto', fontStretch: 'normal', fontVariantCaps: 'normal', textRendering: 'auto', fillStyle: '#000000', strokeStyle: '#000000' });
  class Gradient { constructor(id) { this.id = id; } addColorStop(at, colour) { at = +at; if (!(at >= 0 && at <= 1)) throw new Error('addColorStop needs an offset from 0 to 1'); put(code.stop, this.id, at, text(colour)); } }
  // a font as canvas writes it: italic 700 80px "Fraunces"
  const known = new Map();
  const fontOf = f => {
    let r = known.get(f); if (r) return r; const m = /(\d*\.?\d+)px(?:\/\S+)?\s+(.+)$/.exec(f), pre = m ? f.slice(0, m.index) : '', fam = m ? m[2].split(',')[0].replace(/["']/g, '').trim() : '', it = /italic|oblique/.test(pre) ? 1 : 0, w = /bold/.test(pre) ? 700 : +(/\b([1-9]00)\b/.exec(pre)?.[1] || 400);
    const all = Object.keys(fonts).filter(k => k.split('|')[2].toLowerCase() === fam.toLowerCase()), near = all.sort((a, b) => { const d = k => { const [i, x] = k.split('|'); return Math.abs(+x - w) + (+i === it ? 0 : 50); }; return d(a) - d(b); })[0];
    r = { size: m ? +m[1] : 10, t: fonts[near] || Object.values(fonts)[0] || {} }; known.set(f, r); return r;
  };
  const wide = s => { s = String(s); const { size, t } = fontOf(st.font), track = parseFloat(st.letterSpacing) || 0, own = n => Object.prototype.hasOwnProperty.call(t, n); let w = 0; if (own(s)) w = t[s]; else for (const ch of s) w += own(ch) ? t[ch] : 0.56; return w * size + track * [...s].length; };
  const paint = (v, kind) => { if (v instanceof Gradient) { put(code.paint, kind, 1, v.id); return v; } if (typeof v !== 'string') return null; put(code.paint, kind, 0, text(v)); return v; };
  class Path { constructor(d) { this.id = made++; if (d instanceof Path) { put(code.path, this.id); put(code.pathAdd, this.id, d.id); } else if (d != null) put(code.pathFrom, this.id, text0(d)); else put(code.path, this.id); } addPath(p, m) { put(code.pathAdd, this.id, p.id, ...(m ? [m.a ?? 1, m.b ?? 0, m.c ?? 0, m.d ?? 1, m.e ?? 0, m.f ?? 0] : [])); } }
  const text0 = d => { d = String(d).slice(0, 20000); S.push(d); return S.length - 1; };
  const SHAPE = { closePath: 0, moveTo: 2, lineTo: 2, quadraticCurveTo: 4, bezierCurveTo: 6, arc: 6, arcTo: 5, ellipse: 8, rect: 4 };
  const radii = (x, y, w, h, r = 0) => [x, y, w, h, ...(Array.isArray(r) ? r : [r]).slice(0, 4).map(v => Math.max(0, +(v?.x ?? v) || 0))].map(num);
  const c = {
    canvas: { width: 0, height: 0 },
    save() { stack.push({ ...st }); put(code.save); }, restore() { if (!stack.length) return; st = stack.pop(); put(code.restore); },
    roundRect(...a) { put(code.roundRect, ...radii(...a)); },
    resetTransform() { put(code.resetTransform); }, setTransform(a, b, d, e, f, g) { if (a && typeof a === 'object') put(code.setTransform, a.a ?? 1, a.b ?? 0, a.c ?? 0, a.d ?? 1, a.e ?? 0, a.f ?? 0); else put(code.setTransform, ...[a, b, d, e, f, g].map(num)); },
    fill(p, r) { const own = p instanceof Path; put(code.fill, own ? p.id : -1, (own ? r : p) === 'evenodd' ? 1 : 0); }, clip(p, r) { const own = p instanceof Path; put(code.clip, own ? p.id : -1, (own ? r : p) === 'evenodd' ? 1 : 0); }, stroke(p) { put(code.stroke, p instanceof Path ? p.id : -1); },
    setLineDash(a) { put(code.setLineDash, ...[...(a || [])].slice(0, 16).map(num)); st.dash = [...(a || [])]; }, getLineDash() { return st.dash || []; },
    createLinearGradient(...a) { put(code.linear, made, ...a.slice(0, 4).map(num)); return new Gradient(made++); }, createRadialGradient(...a) { if (a[2] < 0 || a[5] < 0) throw new Error('createRadialGradient needs radii of 0 or more'); put(code.radial, made, ...a.slice(0, 6).map(num)); return new Gradient(made++); }, createConicGradient(...a) { put(code.conic, made, ...a.slice(0, 3).map(num)); return new Gradient(made++); },
    measureText(s) { s = String(s); if (swapped(s)) asked.add(s); const { size } = fontOf(st.font), w = wide(said(s)) * room(s), al = st.textAlign, l = al === 'center' ? w / 2 : al === 'right' || al === 'end' ? w : 0; return { width: w, actualBoundingBoxLeft: l, actualBoundingBoxRight: w - l, actualBoundingBoxAscent: size * 0.72, actualBoundingBoxDescent: size * 0.2, fontBoundingBoxAscent: size * 0.95, fontBoundingBoxDescent: size * 0.27, emHeightAscent: size * 0.8, emHeightDescent: size * 0.2 }; },
  };
  for (const [k, count] of Object.entries(SHAPE)) { const op = code[k], shape = k === 'arc' || k === 'ellipse' ? k : null, at = { arc: [2], arcTo: [4], ellipse: [2, 3] }[k] || []; const run = a => { const v = a.slice(0, count).map(num); if (at.some(i => v[i] < 0)) throw new Error(`${k} needs a radius of 0 or more`); if (shape) { const i = count - 1; v[i] = a[i] ? 1 : 0; } return v; }; c[k] = (...a) => put(op, ...run(a)); Path.prototype[k] = function (...a) { put(code.pathDo, this.id, op, ...run(a)); }; }
  Path.prototype.roundRect = function (...a) { put(code.pathDo, this.id, code.roundRect, ...radii(...a)); };
  for (const [k, count] of Object.entries({ beginPath: 0, fillRect: 4, strokeRect: 4, clearRect: 4, translate: 2, rotate: 1, scale: 2, transform: 6 })) c[k] = (...a) => put(code[k], ...a.slice(0, count).map(num));
  let say = {}; const asked = new Set(), swapped = s => Object.prototype.hasOwnProperty.call(say, s), said = s => (swapped(s) ? String(say[s]) : s);
  // Words that were changed stay in their place: as wide as the frame allows where the code measures them, else about as wide as the old ones
  const room = s => { if (!swapped(s)) return 1; const was = wide(s), is = wide(said(s)), most = asked.has(s) ? c.canvas.width * 0.86 : Math.max(was * 1.25, st.font ? fontOf(st.font).size * 2 : 0); return is > most && is > was ? Math.max(0.45, Math.max(most, was) / is) : 1; };
  const write = (how, s, x, y, ...max) => { const z = room(s), f = st.font; if (z < 0.995) c.font = f.replace(/(\d*\.?\d+)px/, (_, n) => (n * z).toFixed(2) + 'px'); put(code[how], text(said(s)), +x, +y, ...max); if (z < 0.995) c.font = f; };
  for (const k of ['fillText', 'strokeText']) c[k] = (s, x, y, max) => write(k, String(s), x, y, ...(max > 0 ? [+max] : []));
  NUM.forEach((k, i) => Object.defineProperty(c, k, { get: () => st[k], set: v => { v = +v; if (!isFinite(v) || (k === 'globalAlpha' && (v < 0 || v > 1)) || (k === 'shadowBlur' && v < 0) || (/Width|Limit/.test(k) && v <= 0)) return; st[k] = v; put(code.num, i, v); } }));
  STR.forEach((k, i) => Object.defineProperty(c, k, { get: () => st[k], set: v => { v = String(v); st[k] = v; put(code.str, i, text(v)); } }));
  Object.defineProperty(c, 'fillStyle', { get: () => st.fillStyle, set: v => { const x = paint(v, 0); if (x != null) st.fillStyle = x; } }); Object.defineProperty(c, 'strokeStyle', { get: () => st.strokeStyle, set: v => { const x = paint(v, 1); if (x != null) st.strokeStyle = x; } });
  for (const k of ['drawImage', 'createPattern', 'getImageData', 'putImageData', 'createImageData', 'getTransform', 'isPointInPath']) c[k] = () => { throw new Error(`c.${k} is not available`); };

  const E = { lin: x => x, linear: x => x, in: x => x * x * x, out: x => 1 - (1 - x) ** 3, inout: x => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2), back: x => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2, elastic: x => (x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * 2.0944) + 1) };
  const flat = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const set = ({ size = 80, font = 'DM Sans', weight = 700, italic = false, track = 0 } = {}) => { c.font = `${italic ? 'italic ' : ''}${weight} ${size}px "${String(font).replace(/["\\]/g, '')}"`; c.letterSpacing = (+track || 0) + 'px'; };
  const kit = (r, t) => ({
    W: r.w, H: r.h, secs: r.secs, words: r.words,
    p: (a, b, e = 'out') => (E[e] || E.out)(Math.min(1, Math.max(0, (t - a) / ((b - a) || 1e-6)))),
    at: (w, i = 0) => { const q = flat(w), all = r.words.filter(x => flat(x.w) === q); return (all[i] || all[all.length - 1] || r.words.find(x => q.length > 3 && flat(x.w).startsWith(q.slice(0, -1))) || { t: 0 }).t; },
    rnd: s => { const x = Math.sin(s * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); },
    round: (x, y, w, h, q = 0) => { c.beginPath(); c.roundRect(x, y, w, h, q); },
    film: ({ x = 0, y = 0, w = r.w, h = r.h, r: round = 0, zoom = 1, cx = 0.5, cy = 0.5, dim = 0, blur = 0, gray = 0, alpha = 1 } = {}) => put(code.film, ...[x, y, w, h, round, zoom, cx, cy, dim, blur, gray, alpha].map(num)),
    grain: (a = 0.12, x = 0, y = 0, w = r.w, h = r.h) => put(code.grain, ...[a, x, y, w, h, Math.floor(t * 12)].map(num)),
    text: (s, o = {}) => { const { x = r.w / 2, y = r.h / 2, color = '#fff', align = 'left', alpha = 1 } = o; s = String(s); c.save(); c.globalAlpha = Math.min(1, Math.max(0, st.globalAlpha * alpha)); set(o); c.textAlign = align; c.textBaseline = 'alphabetic'; c.fillStyle = color; write('fillText', s, x, y); const w = wide(said(s)) * room(s); c.restore(); return w; },
    width: (s, o) => { s = String(s); if (swapped(s)) asked.add(s); c.save(); set(o); const w = wide(said(s)) * room(s); c.restore(); return w; },
  });
  Math.random = () => { const x = Math.sin(seed++ * 91.7 + 17.3) * 43758.5453; return x - Math.floor(x); }; // the same picture every time it is asked for
  self.Path2D = Path;
  const quiet = () => {}; self.console = { log: quiet, warn: quiet, error: quiet, info: quiet, debug: quiet };
  let port = null;
  self.onmessage = e => {
    if (port) return; port = e.data.port;
    port.onmessage = ({ data: m }) => {
      if (m.do === 'load') {
        let err = null, fn = null;
        try { const src = m.code.trim().replace(/;+$/, ''); fn = /^(function\b|\(?\s*c\s*,\s*t\s*,\s*k\s*\)?\s*=>)/.test(src) ? new Function('c', 't', 'k', `return (${src})(c, t, k)`) : new Function('c', 't', 'k', m.code); } catch (x) { err = String(x?.message || x); }
        reels.set(m.reel, { fn, err, w: m.w, h: m.h, secs: m.secs, words: m.words.map(([w, t, end]) => ({ w, t, end })), fonts: m.fonts, say: m.say || {} }); return;
      }
      if (m.do === 'drop') { reels.delete(m.reel); return; }
      const r = reels.get(m.reel); if (!r) return;
      if (fonts !== r.fonts) { fonts = r.fonts; known.clear(); } say = r.say; asked.clear(); c.canvas.width = r.w; c.canvas.height = r.h; n = 0; S = []; sx = new Map(); many = 0; made = 0; st = fresh(); stack = []; seed = 1; let err = r.err; const t0 = performance.now();
      if (r.fn) try { r.fn(c, m.t, kit(r, m.t)); } catch (x) { err = String(x?.message || x).slice(0, 200); }
      const out = N.slice(0, n); port.postMessage({ reel: m.reel, i: m.i, n: out, s: S, err, ms: performance.now() - t0 }, [out.buffer]);
    };
  };
}
const PAGE = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:"><script>
addEventListener('message', function (e) { if (e.source !== parent || !e.ports[0]) return; var port = e.ports[0];
  try { var w = new Worker(URL.createObjectURL(new Blob([e.data], { type: 'text/javascript' }))); w.onerror = function () { port.postMessage({ dead: true }); }; w.postMessage({ port: port }, [port]); }
  catch (x) { port.postMessage({ dead: true }); } }, { once: true });<\/script>`;

// ---------------------------------------------------------------- the box, from outside
let BOX = null, fails = 0;
const waiting = new Map(); // what was asked and has not come: 'reel:i' → { at, reel, i }
function box() {
  if (BOX || typeof document === 'undefined' || fails > 4) return BOX;
  const el = document.createElement('iframe'), { port1, port2 } = new MessageChannel(); el.setAttribute('sandbox', 'allow-scripts'); el.setAttribute('aria-hidden', 'true'); el.tabIndex = -1; el.style.cssText = 'position:fixed;width:1px;height:1px;left:-9px;top:-9px;border:0;opacity:0;pointer-events:none';
  el.srcdoc = PAGE; const me = BOX = { el, port: port1, last: performance.now(), busy: null };
  el.onload = () => { el.onload = null; el.contentWindow?.postMessage(`(${inside})(${JSON.stringify(DO)}, ${JSON.stringify(NUM)}, ${JSON.stringify(STR)}, ${MOST});`, '*', [port2]); };
  port1.onmessage = ({ data: m }) => { if (BOX !== me) return; me.last = performance.now(); if (m?.dead) return restart('it could not start'); got(m); };
  (document.body || document.documentElement).appendChild(el);
  for (const r of reels.values()) if (r.fonts) load(r); // a new box knows nothing yet
  return me;
}
// Something is stuck: the picture that was being drawn is given up, everything else is asked again in a new box.
function restart(why, guilty = null) {
  const old = BOX; BOX = null; old?.port.close(); old?.el.remove(); if (guilty) { guilty.bad = why; finish(guilty); } else fails++;
  const again = [...waiting.values()].filter(w => w.reel !== guilty); waiting.clear(); if (!box()) { for (const r of reels.values()) { r.bad ||= why; finish(r); } return; } again.forEach(w => want(w.reel, w.i));
}
let watch = 0;
function guard() {
  if (watch) return; watch = setInterval(() => {
    if (!waiting.size) { clearInterval(watch); watch = 0; return; }
    const first = waiting.values().next().value, quiet = performance.now() - Math.max(BOX?.last || 0, first.at); if (quiet > (first.reel.count ? 2500 : 5000)) restart('it takes too long to draw', first.reel);
  }, 400);
}
const load = r => BOX.port.postMessage({ do: 'load', reel: r.id, code: r.q.code, w: r.q.w, h: r.q.h, secs: r.q.secs, words: r.q.words, say: r.q.say || {}, fonts: r.fonts });

// ---------------------------------------------------------------- reels: the pictures of one drawing, kept while they are near
export const RATE = 30; // pictures a second
const reels = new Map(), idOf = new WeakMap(); let held = 0;
const keyOf = q => { let k = idOf.get(q); if (!k) { const s = q.code + JSON.stringify([q.words, q.say || 0, q.w, q.h, q.secs]); let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { const ch = s.charCodeAt(i); a = (a * 33) ^ ch; b = (b * 31 + ch) | 0; } k = `${a >>> 0}.${b >>> 0}.${s.length}`; idOf.set(q, k); } return k; };
function reelOf(q) {
  const id = keyOf(q); let r = reels.get(id); if (r) { r.used = performance.now(); return r; }
  r = { id, q, frames: new Map(), at: 0, used: performance.now(), count: 0, bad: null, fonts: null, todo: new Set(), calls: [] }; reels.set(id, r);
  if (reels.size > 40) { const old = [...reels.values()].filter(x => x !== r && !x.calls.length && !x.todo.size).sort((a, b) => a.used - b.used)[0]; if (old) forget(old); }
  const faces = facesIn(q.code);
  r.ready = loadFaces(faces, sampleOf(q)).then(() => { r.fonts = widths(q.code, faces, Object.values(q.say || {}).map(String)); if (box()) load(r); else r.bad = 'there is no box to draw in'; for (const i of r.todo) want(r, i); r.todo.clear(); });
  return r;
}
const sampleOf = q => { const s = new Set('aõäöüšžÕ'); for (const ch of q.code) if (ch > '\u007f') s.add(ch); return [...s].join('').slice(0, 300); };
function forget(r) { for (const f of r.frames.values()) held -= f.size; reels.delete(r.id); for (const [k, w] of waiting) if (w.reel === r) waiting.delete(k); BOX?.port.postMessage({ do: 'drop', reel: r.id }); }
function want(r, i) {
  if (r.bad || r.frames.has(i)) return; if (!r.fonts) { r.todo.add(i); return; }
  const k = r.id + ':' + i; if (waiting.has(k) || !box()) return; waiting.set(k, { at: performance.now(), reel: r, i }); BOX.port.postMessage({ do: 'draw', reel: r.id, i, t: i / RATE }); guard();
}
function got(m) {
  const r = m && reels.get(m.reel); if (!r || !Number.isInteger(m.i) || !(m.n instanceof Float32Array) || !Array.isArray(m.s)) return; waiting.delete(r.id + ':' + m.i); r.count++;
  const f = { n: m.n, s: m.s.map(String), err: m.err ? String(m.err).slice(0, 200) : null, ms: +m.ms || 0, size: m.n.byteLength + 200 }; if (!r.frames.has(m.i)) held += f.size; r.frames.set(m.i, f);
  finish(r); // whoever waits for it gets it before anything is thrown away
  if (held > 6e7) for (const x of reels.values()) for (const [i, g] of x.frames) if (Math.abs(i - x.at) > 75) { x.frames.delete(i); held -= g.size; }
  if (r.at === m.i) bus.emit('drawn', r.id);
}
function finish(r) { r.calls = r.calls.filter(c => !c()); }
// The second of the drawing that belongs to a second of its clip: after a later cut (warp) it follows the words.
export function drawnAt(q, lt) { if (!q.warp?.length) return lt; let w = q.warp[0]; for (const x of q.warp) if (lt >= x[0] - 1e-6) w = x; return w[1] + (lt - w[0]) * (w[2] ?? 1); }
const slot = (q, lt) => clamp(Math.round(drawnAt(q, lt) * RATE), 0, Math.max(0, Math.round(q.secs * RATE)));
// Asks for the pictures that come next, so they are there when the video gets to them.
export function warm(q, lt, secs = 1.6) { // lt: with clip.in
  const r = reelOf(q); for (let s = Math.max(0, lt); s < lt + secs; s += 1 / RATE) want(r, slot(q, s)); return r; }
export const isDrawn = c => c?.type === 'graphic' && c.graphic?.draw?.type === 'code';
// Ready to play from here on (an export starts only then)
export const drawnReady = (clips, t = 0, secs = 1.5) => clips.filter(c => isDrawn(c) && !c.disabled && c.start < t + secs && c.start + c.duration > t).every(c => {
  const q = c.graphic.draw, a = Math.max(0, t - c.start), from = c.in || 0, r = warm(q, a + from, Math.min(secs, c.duration - a)); if (r.bad) return true; for (let s = a; s < Math.min(c.duration, a + secs); s += 1 / RATE) if (!r.frames.has(slot(q, s + from))) return false; return true;
});
// The pictures at given seconds of the drawing → [{ n, s, err, ms }]
export async function framesAt(q, times) {
  const r = reelOf(q), is = times.map(t => clamp(Math.round(t * RATE), 0, Math.round(q.secs * RATE))), out = new Map(); await r.ready; is.forEach(i => want(r, i));
  await new Promise(done => { const look = () => { for (const i of is) if (r.frames.has(i)) out.set(i, r.frames.get(i)); if (!r.bad && out.size < new Set(is).size) return false; done(); return true; }; if (!look()) r.calls.push(look); });
  if (r.bad) throw new Error(r.bad); return is.map(i => out.get(i));
}

// ---------------------------------------------------------------- painting a list of strokes
const can = typeof CanvasRenderingContext2D === 'undefined' ? {} : { filter: 'filter' in CanvasRenderingContext2D.prototype, spacing: 'letterSpacing' in CanvasRenderingContext2D.prototype, round: 'roundRect' in CanvasRenderingContext2D.prototype };
const MIXES = new Set(['source-over', 'source-in', 'source-out', 'source-atop', 'destination-over', 'destination-in', 'destination-out', 'destination-atop', 'lighter', 'copy', 'xor', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity']);
const filterOf = (v, s) => { const out = []; for (const m of v.matchAll(/\b(blur|brightness|contrast|grayscale|hue-rotate|invert|opacity|saturate|sepia)\(\s*(-?[\d.]+)(px|%|deg|rad|turn)?\s*\)/g)) out.push(m[1] === 'blur' ? `blur(${Math.min(120, m[2] * s).toFixed(2)}px)` : `${m[1]}(${m[2]}${m[3] || ''})`); return out.join(' ') || 'none'; };
const corner = (ctx, x, y, w, h, r) => { if (can.round) return ctx.roundRect(x, y, w, h, r.length ? r : 0); const q = Math.min(r[0] || 0, Math.abs(w) / 2, Math.abs(h) / 2); ctx.moveTo(x + q, y); ctx.arcTo(x + w, y, x + w, y + h, q); ctx.arcTo(x + w, y + h, x, y + h, q); ctx.arcTo(x, y + h, x, y, q); ctx.arcTo(x, y, x + w, y, q); ctx.closePath(); };
let tiny = null;
function film(ctx, src, q, a, s) {
  const [x, y, w, h, r, zoom, cx, cy, dim, blur, gray, alpha] = a; if (!src || !(w > 0) || !(h > 0)) return; const FW = src.width, FH = src.height, z = Math.max(w / FW, h / FH) * clamp(zoom || 1, 1, 12), sw = w / z, sh = h / z, sx = clamp(cx * FW - sw / 2, 0, FW - sw), sy = clamp(cy * FH - sh / 2, 0, FH - sh);
  ctx.save(); ctx.globalAlpha *= clamp(alpha, 0, 1); ctx.beginPath(); corner(ctx, x, y, w, h, [Math.max(0, Math.min(r || 0, w / 2, h / 2))]); ctx.clip(); ctx.shadowColor = 'transparent';
  if (blur > 0.3 && !can.filter) { // no filters in this browser: a small copy, drawn large, is soft too
    tiny ||= document.createElement('canvas'); const f = clamp(1 / (1 + blur * 0.45), 0.03, 1); tiny.width = Math.max(4, Math.round(w * f)); tiny.height = Math.max(4, Math.round(h * f)); const g = tiny.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, sx, sy, sw, sh, 0, 0, tiny.width, tiny.height); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(tiny, x, y, w, h);
  } else { const o = blur > 0.3 ? blur * 2 : 0, kx = sw / w, ky = sh / h; if (can.filter && (blur > 0.3 || gray > 0.01)) ctx.filter = `${blur > 0.3 ? `blur(${(Math.min(120, blur) * s).toFixed(2)}px) ` : ''}${gray > 0.01 ? `grayscale(${clamp(gray, 0, 1)})` : ''}`; if (o) ctx.drawImage(src, clamp(sx - o * kx, 0, FW), clamp(sy - o * ky, 0, FH), Math.min(FW, sw + 2 * o * kx), Math.min(FH, sh + 2 * o * ky), x - o, y - o, w + 2 * o, h + 2 * o); else ctx.drawImage(src, sx, sy, sw, sh, x, y, w, h); if (can.filter) ctx.filter = 'none'; }
  if (gray > 0.01 && !can.filter) { ctx.save(); ctx.globalCompositeOperation = 'saturation'; ctx.globalAlpha *= clamp(gray, 0, 1); ctx.fillStyle = '#808080'; ctx.fillRect(x, y, w, h); ctx.restore(); }
  if (dim > 0) { ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = `rgba(0,0,0,${clamp(dim, 0, 1)})`; ctx.fillRect(x, y, w, h); }
  ctx.restore();
}
// film grain or the tooth of paper, over what is there already
let dust = null;
function grain(ctx, [a, x, y, w, h, k]) {
  if (!dust) { dust = document.createElement('canvas'); dust.width = dust.height = 256; const g = dust.getContext('2d'), d = g.createImageData(256, 256); let v = 7; for (let i = 0; i < d.data.length; i += 4) { v = (v * 16807) % 2147483647; const z = v % 256; d.data[i] = d.data[i + 1] = d.data[i + 2] = z > 127 ? 255 : 0; d.data[i + 3] = Math.abs(z - 128); } g.putImageData(d, 0, 0); }
  const p = ctx.createPattern(dust, 'repeat'); p.setTransform?.(new DOMMatrix([1.6, 0, 0, 1.6, (k * 97) % 256, (k * 61) % 256])); ctx.save(); ctx.globalAlpha *= clamp(a, 0, 1); ctx.shadowColor = 'transparent'; ctx.fillStyle = p; ctx.fillRect(x, y, w, h); ctx.restore();
}
// letters set apart in a browser that cannot do it itself
function spaced(ctx, how, s, x, y, track) { const all = [...s], w = all.map(ch => ctx.measureText(ch).width + track), sum = w.reduce((a, b) => a + b, 0), al = ctx.textAlign; let px = x - (al === 'center' ? sum / 2 : al === 'right' || al === 'end' ? sum : 0); ctx.save(); ctx.textAlign = 'left'; all.forEach((ch, i) => { ctx[how](ch, px, y); px += w[i]; }); ctx.restore(); }

// Paints one picture of drawing q on ctx (W × H) with src, the footage as it stands at that moment. seen: gets the boxes of the
// footage and of every text, in the drawing's own units, for the checks in js/designer.js.
export function paintStrokes(ctx, W, H, fr, q, src, seen = null) {
  const { n, s: S } = fr, s = Math.min(W / q.w, H / q.h), ox = (W - q.w * s) / 2, oy = (H - q.h * s) / 2, G = [], P = []; let depth = 0, track = 0; const tracks = [];
  const base = () => ctx.setTransform(s, 0, 0, s, ox, oy); ctx.save(); base();
  const box = (x, y, w, h) => { const m = ctx.getTransform(), pt = (a, b) => [(m.a * a + m.c * b + m.e - ox) / s, (m.b * a + m.d * b + m.f - oy) / s], c = [pt(x, y), pt(x + w, y), pt(x, y + h), pt(x + w, y + h)], xs = c.map(p => p[0]), ys = c.map(p => p[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };
  const write = (how, a) => {
    const t = S[a[0]] ?? '', [, x, y, max] = a;
    if (seen) { const m = ctx.measureText(t), extra = can.spacing ? 0 : track * [...t].length; seen.text.push({ t, a: ctx.globalAlpha, ...box(x - m.actualBoundingBoxLeft, y - m.actualBoundingBoxAscent, m.actualBoundingBoxLeft + m.actualBoundingBoxRight + extra, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent), ink: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : null }); }
    if (track && !can.spacing) spaced(ctx, how, t, x, y, track); else if (max > 0) ctx[how](t, x, y, max); else ctx[how](t, x, y);
  };
  for (let i = 0; i < n.length;) {
    const op = DO[n[i]], len = n[i + 1], a = n.subarray(i + 2, i + 2 + len); i += 2 + len; if (!op) break;
    try {
      switch (op) {
        case 'save': ctx.save(); depth++; tracks.push(track); break;
        case 'restore': if (depth) { ctx.restore(); depth--; track = tracks.pop(); } break;
        case 'num': { const k = NUM[a[0]]; ctx[k] = /^shadow/.test(k) ? (k === 'shadowBlur' ? Math.min(a[1], 400) : a[1]) * s : a[1]; break; }
        case 'str': {
          const k = STR[a[0]], v = S[a[1]] ?? ''; if (k === 'filter') { if (can.filter) ctx.filter = filterOf(v, s); } else if (k === 'globalCompositeOperation') { if (MIXES.has(v)) ctx.globalCompositeOperation = v; } else if (k === 'letterSpacing') { track = parseFloat(v) || 0; if (can.spacing) ctx.letterSpacing = track + 'px'; } else if (k in ctx) ctx[k] = v; break;
        }
        case 'paint': { const v = a[1] ? G[a[2]] : S[a[2]]; if (v) ctx[a[0] ? 'strokeStyle' : 'fillStyle'] = v; break; }
        case 'linear': G[a[0]] = ctx.createLinearGradient(a[1], a[2], a[3], a[4]); break;
        case 'radial': G[a[0]] = ctx.createRadialGradient(a[1], a[2], a[3], a[4], a[5], a[6]); break;
        case 'conic': G[a[0]] = ctx.createConicGradient?.(a[1], a[2], a[3]); break;
        case 'stop': G[a[0]]?.addColorStop(clamp(a[1], 0, 1), S[a[2]]); break;
        case 'path': P[a[0]] = new Path2D(); break;
        case 'pathFrom': P[a[0]] = new Path2D(S[a[1]]); break;
        case 'pathAdd': if (P[a[0]] && P[a[1]]) P[a[0]].addPath(P[a[1]], len > 2 ? new DOMMatrix([...a.subarray(2, 8)]) : undefined); break;
        case 'pathDo': { const p = P[a[0]], k = DO[a[1]], v = a.subarray(2); if (!p) break; if (k === 'roundRect') corner(p, v[0], v[1], v[2], v[3], [...v.subarray(4)]); else if (k === 'arc') p.arc(v[0], v[1], v[2], v[3], v[4], !!v[5]); else if (k === 'ellipse') p.ellipse(v[0], v[1], v[2], v[3], v[4], v[5], v[6], !!v[7]); else p[k](...v); break; }
        case 'fill': { const r = a[1] ? 'evenodd' : 'nonzero'; if (a[0] >= 0) { if (P[a[0]]) ctx.fill(P[a[0]], r); } else ctx.fill(r); break; }
        case 'clip': { const r = a[1] ? 'evenodd' : 'nonzero'; if (a[0] >= 0) { if (P[a[0]]) ctx.clip(P[a[0]], r); } else ctx.clip(r); break; }
        case 'stroke': if (a[0] >= 0) { if (P[a[0]]) ctx.stroke(P[a[0]]); } else ctx.stroke(); break;
        case 'fillText': case 'strokeText': write(op, a); break;
        case 'setLineDash': ctx.setLineDash([...a]); break;
        case 'arc': ctx.arc(a[0], a[1], a[2], a[3], a[4], !!a[5]); break;
        case 'ellipse': ctx.ellipse(a[0], a[1], a[2], a[3], a[4], a[5], a[6], !!a[7]); break;
        case 'roundRect': corner(ctx, a[0], a[1], a[2], a[3], [...a.subarray(4)]); break;
        case 'setTransform': base(); ctx.transform(a[0], a[1], a[2], a[3], a[4], a[5]); break;
        case 'resetTransform': base(); break;
        case 'film': if (seen) seen.film.push({ ...box(a[0], a[1], a[2], a[3]), zoom: a[5], cx: a[6], cy: a[7], dim: a[8], blur: a[9], a: ctx.globalAlpha * a[11], bw: a[2], bh: a[3] }); film(ctx, src, q, a, s); break;
        case 'grain': grain(ctx, a); break;
        default: ctx[op](...a);
      }
    } catch { /* one stroke the browser refuses is left out */ }
  }
  while (depth--) ctx.restore(); ctx.restore();
}

// ---------------------------------------------------------------- on the timeline
const sheets = []; // a picture is put together here first, so that what a drawing erases is only its own
const page = (k, W, H) => { let c = sheets[k]; if (!c || c.width !== W || c.height !== H) { c = sheets[k] = document.createElement('canvas'); c.width = W; c.height = H; } return c; };
function put(k, W, H, fr, q, under) {
  const same = Math.abs(W / H - q.w / q.h) < 0.02, s = Math.min(W / q.w, H / q.h), S = page(k, W, H), sc = S.getContext('2d'); sc.setTransform(1, 0, 0, 1, 0, 0); sc.globalAlpha = 1; sc.globalCompositeOperation = 'source-over'; sc.fillStyle = '#000'; sc.fillRect(0, 0, W, H);
  if (!same && under) { sc.save(); if (can.filter) sc.filter = `blur(${Math.round(24 * s)}px) brightness(0.5)`; sc.drawImage(under, 0, 0, W, H); sc.restore(); } // the video has another shape now: the drawing keeps its own
  sc.save(); if (!same) { sc.beginPath(); sc.rect((W - q.w * s) / 2, (H - q.h * s) / 2, q.w * s, q.h * s); sc.clip(); } paintStrokes(sc, W, H, fr, q, under); sc.restore(); return S;
}
const near = (r, i, far) => { let fr = r.frames.get(i); if (!fr) { want(r, i); let best = far; for (const j of r.frames.keys()) if (Math.abs(j - i) < best) { best = Math.abs(j - i); fr = r.frames.get(j); } } return fr && !fr.err && !r.bad ? fr : null; }; // the nearest one until it comes, a moment later
// o: playing · under: the footage · from: clip.in · prev { draw, at }: the drawing that ends where this one begins, at its last
// second · next, goesOn: another drawing, or the rest of this one, follows at once · first, last: the video begins or ends here
export function drawCodeGraphic(ctx, W, H, g, lt, d, T, o = {}) {
  const q = g.draw, now = lt + (o.from || 0), r = o.playing ? warm(q, now, Math.min(1.6, d - lt)) : reelOf(q), i = slot(q, now), under = o.under; r.at = i; const fr = near(r, i, o.playing ? 12 : 1e9);
  o.hit?.(0, 0, W, H); if (!fr) return {};
  const S = put(0, W, H, fr, q, under), wide = W > H, ease = x => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2), PUSH = 0.5;
  // Parts are meant to meet on the plain footage. Where they do not, what is drawn fades when the footage fills the frame on
  // both sides, so the speaker stays put; otherwise one pushes the other out of the frame.
  const push = (out, into, e) => { const at = (v, c) => (wide ? ctx.drawImage(c, Math.round(v * W), 0, W, H) : ctx.drawImage(c, 0, Math.round(v * H), W, H)); at(-e, out); at(1 - e, into); };
  const meetAt = (out, into, e, still) => { if (!still) return push(out, into, e); ctx.save(); ctx.drawImage(out, 0, 0, W, H); ctx.globalAlpha *= e; ctx.drawImage(into, 0, 0, W, H); ctx.restore(); };
  if (lt < PUSH && !o.from && !o.first && (q.soft & 1 || o.prev?.draw.soft & 2)) { const b = o.prev, f = b && near(reelOf(b.draw), slot(b.draw, b.at), 6), out = f ? put(1, W, H, f, b.draw, under) : under; if (out) meetAt(out, S, ease(lt / PUSH), inPlace(fr, q) && (!f || inPlace(f, b.draw))); else ctx.drawImage(S, 0, 0); }
  else if (d - lt < PUSH && q.soft & 2 && under && !o.next && !o.goesOn && !o.last) meetAt(S, under, ease(1 - (d - lt) / PUSH), inPlace(fr, q));
  else ctx.drawImage(S, 0, 0);
  if (!o.capsOn) return {}; let ground = null; for (const [at, col] of q.strip || []) if (drawnAt(q, now) >= at - 1e-3) ground = col; const s = Math.min(W / q.w, H / q.h);
  return { capY: ((H - q.h * s) / 2 + (q.capY ? q.capY * q.h : stripOf(q).mid) * s) / H, ...(ground ? { ground, on: ground } : {}) };
}
// Where the subtitles go in a drawing: a band the designer keeps free.
export const stripOf = q => (q.h > q.w * 1.1 ? { top: q.h * 0.789, mid: q.h * 0.8125, end: q.h * 0.836 } : { top: q.h * 0.84, mid: q.h * 0.885, end: q.h * 0.93 });

// ---------------------------------------------------------------- checking what comes from outside
const n = (v, d, a, b) => (typeof v === 'number' && isFinite(v) ? clamp(v, a, b) : d), str = (v, m) => String(v ?? '').slice(0, m);
export function normalizeCode(d) {
  if (!d || typeof d.code !== 'string' || !d.code.trim() || d.code.length > 60000) return null;
  const pairs = (list, k, m) => (Array.isArray(list) ? list : []).filter(x => Array.isArray(x) && x.slice(0, k).every(v => typeof v === 'number' && isFinite(v))).slice(0, m);
  const out = { type: 'code', code: d.code, w: Math.round(n(d.w, 1080, 200, 4000)), h: Math.round(n(d.h, 1920, 200, 4000)), secs: n(d.secs, 10, 0.2, 180), words: (Array.isArray(d.words) ? d.words : []).filter(x => Array.isArray(x) && isFinite(x[1])).slice(0, 900).map(x => [str(x[0], 60), +x[1], isFinite(x[2]) ? +x[2] : +x[1] + 0.3]) };
  if (d.say && typeof d.say === 'object') { const say = Object.entries(d.say).filter(([k, v]) => typeof v === 'string').slice(0, 60).map(([k, v]) => [str(k, 200), str(v, 200)]); if (say.length) out.say = Object.fromEntries(say); }
  const warp = pairs(d.warp, 2, 80); if (warp.length) out.warp = warp.map(x => [x[0], x[1], n(x[2], 1, 0, 10)]); // speed 0: it stands still
  const strip = pairs(d.strip, 1, 200).filter(x => /^#[0-9a-f]{6}$/i.test(x[1])); if (strip.length) out.strip = strip.map(x => [x[0], x[1]]);
  if (typeof d.capY === 'number' && d.capY >= 0.1 && d.capY <= 0.95) out.capY = d.capY; // the drawing keeps its own band free for the subtitles
  for (const k of ['by', 'idea']) if (d[k]) out[k] = str(d[k], k === 'by' ? 60 : 400); for (const k of ['part', 'of']) if (isFinite(d[k])) out[k] = n(+d[k], 1, 1, 60); if ([1, 2, 3].includes(d.soft)) out.soft = d.soft;
  const texts = (Array.isArray(d.texts) ? d.texts : []).filter(x => Array.isArray(x) && x[0] && isFinite(x[1])).slice(0, 40).map(x => [str(x[0], 200), +x[1]]); if (texts.length) out.texts = texts;
  if (Array.isArray(d.face) && d.face.length === 4 && d.face.every(v => isFinite(+v))) out.face = d.face.map(Number);
  return out;
}
// The words a picture writes on the screen, as they stand in the code
const WRITE = [DO.indexOf('fillText'), DO.indexOf('strokeText')], FILM = DO.indexOf('film');
export function textsIn(f) { const out = []; for (let i = 0; i < f.n.length; i += 2 + f.n[i + 1]) if (WRITE.includes(f.n[i])) { const s = f.s[f.n[i + 2]]; if (/[\p{L}\p{N}]/u.test(s || '')) out.push(s); } return out; }
// Where a picture puts the footage (as asked, before anything turns or moves it), and how many strokes it takes
export const inPlace = (f, q) => { const { film } = filmIn(f); return film.some(b => b.a > 0.95 && b.blur < 1 && b.zoom < 1.03 && Math.abs(b.x) < q.w * 0.015 && Math.abs(b.y) < q.h * 0.015 && Math.abs(b.w - q.w) < q.w * 0.03 && Math.abs(b.h - q.h) < q.h * 0.03); }; // the footage fills the frame, as it does without a drawing
export function filmIn(f) { const out = []; let strokes = 0; for (let i = 0; i < f.n.length; i += 2 + f.n[i + 1]) { strokes++; if (f.n[i] === FILM) { const a = f.n.subarray(i + 2, i + 14); out.push({ x: a[0], y: a[1], w: a[2], h: a[3], zoom: Math.max(1, a[5] || 1), cx: a[6], cy: a[7], blur: a[9], a: a[11] }); } } return { film: out, strokes }; }
// The words of a drawing that can be changed by hand → [[as the code writes it, as it is shown], …]
export const drawnWords = q => [...new Set([...(q?.texts || []).map(([t]) => t), ...Object.keys(q?.say || {})])].map(t => [t, q.say?.[t] ?? t]);
export function reword(q, from, to) { const say = { ...q.say }; if (to === from) delete say[from]; else say[from] = to; const { say: _, ...rest } = q; return Object.keys(say).length ? { ...rest, say } : rest; }
