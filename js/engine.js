// Canvas compositor + playback engine. Draws any frame of the timeline, plays media/music in sync.
import { STYLES, canvasSize, clipsOn, end, timelineDuration, mediaURL, mediaOf, roleTrack, renewMedia, clipLoad, clipsComing, mediaStore } from './store.js';
import { clamp, lerp, easeInOut, easeOut, bus, PHONE, SAFARI } from './util.js';
import { MusicPlayer, musicLevel } from './music.js';
import { Live, LIVE } from './sound.js';
import { cover, drawGraphic, drawBlockCaption, drawGlowCaption, capLine, themeFor, fontsReady, drawProgress, paperGrid, hexOf, contrast } from './graphics.js';
import { CAPTION_THEMES, drawThemedCaption } from './captions.js';
import { boardFits, boardAt, modeOf, drawBoardGround, drawBoardFootage, drawBoardEdge, drawBoardTitle, drawBoardGraphic, boardClip } from './board.js';
import { tr as word } from './i18n.js';
import { drawStageLogo, drawDesignFootage, drawDesignLogo, pageState } from './design.js';
import { isDrawn, warm, drawnReady, framesAt, drawnAt } from './drawn.js';

// Between the picture a player says it is at, the one it reports as shown, and the one that ends up in the video lie some milliseconds, in
// Safari others than elsewhere: how late (in seconds) it says and reports to be when the picture is right. Measured with a clip that shows its own frame numbers.
const SAYS = SAFARI ? -0.035 : -0.008, SHOWS = SAFARI ? -0.006 : 0.024;
const SOON = PHONE ? 4 : 9; // seconds before a cut its player is asked to be there: a slow computer needs some of them to find the picture
const DRAG = SAFARI ? 0.15 : 0; // how late the players of the sound are taken to be until it is known

const KF_PROPS = ['x', 'y', 'scale', 'rotation', 'opacity'];

export function transformAt(c, lt) {
  const out = { ...c.transform };
  for (const k of KF_PROPS) {
    const kf = c.keyframes?.[k];
    if (!kf || !kf.length) continue;
    if (lt <= kf[0].t) { out[k] = kf[0].v; continue; }
    if (lt >= kf[kf.length - 1].t) { out[k] = kf[kf.length - 1].v; continue; }
    for (let i = 0; i < kf.length - 1; i++) {
      const a = kf[i], b = kf[i + 1];
      if (lt >= a.t && lt <= b.t) { out[k] = lerp(a.v, b.v, easeInOut((lt - a.t) / Math.max(1e-6, b.t - a.t))); break; }
    }
  }
  return out;
}

// A pause taken out of a shot that fills the screen makes the person hop a little, and that looks like a stutter. So at such a
// cut (the same clip in the same framing, somewhat further on) every other piece is drawn a step closer, and the cut reads as
// meant. Nothing is written into the project: it follows the edit, and settings.cutZoom === false turns it off.
const CLOSER = 1.14, ROUND = [0.5, 0.3]; // the point that stays where it is when nobody knows where the face is
const sameView = (a, b) => ['x', 'y'].every(k => Math.abs((a[k] || 0) - (b[k] || 0)) <= 0.05) && Math.abs((a.scale || 1) / (b.scale || 1) - 1) <= 0.03 && Math.abs((a.rotation || 0) - (b.rotation || 0)) < 1;
const asFilmed = c => c.type === 'video' && !!c.mediaId && !c.step && (c.motion || 'none') === 'none' && !['x', 'y', 'scale', 'rotation'].some(k => c.keyframes?.[k]?.length); // not moved or zoomed by anybody
export function closerAt(p, c, W, H) {
  if (p.settings.cutZoom === false || !asFilmed(c) || roleTrack(p, 'main')?.id !== c.trackId) return null;
  const f = p.clips.find(x => x.type === 'graphic' && !x.disabled && x.graphic?.draw?.face)?.graphic.draw.face; // where the drawings were told the face is, in percent
  if (H / W < 1.2 && !f) return null; // a wide video may well be a recording of a screen
  let near = false, was = null;
  for (const k of clipsOn(p, c.trackId)) {
    if (k.disabled) continue;
    const plain = asFilmed(k), on = was && plain && was.mediaId === k.mediaId && Math.abs(end(was) - k.start) < 0.05 && sameView(was.transform || {}, k.transform || {});
    if (!on || (k.transition?.type || 'cut') !== 'cut') near = false; // another picture, or a soft change: nothing hops
    else if (Math.abs((k.in || 0) - (was.in || 0) - was.duration * (was.speed || 1)) > 0.05) near = !near; // divided where nothing was taken out: it goes on as it was
    if (k === c) break;
    was = plain ? k : null;
  }
  return near ? { by: CLOSER, x: f ? clamp((f[0] + f[2] / 2) / 100, 0.2, 0.8) : ROUND[0], y: f ? clamp((f[1] + f[3] / 2) / 100, 0.1, 0.7) : ROUND[1] } : null;
}

// colour wheel puck → rgb offset vector
export function wheelRGB(w) {
  const r = Math.hypot(w.x, w.y), a = Math.atan2(-w.y, w.x);
  const k = r * 0.5;
  return [Math.cos(a) * k + w.m, Math.cos(a - 2.094) * k + w.m, Math.cos(a + 2.094) * k + w.m];
}

const rgb = (r, g, b) => `rgb(${clamp(Math.round(r), 0, 255)},${clamp(Math.round(g), 0, 255)},${clamp(Math.round(b), 0, 255)})`;

export function gradeFor(look, col) {
  let exp = col.exposure, con = col.contrast, sat = col.saturation, hue = col.hue, temp = col.temp, tint = col.tint, gray = 0, sepia = 0;
  const ov = [];
  switch (look) {
    case 'warm': temp += 0.3; sat *= 1.08; break;
    case 'cool': temp -= 0.32; con *= 1.04; break;
    case 'teal_orange': sat *= 1.18; con *= 1.08; ov.push({ m: 'soft-light', c: '#008f9a', a: 0.45 }, { m: 'soft-light', c: '#ff9a3c', a: 0.25 }); break;
    case 'bw': gray = 1; con *= 1.2; break;
    case 'film': sepia = 0.22; con *= 1.05; sat *= 0.92; ov.push({ m: 'screen', c: '#1c1410', a: 1 }); break;
    case 'vivid': sat *= 1.45; con *= 1.1; break;
    case 'faded': con *= 0.84; exp += 0.04; sat *= 0.85; ov.push({ m: 'screen', c: '#2e2e34', a: 1 }); break;
    case 'moody': exp -= 0.12; con *= 1.18; sat *= 0.78; temp -= 0.12; break;
  }
  if (Math.abs(temp) > 0.005) ov.push({ m: 'soft-light', c: temp > 0 ? '#ff8a2a' : '#2a7bff', a: Math.min(1, Math.abs(temp) * 0.9) });
  if (Math.abs(tint) > 0.005) ov.push({ m: 'soft-light', c: tint > 0 ? '#ff3bd0' : '#3bff6a', a: Math.min(1, Math.abs(tint) * 0.7) });
  const W = col.wheels || {};
  const isZero = w => !w || (Math.abs(w.x) < 1e-3 && Math.abs(w.y) < 1e-3 && Math.abs(w.m) < 1e-3);
  if (!isZero(W.lift)) {
    const v = wheelRGB(W.lift);
    if (v.some(x => x > 0)) ov.push({ m: 'screen', c: rgb(Math.max(0, v[0]) * 110, Math.max(0, v[1]) * 110, Math.max(0, v[2]) * 110), a: 1 });
    if (v.some(x => x < 0)) ov.push({ m: 'multiply', c: rgb(255 * (1 + Math.min(0, v[0]) * 0.5), 255 * (1 + Math.min(0, v[1]) * 0.5), 255 * (1 + Math.min(0, v[2]) * 0.5)), a: 1 });
  }
  if (!isZero(W.gamma)) { const v = wheelRGB(W.gamma); ov.push({ m: 'soft-light', c: rgb(128 + v[0] * 160, 128 + v[1] * 160, 128 + v[2] * 160), a: 1 }); }
  if (!isZero(W.gain)) { const v = wheelRGB(W.gain); ov.push({ m: 'overlay', c: rgb(128 + v[0] * 127, 128 + v[1] * 127, 128 + v[2] * 127), a: 0.7 }); }
  if (!isZero(W.offset)) { const v = wheelRGB(W.offset); exp += W.offset.m * 0.3; ov.push({ m: 'soft-light', c: rgb(128 + v[0] * 127, 128 + v[1] * 127, 128 + v[2] * 127), a: 0.8 }); }
  let filter = [['brightness', 1 + exp], ['contrast', con], ['saturate', sat]].filter(([, v]) => v.toFixed(3) !== '1.000').map(([k, v]) => `${k}(${v.toFixed(3)})`).join(' '); // what changes nothing is left out: without a graphics card it takes a long time all the same
  if (hue) filter += ` hue-rotate(${hue}deg)`;
  if (gray) filter += ` grayscale(${gray})`;
  if (sepia) filter += ` sepia(${sepia})`;
  return { filter: filter.trim() || 'none', ov };
}

let grainCanvas;
function grain() {
  if (grainCanvas) return grainCanvas;
  grainCanvas = document.createElement('canvas'); grainCanvas.width = grainCanvas.height = 256;
  const g = grainCanvas.getContext('2d'); const id = g.createImageData(256, 256);
  for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
  g.putImageData(id, 0, 0);
  return grainCanvas;
}

function wrap(ctx, words, maxW) {
  const lines = []; let cur = [];
  for (const w of words) {
    const test = [...cur, w].map(x => x.t).join(' ');
    if (cur.length && ctx.measureText(test).width > maxW) { lines.push(cur); cur = [w]; } else cur.push(w);
  }
  if (cur.length) lines.push(cur);
  return lines;
}
// "*word*" marks an accent word
function tokens(text, upper) {
  return String(text || '').split(/\s+/).filter(Boolean).map(t => {
    const acc = /^\*.+\*[.,!?:;]?$/.test(t);
    let s = t.replace(/\*/g, '');
    if (upper) s = s.toUpperCase();
    return { t: s, acc };
  });
}

// Element boxes for "draw to highlight": recorded only while collectHits() runs, in frame pixels.
let HITS = null;
export function collectHits(fn) { HITS = []; try { fn(); return HITS; } finally { HITS = null; } }
const hit = (kind, c, x, y, w, h, text = '') => { if (HITS) HITS.push({ kind, clipId: c.id, x, y, w, h, text }); };

// where a written scene sits in the video: a designed look opens, counts and closes differently
function scenePlace(p, c) {
  const all = p.clips.filter(x => x.type === 'scene' && x.trackId === c.trackId).sort((a, b) => a.start - b.start), i = all.indexOf(c);
  return { index: i + 1, count: all.length, first: i === 0, last: i > 1 && i === all.length - 1 };
}
export function drawScene(ctx, W, H, c, lt, p) {
  const st = STYLES[p.settings.style] || STYLES.dreamy;
  const sc = c.scene || {};
  if (st.paper) {
    const g = { kind: sc.kind || (sc.data?.length ? 'chart' : sc.points?.length ? 'points' : sc.stat ? 'stat' : 'statement'), kicker: sc.kicker, headline: sc.headline, dek: sc.sub, points: sc.points, stat: sc.stat, label: sc.label, data: sc.data, unit: sc.unit, unitPrefix: sc.unitPrefix, meta: sc.meta, number: sc.number, url: sc.url, button: sc.button, quote: sc.quote, name: sc.name, role: sc.role };
    hit('background', c, 0, 0, W, H);
    const T = themeFor(p, st), r = drawGraphic(ctx, W, H, g, lt, Math.max(0.1, c.duration), T, { static: true, capsOn: p.settings.captions?.on, ...scenePlace(p, c), hit: (x, y, w, h) => hit('headline', c, x, y, w, h, sc.headline) });
    return W >= H && !T.design ? r : null; // in square and wide the captions go below the page's text
  }
  const pal = sc.colors || st.palettes[(sc.pi || 0) % st.palettes.length];
  const d = Math.max(0.1, c.duration), prog = clamp(lt / d, 0, 1.3);
  const u = Math.min(W, H) / 1080;
  const seed = (sc.pi || 0) * 0.618;
  hit('background', c, 0, 0, W, H);
  // background
  ctx.save();
  const motion = sc.motion || 'push';
  const z = motion === 'push' ? 1 + 0.08 * prog : motion === 'pull' ? 1.1 - 0.08 * prog : 1.04;
  const px = motion === 'pan' ? lerp(-0.04, 0.04, prog) * W : 0;
  ctx.translate(W / 2 + px, H / 2); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2);
  const g = ctx.createLinearGradient(0, 0, W * 0.35, H);
  g.addColorStop(0, pal[0]); g.addColorStop(1, pal[1]);
  ctx.fillStyle = g; ctx.fillRect(-W * 0.1, -H * 0.1, W * 1.2, H * 1.2);
  const R = Math.max(W, H);
  ctx.globalCompositeOperation = st.light ? 'multiply' : 'screen';
  for (let i = 0; i < 3; i++) {
    const fx = (seed + i * 0.37) % 1, fy = (seed * 1.7 + i * 0.29) % 1;
    const bx = W * (0.15 + 0.7 * fx) + Math.sin(lt * 0.5 + i * 2.1) * W * 0.09;
    const by = H * (0.2 + 0.6 * fy) + Math.cos(lt * 0.4 + i * 1.3) * H * 0.07;
    const r = R * (0.32 + 0.12 * i);
    const rg = ctx.createRadialGradient(bx, by, 0, bx, by, r);
    const col = [pal[2], pal[1], pal[2]][i];
    rg.addColorStop(0, col + (st.light ? '40' : st.bright ? '50' : '99')); rg.addColorStop(1, col + '00');
    ctx.fillStyle = rg; ctx.fillRect(-W * 0.1, -H * 0.1, W * 1.2, H * 1.2);
  }
  ctx.globalCompositeOperation = 'source-over';
  if (p.settings.style === 'energetic') {
    ctx.globalAlpha = 0.12; ctx.strokeStyle = '#fff'; ctx.lineWidth = 18 * u;
    for (let i = -4; i < 12; i++) { ctx.beginPath(); const x = i * 220 * u + ((lt * 120 * u) % (220 * u)); ctx.moveTo(x, 0); ctx.lineTo(x - H * 0.5, H); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  if (st.grain) {
    ctx.save(); ctx.globalAlpha = st.grain; ctx.globalCompositeOperation = 'overlay';
    const gc = grain(); const ox = Math.floor(Math.random() * 256), oy = Math.floor(Math.random() * 256);
    ctx.fillStyle = ctx.createPattern(gc, 'repeat'); ctx.translate(-ox, -oy); ctx.fillRect(0, 0, W + 256, H + 256);
    ctx.restore();
  }
  if (!st.light) {
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.5)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }
  if (st.letterbox && W > H) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H * 0.07); ctx.fillRect(0, H * 0.93, W, H * 0.07); }

  // text block
  const layout = sc.layout || 'center';
  const head = tokens(sc.headline, st.upper);
  const chars = head.reduce((n, w) => n + w.t.length + 1, 0);
  let fs = u * (layout === 'big' ? 150 : 112) * (W > H ? 0.9 : 1);
  if (chars > 32) fs *= 0.82; if (chars > 60) fs *= 0.78;
  const maxW = W * (W > H ? 0.72 : 0.84);
  ctx.font = `${st.weight} ${fs}px ${st.font}`;
  const lines = wrap(ctx, head, maxW);
  const subFs = fs * 0.36;
  ctx.font = `500 ${subFs}px Inter, sans-serif`;
  const subLines = sc.sub ? wrap(ctx, tokens(sc.sub, false), maxW * 0.95) : [];
  const emojiH = sc.emoji ? fs * 1.5 : 0;
  const kickerH = sc.kicker ? subFs * 2.2 : 0;
  const blockH = emojiH + kickerH + lines.length * fs * 1.08 + (subLines.length ? subFs * 0.8 + subLines.length * subFs * 1.35 : 0);
  const capsOn = p.settings.captions?.on && W <= H;
  const midY = capsOn ? H * 0.4 : H / 2;
  let y = layout === 'bottom' ? H * (capsOn ? 0.62 : 0.9) - blockH : layout === 'top' ? H * 0.14 : Math.max(H * 0.06, midY - blockH / 2);
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const cx = W / 2;
  if (sc.emoji) {
    const a = easeOut(clamp(lt / 0.35, 0, 1));
    ctx.save(); ctx.translate(cx, y + fs * 0.6); ctx.scale(0.5 + 0.5 * a, 0.5 + 0.5 * a); ctx.globalAlpha = a;
    ctx.font = `${fs * 1.1}px "Apple Color Emoji","Segoe UI Emoji",sans-serif`; ctx.textBaseline = 'middle';
    ctx.fillText(sc.emoji, 0, 0); ctx.restore(); hit('emoji', c, cx - fs * 0.8, y, fs * 1.6, emojiH, sc.emoji); y += emojiH;
  }
  if (sc.kicker) {
    const a = clamp((lt - 0.05) / 0.3, 0, 1);
    ctx.save(); ctx.globalAlpha = a; ctx.font = `800 ${subFs * 0.85}px Inter, sans-serif`;
    const kt = String(sc.kicker).toUpperCase(); const kw = ctx.measureText(kt).width + subFs * 1.4;
    ctx.fillStyle = st.accent; ctx.beginPath(); ctx.roundRect(cx - kw / 2, y, kw, subFs * 1.5, subFs * 0.75); ctx.fill();
    ctx.fillStyle = st.light ? '#fff' : (st.accent === '#111111' ? '#fff' : '#111'); ctx.textBaseline = 'middle';
    ctx.fillText(kt, cx, y + subFs * 0.78); ctx.restore(); hit('kicker', c, cx - kw / 2, y, kw, subFs * 1.5, sc.kicker); y += kickerH;
  }
  ctx.font = `${st.weight} ${fs}px ${st.font}`;
  let wi = 0, headW = 0;
  const headY = y;
  const speed = 0.075 * (st.pace || 1);
  for (const line of lines) {
    const widths = line.map(w => ctx.measureText(w.t).width);
    const space = ctx.measureText(' ').width;
    const total = widths.reduce((a, b) => a + b, 0) + space * (line.length - 1);
    let x = cx - total / 2;
    headW = Math.max(headW, total);
    line.forEach((w, i) => {
      const tw = 0.1 + wi * speed;
      const a = clamp((lt - tw) / 0.28, 0, 1);
      if (a > 0) {
        const e = easeOut(a);
        ctx.save(); ctx.globalAlpha = a; ctx.textAlign = 'left';
        if (st.glow) { ctx.shadowColor = w.acc ? st.accent : pal[2]; ctx.shadowBlur = 40 * u; }
        else if (st.bright && w.acc) { /* dark accent words on bright palettes need no shadow */ }
        else if (!st.light) { ctx.shadowColor = st.bright ? 'rgba(0,0,0,.45)' : 'rgba(0,0,0,.35)'; ctx.shadowBlur = (st.bright ? 30 : 24) * u; ctx.shadowOffsetY = 6 * u; }
        ctx.fillStyle = w.acc ? st.accent : st.text;
        ctx.fillText(w.t, x, y + (1 - e) * fs * 0.35);
        ctx.restore();
      }
      x += widths[i] + space; wi++;
    });
    y += fs * 1.08;
  }
  if (lines.length) hit('headline', c, cx - headW / 2, headY, headW, y - headY, sc.headline);
  if (subLines.length) {
    y += subFs * 0.8;
    ctx.font = `500 ${subFs}px Inter, sans-serif`;
    const subW = Math.max(...subLines.map(l => ctx.measureText(l.map(w => w.t).join(' ')).width));
    hit('sub', c, cx - subW / 2, y, subW, subLines.length * subFs * 1.35, sc.sub);
    const a = clamp((lt - (0.25 + wi * speed)) / 0.4, 0, 1);
    ctx.save(); ctx.globalAlpha = a * 0.88; ctx.fillStyle = st.text; ctx.font = `500 ${subFs}px Inter, sans-serif`;
    for (const l of subLines) { ctx.fillText(l.map(w => w.t).join(' '), cx, y + (1 - easeOut(a)) * subFs * 0.5); y += subFs * 1.35; }
    ctx.restore();
  }
}

export function drawTitle(ctx, W, H, c, lt, p) {
  const tx = c.text || {}; const u = Math.min(W, H) / 1080; const d = c.duration;
  const st = STYLES[p.settings.style] || STYLES.dreamy;
  const kt = st.kit?.title || null; // a client style can set how every title looks (colour, outline)
  const fs = (tx.size || kt?.size || 72) * u;
  const anim = tx.anim || 'pop';
  const ain = clamp(lt / 0.3, 0, 1), aout = clamp((d - lt) / 0.25, 0, 1);
  let alpha = anim === 'none' ? 1 : Math.min(ain, aout), sc = 1, dx = 0;
  if (anim === 'pop') sc = 0.85 + 0.15 * easeOut(ain);
  if (anim === 'slide') dx = (1 - easeOut(ain)) * -W * 0.1;
  let content = String(tx.content || '');
  if (anim === 'type') content = content.slice(0, Math.floor(content.length * clamp(lt / Math.min(1.2, d * 0.5), 0, 1)));
  const font = tx.font || st.font;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${tx.weight || kt?.weight || 800} ${fs}px ${font}`;
  ctx.textBaseline = 'middle';
  const lead = fs * (tx.leading || kt?.leading || 1.15);
  const lower = tx.layout === 'lower';
  const x = lower ? W * 0.07 : W / 2, y = (tx.y ?? (lower ? 0.82 : 0.2)) * H;
  ctx.translate(x + dx, y); ctx.scale(sc, sc);
  ctx.textAlign = lower ? 'left' : 'center';
  const lines = content.split('\n');
  const lw = Math.max(...lines.map(l => ctx.measureText(l).width));
  { const pad = fs * 0.45, h = lines.length * lead + pad; hit('title', c, (lower ? x - pad : x - lw / 2 - pad) + dx, y - h / 2, lw + pad * 2, h, content); }
  if (tx.bg && tx.bg !== 'none') {
    const pad = fs * 0.45, h = lines.length * lead + pad;
    ctx.fillStyle = tx.bgColor || (lower ? st.accent : 'rgba(0,0,0,.55)');
    ctx.beginPath(); ctx.roundRect(lower ? -pad : -lw / 2 - pad, -h / 2, lw + pad * 2, h, tx.bg === 'pill' ? h / 2 : fs * 0.18); ctx.fill();
  } else {
    if (kt?.shadow !== false) { ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 20 * u; }
    const oc = tx.outline ?? kt?.outline, ow = (tx.outlineWidth ?? kt?.width ?? 0) * u;
    if (oc && oc !== 'none' && ow > 0) {
      ctx.lineJoin = 'round'; ctx.lineWidth = ow; ctx.strokeStyle = oc;
      lines.forEach((l, i) => ctx.strokeText(l, 0, (i - (lines.length - 1) / 2) * lead));
      ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
    }
  }
  const ink = tx.color || kt?.color || '#ffffff', ink2 = tx.color2 || (tx.color ? null : kt?.line2); // a style can colour the second line
  lines.forEach((l, i) => { ctx.fillStyle = i === 1 && ink2 ? ink2 : ink; ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * lead); });
  ctx.restore();
}

export function drawCaption(ctx, W, H, c, lt, p, pos = {}) {
  const { style = 'bold', size = 1, up = 0, y: own } = p.settings.captions || {}; pos = { ...pos, capY: c.text?.y ?? own ?? pos.capY, size, up }; // size, up: what they asked for in the chat (js/ai.js)
  if (style === 'block') {
    const T = themeFor(p, STYLES[p.settings.style]); if (pos.fade === 0) return; ctx.save(); ctx.globalAlpha *= pos.fade ?? 1;
    const b = T?.cap?.shape === 'glow' ? drawGlowCaption(ctx, W, H, c.text?.content, lt, T, p.settings.keywords, pos) : drawBlockCaption(ctx, W, H, c.text?.content, lt, T, { ...pos, wrap: pos.wrap || size > 1.01, keywords: p.settings.keywords });
    ctx.restore();
    if (b) hit('caption', c, b.x, b.y, b.w, b.h, c.text?.content || '');
    return;
  }
  if (CAPTION_THEMES[style]) {
    const b = drawThemedCaption(ctx, W, H, style, c.text?.content, lt, c.duration, themeFor(p, STYLES[p.settings.style]), p.settings.keywords, pos);
    if (b) hit('caption', c, b.x, b.y, b.w, b.h, c.text?.content || '');
    return;
  }
  const u = Math.min(W, H) / 1080;
  const words = String(c.text?.content || '').split(/\s+/).filter(Boolean);
  if (!words.length) return;
  const n = words.length, active = Math.min(n - 1, Math.floor((lt / c.duration) * n));
  const pop = 0.85 + 0.15 * easeOut(clamp(lt / 0.12, 0, 1));
  const upper = style !== 'minimal';
  const fs = (style === 'minimal' ? 54 : 78) * u * (W > H ? 0.85 : 1) * size;
  ctx.save();
  ctx.font = `${style === 'minimal' ? 600 : 900} ${fs}px Inter, "Arial Black", sans-serif`;
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const ws = words.map(w => (upper ? w.toUpperCase() : w));
  const widths = ws.map(w => ctx.measureText(w).width), space = ctx.measureText(' ').width;
  const wide = (a, b) => widths.slice(a, b).reduce((x, w) => x + w, 0) + space * (b - a - 1), most = (pos.capW ?? 1) * W, mid = (pos.capX ?? 0.5) * W;
  let cut = 0; // subtitles that were made bigger get a second line instead of shrinking back
  if (size > 1.01 && n > 1 && wide(0, n) + fs * 0.6 > most) for (let i = 1, best = Infinity; i < n; i++) { const w = Math.max(wide(0, i), wide(i, n)); if (w < best) { best = w; cut = i; } }
  const rows = cut ? [[0, cut], [cut, n]] : [[0, n]], total = Math.max(...rows.map(r => wide(...r))), room = most / Math.max(1, total + fs * 0.6), lh = fs * 1.24, tall = fs * 1.5 + lh * (rows.length - 1);
  const y = capLine((pos.capY ?? (W > H ? 0.84 : 0.72)) * H, tall / 2, H, up);
  hit('caption', c, W / 2 - total / 2 - fs * 0.3, y - tall / 2, total + fs * 0.6, tall, words.join(' '));
  ctx.translate(mid, y); ctx.scale(pop * Math.min(1, room), pop * Math.min(1, room));
  let x = 0;
  if (style === 'minimal') {
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.beginPath(); ctx.roundRect(-total / 2 - fs * 0.4, -tall / 2, total + fs * 0.8, tall, fs * 0.2); ctx.fill();
  }
  ctx.translate(0, -lh * (rows.length - 1) / 2);
  ws.forEach((w, i) => {
    const on = i === active, row = rows.findIndex(r => r[0] === i); if (row >= 0) { x = -wide(...rows[row]) / 2; if (row) ctx.translate(0, lh); }
    if (style === 'karaoke' && on) { ctx.fillStyle = '#7c3aed'; ctx.beginPath(); ctx.roundRect(x - fs * 0.15, -fs * 0.62, widths[i] + fs * 0.3, fs * 1.24, fs * 0.2); ctx.fill(); }
    if (style === 'bold' || style === 'karaoke') { ctx.lineJoin = 'round'; ctx.lineWidth = fs * 0.16; ctx.strokeStyle = '#000'; ctx.strokeText(w, x, 0); }
    if (style === 'neon' && pos.ground && contrast('#FFFFFF', pos.ground) < 4) { ctx.lineJoin = 'round'; ctx.lineWidth = fs * 0.3; ctx.strokeStyle = '#14101F'; ctx.strokeText(w, x, 0); }
    if (style === 'neon') { ctx.shadowColor = on ? '#ff2bd6' : '#00f0ff'; ctx.shadowBlur = 30 * u; }
    ctx.fillStyle = style === 'bold' && on ? '#ffe14d' : style === 'neon' && on ? '#ff8bf0' : '#fff';
    ctx.fillText(w, x, 0);
    ctx.shadowBlur = 0;
    x += widths[i] + space;
  });
  ctx.restore();
}

function drawCover(ctx, src, sw, sh, W, H) {
  if (!sw || !sh) return;
  const s = Math.max(W / sw, H / sh);
  ctx.drawImage(src, (W - sw * s) / 2, (H - sh * s) / 2, sw * s, sh * s);
}
// A client style can show footage in a card over a blurred, dimmed copy of itself (kit.stage). crop = the part of the
// source shown in the card, as fractions [x, y, w, h]; without one the middle of the picture is used.
function drawStaged(ctx, src, sw, sh, W, H, stage, crop, small) {
  if (!sw || !sh) return;
  const u = Math.min(W, H) / 1080;
  if (stage.paper) { ctx.save(); ctx.fillStyle = stage.tint || '#EDEBE4'; ctx.fillRect(0, 0, W, H); ctx.restore(); paperGrid(ctx, W, H, u, stage.grid); }
  else {
    const sc = small._ctx; sc.clearRect(0, 0, small.width, small.height); drawCover(sc, src, sw, sh, small.width, small.height);
    ctx.save(); ctx.fillStyle = stage.tint || '#0E1116'; ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.globalAlpha = 1 - (stage.strength ?? 0.5); ctx.filter = `blur(${Math.round(14 * u)}px)`;
    ctx.drawImage(small, -W * 0.04, -H * 0.04, W * 1.08, H * 1.08); // a little oversize: blurred edges would show the tint
    ctx.filter = 'none'; ctx.globalAlpha = 1; ctx.fillStyle = `rgba(0,0,0,${stage.dim})`; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
  const x = stage.card[0] * W, y = stage.card[1] * H, w = stage.card[2] * W, h = stage.card[3] * H, ar = w / h, r = stage.radius * u;
  let px = 0, py = 0, pw = sw, ph = sh;
  if (Array.isArray(crop) && crop.length === 4 && crop[2] > 0 && crop[3] > 0) { px = crop[0] * sw; py = crop[1] * sh; pw = Math.min(crop[2] * sw, sw - px); ph = Math.min(crop[3] * sh, sh - py); }
  if (pw / ph > ar) { const nw = ph * ar; px += (pw - nw) / 2; pw = nw; } else { const nh = pw / ar; py += (ph - nh) / 2; ph = nh; }
  const b = (stage.border || 0) * u; // a print: the border sits outside the picture
  ctx.save(); ctx.shadowColor = stage.paper ? 'rgba(40,30,10,.3)' : 'rgba(0,0,0,.5)'; ctx.shadowBlur = (stage.paper ? 22 : 40) * u; ctx.shadowOffsetY = (stage.paper ? 8 : 12) * u; ctx.fillStyle = b ? stage.borderColor : '#000'; ctx.beginPath(); ctx.roundRect(x - b, y - b, w + 2 * b, h + 2 * b, r); ctx.fill(); ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, b ? 0 : r); ctx.clip(); ctx.drawImage(src, px, py, pw, ph, x, y, w, h); ctx.restore();
  if (stage.tape) { // a strip of tape across each top corner
    const tw = 96 * u, th = 30 * u;
    for (const [cx, cy, rot] of [[x - b, y - b, -0.62], [x + w + b, y - b, 0.62]]) { ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.globalAlpha = 0.85; ctx.fillStyle = stage.tape; ctx.shadowColor = 'rgba(40,30,10,.18)'; ctx.shadowBlur = 5 * u; ctx.fillRect(-tw / 2, -th / 2, tw, th); ctx.restore(); }
  }
}
function drawOffline(ctx, W, H, name) {
  ctx.fillStyle = '#5a0f12'; ctx.fillRect(0, 0, W, H);
  const u = Math.min(W, H) / 1080;
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${60 * u}px Inter, sans-serif`; ctx.fillText(word('Media Offline'), W / 2, H / 2 - 30 * u);
  ctx.font = `400 ${32 * u}px Inter, sans-serif`; ctx.fillText(name || '', W / 2, H / 2 + 40 * u);
}

export class Engine {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'engine-canvas';
    this.ctx = this.canvas.getContext('2d');
    this.t = 0; this.playing = false; this.scale = 0.5; this.loop = false;
    this.els = {}; this.want = new Set(); this.imgs = {}; this.layers = {};
    fontsReady.then(() => this.draw()); bus.on('fonts', () => this.draw()); bus.on('drawn', () => { if (!this.playing) this.draw(); });
    this.music = new MusicPlayer();
    this.timeFns = new Set(); this.stateFns = new Set();
    this.trackGains = {}; this.analysers = {};
    this.lead = {}; this.drag = DRAG; // seconds, see pace()
    // who places the sound on the sound card's clock: an export (placed), playing in the app (live), and which of the two is at work (sound)
    this.placed = this.sound = null; this.live = this.liveSound();
    this.film = null; // an export picture by picture (js/frames.js): it hands over the pictures of the clips, and no player is used
    this._held = {}; this.missed = 0; // the last picture shown of each track · how often one was not there in time
  }
  liveSound() { return new Live(id => mediaStore.get(id), id => this.trackGain(id)); }
  onTime(fn) { this.timeFns.add(fn); return () => this.timeFns.delete(fn); }
  onState(fn) { this.stateFns.add(fn); return () => this.stateFns.delete(fn); }
  emitTime() { this.timeFns.forEach(f => f(Math.max(0, this.t))); }
  emitState() { this.stateFns.forEach(f => f(this.playing)); }

  setProject(p) {
    if (this.p !== p) { this.pause(); for (const id in this.els) this.close(id); this._held = {}; this.t = 0; this.lead = {}; this.drag = DRAG; this.live.rest(); this.live = this.liveSound(); }
    this.p = p; this.resize(); this.refresh();
  }
  resize(scale = this.scale) {
    this.scale = scale;
    const { w, h } = canvasSize(this.p);
    const cw = Math.round(w * scale), ch = Math.round(h * scale);
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; for (const k in this.layers) this.layers[k].width = this.layers[k].height = 0; this.layers = {}; } // a phone has little room for canvases
  }
  attach(container) { if (container && this.canvas.parentNode !== container) container.appendChild(this.canvas); this.draw(); }
  duration() { return this.p ? timelineDuration(this.p) : 0; }
  refresh() { // after project changes
    if (!this.p) return;
    this.resize();
    const ids = new Set(this.p.clips.map(c => c.id));
    for (const id in this.els) if (!ids.has(id)) this.close(id);
    this.t = clamp(this.t, 0, Math.max(0, this.duration()));
    this.updateMix(); (this.placed || this.sound)?.take(this.p.clips); this.sync(); this.draw(); this.prepare();
  }
  // Reads the sound that comes next while nothing plays, so that it is there at the tap on play
  prepare() {
    clearTimeout(this._prepare); if (!LIVE || this.placed || this.playing || this.film) return;
    this._prepare = setTimeout(async () => {
      const live = this.live; if (!this.p || this.playing || this.placed || this.film) return;
      await this.look();
      if (this.live !== live || this.playing || this.placed) return;
      this.sync(); for (const [id] of this.players('AUDIO')) if (!this.want.has(id)) this.close(id); // not needed any more
    }, 120);
  }
  look() { const p = this.p; return this.live.look(p.clips.filter(c => c.type === 'audio' && mediaURL[c.mediaId]), id => mediaOf(p, id)?.duration || Infinity, this.t >= this.duration() - 0.01 ? 0 : this.t); }

  // ---------- audio ----------
  ensureAudio() {
    if (this.ac) { if (!['running', 'closed'].includes(this.ac.state)) this.ac.resume().catch(() => {}); return this.ac; } // an iPhone says “interrupted” after a call or a sleep
    const make = o => new (window.AudioContext || window.webkitAudioContext)(o); let ac = make();
    if (ac.sampleRate < 44100) { ac.close().catch(() => {}); ac = make({ sampleRate: 48000 }); } // wireless headphones during a call: at their low rate Chrome's export came out empty
    this.ac = ac;
    this.master = ac.createGain();
    this.masterAnalyser = ac.createAnalyser(); this.masterAnalyser.fftSize = 1024;
    this.master.connect(this.masterAnalyser); this.masterAnalyser.connect(ac.destination);
    this.recordDest = ac.createMediaStreamDestination();
    this.master.connect(this.recordDest);
    return ac;
  }
  trackGain(id) {
    const ac = this.ensureAudio();
    if (!this.trackGains[id]) {
      const g = ac.createGain(), an = ac.createAnalyser(); an.fftSize = 512;
      g.connect(an); an.connect(this.master);
      this.trackGains[id] = g; this.analysers[id] = an;
    }
    return this.trackGains[id];
  }
  updateMix() {
    if (!this.ac || !this.p) return;
    const aud = this.p.tracks.filter(t => t.kind === 'audio');
    const anySolo = aud.some(t => t.solo);
    for (const t of aud) {
      const v = t.mute || (anySolo && !t.solo) ? 0 : (t.volume ?? 1);
      this.trackGain(t.id).gain.setTargetAtTime(v, this.ac.currentTime, 0.02);
    }
    if (this.master) this.master.gain.setTargetAtTime(this.p.masterVolume ?? 1, this.ac.currentTime, 0.02);
  }
  level(id) { // 0..1 RMS for meters
    const an = id === 'master' ? this.masterAnalyser : this.analysers[id];
    if (!an) return 0;
    const a = (this._buf ||= new Float32Array(1024)); an.getFloatTimeDomainData(a.subarray(0, an.fftSize));
    let s = 0; for (let i = 0; i < an.fftSize; i++) s += a[i] * a[i];
    return Math.sqrt(s / an.fftSize);
  }

  // How many players may be open, of pictures and of sound each. A cut needs its player ahead of time, but a player of a 4K
  // clip takes some 200 MB: with one for every cut a phone runs out of memory and throws the whole page away. So a player
  // that is done with its cut goes on to a later one.
  most() { return !PHONE ? 5 : this.p.media.some(m => m.type === 'video' && m.width * m.height > 4e6) ? 2 : 3; }
  players(tag) { return Object.entries(this.els).filter(([, r]) => r.el.tagName === tag); }
  // The player of a clip. must: open one even when there are enough and all are busy.
  elFor(c, must = true) {
    if (this.els[c.id]) return this.els[c.id];
    const url = mediaURL[c.mediaId]; if (!url) return null;
    const tag = c.type === 'audio' ? 'AUDIO' : 'VIDEO', all = this.players(tag); let rec = null;
    if (all.length >= this.most()) {
      const idle = all.filter(([id]) => !this.want.has(id)), old = idle.find(([, r]) => r.mediaId === c.mediaId) || idle[0];
      if (old) { delete this.els[old[0]]; rec = old[1]; rec.el.pause(); rec.early = null; if (rec.mediaId !== c.mediaId) this.keep(rec.el); } else if (!must) return null;
    }
    rec ||= this.newPlayer(tag);
    if (rec.mediaId !== c.mediaId) { rec.mediaId = c.mediaId; rec.el.src = url; }
    this.els[c.id] = rec;
    if (tag === 'AUDIO') this.route(c, rec);
    return rec;
  }
  newPlayer(tag) {
    const el = document.createElement(tag), rec = { el, off: 0 };
    el.preload = 'auto'; el.playsInline = true;
    if (tag === 'VIDEO') { el.muted = true; el.addEventListener('seeked', () => !this.playing && this.draw()); el.addEventListener('loadeddata', () => this.draw()); }
    el.addEventListener('error', () => rec.mediaId && this.renew(rec.mediaId, el));
    return rec;
  }
  close(id) {
    const rec = this.els[id]; delete this.els[id]; if (!rec) return;
    this.keep(rec.el); rec.mediaId = null; rec.g?.disconnect(); rec.el.pause(); rec.el.removeAttribute('src'); rec.el.load(); // gives its memory back at once
    for (const k in this._held) if (this._held[k] === rec.el) delete this._held[k];
  }
  // A player that is moved has no picture for a moment, on a slow computer for a second and more. When its last one is what a track
  // shows, a copy stays there until the next has come.
  keep(el) {
    for (const k in this._held) {
      if (this._held[k] !== el || el.readyState < 2 || !el.videoWidth || this.film) continue;
      const s = Math.min(1, Math.max(this.canvas.width, this.canvas.height) / Math.max(el.videoWidth, el.videoHeight)), c = (this._kept ||= {})[k] ||= document.createElement('canvas');
      c.width = c.videoWidth = Math.round(el.videoWidth * s); c.height = c.videoHeight = Math.round(el.videoHeight * s); c.readyState = 4;
      try { c.getContext('2d', { alpha: false }).drawImage(el, 0, 0, c.width, c.height); this._held[k] = c; } catch { /* then it shows its still */ }
    }
  }
  move(rec, to) { this.keep(rec.el); try { rec.el.currentTime = to; } catch {} }
  // what stands for the picture of a clip at this moment: a player, or what the export has decoded → or null while there is none
  picture(c) { const el = this.film ? this.film.of(c) : this.els[c.id]?.el; return el && el.readyState >= 2 ? el : null; }
  // A phone lets a player start by itself only after a tap has started it once. So all that will be needed are started with
  // the tap on play (and stopped again at once), or the later cuts would have no sound.
  unlock() {
    if (!this.p) return;
    for (const [tag, type] of [['AUDIO', 'audio'], ['VIDEO', 'video']]) {
      const cuts = this.p.clips.filter(c => c.type === type && !c.disabled && mediaURL[c.mediaId] && !this.sound?.has(c)), need = Math.min(this.most(), cuts.length);
      for (let n = this.players(tag).length; n < need; n++) { const rec = this.els['spare ' + tag + n] = this.newPlayer(tag); rec.mediaId = cuts[0].mediaId; rec.el.src = mediaURL[rec.mediaId]; }
      for (const [, r] of this.players(tag)) if (r.el.paused) { r.el.play().catch(() => {}); r.el.pause(); }
    }
  }
  // A clip that stopped playing because its address died: the players of it are made again with a new one.
  async renew(id, el) {
    if (!Object.values(this.els).some(r => r.el === el) || !await renewMedia(id) || !this.p) return;
    for (const k in this.els) if (this.els[k].mediaId === id) this.close(k);
    delete this.imgs[id]; this.sync(); this.draw();
  }
  route(c, rec) {
    if (!this.ac || (rec.g && rec.track === c.trackId)) return;
    try {
      if (rec.g) rec.g.disconnect(); else { rec.g = this.ac.createGain(); this.ac.createMediaElementSource(rec.el).connect(rec.g); }
      rec.g.connect(this.trackGain(c.trackId)); rec.track = c.trackId;
    } catch (e) { console.warn(e); }
  }
  // The time to show. At the very end of the edit nothing is on screen, so a stopped
  // player holds the last frame instead of going black.
  viewT() {
    const d = this.duration();
    return Math.max(0, !this.playing && d > 0 && this.t >= d - 1e-6 ? d - 1 / (this.p.settings.fps || 30) : this.t);
  }
  sync() {
    if (!this.p || this.film) return;
    const t = this.playing && this.t < 0 ? this.t : this.viewT(), later = [], now = [], early = new Set(), rate = this.rate || 1, own = this.playing ? this.sound : this.placed || this.live, lead = own ? this.lead[this.way()] : Math.max(0, this.lead.live - this.drag);
    for (const c of this.p.clips) {
      if (c.disabled || own?.has(c)) continue;
      if (this.playing && isDrawn(c) && c.start > t && c.start - t < 1.6) warm(c.graphic.draw, c.in || 0, 1); // the pictures of the next part, before it begins
      if (c.type !== 'video' && c.type !== 'audio' && !(c.type === 'graphic' && c.mediaId && mediaOf(this.p, c.mediaId)?.type === 'video')) continue;
      if (t >= c.start && t < end(c)) now.push(c); else if (c.start > t && c.start - t < SOON) later.push(c);
    }
    // a transition still shows the end of the shot before
    const fades = now.filter(c => c.type === 'video' && c.transition?.type && c.transition.type !== 'cut' && t - c.start < c.transition.duration).map(c => this.p.clips.find(x => x.type === 'video' && x.trackId === c.trackId && Math.abs(end(x) - c.start) < 0.05)).filter(Boolean);
    this.want = new Set([...now, ...fades].map(c => c.id));
    for (const c of now) {
      const rec = this.elFor(c); if (!rec) continue; const el = rec.el;
      if (c.type === 'audio' && this.ac) { this.route(c, rec); if (rec.g) rec.g.gain.value = c.volume ?? 1; }
      const target = c.in + (t - c.start) * (c.speed || 1), fast = (c.speed || 1) * rate;
      el.playbackRate = fast * (this.playing ? this.pace(rec, c, t, target, fast) : 1);
      if (this.playing) {
        if (el.paused) {
          if (Math.abs(el.currentTime - target) > 0.05) { rec.early = null; this.move(rec, target); } // a cued clip is already on its frame: seeking again would blank it
          else if (c.start > 0.01 && t - c.start < 0.1 && el.readyState >= 3 && !el.seeking) this.watch(rec, c.start - t);
          el.play().catch(() => {}); rec.moved = performance.now();
        }
        else this.fetch(rec, target, fast);
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - target) > 0.02) this.move(rec, target);
      }
    }
    // cue up the clips that start in the next few seconds: load them and park them on their first frame, so a cut shows the
    // new shot at once instead of a black frame while the file seeks. The nearest first, as many as there are players for.
    later.sort((a, b) => a.start - b.start);
    for (const audio of [false, true]) {
      const showing = now.filter(c => (c.type === 'audio') === audio).every(c => { const el = this.els[c.id]?.el; return !el || (el.readyState >= 2 && !el.seeking); }); // until then the last shot's player holds its picture
      for (const c of later) {
        if ((c.type === 'audio') !== audio) continue;
        const rec = this.els[c.id] || (showing ? this.elFor(c, false) : null); if (!rec) break;
        this.want.add(c.id); const el = rec.el;
        if (!audio && this.playing && c.start - t <= lead * rate && el.readyState >= 3 && !el.seeking && (rec.early || Math.abs(el.currentTime - c.in) <= 0.05)) { // under way already when the cut comes
          if (el.paused) { this.watch(rec, c.start - t); el.playbackRate = (c.speed || 1) * rate; el.play().catch(() => {}); }
          early.add(c.id); continue;
        }
        rec.early = null; if (!el.paused) el.pause();
        if (el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - c.in) > 0.03) this.move(rec, c.in);
      }
    }
    for (const tag of ['VIDEO', 'AUDIO']) {
      const all = this.players(tag); let over = all.length - this.most();
      for (const [id, r] of all) if (!this.want.has(id)) { if (over-- > 0) this.close(id); else if (!r.el.paused) r.el.pause(); } else if (!r.el.paused && !early.has(id) && !now.some(c => c.id === id)) r.el.pause();
    }
  }
  // A player that is far from where it should be is moved there. In Safari's engine that takes a while each time, so it would be late again,
  // and be moved again, without end. It is therefore aimed ahead by as much as it was late the last time, and gets a moment to settle.
  fetch(rec, target, fast) {
    const el = rec.el, off = (target - el.currentTime) / fast, now = performance.now(); if (Math.abs(off) <= 0.3) return;
    if (!this.placed && Math.abs(off) < 1.5) {
      if (el.seeking || now - (rec.moved || 0) < 700 || (el.tagName === 'VIDEO' && rec.off)) return; // or it is catching up already, see pace()
      rec.cost = clamp((rec.cost || 0) + off, 0, 1);
    }
    this.move(rec, target + (this.placed ? 0 : (rec.cost || 0) * fast)); rec.moved = now;
  }
  // A picture player shows its first new frame only a moment after it is told to play, so at every cut the picture would run behind the
  // sound. It is therefore told that much earlier (this.lead), and as the players of the sound are late too (this.drag), only by so much
  // that the two go together. Both are learned from how late the ones before were (rec.early), the lead for playing and for an export
  // apart. When the sound is on the sound card's clock and so never late, a picture that is far off all the same runs a little faster or
  // slower until it is right again: that takes a second or so. → its pace
  pace(rec, c, t, target, fast) {
    const el = rec.el, since = t - c.start, picture = el.tagName === 'VIDEO'; if (el.paused || el.seeking || since < 0.15) { rec.off = 0; return 1; }
    const late = picture && rec.early && rec.shown != null ? (target - rec.shown) / fast - SHOWS : (target - el.currentTime) / fast - (picture ? SAYS : 0);
    if (rec.early && since < 0.7) rec.early.push(late);
    else if (rec.early) {
      const a = rec.early.sort((x, y) => x - y), mid = a[a.length >> 1], learn = (was, is) => was + clamp((is - was) * 0.6, -0.05, 0.09); rec.early = null;
      if (a.length < 4) ; else if (picture) this.lead[this.way()] = clamp(learn(this.lead[this.way()], rec.led + mid), 0, 0.25); else this.drag = clamp(learn(this.drag, mid), 0, 0.3);
    }
    if (picture && this.sound && since > 0.7 && end(c) - t > (!this.placed && Math.abs(late) > 0.3 ? 1.5 : 3) && Math.abs(late) > 0.12) rec.off = Math.sign(late); else if (rec.off * late < 0.02) rec.off = 0;
    return 1 + rec.off * 0.3;
  }
  way() { return this.placed ? 'out' : 'live'; }
  // Watches how a player starts; led: how many seconds before its cut. One of pictures reports which it shows (rec.shown: second of the clip).
  watch(rec, led) {
    const el = rec.el; rec.early = []; rec.led = led; rec.shown = null; if (el.tagName !== 'VIDEO' || !el.requestVideoFrameCallback) return;
    const on = (_, m) => { rec.shown = m.mediaTime; rec.asked = rec.early ? el.requestVideoFrameCallback(on) : 0; };
    el.cancelVideoFrameCallback(rec.asked || 0); rec.asked = el.requestVideoFrameCallback(on);
  }
  musicClip() {
    const mt = roleTrack(this.p, 'music');
    return mt && this.p.settings.music?.on ? this.p.clips.find(c => c.trackId === mt.id && c.type === 'music') : null;
  }
  startMusic() {
    this.music.stop();
    const mc = this.musicClip(); if (!mc || !this.ac) return;
    if (this.t >= end(mc)) return;
    if (!this.musicGain) this.musicGain = this.ac.createGain();
    this.musicGain.disconnect(); this.musicGain.connect(this.trackGain(mc.trackId));
    this.music.start(this.ac, this.musicGain, this.t - mc.start + (this.placed ? 0.06 : 0), this.p.settings.music, mc.duration); // it plays 0.06 s after it is asked to
  }
  musicEnvelope() {
    const mc = this.musicClip(); if (!mc || !this.musicGain) return;
    const lt = this.t - mc.start;
    const fade = clamp(lt / 0.8, 0, 1) * clamp((mc.duration - lt) / 1.5, 0, 1);
    this.musicGain.gain.setTargetAtTime((this.p.settings.music.volume ?? 0.6) * (mc.volume ?? 1) * fade * musicLevel(this.p.settings.music, this.t), this.ac.currentTime, 0.03);
  }

  // ---------- transport ----------
  // before: how many seconds before the edit the clock starts (for an export, so that its players are on the move when it begins)
  play(before = 0) {
    if (!this.p || this.playing || this.film) return;
    if (clipsComing(this.p).length) return bus.emit('notyet', {}); // its clip is still on the way
    if (this.t >= this.duration() - 0.01) this.t = 0;
    this.ensureAudio(); this.updateMix(); this.lead[this.way()] ??= this.most() === 2 ? 0.12 : 0.05; // a 4K clip on a phone takes longer
    this.playing = true; this._last = performance.now(); if (before) this.t = -before; clearTimeout(this._prepare);
    if (!this.placed && LIVE && (this.rate || 1) === 1) {
      const lacks = this.live.lacks(this.p.clips.filter(c => mediaURL[c.mediaId])); this.live.take(this.p.clips);
      if (lacks) this.look(); if (lacks || this.live.bits.length) this.sound = this.live;
    } else this.sound = this.placed;
    const go = () => { this.sound?.start(this.t); this.sync(); this.startMusic(); }; let waits = !!this.sound && !this.placed;
    if (waits) { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; this.sound.begin(this.ac, this.t); this.unlock(); } // heard on an iPhone that is on silent too, like any video
    else { go(); if (!this.placed) this.unlock(); }
    const loop = this._loop = now => {
      if (!this.playing || this._loop !== loop) return;
      if (waits) {
        if (this.sound.waits(this.t)) return this._next(loop);
        waits = false; this._last = now; this.live.take(this.p.clips); if (!this.live.bits.length) this.sound = null; go();
      }
      if (this.sound && (this.rate || 1) !== 1) { this.sound.stop(); this.sound = null; } // faster than usual: only the players can do that
      const dt = clamp((now - this._last) / 1000, 0, 1), zero = this.sound?.zero; this._last = now;
      this.t = this.sound ? this.sound.time(this.t + dt) : this.t + dt * (this.rate || 1);
      if (this.sound && this.sound.zero !== zero) this.startMusic();
      const dur = this.duration();
      if (this.t >= dur) {
        if (this.loop && dur > 0) { this.t = 0; go(); }
        else { this.t = dur; this.pause(); this.onEnded?.(); return; }
      }
      this.sync(); this.musicEnvelope(); this.draw(); this.emitTime();
      this._next(loop);
    };
    this._next(loop);
    this.emitState();
  }
  // rAF stops in hidden tabs, and sometimes in a window nobody sees without a word about it; a timer keeps playback and renders running
  _next(fn) {
    let raf = 0, timer = 0; const off = this._off = () => { cancelAnimationFrame(raf); clearTimeout(timer); };
    if (!document.hidden) raf = requestAnimationFrame(now => { off(); fn(now); });
    timer = setTimeout(() => { off(); fn(performance.now()); }, document.hidden ? 16 : 500);
  }
  pause() {
    if (!this.playing) return;
    this.playing = false; this._off?.();
    this.music.stop(); this.sound?.stop(); this.sound = null;
    Object.values(this.els).forEach(r => r.el.pause());
    this.draw(); this.emitTime(); this.emitState(); this.prepare();
  }
  toggle() { this.playing ? this.pause() : this.play(); }
  seek(t) {
    this.t = clamp(t, 0, Math.max(0, this.duration()));
    if (this.playing) { Object.values(this.els).forEach(r => r.el.pause()); if (this.sound?.zero != null) this.sound.start(this.t); this.sync(); this.startMusic(); }
    else { this.sync(); this.prepare(); }
    this.draw(); this.emitTime();
  }
  step(frames) { this.pause(); this.seek(Math.round(this.t * this.p.settings.fps + frames) / this.p.settings.fps); }

  // ---------- drawing ----------
  draw() { if (this.p && !this.film) this.renderFrame(this.ctx, this.canvas.width, this.canvas.height, this.viewT()); }
  layer(key, W, H) {
    const k = `${key}${W}x${H}`;
    let c = this.layers[k];
    if (!c) { c = this.layers[k] = document.createElement('canvas'); c.width = W; c.height = H; c._ctx = c.getContext('2d'); }
    return c;
  }
  renderFrame(ctx, W, H, t, opts = {}) {
    const p = this.p;
    ctx.save(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none';
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    this._frame = { under: false, cap: {} }; pageState.over = 'footage';
    const B = this._board = opts.onlyTrack ? null : this.boardFor(t, W, H);
    if (B) { drawBoardGround(ctx, W, H, B.T); Object.assign(this._frame.cap, B.cap, { ground: hexOf(B.T.paper) || '#111111' }); pageState.over = 'split'; }
    const light = STYLES[p.settings.style]?.kit?.cuts === 'light' && !opts.onlyTrack; let lit = false;
    for (const tr of p.tracks) {
      if (tr.kind !== 'video' || tr.hidden) continue;
      if (opts.onlyTrack && tr.id !== opts.onlyTrack) continue;
      if (light && !lit && (tr.role === 'titles' || tr.role === 'captions')) { lit = true; this.drawCutLight(ctx, W, H, t); }
      const list = clipsOn(p, tr.id).filter(c => !c.disabled);
      const idx = list.findIndex(c => t >= c.start && t < end(c));
      if (idx < 0) continue;
      const c = list[idx], lt = t - c.start;
      const prev = idx > 0 ? list[idx - 1] : null;
      const tt = c.transition || {};
      if (prev && tt.type && tt.type !== 'cut' && lt < tt.duration && Math.abs(end(prev) - c.start) < 0.05 && this.graded(c) && this.graded(prev)) {
        this.drawTransition(ctx, W, H, prev, c, t, tt);
      } else this.drawClip(ctx, W, H, c, lt);
      if (c.type !== 'caption' && c.type !== 'graphic' && c.type !== 'title') this._frame.under = true;
      if (B && tr.role === 'main') drawBoardTitle(ctx, W, H, B.T, B.title, t);
    }
    const stageT = this._board?.T; this._board = null;
    const mk = p.settings.mark; if (stageT && mk?.brand && mk.x == null && mk.y == null) drawStageLogo(ctx, W, H, stageT, p.brand?.logo); else if (!opts.onlyTrack) this.drawMark(ctx, W, H);
    const st = STYLES[p.settings.style];
    if (st?.kit?.progress?.on && !opts.onlyTrack) drawProgress(ctx, W, H, t, timelineDuration(p), themeFor(p, st), st.kit.progress.icon);
    ctx.restore();
  }
  // the stage (js/board.js) while the user's own clip plays on the main track of a vertical video
  boardFor(t, W, H) {
    const p = this.p, b = p.settings.board; if (!b || p.settings.frame === 'full' || !boardFits(W, H)) return null;
    const main = roleTrack(p, 'main'), on = main && !main.hidden ? clipsOn(p, main.id).filter(c => !c.disabled) : [], i = on.findIndex(c => t >= c.start && t < end(c)), c = on[i];
    if (!c?.mediaId) return null;
    const st = STYLES[p.settings.style], T = themeFor(p, st);
    // a headline belongs to a moment of the clip, so it follows the cut wherever that moment ends up
    const when = x => { if (x.id == null || x.src == null) return +x.at || 0; const k = on.find(k => k.mediaId === x.id && x.src < (k.in || 0) + k.duration * (k.speed || 1)); return k ? Math.max(k.start, k.start + (x.src - (k.in || 0)) / (k.speed || 1)) : null; };
    const ts = (b.titles || []).map(x => ({ ...x, at: when(x) })).filter(x => x.at != null).sort((x, y) => x.at - y.at); if (ts[0]) ts[0].at = 0;
    const n = ts.filter(x => t >= x.at).length - 1, title = ts[n];
    return { ...boardAt(p.clips.filter(x => x.type === 'graphic' && !x.disabled), t, !!T.print), T, title: title && { ...title, keep: n > 0 && ts[n - 1].l1 === title.l1 }, punch: i % 2 && !T.print ? 1.07 : 1 };
  }
  // Light changes around the cuts between the speaker and the cutaways: the picture dims or flares into the cut,
  // or smears sideways through it. A cutaway can name its own (c.cut), otherwise they alternate.
  drawCutLight(ctx, W, H, t) {
    const bt = roleTrack(this.p, 'broll'); if (!bt || bt.hidden) return;
    const shots = clipsOn(this.p, bt.id).filter(c => !c.disabled && c.motion !== 'slide');
    const cuts = [];
    shots.forEach((c, i) => {
      const kind = c.cut || ['dark', 'bright', 'dark', 'dark'][i % 4];
      if (c.start > 0.05) cuts.push({ at: c.start, kind });
      const nx = shots[i + 1]; if (!nx || nx.start - end(c) > 0.05) cuts.push({ at: end(c), kind: c.cut === 'whip' ? 'dark' : kind });
    });
    for (const { at, kind } of cuts) {
      const d = t - at; if (d < -0.4 || d > 0.2 || kind === 'none') continue;
      if (kind === 'whip') {
        const r = 1 - Math.abs(d) / 0.15; if (r <= 0) continue;
        const L = this.layer('W', W, H); L._ctx.clearRect(0, 0, W, H); L._ctx.drawImage(ctx.canvas, 0, 0, W, H);
        const n = 14, span = W * 0.34 * r * r, off = (d < 0 ? -1 : 1) * W * 0.1 * r;
        ctx.save(); for (let i = 0; i < n; i++) { ctx.globalAlpha = 1 / (i + 1); const x = -off + (i / (n - 1) - 0.5) * span; ctx.drawImage(L, x, 0); ctx.drawImage(L, x + (x > 0 ? -W : W), 0); } ctx.restore();
        continue;
      }
      const k = d < 0 ? (1 + d / 0.4) ** 1.8 : Math.max(0, 1 - d / 0.16) * 0.45; // builds into the cut, clears fast after it
      if (k <= 0.01) continue;
      ctx.save();
      if (kind === 'bright') { ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.6 * k; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.12 * k; ctx.fillRect(0, 0, W, H); }
      else { ctx.globalAlpha = 0.5 * k; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); }
      ctx.restore();
    }
  }
  imgFor(id) {
    if (!mediaURL[id]) return null;
    let img = this.imgs[id];
    if (!img) { img = this.imgs[id] = new Image(); img.onload = () => this.draw(); img.src = mediaURL[id]; }
    return img.complete && img.naturalWidth ? img : null;
  }
  // the channel's logo, small and centred, on every frame (settings.mark)
  drawMark(ctx, W, H) {
    const K = STYLES[this.p.settings.style]?.kit, own = this.p.settings.mark?.brand && this.p.settings.mark.x == null;
    if (own && K?.design) return drawDesignLogo(ctx, W, H, themeFor(this.p, STYLES[this.p.settings.style]), this.p.brand?.logo, pageState.over);
    const m = this.p.settings.mark, img = m && (m.brand ? this.logoImg(this.p.brand?.logo) : this.imgFor(m.mediaId)); if (!img) return;
    const S = Math.min(W, H), u = S / 1080, r = img.naturalHeight / img.naturalWidth;
    let w = (m.w || 0.2) * S; if (m.brand) w = Math.min(w, (m.w || 0.26) * 0.42 * S / r); // square and tall logos stay as discreet as wide ones
    const h = w * r, x = m.x === 'left' ? 0.06 * S : m.x === 'right' ? W - 0.06 * S - w : W / 2 - w / 2;
    ctx.save(); ctx.globalAlpha = m.opacity ?? 0.9; ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 16 * u; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, x, (m.y ?? (m.brand ? 0.085 : 0.86)) * H - h / 2, w, h); ctx.restore();
  }
  logoImg(src) {
    if (!src) return null;
    if (this._logo?.key !== src) { const img = new Image(); img.onload = () => this.draw(); img.src = src; this._logo = { key: src, img }; }
    const { img } = this._logo;
    return img.complete && img.naturalWidth ? img : null;
  }
  // a photo or clip that slides across while the speaker keeps talking: quick in, slow through the middle, quick out
  drawSlide(ctx, W, H, c, lt) {
    const m = mediaOf(this.p, c.mediaId); let src = null, sw = 0, sh = 0;
    if (c.type === 'image') { src = this.imgFor(c.mediaId); if (src) { sw = src.naturalWidth; sh = src.naturalHeight; } }
    else { src = this.picture(c); if (src) { sw = src.videoWidth; sh = src.videoHeight; } }
    if (!src || !m) return;
    const u = Math.min(W, H) / 1080, ar = sw / sh, w = Math.min(W * (ar > 1 ? 0.88 : 0.7), H * 0.5 * ar), h = w / ar, b = 10 * u;
    const q = clamp(lt / c.duration, 0, 1) * 2 - 1, x = W / 2 + (0.1 * q + 0.9 * q ** 5) * (W / 2 + w / 2 + 40 * u), y = H * (ar > 1.2 ? 0.2 : 0.4); // a wide picture passes above the speaker's eyes
    const gr = gradeFor(this.p.settings.look, c.color);
    ctx.save(); ctx.translate(x, y); ctx.rotate(q * 0.03); hit('media', c, x - w / 2, y - h / 2, w, h, c.name);
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 50 * u; ctx.shadowOffsetY = 14 * u; ctx.fillStyle = '#fff'; ctx.fillRect(-w / 2 - b, -h / 2 - b, w + 2 * b, h + 2 * b);
    ctx.shadowColor = 'transparent'; ctx.filter = gr.filter; ctx.drawImage(src, -w / 2, -h / 2, w, h); ctx.restore();
  }
  drawGraphicClip(ctx, W, H, c, lt) {
    const p = this.p, g = c.graphic || {};
    let under = null;
    if (this._frame?.under) { under = this.layer('U', W, H); under._ctx.clearRect(0, 0, W, H); under._ctx.drawImage(ctx.canvas, 0, 0, W, H); }
    let media = null;
    if (c.mediaId && mediaURL[c.mediaId]) {
      const m = mediaOf(p, c.mediaId);
      if (m?.type === 'image') {
        let img = this.imgs[c.mediaId];
        if (!img) { img = this.imgs[c.mediaId] = new Image(); img.onload = () => this.draw(); img.src = mediaURL[c.mediaId]; }
        if (img.complete && img.naturalWidth) media = img;
      } else if (m?.type === 'video') media = this.picture(c);
    }
    const st = STYLES[p.settings.style];
    if (this._board && modeOf(c)) return drawBoardGraphic(ctx, W, H, g, lt, c.duration, this._board.T, this._board, { media, hit: (x, y, w, h) => hit('title', c, x, y, w, h, String(g.headline || g.quote || g.stat || g.name || '').replace(/\*/g, '')) });
    const place = q => (q.graphic.draw?.type === 'scene' ? q.graphic.draw.place + (q.graphic.draw.low ? ' low' : '') : q.atEnd || q.graphic.kind === 'endcard' || q.graphic.kind === 'cta' ? 'end' : (q.graphic.layout || (q.graphic.kind === 'infographic' ? 'split' : 'full')) === 'full' ? 'full' : 'beside');
    const near = p.clips.filter(x => x !== c && x.type === 'graphic' && !x.disabled && x.graphic && x.graphic.kind !== 'lower' && x.trackId === c.trackId), here = g.kind !== 'lower' && place(c) !== 'end'; // the ones right before and after it
    const prior = here ? near.find(x => Math.abs(end(x) - c.start) < 0.12 && place(x) === place(c)) : null;
    const r = drawGraphic(ctx, W, H, g, lt, c.duration, themeFor(p, st), {
      under, media, prior: prior?.graphic, ...(isDrawn(c) ? this.besides(c) : {}), after: !!prior, before: here && near.some(x => Math.abs(x.start - end(c)) < 0.12 && (place(x) === place(c) || place(x) === 'end')) || (g.draw?.type === 'scene' && end(c) > timelineDuration(p) - 0.1), capsOn: p.settings.captions?.on,
      hit: (x, y, w, h) => hit('title', c, x, y, w, h, String(g.headline || g.quote || g.stat || g.name || '').replace(/\*/g, '')),
    });
    if (r && this._frame) Object.assign(this._frame.cap, r);
  }
  // Drawings are made a moment after they are asked for: a promise for when those at these seconds are there, or null when
  // there is nothing to wait for. For small previews, which are drawn only once.
  drawings(times) {
    const wait = times.map(t => { const c = this.p?.clips.find(c => isDrawn(c) && !c.disabled && t >= c.start && t < end(c)), q = c?.graphic.draw; return c && !drawnReady([c], t, 0.01) ? framesAt(q, [drawnAt(q, t - c.start + (c.in || 0))]).catch(() => {}) : null; }).filter(Boolean);
    return wait.length ? Promise.all(wait) : null;
  }
  // what a drawing (js/drawn.js) has to know of its place in the video
  besides(c) {
    const all = this.p.clips.filter(x => x !== c && isDrawn(x) && !x.disabled), b = all.find(x => Math.abs(end(x) - c.start) < 0.05), n = all.find(x => Math.abs(x.start - end(c)) < 0.05), same = x => x?.graphic.draw.code === c.graphic.draw.code;
    return { playing: this.playing, from: c.in || 0, prev: b && !(same(b) && c.in) ? { draw: b.graphic.draw, at: b.duration + (b.in || 0) - 1 / 30 } : null, next: !!n, goesOn: same(n) && !!n.in, first: c.start < 0.05, last: end(c) > timelineDuration(this.p) - 0.1 };
  }
  graded(c) { return c.type === 'scene' || c.type === 'video' || c.type === 'image' || c.type === 'solid'; }
  drawClip(ctx, W, H, c, lt, alpha = 1) {
    if (c.type === 'title') return drawTitle(ctx, W, H, c, lt, this.p);
    if (c.type === 'caption') return drawCaption(ctx, W, H, c, lt, this.p, this._frame?.cap);
    if (c.type === 'graphic') return this.drawGraphicClip(ctx, W, H, c, lt);
    if (!this.graded(c)) return;
    if (c.motion === 'slide') return this.drawSlide(ctx, W, H, c, lt);
    const L = this.layer('A', W, H);
    const tf = this.renderLayer(L, W, H, c, lt);
    ctx.save(); ctx.globalAlpha = alpha * tf.opacity; ctx.drawImage(L, 0, 0); ctx.restore();
  }
  renderLayer(L, W, H, c, lt) {
    const lc = L._ctx;
    lc.setTransform(1, 0, 0, 1, 0, 0); lc.globalAlpha = 1; lc.globalCompositeOperation = 'source-over'; lc.filter = 'none';
    lc.clearRect(0, 0, W, H);
    const tf = transformAt(c, lt);
    const gr = gradeFor(this.p.settings.look, c.color);
    const kit = STYLES[this.p.settings.style]?.kit, Z = c.mediaId && !this._board && !kit?.stage ? closerAt(this.p, c, W, H) : null, inside = !!kit?.design; // a designed window stays where it is, the picture in it comes closer
    const closer = (x, y, w, h) => { const cx = x + Z.x * w, cy = y + Z.y * h; lc.translate(cx, cy); lc.scale(Z.by, Z.by); lc.translate(-cx, -cy); };
    const applyTf = () => { if (Z && !inside) closer(0, 0, W, H); lc.translate(W / 2 + tf.x * W, H / 2 + tf.y * H); lc.rotate((tf.rotation * Math.PI) / 180); lc.scale(tf.scale, tf.scale); lc.translate(-W / 2, -H / 2); };
    const B = c.mediaId ? this._board : null;
    lc.save(); lc.filter = gr.filter; if (!B) applyTf();
    if (c.type === 'scene') { const r = drawScene(lc, W, H, c, lt, this.p); if (r && this._frame) Object.assign(this._frame.cap, r); }
    else if (c.type === 'solid') { hit('background', c, 0, 0, W, H); lc.fillStyle = c.solid?.color || '#000'; lc.fillRect(0, 0, W, H); }
    else {
      hit('media', c, 0, 0, W, H, c.name);
      // ken burns on stills / clips
      const prog = clamp(lt / Math.max(0.1, c.duration), 0, 1);
      const m = c.motion || (c.type === 'image' ? 'push' : 'none');
      if (m !== 'none' && !B) {
        const z = m === 'push' ? 1 + 0.08 * prog : m === 'pull' ? 1.08 - 0.08 * prog : 1.06;
        const px = m === 'pan' ? lerp(-0.03, 0.03, prog) * W : 0;
        lc.translate(W / 2 + px, H / 2); lc.scale(z, z); lc.translate(-W / 2, -H / 2);
      }
      const media = mediaOf(this.p, c.mediaId);
      const stage = STYLES[this.p.settings.style]?.kit?.stage;
      const st = STYLES[this.p.settings.style], T = st?.kit?.design ? themeFor(this.p, st) : null;
      const put = (el, w, h) => B ? drawBoardFootage(lc, W, H, B, B.T, el, tf.scale * B.punch * (m === 'push' ? 1 + 0.06 * prog : 1), c.crop) : T ? drawDesignFootage(lc, W, H, T, (x, y, bw, bh) => { lc.save(); if (Z) closer(x, y, bw, bh); cover(lc, el, x, y, bw, bh, 0.42); lc.restore(); }, lt) : stage ? drawStaged(lc, el, w, h, W, H, stage, c.crop, this.layer('S', 54, 96)) : drawCover(lc, el, w, h, W, H);
      const way = clipLoad(c.mediaId)?.state;
      if (way === 'loading' || way === 'failed') { const im = this.poster(media); if (im?.naturalWidth) put(im, im.naturalWidth, im.naturalHeight); else { lc.fillStyle = '#111'; lc.fillRect(0, 0, W, H); } }
      else if (!mediaURL[c.mediaId]) drawOffline(lc, W, H, media?.name);
      else if (c.type === 'image') {
        let img = this.imgs[c.mediaId];
        if (!img) { img = this.imgs[c.mediaId] = new Image(); img.onload = () => this.draw(); img.src = mediaURL[c.mediaId]; }
        if (img.complete) put(img, img.naturalWidth, img.naturalHeight);
      } else {
        const el = this.picture(c);
        if (el) { put(el, el.videoWidth, el.videoHeight); if (!this.film) this._held[c.trackId] = el; }
        else {
          // not decoded yet: hold the last frame shown on this track rather than flashing black
          const held = this._held[c.trackId]; this.missed++;
          if (held && held.readyState >= 2) put(held, held.videoWidth, held.videoHeight);
          else if (this.poster(media)?.naturalWidth) { const im = this.poster(media); put(im, im.naturalWidth, im.naturalHeight); } // the clip's own still until it has loaded
          else if (B) put(null);
          else if (T) drawDesignFootage(lc, W, H, T, (x, y, bw, bh) => { lc.fillStyle = '#111'; lc.fillRect(x, y, bw, bh); }, lt);
          else { lc.fillStyle = '#111'; lc.fillRect(0, 0, W, H); }
        }
      }
    }
    lc.restore();
    if (gr.ov.length) {
      lc.save();
      for (const o of gr.ov) { lc.globalCompositeOperation = o.m; lc.globalAlpha = o.a; lc.fillStyle = o.c; lc.fillRect(0, 0, W, H); }
      // mask overlays back to the clip's frame
      lc.globalAlpha = 1; lc.globalCompositeOperation = 'destination-in'; lc.fillStyle = '#000'; if (B) { boardClip(lc, W, H, B, B.T); lc.fill(); } else { applyTf(); lc.fillRect(0, 0, W, H); }
      lc.restore();
    }
    if (B) drawBoardEdge(lc, W, H, B, B.T);
    return tf;
  }
  drawTransition(ctx, W, H, prev, c, t, tt) {
    const A = this.layer('A', W, H), B = this.layer('B', W, H);
    const tfa = this.renderLayer(A, W, H, prev, t - prev.start);
    const tfb = this.renderLayer(B, W, H, c, t - c.start);
    const p = clamp((t - c.start) / tt.duration, 0, 1), e = easeInOut(p);
    ctx.save(); if (this._board) { boardClip(ctx, W, H, this._board, this._board.T); ctx.clip(); }
    switch (tt.type) {
      case 'dip':
        if (p < 0.5) { ctx.globalAlpha = tfa.opacity; ctx.drawImage(A, 0, 0); ctx.globalAlpha = p * 2; }
        else { ctx.globalAlpha = tfb.opacity; ctx.drawImage(B, 0, 0); ctx.globalAlpha = 1 - (p - 0.5) * 2; }
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); break;
      case 'flash': { // a camera flash: the picture burns out in warm light and the next one comes out of it
        const k = Math.sin(Math.PI * p) ** 1.4, x = W * (0.15 + 0.7 * p), g = ctx.createRadialGradient(x, H * 0.4, 0, x, H * 0.4, Math.max(W, H) * 0.8);
        ctx.filter = `brightness(${(1 + k * 1.3).toFixed(2)})`; ctx.drawImage(p < 0.5 ? A : B, 0, 0); ctx.filter = 'none'; ctx.globalCompositeOperation = 'lighter';
        g.addColorStop(0, `rgba(255,250,235,${k.toFixed(3)})`); g.addColorStop(0.35, `rgba(255,190,110,${(k * 0.7).toFixed(3)})`); g.addColorStop(1, 'rgba(255,90,40,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); break;
      }
      case 'whip': {
        const off = e * W, blur = Math.sin(Math.PI * p) * Math.min(W, H) * 0.03;
        ctx.filter = `blur(${blur.toFixed(1)}px)`;
        ctx.drawImage(A, -off, 0); ctx.drawImage(B, W - off, 0); break;
      }
      case 'zoom': {
        ctx.save(); ctx.globalAlpha = 1 - e; ctx.translate(W / 2, H / 2); ctx.scale(1 + e * 0.4, 1 + e * 0.4); ctx.drawImage(A, -W / 2, -H / 2); ctx.restore();
        ctx.save(); ctx.globalAlpha = e; ctx.translate(W / 2, H / 2); ctx.scale(0.85 + 0.15 * e, 0.85 + 0.15 * e); ctx.drawImage(B, -W / 2, -H / 2); ctx.restore();
        break;
      }
      default: // cross dissolve
        ctx.globalAlpha = tfa.opacity; ctx.drawImage(A, 0, 0); ctx.globalAlpha = e * tfb.opacity; ctx.drawImage(B, 0, 0);
    }
    ctx.restore();
  }
  poster(media) {
    if (!media?.thumb) return null; const all = (this._posters ||= {}); let im = all[media.id];
    if (!im || im._of !== media.thumb) { im = all[media.id] = new Image(); im._of = media.thumb; im.src = media.thumb; }
    return im;
  }
  // resolves once every clip of this project has its still at hand
  posters() { return Promise.all((this.p?.media || []).filter(m => m.type === 'video').map(m => this.poster(m)?.decode?.().catch(() => {}))); }
  still(t, w = 270) {
    const { w: W0, h: H0 } = canvasSize(this.p);
    const c = document.createElement('canvas'); c.width = w; c.height = Math.round((w * H0) / W0);
    this.renderFrame(c.getContext('2d'), c.width, c.height, t);
    return c;
  }
}

export const engine = new Engine();
