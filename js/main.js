// Router: #/ landing + projects · footer pages #/youtube #/editors #/pricing · #/p/:id vibe workspace · #/studio/:id[/page] pro editor
import { S, loadProject, hydrateMedia, saveProjectNow, isDirty } from './store.js';
import { engine } from './engine.js';
import { mountLanding, mountTemplates } from './landing.js';
import { mountCreators, mountEditors, mountPricing } from './marketing.js';
import { applyMeta, routeOfPath } from './seo.js';
import { toast } from './util.js';
import { initCloud, cloudEnabled, user, onAuthChange, rememberAfterLogin, passwordResetPending } from './cloud.js';
import { mountLogin } from './login.js';
import { mountDashboard } from './dashboard.js';

// The editors, hand-off and legal pages load only when someone opens them, so the home page downloads less.
const lazy = { vibe: () => import('./vibe.js'), studio: () => import('./studio.js'), handoff: () => import('./handoff.js'), legal: () => import('./legal.js') };

// A public page opened at its own address (zhorts.pro/youtube/, see js/seo.js) shows that route.
{
  const r = !location.hash && routeOfPath(location.pathname);
  if (r) history.replaceState(null, '', '/#' + r);
}

const app = document.getElementById('app');
let dispose = null;

async function openProject(id) {
  if (S.project?.id === id) return S.project;
  if (S.project) saveProjectNow(S.project);
  const p = loadProject(id);
  if (!p || (p.owner && p.owner !== user()?.id)) return null; // someone else's project on a shared computer
  S.project = p; S.undo = []; S.redo = []; S.selection.clear();
  await hydrateMedia(p);
  engine.setProject(p);
  return p;
}

const nav = {
  home: () => { location.hash = '#/'; },
  open: id => { location.hash = '#/p/' + id; },
  studio: (page) => { location.hash = `#/studio/${S.project.id}${page ? '/' + page : ''}`; },
  vibe: () => { location.hash = '#/p/' + S.project.id; },
};

let routing = 0;
async function route() {
  const ticket = ++routing; // a newer route() started while this one waited for a module: let it win
  const h = location.hash.replace(/^#/, '') || '/';
  dispose?.(); dispose = null;
  document.querySelectorAll('.dropdown').forEach(d => d.remove());
  let m;
  // Editors need an account once accounts are switched on; come back here after signing in.
  if (cloudEnabled && !user() && /^\/(p|studio|import|claim|projects|templates)(\/|\?|$)/.test(h)) {
    rememberAfterLogin('#' + h);
    if (S.project) { saveProjectNow(S.project); engine.pause(); S.project = null; }
    location.replace('#/login');
    return;
  }
  // Came back from a password-reset email: choose the new password before anything else.
  if (passwordResetPending() && h !== '/login') { location.replace('#/login'); return; }
  if (h === '/login') {
    if (S.project) { saveProjectNow(S.project); engine.pause(); }
    document.title = 'Log in — Zhorts';
    dispose = mountLogin(app, { home: nav.home });
    return;
  }
  if ((m = h.match(/^\/p\/([\w-]+)/))) {
    const p = await openProject(m[1]);
    if (!p) { toast('Project not found', 'error'); return nav.home(); }
    const { mountVibe } = await lazy.vibe();
    if (ticket !== routing) return;
    document.title = `${p.name} — Zhorts`;
    dispose = mountVibe(app, { home: nav.home, studio: () => nav.studio() });
  } else if ((m = h.match(/^\/studio\/([\w-]+)(?:\/(\w+))?/))) {
    const p = await openProject(m[1]);
    if (!p) { toast('Project not found', 'error'); return nav.home(); }
    const { mountStudio } = await lazy.studio();
    if (ticket !== routing) return;
    document.title = `${p.name} — Zhorts Studio`;
    dispose = mountStudio(app, { home: nav.home, vibe: nav.vibe, page: m[2] || 'edit' });
  } else {
    if (S.project) { saveProjectNow(S.project); engine.pause(); }
    const page = h.split(/[?#]/)[0];
    if ((m = page.match(/^\/claim\/([\w-]+)$/))) {
      const { mountClaim } = await lazy.handoff();
      if (ticket !== routing) return;
      document.title = 'Your videos — Zhorts';
      dispose = mountClaim(app, { id: m[1], home: nav.home });
    } else if (page === '/templates') {
      document.title = 'Templates — Zhorts';
      dispose = mountTemplates(app);
    } else if (page === '/projects') {
      document.title = 'Projects — Zhorts';
      dispose = mountDashboard(app, { open: nav.open });
    } else if (page === '/import') {
      const { mountImport } = await lazy.handoff();
      if (ticket !== routing) return;
      document.title = 'Import — Zhorts';
      dispose = mountImport(app, { home: nav.home, src: new URLSearchParams(h.split('?')[1] || '').get('src') });
    } else if (page === '/youtube') {
      applyMeta('/youtube');
      dispose = mountCreators(app);
    } else if (page === '/editors') {
      applyMeta('/editors');
      dispose = mountEditors(app);
    } else if (page === '/privacy' || page === '/terms') {
      const { mountLegal } = await lazy.legal();
      if (ticket !== routing) return;
      applyMeta(page);
      dispose = mountLegal(app, page.slice(1));
    } else if (page === '/pricing') {
      applyMeta('/pricing');
      dispose = mountPricing(app);
    } else {
      applyMeta('/');
      dispose = mountLanding(app, { open: nav.open });
    }
  }
}

addEventListener('hashchange', route);
addEventListener('beforeunload', () => S.project && saveProjectNow(S.project));
// Signing in or out changes the header, the project list and who may open an editor.
onAuthChange(u => {
  const h = location.hash.replace(/^#/, '') || '/';
  if (!u && S.project) S.project = null;
  if (/^\/(p|studio)\//.test(h) && u) return; // keep editing undisturbed
  route();
});
initCloud().finally(route);

// Another tab saved the open project: pick up its copy instead of keeping a stale one (unless this tab has unsaved edits).
addEventListener('storage', e => {
  const p = S.project;
  if (!p || e.key !== 'zhorts.p.' + p.id || !e.newValue || isDirty(p)) return;
  engine.pause(); S.project = null; route();
});
