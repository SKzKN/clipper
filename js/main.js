import { onPage, onScreen } from './journal.js'; // first, so that it hears of everything that goes wrong
// Router: #/ landing + projects · footer pages #/youtube #/editors #/pricing · #/p/:id vibe workspace · #/studio/:id[/page] pro editor
import { S, openProjects, loadProject, hydrateMedia, flushProject, saveBeforeLeaving, hasChanges } from './store.js';
import { engine } from './engine.js';
import { mountLanding, mountTemplates, mountYouTube } from './landing.js';
import { syncBrands } from './brand-ui.js';
import { syncTaste } from './taste.js';
import { mountCreators, mountEditors, mountPricing, isLoggedIn } from './marketing.js';
import { mountGallery } from './gallery.js';
import { mountLegal } from './legal.js';
import { mountVibe } from './vibe.js';
import { mountStudio } from './studio.js';
import { toast, bus, pageLetters, PHONE } from './util.js';
import { notYet } from './ui.js';
import { initCloud, cloudEnabled, user, onAuthChange, rememberAfterLogin, passwordResetPending, projectHere } from './cloud.js';
import { mountLogin } from './login.js';
import { mountImport, mountClaim } from './handoff.js';
import { mountDashboard, fillSide } from './dashboard.js';
import { langReady, lang } from './i18n.js';
import { countVisit } from './visit.js';
import { onWoke } from './awake.js';

const app = document.getElementById('app');
const waiting = app.innerHTML; // the sign that something is coming (index.html)
let dispose = null, current = 0, shown = null, routed = null;

// Puts a page on screen. Going from one page to another cross-fades (css/site.css, "between pages"); the bar and the side rail stay put.
const still = matchMedia('(prefers-reduced-motion: reduce)');
// What lies around a page (the ground behind it, scroll bars, windows on top) follows where we are: the white public pages, the black app, the chat editor or Studio.
const placeOf = page => /^#\/studio\//.test(page) ? 'studio' : /^#\/p\//.test(page) ? 'chat' : /^#\/(projects|templates|import|claim)\b/.test(page) || (isLoggedIn() && !/^#\/(login|editors|pricing|privacy|terms)\b/.test(page)) ? 'app' : 'public';
// Safari may get here before the styles do. Pages measure themselves as they are put up, so the first one waits for them,
// and a moment for the letters, which mostly are there already: then nothing changes shape in front of the visitor.
let styled = false;
const styles = Promise.all([
  new Promise(r => { if (document.readyState === 'complete' || [...document.querySelectorAll('link[rel=stylesheet]:not([data-letters])')].every(l => l.sheet)) r(); else addEventListener('load', r); }),
  Promise.race([pageLetters, new Promise(r => setTimeout(r, 500))]),
]).then(() => { styled = true; });
function show(turn, mount) {
  if (!styled) return styles.then(() => show(turn, mount));
  const page = location.hash.split('?')[0], moved = shown !== null && shown !== page;
  let done = false;
  const put = () => { if (!done && turn === current) { done = true; dispose?.(); document.documentElement.dataset.in = placeOf(page); dispose = mount(); shown = page; onScreen(); } }; // not when the visitor has already gone on
  if (!moved || still.matches || document.hidden || !document.startViewTransition) return put();
  const t = document.startViewTransition(put);
  for (const x of [t.ready, t.finished]) x.catch(() => {}); // skipped when the next page comes first
  setTimeout(put, 300); // a window that isn't being drawn would keep the old page
}

async function openProject(id, turn) {
  if (S.project?.id === id) return S.project;
  if (S.project) flushProject(S.project);
  const slow = setTimeout(() => { if (turn === current && !app.querySelector('.z-boot')) app.innerHTML = waiting; }, 400);
  await projectHere(id); clearTimeout(slow); if (turn !== current) return null;
  const p = await loadProject(id);
  if (turn !== current) return null; // the visitor has already gone on
  if (!p || (p.owner && p.owner !== user()?.id)) return null; // someone else's project on a shared computer
  S.project = p; S.undo = []; S.redo = []; S.selection.clear();
  await hydrateMedia(p);
  if (S.project === p) engine.setProject(p);
  return p;
}

const nav = {
  home: () => { location.hash = '#/'; },
  open: id => { location.hash = '#/p/' + id; },
  studio: (page) => { location.hash = `#/studio/${S.project.id}${page ? '/' + page : ''}`; },
  vibe: () => { location.hash = '#/p/' + S.project.id; },
};

async function route() {
  const h = location.hash.replace(/^#/, '') || '/';
  const turn = ++current; routed = location.hash; onPage(routed);
  dispose?.(); dispose = null;
  document.querySelectorAll('.dropdown').forEach(d => d.remove());
  let m;
  // Editors need an account once accounts are switched on; come back here after signing in.
  if (cloudEnabled && !user() && /^\/(p|studio|import|claim|projects|templates)(\/|\?|$)/.test(h)) {
    rememberAfterLogin('#' + h);
    if (S.project) { flushProject(S.project); engine.pause(); S.project = null; }
    location.replace('#/login');
    return;
  }
  // Came back from a password-reset email: choose the new password before anything else.
  if (passwordResetPending() && h !== '/login') { location.replace('#/login'); return; }
  if (h === '/login') {
    if (S.project) { flushProject(S.project); engine.pause(); }
    document.title = 'Log in — Zhorts';
    show(turn, () => mountLogin(app, { home: nav.home }));
    return;
  }
  if ((m = h.match(/^\/p\/([\w-]+)/))) {
    const p = await openProject(m[1], turn);
    if (turn !== current) return;
    if (!p) { toast('Project not found', 'error'); return nav.home(); }
    document.title = `${p.name} — Zhorts`;
    show(turn, () => mountVibe(app, { home: nav.home, studio: () => nav.studio() }));
  } else if ((m = h.match(/^\/studio\/([\w-]+)(?:\/(\w+))?/))) {
    const p = await openProject(m[1], turn);
    if (turn !== current) return;
    if (!p) { toast('Project not found', 'error'); return nav.home(); }
    document.title = `${p.name} — Zhorts Studio`;
    show(turn, () => mountStudio(app, { home: nav.home, vibe: nav.vibe, page: m[2] || 'edit' }));
  } else {
    if (S.project) { flushProject(S.project); engine.pause(); }
    const page = h.split(/[?#]/)[0];
    if ((m = page.match(/^\/claim\/([\w-]+)$/))) {
      document.title = 'Your videos — Zhorts';
      show(turn, () => mountClaim(app, { id: m[1], home: nav.home }));
    } else if (page === '/templates') {
      document.title = 'Templates — Zhorts';
      show(turn, () => mountTemplates(app));
    } else if (page === '/styles') {
      document.title = 'Video styles — Zhorts';
      show(turn, () => mountGallery(app));
    } else if (page === '/projects') {
      document.title = 'Projects — Zhorts';
      show(turn, () => mountDashboard(app, { open: nav.open }));
    } else if (page === '/import') {
      document.title = 'Import — Zhorts';
      show(turn, () => mountImport(app, { home: nav.home, src: new URLSearchParams(h.split('?')[1] || '').get('src') }));
    } else if (page === '/youtube') {
      document.title = isLoggedIn() ? 'YouTube to Shorts — Zhorts' : 'Zhorts — Turn your YouTube videos into Shorts';
      show(turn, () => isLoggedIn() ? mountYouTube(app) : mountCreators(app));
    } else if (page === '/editors') {
      document.title = 'Zhorts for video editors — Don\'t just edit. Vibe edit.';
      show(turn, () => mountEditors(app));
    } else if (page === '/privacy' || page === '/terms') {
      document.title = (page === '/terms' ? 'Terms of Service' : 'Privacy Policy') + ' — Zhorts';
      show(turn, () => mountLegal(app, page.slice(1)));
    } else if (page === '/pricing') {
      document.title = 'Pricing — Zhorts';
      show(turn, () => mountPricing(app));
    } else {
      document.title = 'Zhorts — Vibe edit your next video';
      show(turn, () => mountLanding(app, { open: nav.open }));
    }
  }
}

addEventListener('hashchange', route);
addEventListener('popstate', () => { const turn = current; setTimeout(() => { if (turn === current && routed !== null && location.hash !== routed) route(); }, 50); }); // Studio writes its open page into the address, and after that Chrome doesn't report a hashchange for Back; when it does, the page is on its way already
bus.on('notyet', () => notYet());
onWoke(() => { if (S.project && engine.p === S.project && !engine.playing) { engine.sync(); engine.draw(); } }); // the picture can be gone after a sleep
for (const leaving of ['beforeunload', 'pagehide']) addEventListener(leaving, () => saveBeforeLeaving(S.project));
document.addEventListener('visibilitychange', () => { if (!document.hidden) return; if (PHONE && !engine.placed) engine.pause(); saveBeforeLeaving(S.project); }); // a phone may throw a sleeping page away without another word
// Signing in or out changes the header, the project list and who may open an editor.
onAuthChange(u => {
  const h = location.hash.replace(/^#/, '') || '/';
  if (!u && S.project) S.project = null;
  if (u) { syncBrands(); syncTaste(); }
  if (/^\/(p|studio)\//.test(h) && u) return; // keep editing undisturbed
  route();
});
bus.on('projects', () => fillSide(app));
// The first screen is made of what is on this device; the account is asked behind it (js/cloud.js).
Promise.all([langReady, openProjects(), initCloud()]).finally(() => { route(); syncBrands(); syncTaste(); countVisit(lang()); });
// The texts change by themselves (js/i18n.js); a page with pictures drawn in the old language is put up again, unless something was started on it.
bus.on('lang', () => {
  if (/^#\/(p|studio|login|import|claim)\b/.test(location.hash)) return;
  const begun = app.querySelector('.attach, .z-dots') || [...app.querySelectorAll('textarea, input:not([type=file], [type=checkbox], [type=radio], [type=range], [type=color])')].some(x => x.value !== x.defaultValue);
  if (begun) return;
  const y = app.firstElementChild?.scrollTop || 0;
  document.querySelectorAll('.dropdown').forEach(d => d.remove());
  route(); if (app.firstElementChild) app.firstElementChild.scrollTop = y;
});

// Another tab saved the open project: pick up its copy instead of keeping a stale one (unless this tab has unsaved edits).
bus.on('saved-elsewhere', ({ id }) => {
  const p = S.project;
  if (p?.id !== id || hasChanges(p)) return;
  engine.pause(); S.project = null; route();
});
