// The before/after on the public home page. One take, shown twice: as it was filmed, and as Zhorts edits it.
// The speaker is drawn (there is no filmed sample), but the edited side is a real project played by the real engine.
import { newProject, makeClip, mediaURL } from './store.js';
import { Engine } from './engine.js';
import { loadFonts } from './graphics.js';
import { finalize } from './ai.js';
import { libraryKit } from './style-library.js';
import { tr as word } from './i18n.js';

const W = 540, H = 960, STYLE = 'lib_keynote', MEDIA = 'm_demo_speaker';
// The take, second by second: what is kept, and what is cut out of it.
const TAKE = [
  ['cut', 2.4, 'Um, so… okay'],
  ['keep', 3.0, 'Most people plan their week backwards.'],
  ['cut', 2.2, '(long pause)'],
  ['keep', 3.4, 'They start with meetings and hope for time.'],
  ['cut', 3.0, 'wait, let me say that again'],
  ['keep', 3.6, 'Block two hours for the real work first.'],
];
const sum = list => list.reduce((n, x) => n + x[1], 0);
const RAW = sum(TAKE), CUT = sum(TAKE.filter(x => x[0] === 'keep'));
const secs = s => `0:${String(Math.round(s)).padStart(2, '0')}`;
const said = (cls, t) => (cls === 'cut' ? `<s>${t}</s>` : `<span>${t}</span>`);

export const beforeAfterHTML = () => `<section class="z-wrap z-ba-sec">
      <div class="z-split">
        <div class="z-ba" id="ba">
          <canvas width="${W}" height="${H}" role="img" aria-label="The same take before and after editing: plain footage on the left, with a cut, captions and graphics on the right"></canvas>
          <span class="tag l" aria-hidden="true">Before</span><span class="tag r" aria-hidden="true">After</span>
          <div class="bar" aria-hidden="true"><i></i></div>
          <input type="range" min="0" max="100" value="50" aria-label="Slide between before and after">
        </div>
        <div class="z-split-copy">
          <h2 class="z-h2">You bring the take.<br>Zhorts does the edit.</h2>
          <p>It listens to what you say, cuts the pauses and the retakes, then adds captions and graphics in the style you picked.</p>
          <div class="z-take">
            <div class="row"><b>Your take</b><span class="z-num">${secs(RAW)}</span></div>
            <div class="track">${TAKE.map(([c, d]) => `<i class="${c}" style="flex:${d}"></i>`).join('')}</div>
            <p class="said">${TAKE.map(([c, , t]) => said(c, t)).join(' ')}</p>
            <div class="row"><b>The cut</b><span class="z-num">${secs(CUT)}</span></div>
            <div class="track" style="width:${(CUT / RAW * 100).toFixed(1)}%">${TAKE.filter(x => x[0] === 'keep').map(([, d]) => `<i class="keep" style="flex:${d}"></i>`).join('')}</div>
          </div>
          <p class="z-fine">An illustrated example. The After side is a real Zhorts project, playing live.</p>
        </div>
      </div>
    </section>`;

// A person at a desk, talking. t moves the mouth, the head and the hands; quiet = a pause.
function drawSpeaker(x, t, quiet) {
  const sway = Math.sin(t * 0.9) * 6, nod = Math.sin(t * 2.3) * (quiet ? 1.5 : 5), open = quiet ? 0.08 : 0.25 + 0.75 * Math.abs(Math.sin(t * 9.5) * Math.sin(t * 3.7 + 1));
  const wall = x.createLinearGradient(0, 0, W, H); wall.addColorStop(0, '#7d7a74'); wall.addColorStop(1, '#59564f');
  x.fillStyle = wall; x.fillRect(0, 0, W, H);
  // shelf, books and a lamp
  x.fillStyle = '#4a4741'; x.fillRect(0, 300, 170, 12);
  [['#8d5a4a', 74], ['#5d6f78', 92], ['#a08a5b', 66], ['#6b5a75', 84], ['#587062', 78]].forEach(([c, h], i) => { x.fillStyle = c; x.fillRect(16 + i * 27, 300 - h, 22, h); });
  x.fillStyle = '#c9b68c'; x.beginPath(); x.moveTo(424, 250); x.lineTo(500, 250); x.lineTo(520, 330); x.lineTo(404, 330); x.fill();
  x.fillStyle = '#4a4741'; x.fillRect(458, 330, 8, 330);
  // body
  x.save(); x.translate(W / 2 + sway * 0.5, 0);
  x.fillStyle = '#3d4b5c'; x.beginPath(); x.moveTo(-215, H); x.bezierCurveTo(-210, 690, -150, 640, -62, 622); x.lineTo(62, 622); x.bezierCurveTo(150, 640, 210, 690, 215, H); x.fill();
  x.fillStyle = '#b98465'; x.beginPath(); x.moveTo(-44, 545); x.lineTo(44, 545); x.lineTo(56, 632); x.quadraticCurveTo(0, 682, -56, 632); x.fill();
  // head
  x.translate(sway * 0.6, nod);
  x.fillStyle = '#2f2723'; x.beginPath(); x.ellipse(0, 418, 112, 134, 0, 0, 7); x.fill();
  x.fillStyle = '#cc9775'; x.beginPath(); x.ellipse(0, 452, 92, 118, 0, 0, 7); x.fill();
  x.fillStyle = '#2f2723'; x.beginPath(); x.moveTo(-98, 440); x.bezierCurveTo(-112, 284, 112, 284, 98, 440); x.quadraticCurveTo(78, 392, 20, 384); x.quadraticCurveTo(-60, 384, -98, 440); x.fill();
  const blink = t % 3.4 < 0.12;
  for (const s of [-1, 1]) {
    x.fillStyle = '#fff'; x.beginPath(); x.ellipse(s * 36, 448, 14, blink ? 1.5 : 9, 0, 0, 7); x.fill();
    if (!blink) { x.fillStyle = '#2b211c'; x.beginPath(); x.arc(s * 36 + (quiet ? 5 : 0), 449, 6.5, 0, 7); x.fill(); }
    x.strokeStyle = '#2f2723'; x.lineWidth = 6; x.lineCap = 'round'; x.beginPath(); x.moveTo(s * 22, 426 - (quiet ? 0 : open * 4)); x.lineTo(s * 52, 424 - (quiet ? 0 : open * 4)); x.stroke();
  }
  x.strokeStyle = '#a8745a'; x.lineWidth = 5; x.beginPath(); x.moveTo(2, 456); x.quadraticCurveTo(12, 484, -2, 488); x.stroke();
  x.fillStyle = '#6f2f2c'; x.beginPath(); x.ellipse(0, 522, 26, 3 + 15 * open, 0, 0, 7); x.fill();
  x.restore();
  // hands come up while talking
  if (!quiet) for (const s of [-1, 1]) { const y = 800 + Math.sin(t * 3.1 + s) * 34; x.strokeStyle = '#34414f'; x.lineWidth = 74; x.lineCap = 'round'; x.beginPath(); x.moveTo(W / 2 + s * 205, H + 20); x.lineTo(W / 2 + s * 140, y + 78); x.stroke(); x.fillStyle = '#cc9775'; x.beginPath(); x.ellipse(W / 2 + s * 122, y + 14, 32, 44, s * 0.45, 0, 7); x.fill(); }
}
const canvas = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };

function editedProject() {
  const p = newProject('Before and after'); p.settings.style = STYLE; p.settings.aspect = '9:16'; p.settings.transition = 'cut';
  p.settings.look = 'warm'; p.settings.captions = { ...p.settings.captions, on: true, style: 'block' }; p.settings.music.on = false;
  p.media = [{ id: MEDIA, type: 'image', name: 'take.mp4', width: W, height: H }];
  let at = 0;
  TAKE.filter(x => x[0] === 'keep').forEach(([, d, text], i) => { p.clips.push(makeClip('image', 'V1', at, d, { name: 'take', mediaId: MEDIA, motion: i % 2 ? 'pull' : 'push', caption: word(text) })); at += d; });
  p.clips.push(makeClip('graphic', 'V2', 6.6, 3.2, { name: 'Graphic', graphic: { kind: 'stat', layout: 'overlay', kicker: word('EVERY MORNING'), stat: '2 h', label: word('for the work that matters'), headline: '' } }));
  finalize(p);
  return p;
}

export function bindBeforeAfter(root) {
  const box = root.querySelector('#ba'); if (!box) return () => {};
  const cv = box.querySelector('canvas'), out = cv.getContext('2d'), range = box.querySelector('input');
  const raw = canvas(), after = canvas(), take = canvas(), rx = raw.getContext('2d'), ax = after.getContext('2d'), tx = take.getContext('2d');
  // the drawn take stands in for a loaded clip
  Object.defineProperties(take, { complete: { value: true }, naturalWidth: { value: W }, naturalHeight: { value: H } });
  const eng = new Engine(), p = editedProject(); eng.p = p; mediaURL[MEDIA] = 'drawn'; eng.imgs[MEDIA] = take;
  let raf = 0, last = 0, seen = false, touched = false;
  const set = v => { box.style.setProperty('--at', v + '%'); };
  range.addEventListener('input', () => { touched = true; set(+range.value); if (still) frame(2.2); });
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rawAt = t => { let s = 0; for (const [c, d] of TAKE) { if (t < s + d) return c === 'cut'; s += d; } return true; };
  function frame(s) {
    const tr = s % RAW, tc = s % CUT;
    drawSpeaker(rx, tr, rawAt(tr) && tr > 2.4); drawSpeaker(tx, tc + 40, false);
    eng.renderFrame(ax, W, H, tc);
    const x = Math.round(+range.value / 100 * W);
    out.drawImage(raw, 0, 0); if (x < W) out.drawImage(after, x, 0, W - x, H, x, 0, W - x, H);
  }
  const t0 = performance.now();
  const tick = now => {
    raf = requestAnimationFrame(tick);
    if (!seen || now - last < 33) return; last = now;
    const s = (now - t0) / 1000;
    if (!touched) { const v = 50 + 22 * Math.sin(s * 0.7); range.value = v; set(v); } // moves by itself until someone takes hold of it
    frame(s);
  };
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; }); io.observe(box);
  set(50);
  loadFonts(Object.values(libraryKit(STYLE).fonts)).catch(() => {}).then(() => { if (still) frame(2.2); else raf = requestAnimationFrame(tick); });
  return () => { cancelAnimationFrame(raf); io.disconnect(); delete mediaURL[MEDIA]; };
}
