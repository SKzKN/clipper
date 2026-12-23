// #/styles — the style library as a page anyone can open: every style drawn by the real engine, filtered by niche.
import { esc, $ } from './util.js';
import { newProject } from './store.js';
import { Engine } from './engine.js';
import { loadFonts } from './graphics.js';
import { tr } from './i18n.js';
import { applyOps } from './ai.js';
import { LIBRARY, NICHES, STYLE_DEMOS } from './style-library.js';
import { headerHTML, bindHeader, footerHTML, isLoggedIn } from './marketing.js';
import { sideHTML, fillSide, sideCredits, sideJumps } from './dashboard.js';

export const PICK_STYLE = 'zhorts.style'; // the style chosen here, selected in the home prompt on arrival
const W = 360, H = 640, STILL = 1.5; // the still is taken this many seconds in, once the headline has landed
const slug = k => k.id.replace(/^lib_/, '');

function demoProject(k) {
  const [hook, line, sub] = (STYLE_DEMOS[slug(k)] || [k.name, 'One *clear* idea per page', '']).map(tr);
  const p = newProject(k.name); p.settings.style = k.id; p.settings.aspect = '9:16';
  applyOps(p, [{ op: 'generate', style: k.id, aspect: '9:16', topic: k.name, scenes: [
    { headline: hook, sub: '', kicker: '', voiceover: hook.replace(/\*/g, ''), duration: 2.6, layout: 'big' },
    { headline: line, sub, kicker: '01', voiceover: sub || line.replace(/\*/g, ''), duration: 2.8, layout: 'center' },
  ] }]);
  return p;
}

export function mountGallery(root) {
  const signedIn = isLoggedIn();
  const card = k => `<button type="button" class="z-style" data-style="${k.id}" aria-label="Use the ${esc(k.name)} style">
      <span class="z-style-pic"><canvas width="${W}" height="${H}" aria-hidden="true"></canvas><span class="use" aria-hidden="true">Use this style</span></span>
      <span class="t">${esc(k.name)}</span><span class="m">${esc(k.for.split(/,\s*/).slice(0, 3).join(', '))}</span>
    </button>`;
  const body = `<div class="z-niches" role="group" aria-label="Filter by niche">
        <button type="button" class="zchip on" data-niche="" aria-pressed="true">All <span class="z-num">${LIBRARY.length}</span></button>
        ${NICHES.map(([id, label, list]) => `<button type="button" class="zchip" data-niche="${id}" aria-pressed="false">${esc(label)} <span class="z-num">${list.length}</span></button>`).join('')}
      </div>
      <div class="z-styles" id="styles">${LIBRARY.map(card).join('')}</div>`;
  root.innerHTML = signedIn ? `<div class="landing z z-dash">
    ${sideHTML('styles')}
    <main class="z-dash-main"><div class="z-dash-in z-tpl-in">
      <header class="z-dash-head"><h1>Styles</h1></header>
      <p class="z-tpl-lead">Each style sets the colours, type, captions and pacing. Pick one and your next video starts in it.</p>
      ${body}
    </div></main>
  </div>` : `<div class="landing z">
    ${headerHTML('styles')}
    <header class="z-hero gal">
      <h1 class="z-h1">Pick a look for your next Short</h1>
      <p class="z-lead">Each style sets the colours, type, captions and pacing. Choose one, add your clips, and change anything by asking.</p>
    </header>
    <section class="z-wrap">${body}</section>
    ${footerHTML()}
  </div>`;
  bindHeader(root);
  if (signedIn) { fillSide(root); sideCredits(root); sideJumps(root.firstElementChild); }

  // ---------- previews: a still for each, drawn when it is about to be seen; the one under the pointer plays ----------
  const eng = new Engine(), items = new Map();
  let raf = 0, playing = null, t0 = 0, gone = false;
  const draw = (it, t) => { eng.p = it.p; eng.renderFrame(it.ctx, W, H, t); };
  const io = new IntersectionObserver(es => es.forEach(async e => {
    if (!e.isIntersecting) return;
    io.unobserve(e.target);
    const k = LIBRARY.find(x => x.id === e.target.dataset.style);
    await loadFonts(Object.values(k.fonts || {})).catch(() => {});
    if (gone) return;
    const it = { p: demoProject(k), ctx: e.target.querySelector('canvas').getContext('2d') };
    it.dur = it.p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
    items.set(e.target, it); draw(it, STILL);
  }), { rootMargin: '300px' });
  const cards = [...root.querySelectorAll('.z-style')];
  cards.forEach(c => io.observe(c));
  const stop = () => { cancelAnimationFrame(raf); if (playing) draw(playing, STILL); playing = null; };
  const play = el => {
    const it = items.get(el); if (!it || it === playing || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    stop(); playing = it; t0 = performance.now();
    const tick = now => { if (playing !== it) return; draw(it, ((now - t0) / 1000) % it.dur); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
  };
  cards.forEach(c => { c.onpointerenter = e => { if (e.pointerType === 'mouse') play(c); }; c.onpointerleave = stop; c.onfocus = () => { if (c.matches(':focus-visible')) play(c); }; c.onblur = stop; });

  $('.z-niches', root).onclick = e => {
    const b = e.target.closest('[data-niche]'); if (!b) return;
    const list = NICHES.find(n => n[0] === b.dataset.niche)?.[2];
    root.querySelectorAll('[data-niche]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    cards.forEach(c => { c.hidden = !!list && !list.includes(c.dataset.style.replace(/^lib_/, '')); });
  };
  $('#styles', root).onclick = e => { const c = e.target.closest('[data-style]'); if (c) { sessionStorage.setItem(PICK_STYLE, c.dataset.style); location.hash = '#/'; } };
  return () => { gone = true; stop(); io.disconnect(); };
}
