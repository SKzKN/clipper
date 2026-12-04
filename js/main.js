// Router: #/ landing + projects · #/next redesign mockup · footer pages #/youtube #/editors #/pricing · #/p/:id vibe workspace · #/studio/:id[/page] pro editor
import { S, loadProject, hydrateMedia, saveProjectNow } from './store.js';
import { engine } from './engine.js';
import { mountLanding } from './landing.js';
import { mountLandingNext } from './landing-next.js';
import { mountCreators, mountEditors, mountPricing } from './marketing.js';
import { mountVibe } from './vibe.js';
import { mountStudio } from './studio.js';
import { toast } from './util.js';

const app = document.getElementById('app');
let dispose = null;

async function openProject(id) {
  if (S.project?.id === id) return S.project;
  if (S.project) saveProjectNow(S.project);
  const p = loadProject(id);
  if (!p) return null;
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
    if (page === '/youtube') {
      document.title = 'Zhorts — Turn your YouTube videos into Shorts';
      dispose = mountCreators(app);
    } else if (page === '/editors') {
      document.title = 'Zhorts for video editors — Don\'t just edit. Vibe edit.';
      dispose = mountEditors(app);
    } else if (page === '/next') {
      document.title = 'Zhorts — Describe the edit. Get the timeline.';
      dispose = mountLandingNext(app, { open: nav.open });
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
route();
