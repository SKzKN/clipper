// #/projects — the signed-in workspace: the rail every app page shares, and all projects in a wall, sorted into folders.
import { esc, fmt, timeAgo, toast, $, modal, bus } from './util.js';
import { listProjects, loadProject, saveProjectNow, deleteProject, cloudHooks } from './store.js';
import { I, dropdown } from './ui.js';
import { cloudEnabled, user, creditsNow, refreshCredits, fmtCredits, projectsComing } from './cloud.js';
import { bindHeader, avatarInner, pickHTML, bindPicks } from './marketing.js';
import { IC, zMark } from './site.js';
import { tr, dayOf } from './i18n.js';

const DOTS = `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>`;

// Folders: a project's folder is saved in the project (so it follows the account); empty folders are remembered here.
const FKEY = () => 'zhorts.folders.' + (cloudHooks.uid() || 'local');
const savedFolders = () => { try { return JSON.parse(localStorage.getItem(FKEY()) || '[]').filter(x => typeof x === 'string'); } catch { return []; } };
const saveFolders = list => { try { localStorage.setItem(FKEY(), JSON.stringify(list)); } catch {} };
const SORTS = { recent: 'Last edited', name: 'Name', oldest: 'Oldest first' };
const NONE = '\u0000none';

const account = () => (cloudEnabled && user()) || null;
export function firstName() {
  const u = account();
  const raw = u ? String(u.user_metadata?.full_name || u.email || '').trim().split(/[\s@._]/)[0] : '';
  return raw ? raw[0].toUpperCase() + raw.slice(1) : '';
}
export const allFolders = () => [...new Set([...savedFolders(), ...listProjects().map(x => x.folder).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
// One project, in the shape its video has. Used on the Projects page and on the signed-in home.
export const projectCard = (x, { folder = true, more = true } = {}) => `
      <article class="z-pcard${/^(16:9|2\d:9)$/.test(x.aspect) ? ' wide' : ''}" data-open="${x.id}" tabindex="0" role="link" aria-label="Open ${esc(x.name)}" style="--ar:${/^\d+:\d+$/.test(x.aspect) ? x.aspect.replace(':', '/') : '9/16'}">
        <div class="th">${x.thumb ? `<img src="${x.thumb}" alt="">` : I.film}</div>
        <div class="t">${esc(x.name)}</div>
        <div class="m">${x.secs ? `<span class="z-num">${fmt(x.secs)}</span>` : ''}<span title="Edited ${timeAgo(x.updatedAt)}">${timeAgo(x.updatedAt)}</span></div>
        ${x.folder && folder ? `<div class="bd">${esc(x.folder)}</div>` : ''}
        ${more ? `<button class="more" type="button" data-more="${x.id}" aria-label="More for ${esc(x.name)}" aria-haspopup="menu">${DOTS}</button>` : ''}
      </article>`;

// The workspace rail shared by the signed-in home ('new') and the Projects page ('projects').
const JUMP = 'zhorts.dash.jump'; // what the Projects page should do on arrival: {folder} or {search:true}
export function sideHTML(active) {
  const u = account(), on = key => (active === key ? ' on" aria-current="page' : '');
  const it = (key, icon, label) => `<a class="it${on(key)}" href="#/${key}">${icon}<span>${label}</span></a>`;
  return `<aside class="z-side" aria-label="Workspace">
      <div class="z-side-top"><a class="z-brand" href="#/" aria-label="Zhorts home">${zMark(28)}<span>Zhorts</span></a>
        ${u ? `<button type="button" class="avatar" data-account title="${esc(u.email || 'Account')}" aria-label="Account" aria-haspopup="menu">${avatarInner(u)}</button>` : cloudEnabled ? '<a class="z-login" href="#/login">Log in</a>' : ''}</div>
      <nav class="z-side-nav" aria-label="Zhorts pages">
        <a class="it new${on('new')}" href="#/" data-side-new>${IC.plus}<span>New video</span></a>
        <div class="it-2">${it('projects', IC.grid, 'Projects')}<button type="button" class="find" data-focus-search title="Search projects" aria-label="Search projects">${IC.search}</button></div>
        ${it('templates', IC.tpl, 'Templates')}
        ${it('styles', IC.look, 'Styles')}
      </nav>
      <div class="z-side-sec" id="side-folders"></div>
      <div class="z-side-sec" id="side-recent"></div>
      <div class="z-side-foot" id="side-credits"></div>
    </aside>`;
}
export function fillSide(root, activeFolder = null) {
  const folders = $('#side-folders', root), list = listProjects(), names = allFolders(); if (!folders) return; // the page that is there now has no such menu
  folders.innerHTML = names.length ? `<h2>Folders</h2>${names.map(n => `<button type="button" class="it${activeFolder === n ? ' on' : ''}" data-folder="${esc(n)}">${IC.folder}<span>${esc(n)}</span></button>`).join('')}` : '';
  $('#side-recent', root).innerHTML = list.length ? `<h2>Recent</h2>${list.slice(0, 5).map(x => `<a class="it" href="#/p/${x.id}">${x.thumb ? `<img class="mini" src="${x.thumb}" alt="">` : '<i class="mini" aria-hidden="true"></i>'}<span>${esc(x.name)}</span></a>`).join('')}` : '';
}
export function sideCredits(root) {
  if (!cloudEnabled) return;
  const show = c => {
    const el = $('#side-credits', root); if (!c || !el) return;
    const pct = Math.max(0, Math.min(100, (Number(c.monthly) / Number(c.allowance || 1)) * 100));
    el.innerHTML = `<p><b class="z-num">${fmtCredits(c.total)}</b> <span>AI credits left</span></p><i class="bar"><b style="width:${pct}%"></b></i><small><span>${esc(c.plan_name || 'Free')} plan</span><span>Refills ${esc(dayOf(c.resets_on))}</span></small><a href="#/pricing">Get more</a>`;
  };
  show(creditsNow()); refreshCredits().then(show).catch(() => {});
}
// On pages other than Projects, the rail's Search and folder items lead to the Projects page.
export function sideJumps(page) {
  page.addEventListener('click', e => {
    const f = e.target.closest('.z-side [data-folder]'), s = e.target.closest('.z-side [data-focus-search]');
    if (!f && !s) return;
    sessionStorage.setItem(JUMP, JSON.stringify(f ? { folder: f.dataset.folder } : { search: true }));
    location.hash = '#/projects';
  });
}

export function mountDashboard(root, { open }) {
  const view = { q: '', folder: null, sort: localStorage.getItem('zhorts.dash.sort') || 'recent' }; // folder: null = all, NONE = not in a folder
  root.innerHTML = `<div class="landing z z-app z-p-projects">
    ${sideHTML('projects')}
    <main class="z-main">
      <section class="z-row z-page">
        <header>
          <h1>Projects</h1>
          <label class="z-find">${IC.search}<input type="search" id="q" placeholder="Search projects…" aria-label="Search projects" autocomplete="off"></label>
          <a class="zb primary z-new" href="#/">${IC.plus}<span>New video</span></a>
        </header>
        <div class="z-tabs">
          <div id="folders" role="group" aria-label="Folders"></div>
          <button class="z-tool" type="button" data-new-folder>${IC.plus}<span>New folder</span></button>
          ${pickHTML('sort', 'Sort by', Object.entries(SORTS).map(([k, v]) => `<option value="${k}"${k === view.sort ? ' selected' : ''}>${v}</option>`).join(''))}
        </div>
        <div class="z-pj-wall" id="grid"></div>
      </section>
    </main>
  </div>`;
  bindHeader(root); bindPicks(root);
  const grid = $('#grid', root), foldersEl = $('#folders', root), q = $('#q', root);

  const all = () => listProjects();
  const folderNames = allFolders;
  const inView = () => {
    let list = all();
    if (view.folder === NONE) list = list.filter(x => !x.folder);
    else if (view.folder) list = list.filter(x => x.folder === view.folder);
    const s = view.q.trim().toLowerCase();
    if (s) list = list.filter(x => (x.name || '').toLowerCase().includes(s));
    if (view.sort === 'name') list = [...list].sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true }));
    else if (view.sort === 'oldest') list = [...list].sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
    return list;
  };

  function render() {
    if (!grid.isConnected) return fillSide(root); // left while a window was open, and that one is done now
    const list = all(), names = folderNames();
    if (view.folder && view.folder !== NONE && !names.includes(view.folder)) view.folder = null;
    const count = f => (f === null ? list.length : f === NONE ? list.filter(x => !x.folder).length : list.filter(x => x.folder === f).length);
    const tab = (f, label) => `<button type="button" class="z-folder" aria-pressed="${view.folder === f}" data-folder="${f === null ? '' : esc(f)}"><span class="n">${esc(label)}</span> <span class="c z-num">${count(f)}</span></button>`;
    foldersEl.innerHTML = tab(null, 'All projects') + names.map(n => tab(n, n)).join('') + (names.length ? tab(NONE, 'No folder') : '');
    const shown = inView(), folder = view.folder && view.folder !== NONE;
    grid.innerHTML = (shown.length ? shown.map(x => projectCard(x, { folder: !view.folder })).join('')
      : !list.length && projectsComing() ? '<div class="z-none"><p>Loading your projects…</p></div>'
      : `<div class="z-none"><h2>${list.length ? 'Nothing here' : 'No videos yet'}</h2><p>${list.length ? (view.q ? 'No project matches that search.' : 'This folder is empty. Use the three dots on a project to move it here.') : 'Describe a video and Zhorts cuts it for you. It will show up here.'}</p>${list.length ? '' : `<a class="zb primary" href="#/">${IC.plus}<span>New video</span></a>`}</div>`)
      + (folder ? '<button type="button" class="zb text z-del" data-del-folder>Remove folder</button>' : '');
    fillSide(root, view.folder);
  }
  sideCredits(root);
  try { const j = JSON.parse(sessionStorage.getItem(JUMP) || 'null'); sessionStorage.removeItem(JUMP); if (j?.folder) view.folder = j.folder; if (j?.search) setTimeout(() => q.focus(), 80); } catch {}
  render();

  // ---- actions
  const change = async (id, fn) => { const p = await loadProject(id); if (p) { fn(p); saveProjectNow(p); } if (grid.isConnected) render(); }; // the list has it at once
  const setFolder = (id, name) => change(id, p => { if (name) p.folder = name; else delete p.folder; });
  const ask = (title, label, value, ok, done) => modal(`<h3>${esc(title)}</h3>
      <label class="ho-field"><span>${esc(label)}</span><input type="text" id="dlg-in" maxlength="60" value="${esc(value)}"></label>
      <div class="ho-actions"><button class="btn" data-close type="button">Cancel</button><button class="btn primary" id="dlg-ok" type="button">${esc(ok)}</button></div>`, {
    width: 400,
    onMount: (el, close) => {
      const inp = $('#dlg-in', el), go = () => { const v = inp.value.trim().replace(/\s+/g, ' '); if (!v) return inp.focus(); close(); done(v); };
      $('#dlg-ok', el).onclick = go; inp.onkeydown = e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') close(); };
      setTimeout(() => { inp.focus(); inp.select(); }, 30);
    },
  });
  const newFolder = then => ask('New folder', 'Folder name', '', 'Create', name => {
    saveFolders([...new Set([...savedFolders(), name])]);
    if (then) then(name); else { view.folder = name; }
    render();
  });
  const menu = (btn, id) => {
    const x = all().find(p => p.id === id); if (!x) return;
    const names = folderNames();
    dropdown(btn, `<div class="it" data-do="open">Open</div><div class="it" data-do="rename">Rename</div>
      <div class="sep"></div><div class="lbl">Move to</div>
      ${names.map(n => `<div class="it${x.folder === n ? ' on' : ''}" data-move="${esc(n)}">${esc(n)}</div>`).join('')}
      ${x.folder ? '<div class="it" data-move="">No folder</div>' : ''}
      <div class="it" data-do="newf">New folder…</div>
      <div class="sep"></div><div class="it danger" data-do="del">Delete</div>`, {
      align: btn.getBoundingClientRect().left < innerWidth / 2 ? 'left' : 'right',
      onMount(d, close) {
        d.querySelectorAll('[data-move]').forEach(it => (it.onclick = () => { close(); setFolder(id, it.dataset.move); }));
        d.querySelectorAll('[data-do]').forEach(it => (it.onclick = () => {
          close();
          const a = it.dataset.do;
          if (a === 'open') open(id);
          else if (a === 'rename') ask('Rename project', 'Name', x.name || '', 'Save', name => change(id, p => { p.name = name; }));
          else if (a === 'newf') newFolder(name => setFolder(id, name));
          else if (a === 'del' && confirm(tr(`Delete “${x.name}”? This cannot be undone.`))) { deleteProject(id); render(); }
        }));
      },
    });
  };

  // listeners go on this page's own element, so mounting the page again never doubles them
  const page = root.firstElementChild;
  page.addEventListener('click', e => {
    const t = e.target;
    const more = t.closest('[data-more]'); if (more) { e.stopPropagation(); menu(more, more.dataset.more); return; }
    const f = t.closest('[data-folder]'); if (f) { view.folder = f.dataset.folder === '' ? null : f.dataset.folder; render(); return; }
    if (t.closest('[data-new-folder]')) return void newFolder();
    if (t.closest('[data-focus-search]')) return void q.focus();
    if (t.closest('[data-del-folder]')) {
      const name = view.folder, n = all().filter(x => x.folder === name).length;
      if (!confirm(tr(n ? `Remove the folder “${name}”? Its ${n} project${n === 1 ? '' : 's'} will be kept, without a folder.` : `Remove the folder “${name}”?`))) return;
      all().filter(x => x.folder === name).forEach(x => setFolder(x.id, ''));
      saveFolders(savedFolders().filter(x => x !== name)); view.folder = null; render(); toast('Folder removed');
      return;
    }
    const card = t.closest('[data-open]'); if (card) open(card.dataset.open);
  });
  page.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.z-pcard')) { e.preventDefault(); open(e.target.dataset.open); }
  });
  const slash = e => { if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') && !document.querySelector('.modal, .dropdown')) { e.preventDefault(); q.focus(); } };
  addEventListener('keydown', slash);
  q.oninput = () => { view.q = q.value; render(); };
  $('#sort', root).onchange = e => { view.sort = e.target.value; localStorage.setItem('zhorts.dash.sort', view.sort); render(); };
  const offList = bus.on('projects', render); // more of them came from the account
  return () => { removeEventListener('keydown', slash); offList(); };
}
