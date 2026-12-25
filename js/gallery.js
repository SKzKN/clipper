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
import { calm } from './take.js';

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

// Cards that play their own little video while the pointer or the keyboard is on them, and show their still otherwise.
// of(card) → { ctx, p, dur, from } or nothing when it isn't there yet; from: the second it starts at. → stop()
export function playCards(cards, of) {
  let raf = 0, playing = null, t0 = 0, eng = null;
  const draw = (it, t) => { eng ||= new Engine(); eng.p = it.p; eng.renderFrame(it.ctx, it.w || W, it.h || H, t); };
  const stop = () => { cancelAnimationFrame(raf); const it = playing; playing = null; if (it) it.end ? it.end() : draw(it, STILL); };
  const play = el => {
    const it = calm.matches ? null : of(el); if (!it || it === playing) return;
    stop(); playing = it; t0 = performance.now();
    const tick = now => { if (playing !== it) return; draw(it, ((now - t0) / 1000 + (it.from || 0)) % it.dur); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
  };
  cards.forEach(c => { c.onpointerenter = e => { if (e.pointerType === 'mouse') play(c); }; c.onpointerleave = stop; c.onfocus = () => { if (c.matches(':focus-visible')) play(c); }; c.onblur = stop; });
  return { draw, stop };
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
  root.innerHTML = signedIn ? `<div class="landing z z-app z-p-styles">
    ${sideHTML('styles')}
    <main class="z-main"><section class="z-row z-page">
      <header><h1>Styles</h1></header>
      <p class="z-intro">Each style sets the colours, type, captions and pacing. Pick one and your next video starts in it.</p>
      ${body}
    </section></main>
  </div>` : `<div class="landing z">
    ${headerHTML('styles')}
    <section class="z-wrap z-gal">
      <h1 class="z-big">Pick a look for your next Short</h1>
      <p class="z-lead">Each style sets the colours, type, captions and pacing. Choose one, add your clips, and change anything by asking.</p>
      ${body}
    </section>
    ${footerHTML()}
  </div>`;
  bindHeader(root);
  if (signedIn) { fillSide(root); sideCredits(root); sideJumps(root.firstElementChild); }

  // ---------- previews: a still for each, drawn when it is about to be seen; the one under the pointer plays ----------
  const items = new Map(), cards = [...root.querySelectorAll('.z-style')], { draw, stop } = playCards(cards, c => items.get(c));
  let gone = false;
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
  cards.forEach(c => io.observe(c));

  $('.z-niches', root).onclick = e => {
    const b = e.target.closest('[data-niche]'); if (!b) return;
    const list = NICHES.find(n => n[0] === b.dataset.niche)?.[2];
    root.querySelectorAll('[data-niche]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    cards.forEach(c => { c.hidden = !!list && !list.includes(c.dataset.style.replace(/^lib_/, '')); });
  };
  $('#styles', root).onclick = e => { const c = e.target.closest('[data-style]'); if (c) { sessionStorage.setItem(PICK_STYLE, c.dataset.style); location.hash = '#/'; } };
  return () => { gone = true; stop(); io.disconnect(); };
}
