// Router: #/ landing + projects · footer pages #/youtube #/editors #/pricing · #/p/:id vibe workspace · #/studio/:id[/page] pro editor
import { S, loadProject, hydrateMedia, saveProjectNow, isDirty } from './store.js';
import { engine } from './engine.js';
import { mountLanding, mountTemplates, mountYouTube } from './landing.js';
import { syncBrands } from './brand-ui.js';
import { mountCreators, mountEditors, mountPricing, isLoggedIn } from './marketing.js';
import { mountLegal } from './legal.js';
import { mountVibe } from './vibe.js';
import { mountStudio } from './studio.js';
import { toast } from './util.js';
import { initCloud, cloudEnabled, user, onAuthChange, rememberAfterLogin, passwordResetPending } from './cloud.js';
import { mountLogin } from './login.js';
import { mountImport, mountClaim } from './handoff.js';
import { mountDashboard } from './dashboard.js';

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

async function route() {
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
    document.title = `${p.name} — Zhorts`;
    dispose = mountVibe(app, { home: nav.home, studio: () => nav.studio() });
  } else if ((m = h.match(/^\/studio\/([\w-]+)(?:\/(\w+))?/))) {
    const p = await openProject(m[1]);
    if (!p) { toast('Project not found', 'error'); return nav.home(); }
    document.title = `${p.name} — Zhorts Studio`;
    dispose = mountStudio(app, { home: nav.home, vibe: nav.vibe, page: m[2] || 'edit' });
  } else {
    if (S.project) { saveProjectNow(S.project); engine.pause(); }
    const page = h.split(/[?#]/)[0];
    if ((m = page.match(/^\/claim\/([\w-]+)$/))) {
      document.title = 'Your videos — Zhorts';
      dispose = mountClaim(app, { id: m[1], home: nav.home });
    } else if (page === '/templates') {
      document.title = 'Templates — Zhorts';
      dispose = mountTemplates(app);
    } else if (page === '/projects') {
      document.title = 'Projects — Zhorts';
      dispose = mountDashboard(app, { open: nav.open });
    } else if (page === '/import') {
      document.title = 'Import — Zhorts';
      dispose = mountImport(app, { home: nav.home, src: new URLSearchParams(h.split('?')[1] || '').get('src') });
    } else if (page === '/youtube') {
      document.title = isLoggedIn() ? 'YouTube to Shorts — Zhorts' : 'Zhorts — Turn your YouTube videos into Shorts';
      dispose = isLoggedIn() ? mountYouTube(app) : mountCreators(app);
    } else if (page === '/editors') {
      document.title = 'Zhorts for video editors — Don\'t just edit. Vibe edit.';
      dispose = mountEditors(app);
    } else if (page === '/privacy' || page === '/terms') {
      document.title = (page === '/terms' ? 'Terms of Service' : 'Privacy Policy') + ' — Zhorts';
      dispose = mountLegal(app, page.slice(1));
    } else if (page === '/pricing') {
      document.title = 'Pricing — Zhorts';
      dispose = mountPricing(app);
    } else {
      document.title = 'Zhorts — Vibe edit your next video';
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
  if (u) syncBrands();
  if (/^\/(p|studio)\//.test(h) && u) return; // keep editing undisturbed
  route();
});
initCloud().finally(() => { route(); syncBrands(); });

// Another tab saved the open project: pick up its copy instead of keeping a stale one (unless this tab has unsaved edits).
addEventListener('storage', e => {
  const p = S.project;
  if (!p || e.key !== 'zhorts.p.' + p.id || !e.newValue || isDirty(p)) return;
  engine.pause(); S.project = null; route();
});
