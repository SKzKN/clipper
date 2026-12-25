// Bringing finished edits into Zhorts, and handing projects to a client.
//  · #/import — turn an import package (tools/shortkit_to_zhorts.py) into editable projects in this account
//  · hand-off links are further down
import { newProject, makeClip, importFile, saveKit, saveProjectNow, roleTrack, mainTrack, cloudHooks, mediaStore } from './store.js';
import { openHandoff, handoffMedia } from './cloud.js';
import { finalize } from './ai.js';
import { uid, esc, $ } from './util.js';
import { bindHeader } from './marketing.js';
import { sideHTML, fillSide, sideCredits, sideJumps } from './dashboard.js';

// ---------------------------------------------------------------- import package -> projects
// One recipe -> one project. getFile(name) returns the Blob of a file in the package.
export async function importRecipe(r, kitRaw, getFile) {
  const p = newProject(r.name);
  const k = saveKit(kitRaw);
  p.kit = k;
  Object.assign(p.settings, { aspect: r.aspect || '9:16', fps: r.fps || 30, style: k.id, transition: 'cut', captions: { on: true, style: 'block' }, music: { ...p.settings.music, on: false } });
  const ids = {};
  for (const m of r.media) {
    const blob = await getFile(m.file);
    const type = blob.type || (/\.png$/i.test(m.file) ? 'image/png' : /\.jpe?g$/i.test(m.file) ? 'image/jpeg' : 'video/mp4');
    const meta = await importFile(p, new File([blob], m.name || m.file, { type }));
    if (m.transcript) meta.transcript = { ...m.transcript, at: Date.now() };
    ids[m.key] = meta.id;
  }
  const main = mainTrack(p), a1 = roleTrack(p, 'audio'), tt = roleTrack(p, 'titles');
  const src = p.media.find(m => m.id === ids.src);
  let t = 0;
  for (const c of r.cuts) {
    const link = uid('lk');
    const v = makeClip('video', main.id, t, c.duration, { name: src.name, mediaId: src.id, in: c.in, linkId: link, crop: c.crop, motion: 'none' });
    p.clips.push(v);
    if (a1) p.clips.push(makeClip('audio', a1.id, t, c.duration, { name: src.name, mediaId: src.id, in: c.in, linkId: link }));
    t += v.duration;
  }
  for (const x of r.titles || []) {
    p.clips.push(makeClip('title', tt.id, x.start, x.duration, { name: x.text.split('\n')[0].slice(0, 30), text: { content: x.text, y: x.y, anim: r.titleAnim || 'pop', bg: 'none' } }));
  }
  if (r.end) {
    p.clips.push(makeClip('graphic', tt.id, t, r.end.duration || 3, {
      name: 'End card', graphic: { kind: 'endcard', kicker: r.end.kicker, headline: r.end.headline, button: r.end.button },
      mediaId: ids[r.end.logo], atEnd: true, volume: 0,
    }));
  }
  finalize(p);
  p.thumb = src.thumb || null;
  saveProjectNow(p);
  return p;
}

// A whole package. files(name) -> Blob. onStep(i, n, name, state) reports progress.
export async function importPackage(manifest, files, onStep = () => {}) {
  // footage goes to cloud storage in the background; wait for it so "done" means the client can open it anywhere
  const orig = cloudHooks.onMedia, ups = [];
  cloudHooks.onMedia = (...a) => { const r = orig?.(...a); ups.push(Promise.resolve(r)); return r; };
  const made = [];
  try {
    for (let i = 0; i < manifest.projects.length; i++) {
      const r = manifest.projects[i];
      onStep(i, manifest.projects.length, r.name, 'working');
      made.push(await importRecipe(r, manifest.kit, files));
      onStep(i, manifest.projects.length, r.name, 'done');
    }
  } finally { cloudHooks.onMedia = orig; }
  const up = await Promise.all(ups);
  await new Promise(res => setTimeout(res, 2200)); // the project saves themselves are sent a moment after the last edit
  return { projects: made, uploads: up.length, failed: up.filter(x => x === false).length };
}

export function mountImport(root, { home, src }) {
  root.innerHTML = `<div class="landing z z-app">
    ${sideHTML('')}
    <main class="z-main"><section class="z-row z-page z-import">
      <header><h1>Import finished edits</h1></header>
      <p class="z-intro">Pick the folder of an import package. Each video in it becomes a project you can keep editing: the cuts, titles, captions and end card stay separate pieces.</p>
      <div class="z-import-actions">
        <label class="zb primary md"><input type="file" id="pick" webkitdirectory multiple hidden>Choose folder</label>
      </div>
      <ol class="z-import-list" id="list" aria-live="polite"></ol>
      <p class="z-import-note" id="note"></p>
    </section></main>
  </div>`;
  bindHeader(root); fillSide(root); sideCredits(root); sideJumps(root.firstElementChild);
  const list = $('#list', root), note = $('#note', root);
  let busy = false;
  const run = async (manifest, files) => {
    if (busy) return; busy = true;
    if (!manifest?.projects?.length || !manifest.kit) { note.textContent = 'That folder has no manifest.json from the converter.'; busy = false; return; }
    list.innerHTML = manifest.projects.map(r => `<li><span>${esc(r.name)}</span><em>waiting</em></li>`).join('');
    note.textContent = 'Keep this tab open until every video says done.';
    try {
      const res = await importPackage(manifest, files, (i, n, name, state) => {
        const em = list.children[i]?.querySelector('em'); if (em) { em.textContent = state === 'done' ? 'done' : 'importing…'; em.className = state; }
      });
      note.innerHTML = `${res.projects.length} project${res.projects.length === 1 ? '' : 's'} added${res.failed ? `, but ${res.failed} file${res.failed === 1 ? '' : 's'} could not be uploaded and stay on this device only` : ''}. <a href="#/projects" class="zb text">Go to your projects</a>`;
    } catch (e) {
      console.warn('import failed', e);
      note.textContent = 'The import stopped: ' + (e.message || e);
    }
    busy = false;
  };
  $('#pick', root).onchange = async e => {
    const all = [...e.target.files], by = n => all.find(f => f.name === n);
    const mf = by('manifest.json'); if (!mf) { note.textContent = 'That folder has no manifest.json from the converter.'; return; }
    let manifest; try { manifest = JSON.parse(await mf.text()); } catch { note.textContent = 'manifest.json could not be read.'; return; }
    run(manifest, async n => { const f = by(n); if (!f) throw new Error(`“${n}” is missing from the folder`); return f; });
  };
  // a package served next to the app (local use): #/import?src=exports/<name>
  if (src && /^[\w\-./ ]+$/.test(src) && !src.includes('..') && !/^[/.]/.test(src)) {
    const get = async n => { const r = await fetch(`${src}/${encodeURIComponent(n)}`); if (!r.ok) throw new Error(`“${n}” could not be loaded`); return r; };
    // started by a click, never on load: the page can be mounted twice while the account is still signing in
    const b = document.createElement('button'); b.className = 'zb md'; b.type = 'button'; b.id = 'from-src'; b.textContent = `Import “${src.split('/').pop()}”`;
    $('.z-import-actions', root).appendChild(b);
    b.onclick = () => { b.disabled = true; get('manifest.json').then(r => r.json()).then(m => run(m, async n => (await get(n)).blob())).catch(e => { note.textContent = e.message; b.disabled = false; }); };
  }
  return () => {};
}

// ---------------------------------------------------------------- hand-off: the sender's side
export const handoffURL = id => `${location.origin}${location.pathname}#/claim/${id}`;

// There is no button for this in the app: a link is made on request with createHandoff(projectIds, label) from cloud.js.

// ---------------------------------------------------------------- hand-off: the client's side (#/claim/<id>)
// Copy every project in an opened link into this account: new ids, own copies of the footage.
export async function claimHandoff(h, onStep = () => {}) {
  const ups = [], made = [];
  for (let i = 0; i < h.projects.length; i++) {
    const row = h.projects[i];
    onStep(i, 'working');
    const p = JSON.parse(JSON.stringify(row.data)), map = {};
    p.id = uid('p'); delete p.owner; p.chat = []; p.createdAt = Date.now(); p.name = row.name || p.name;
    for (const m of p.media || []) {
      const blob = await handoffMedia(h.owner, m.id);
      const nid = uid('m');
      await mediaStore.put(nid, blob);
      ups.push(Promise.resolve(cloudHooks.onMedia?.(p, nid, new File([blob], m.name || nid, { type: blob.type || (m.type === 'image' ? 'image/png' : 'video/mp4') }))));
      map[m.id] = nid; m.id = nid;
    }
    for (const c of p.clips || []) if (c.mediaId && map[c.mediaId]) c.mediaId = map[c.mediaId];
    if (p.kit) p.kit = saveKit(p.kit); // the client keeps the style too, for their next videos
    saveProjectNow(p);
    made.push(p);
    onStep(i, 'done');
  }
  const up = await Promise.all(ups);
  await new Promise(res => setTimeout(res, 2200));
  return { projects: made, failed: up.filter(x => x === false).length };
}

const CLAIMED = 'zhorts.claimed';
export function mountClaim(root, { id, home }) {
  root.innerHTML = `<div class="landing z z-app">
    ${sideHTML('')}
    <main class="z-main"><section class="z-row z-page z-import">
      <header><h1 id="ttl">Opening your videos…</h1></header>
      <p class="z-intro" id="sub"></p>
      <ol class="z-import-list" id="list" aria-live="polite"></ol>
      <div class="z-import-actions" id="acts"></div>
      <p class="z-import-note" id="note" role="status"></p>
    </section></main>
  </div>`;
  bindHeader(root); fillSide(root); sideCredits(root); sideJumps(root.firstElementChild);
  const ttl = $('#ttl', root), sub = $('#sub', root), list = $('#list', root), acts = $('#acts', root), note = $('#note', root);
  let gone = false;
  (async () => {
    let h;
    try { h = await openHandoff(id); } catch (e) { console.warn('open hand-off failed', e); }
    if (gone) return;
    if (!h || !h.projects?.length) {
      ttl.textContent = 'This link doesn’t work';
      sub.textContent = 'It may have been removed, or part of it is missing. Ask whoever sent it for a new one.';
      acts.innerHTML = '<a class="zb md" href="#/">Go to Zhorts</a>';
      return;
    }
    const n = h.projects.length, done = (() => { try { return JSON.parse(localStorage.getItem(CLAIMED) || '[]').includes(id); } catch { return false; } })();
    ttl.textContent = h.label || `${n} video${n === 1 ? '' : 's'} for you`;
    sub.textContent = h.mine ? 'This is your own link. Your client sees this page and adds the videos to their account.'
      : `${n === 1 ? 'This video is' : `These ${n} videos are`} ready to edit. Add ${n === 1 ? 'it' : 'them'} to your projects and you can change the titles, captions, cuts and anything else.`;
    list.innerHTML = h.projects.map(x => `<li><span>${esc(x.name)}</span><em></em></li>`).join('');
    if (h.mine) { acts.innerHTML = '<a class="zb md" href="#/projects">Back to your projects</a>'; return; }
    acts.innerHTML = `<button class="zb primary md" id="add" type="button">${done ? 'Add them again' : `Add to my projects`}</button>`;
    if (done) note.innerHTML = 'You already added these. <a href="#/projects" class="zb text">Go to your projects</a>';
    $('#add', root).onclick = async e => {
      e.currentTarget.disabled = true; note.textContent = 'Copying the footage to your account. Keep this tab open.';
      try {
        const res = await claimHandoff(h, (i, state) => { const em = list.children[i]?.querySelector('em'); if (em) { em.textContent = state === 'done' ? 'added' : 'copying…'; em.className = state; } });
        try { localStorage.setItem(CLAIMED, JSON.stringify([...new Set([...JSON.parse(localStorage.getItem(CLAIMED) || '[]'), id])])); } catch {}
        if (gone) return;
        if (res.failed) { note.textContent = `${res.failed} file${res.failed === 1 ? '' : 's'} could not be saved to your account and ${res.failed === 1 ? 'stays' : 'stay'} on this device only.`; acts.innerHTML = '<a class="zb primary md" href="#/projects">Go to your projects</a>'; }
        else home();
      } catch (err) {
        console.warn('claim failed', err);
        note.textContent = 'Something stopped the copy: ' + (err.message || err) + ' You can try again.';
        e.target.disabled = false;
      }
    };
  })();
  return () => { gone = true; };
}
