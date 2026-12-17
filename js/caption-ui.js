// The subtitle gallery: every style as a small moving preview, drawn by the same code that draws the video.
import { CAPTION_STYLES } from './store.js';
import { drawCaption } from './engine.js';
import { CAPTION_THEMES, themeFonts } from './captions.js';
import { modal, esc, $$ } from './util.js';

const GROUPS = [
  ['Clean', ['block', 'template', 'podcast', 'softblur', 'underline', 'minimal', 'highlighter', 'news']],
  ['Bold', ['bold', 'karaoke', 'oneword', 'bigstack', 'outline', 'comic', 'bubble']],
  ['Cinematic', ['mixed', 'wide', 'italic', 'gold', 'cutout', 'typewriter', 'marker']],
  ['Digital', ['violet', 'glitch', 'terminal', 'neon', 'arcade']],
];
const LINE = 'This is how it looks', DUR = 1.9, HOLD = 2.8, BW = 820, BH = 392;

const tile = (id, on) => `<button type="button" class="cap-tile${on ? ' on' : ''}" data-cap="${id}" aria-pressed="${on}"><canvas width="${BW / 2}" height="${BH / 2}" aria-hidden="true"></canvas><span>${esc(CAPTION_STYLES[id])}${id === 'block' ? ' <i>from your template</i>' : ''}</span></button>`;

export function openCaptionGallery(p, onPick) {
  const now = p.settings.captions.on ? p.settings.captions.style : '', still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const groups = GROUPS.map(([name, ids]) => `<h4 class="cap-g">${name}</h4><div class="cap-grid">${ids.map(id => tile(id, id === now)).join('')}</div>`).join('');
  modal(`<h3>Subtitle styles</h3><p>Pick a look for the spoken words. You can change it at any time.</p>${groups}`, {
    width: 860,
    onMount(m, close) {
      const tiles = $$('.cap-tile', m), seen = new Set(tiles), t0 = performance.now(); let last = 0;
      const io = new IntersectionObserver(es => es.forEach(e => (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target))), { root: m });
      tiles.forEach(t => io.observe(t));
      const paint = t => {
        const id = t.dataset.cap, ctx = t.querySelector('canvas').getContext('2d'), lt = still ? DUR * 0.75 : ((performance.now() - t0) / 1000 + tiles.indexOf(t) * 0.37) % HOLD;
        ctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
        const g = ctx.createLinearGradient(0, 0, BW, BH); g.addColorStop(0, '#4A5568'); g.addColorStop(1, '#23272F'); ctx.fillStyle = g; ctx.fillRect(0, 0, BW, BH);
        ctx.translate((BW - 1080) / 2, (BH - 1080) / 2); // the middle of a full-size frame
        drawCaption(ctx, 1080, 1080, { id, duration: DUR, text: { content: LINE } }, Math.min(lt, DUR + 0.5), { ...p, settings: { ...p.settings, keywords: [], captions: { on: true, style: id } } }, { capY: 0.5, capX: 0.5, capW: 0.7 });
      };
      const loop = n => {
        if (!m.isConnected) return io.disconnect();
        if (n - last > 40) { last = n; seen.forEach(paint); }
        requestAnimationFrame(loop);
      };
      if (still) { const all = () => m.isConnected && tiles.forEach(paint); all(); Promise.all(Object.keys(CAPTION_THEMES).map(themeFonts)).then(all); } else requestAnimationFrame(loop);
      m.addEventListener('click', e => { const b = e.target.closest('[data-cap]'); if (b) { close(); onPick(b.dataset.cap); } });
    },
  });
}
