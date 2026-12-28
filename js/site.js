// Pieces the pages share: small icons, the logo's Z in its own colours, the frame of a small video, the black last section,
// headlines that fill the room they have, and a menu that is black over a black first section.
import { bus, uid, $, $$ } from './util.js';
import { letters } from './take.js';

const P = (d, s = 20) => `<svg class="ic" viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const IC = {
  plus: P('<path d="M12 5v14M5 12h14"/>'), right: P('<path d="M5 12h14M13 6l6 6-6 6"/>'), up: P('<path d="M12 19V5M6 11l6-6 6 6"/>'), chev: P('<path d="M6 9l6 6 6-6"/>', 16),
  check: P('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), x: P('<path d="M6 6l12 12M18 6L6 18"/>', 18), menu: P('<path d="M4 8h16M4 16h16"/>'), search: P('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  link: P('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'), folder: P('<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/>'),
  grid: P('<rect x="4" y="4" width="7" height="7" rx="1.6"/><rect x="13" y="4" width="7" height="7" rx="1.6"/><rect x="4" y="13" width="7" height="7" rx="1.6"/><rect x="13" y="13" width="7" height="7" rx="1.6"/>'), tpl: P('<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M4 9.5h16M9.5 9.5V20"/>'),
  look: P('<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-.9 2-1.9 0-1.4-1.1-1.7-1.1-2.9 0-1 .8-1.7 1.9-1.7h2.2a3.5 3.5 0 0 0 3.5-3.5c0-4-3.8-7-8.5-7Z"/><path d="M7.8 11.5h.01M10.3 7.8h.01M14.6 7.8h.01"/>'), tag: P('<path d="M4 12.5V5.5A1.5 1.5 0 0 1 5.5 4h7L20 11.5a1.8 1.8 0 0 1 0 2.5l-6 6a1.8 1.8 0 0 1-2.5 0Z"/><path d="M8.5 8.5h.01"/>'),
  talk: P('<path d="M4 6.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4.5 3.5V16.5H6a2 2 0 0 1-2-2Z"/>'), pen: P('<path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19Z"/>'), out: P('<path d="M12 15V4M7.5 8 12 3.5 16.5 8M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14"/>'), sliders: P('<path d="M5 7h9M18 7h1M5 17h1M10 17h9"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
  dots: P('<path d="M5.5 12h.01M12 12h.01M18.5 12h.01" stroke-width="3.4"/>'),
  sound: P('<path d="M4 9.5v5h3.5l5 4v-13l-5 4Z"/><path d="M16 9.2a4 4 0 0 1 0 5.6M18.6 6.6a7.7 7.7 0 0 1 0 10.8"/>'), play: P('<path d="M8 5.5v13L18.5 12Z" fill="currentColor"/>'), pause: P('<path d="M8.5 6.5v11M15.5 6.5v11" stroke-width="3.4"/>'),
  loop: P('<path d="M5 11V9.5A2.5 2.5 0 0 1 7.5 7H19M16 4l3 3-3 3M19 13v1.5a2.5 2.5 0 0 1-2.5 2.5H5M8 20l-3-3 3-3"/>'),
};
// The logo's Z in its own blend: pink to orange on top, orange to pink below, blue, pink, blue on the way down. drawn: it writes itself
const zed = (cls, attrs, drawn) => {
  const [a, b, c] = [uid('g'), uid('g'), uid('g')], len = drawn ? ' pathLength="1"' : '', stops = (x, y) => `<stop stop-color="${x}"/><stop offset="1" stop-color="${y}"/>`;
  return `<svg class="${cls}" viewBox="78 64 356 384" aria-hidden="true"${attrs}><defs><linearGradient id="${a}" x1="0" y1=".6" x2="1" y2=".4">${stops('#FF4F8B', '#FF8A3D')}</linearGradient><linearGradient id="${b}" x1="0" y1=".6" x2="1" y2=".4">${stops('#FF8A3D', '#FF4F8B')}</linearGradient><linearGradient id="${c}" x1=".2" y1=".8" x2=".8" y2=".2"><stop stop-color="#5B8CFF"/><stop offset=".5" stop-color="#FF4F8B"/><stop offset="1" stop-color="#5B8CFF"/></linearGradient></defs><g stroke-width="128" stroke-linecap="round" fill="none"><path class="za"${len} d="M142 144L370 128" stroke="url(#${a})"/><path class="zm"${len} d="M142 384L370 368" stroke="url(#${b})"/><path class="zd"${len} d="M370 128L142 384" stroke="url(#${c})"/></g></svg>`;
};
export const zMark = (size = 28) => zed('z-z', ` width="${+(size * 356 / 384).toFixed(1)}" height="${size}"`); // beside the name, and where Zhorts speaks
export const zLetter = () => `<span class="z-sr">Z</span>${zed('z-hz', '')}`; // the first letter of Zhorts inside a headline
export const zArt = () => zed('z-art', '', true); // behind a video, as tall as the section
// A window on the logo's blend for a piece that starts at x and is w wide, both in % of the row it stands in: all pieces together show one blend.
export const span = (x, w) => `--of:${+(1e4 / w).toFixed(2)}%;--at:${w < 100 ? +(x / (100 - w) * 100).toFixed(2) : 0}%`;
export const vidHTML = (id, label, cls = '') => `<div class="z-vid ${cls}"><canvas id="${id}" role="img" aria-label="${label}"></canvas></div>`;
// The last section of a public page. act: the text of the button, or something else to do there
export const closingHTML = (title, text, act) => `<section class="z-hero z-closing z-on z-night"><div class="z-hero-in"><div class="z-hero-l"><h2 class="z-mega">${title}</h2><p class="z-lead">${text}</p>${act.startsWith('<') ? act : `<button type="button" class="zb lg primary" data-start>${act} ${IC.right}</button>`}</div><div class="z-hero-r">${zArt()}${vidHTML('endvid', 'The finished Short, playing')}</div></div></section>`;

// Headlines (.z-mega) are measured once at 100 px, so their widest line fills the room it has; css/site.css does the rest.
function fit(root) {
  $$('.z-mega', root).forEach(el => {
    const c = el.cloneNode(true); c.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;width:max-content;left:0;top:0;padding:0'; c.style.setProperty('font-size', '100px', 'important'); el.parentNode.append(c);
    const w = c.getBoundingClientRect().width / 100; c.remove(); if (w) { el.style.setProperty('--w', w.toFixed(3)); el.style.setProperty('--rows', el.querySelectorAll('br').length + 1); }
  });
}
export function fitHeadlines(root) {
  const page = root.firstElementChild, again = () => { if (page.isConnected) fit(page); };
  Promise.resolve().then(again); letters().then(again); // the texts of another language are in place by then, and so are the letters
}
bus.on('lang', () => { const page = $('#app')?.firstElementChild; if (page) fit(page); }); // one for whichever page is on screen: a listener for every page would keep the ones that were left in memory
// The menu lies over the first section: black while that one is black, and with the page's own ground once the page has moved.
export function menuOver(root) {
  const page = root.firstElementChild, bar = $('.z-nav', page); if (!bar) return;
  const dark = [...page.children].filter(el => el.matches('.z-night, .z-foot'));
  const set = () => {
    const at = page.getBoundingClientRect().top + bar.offsetHeight / 2;
    bar.classList.toggle('moved', page.scrollTop > 24);
    bar.classList.toggle('z-night', dark.some(el => { const b = el.getBoundingClientRect(); return b.top <= at && b.bottom > at; }));
  };
  page.addEventListener('scroll', set, { passive: true }); set();
}
