// #/projects — the signed-in workspace: a sidebar and every project in a searchable grid, sorted into folders.
import { esc, timeAgo, toast, $, modal, LOGO_SVG, WORDMARK } from './util.js';
import { listProjects, loadProject, saveProjectNow, deleteProject, cloudHooks } from './store.js';
import { I, dropdown } from './ui.js';
import { cloudEnabled, user, creditsNow, refreshCredits, fmtCredits } from './cloud.js';
import { bindHeader, accountHTML, avatarInner } from './marketing.js';
import { tr } from './i18n.js';

const IC = {
  search: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>`,
  folder: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`,
  tiles: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  spark: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg>`,
  palette: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-.9 2-1.9 0-1.3-1-1.6-1-2.7 0-1 .8-1.6 1.9-1.6h2.2a3.4 3.4 0 0 0 3.4-3.4C20.5 6.8 16.7 3.5 12 3.5z"/><circle cx="8" cy="11" r="1"/><circle cx="11.5" cy="7.5" r="1"/><circle cx="16" cy="9" r="1"/></svg>`,
  tag: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h7l9 9-7 7-9-9z"/><circle cx="8.5" cy="8.5" r="1.2"/></svg>`,
  chev: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`,
  dots: `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>`,
};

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
export const ownerAvatar = () => { const u = account(); return u ? `<span class="av" aria-hidden="true">${avatarInner(u)}</span>` : ''; };
export const allFolders = () => [...new Set([...savedFolders(), ...listProjects().map(x => x.folder).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
const thumbHTML = x => (x.thumb ? `<img class="bg" src="${x.thumb}" alt="" aria-hidden="true"><img src="${x.thumb}" alt="">` : I.film);
// One project tile, used on the Projects page and on the signed-in home.
export const projectCard = (x, { folder = true, more = true } = {}) => `
      <article class="z-pcard" data-open="${x.id}" tabindex="0" role="link" aria-label="Open ${esc(x.name)}">
        <div class="th">${thumbHTML(x)}<div class="bd">${x.aspect ? `<span class="z-num">${esc(x.aspect)}</span>` : ''}${x.folder && folder ? `<span>${esc(x.folder)}</span>` : ''}</div></div>
        <div class="meta">${ownerAvatar()}<div class="tx"><div class="t">${esc(x.name)}</div><div class="m">Edited ${timeAgo(x.updatedAt)}</div></div></div>
        ${more ? `<button class="more" type="button" data-more="${x.id}" aria-label="More for ${esc(x.name)}" aria-haspopup="menu">${IC.dots}</button>` : ''}
      </article>`;

// The workspace rail shared by the signed-in home ('new') and the Projects page ('projects').
const JUMP = 'zhorts.dash.jump'; // what the Projects page should do on arrival: {folder} or {search:true}
export function sideHTML(active) {
  const u = account(), first = firstName();
  const it = (key, href, icon, label, attrs = '') => `<a href="${href}" class="it${active === key ? ' on' : ''}"${active === key ? ' aria-current="page"' : ''} ${attrs}>${icon}<span>${label}</span></a>`;
  return `<aside class="z-side" aria-label="Workspace">
      <a class="z-brand" href="#/" aria-label="Zhorts home">${LOGO_SVG(20)}${WORDMARK}</a>
      ${u ? `<button type="button" class="z-ws" data-account aria-label="Account" aria-haspopup="menu">${ownerAvatar()}<span class="n">${esc(first ? first + '’s Zhorts' : 'Your Zhorts')}</span>${IC.chev}</button>` : `<div class="z-ws-out">${accountHTML()}</div>`}
      <nav class="z-side-nav">
        ${it('new', '#/', IC.plus, 'New video', 'data-side-new')}
        <button type="button" class="it" data-focus-search>${IC.search}<span>Search</span></button>
        ${it('projects', '#/projects', IC.tiles, 'Projects')}
        ${it('templates', '#/templates', IC.spark, 'Templates')}
        ${it('styles', '#/styles', IC.palette, 'Styles')}
        ${it('pricing', '#/pricing', IC.tag, 'Pricing')}
      </nav>
      <div class="z-side-sec" id="side-folders"></div>
      <div class="z-side-sec" id="side-recent"></div>
      <div class="z-side-foot" id="side-credits"></div>
    </aside>`;
}
export function fillSide(root, activeFolder = null) {
  const list = listProjects(), names = allFolders();
  $('#side-folders', root).innerHTML = names.length ? `<h2>Folders</h2>${names.map(n => `<button type="button" class="it${activeFolder === n ? ' on' : ''}" data-folder="${esc(n)}">${IC.folder}<span>${esc(n)}</span></button>`).join('')}` : '';
  $('#side-recent', root).innerHTML = list.length ? `<h2>Recent</h2>${list.slice(0, 5).map(x => `<a class="it" href="#/p/${x.id}">${x.thumb ? `<img class="mini" src="${x.thumb}" alt="">` : '<span class="mini" aria-hidden="true"></span>'}<span>${esc(x.name)}</span></a>`).join('')}` : '';
}
export function sideCredits(root) {
  if (!cloudEnabled) return;
  const show = c => {
    const el = $('#side-credits', root); if (!c || !el) return;
    const pct = Math.max(0, Math.min(100, (Number(c.monthly) / Number(c.allowance || 1)) * 100));
    el.innerHTML = `<a class="z-side-card" href="#/pricing"><span class="r"><b>AI credits</b><b class="z-num">${fmtCredits(c.total)}</b></span><span class="bar"><i style="width:${pct}%"></i></span><small>${esc(c.plan_name || 'Free')} plan · refills ${esc(c.resets_on)}</small></a>`;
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
  root.innerHTML = `<div class="landing z z-dash">
    ${sideHTML('projects')}
    <main class="z-dash-main">
      <div class="z-dash-in">
        <header class="z-dash-head">
          <h1>Projects</h1>
          <div class="z-dash-acts">
            <button class="zb outline" type="button" data-new-folder>New folder</button>
            <a class="zb blue" href="#/">New video</a>
          </div>
        </header>
        <div class="z-dash-tools">
          <label class="z-search">${IC.search}<input type="search" id="q" placeholder="Search projects…" aria-label="Search projects" autocomplete="off"></label>
          <label class="zsel"><span class="sr">Sort by</span><select id="sort" aria-label="Sort by">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}"${k === view.sort ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        </div>
        <div class="z-folders" id="folders" role="tablist" aria-label="Folders"></div>
        <div class="z-dash-grid" id="grid"></div>
      </div>
    </main>
  </div>`;
  bindHeader(root);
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
    const list = all(), names = folderNames();
    if (view.folder && view.folder !== NONE && !names.includes(view.folder)) view.folder = null;
    const count = f => (f === null ? list.length : f === NONE ? list.filter(x => !x.folder).length : list.filter(x => x.folder === f).length);
    const tab = (f, label) => `<button type="button" role="tab" class="z-folder${view.folder === f ? ' on' : ''}" aria-selected="${view.folder === f}" data-folder="${f === null ? '' : esc(f)}">${IC.folder}<span class="n">${esc(label)}</span><span class="c z-num">${count(f)}</span></button>`;
    foldersEl.innerHTML = tab(null, 'All projects') + names.map(n => tab(n, n)).join('') + (names.length ? tab(NONE, 'No folder') : '')
      + (view.folder && view.folder !== NONE ? `<button type="button" class="zb text" data-del-folder>Remove folder</button>` : '');
    const shown = inView();
    grid.innerHTML = shown.length ? shown.map(x => projectCard(x, { folder: !view.folder })).join('')
      : `<div class="z-dash-empty"><h2>${list.length ? 'Nothing here' : 'No videos yet'}</h2><p>${list.length ? (view.q ? 'No project matches that search.' : 'This folder is empty. Use the three dots on a project to move it here.') : 'Describe a video and Zhorts cuts it for you. It will show up here.'}</p>${list.length ? '' : '<a class="zb blue" href="#/">New video</a>'}</div>`;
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
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) { e.preventDefault(); q.focus(); }
  });
  q.oninput = () => { view.q = q.value; render(); };
  $('#sort', root).onchange = e => { view.sort = e.target.value; localStorage.setItem('zhorts.dash.sort', view.sort); render(); };
  return () => {};
}
