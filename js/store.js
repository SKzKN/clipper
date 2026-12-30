// Project model, persistence (IndexedDB, for projects and media), undo/redo
import { uid, bus, snapFrame, toast } from './util.js';
import { note } from './journal.js';
import * as disk from './project-db.js';
import { overSleep, onWoke, dropJob } from './awake.js';
import { openPictures } from './pictures.js';
import { normalizeKit, kitStyle, loadFonts } from './graphics.js';
import { CAPTION_THEMES } from './captions.js';
import { LIBRARY } from './style-library.js';
import { brandKit, brandLook } from './brand.js';

export const ASPECTS = {
  '9:16': { w: 1080, h: 1920, label: 'Vertical 9:16' },
  '16:9': { w: 1920, h: 1080, label: 'Landscape 16:9' },
  '1:1': { w: 1080, h: 1080, label: 'Square 1:1' },
  '4:5': { w: 1080, h: 1350, label: 'Portrait 4:5' },
};

export const STYLES = {
  // Editorial "paper" look: dotted paper, ink, one red accent, Source Serif + IBM Plex. Graphics sit with the speaker.
  brief: {
    name: 'Brief', font: '"Source Serif 4", Georgia, serif', weight: 800, upper: false,
    palettes: [['#FBFAF6', '#F3F0E9', '#C9281D']],
    text: '#161614', accent: '#C9281D', grain: 0, transition: 'cut', mood: 'dark', pace: 1, caption: 'block', light: true, paper: true, noMusic: true,
  },
  dreamy: {
    name: 'Dreamy', font: 'Inter, "Helvetica Neue", Arial, sans-serif', weight: 800, upper: false,
    palettes: [['#120f2e', '#ff5fa2', '#ff9a4d'], ['#0f1636', '#5b8cff', '#ff5fa2'], ['#1a1033', '#a06bff', '#ffb36b'], ['#0d1b2a', '#3fc1ff', '#ff7ab6']],
    text: '#ffffff', accent: '#ffd36b', grain: 0.04, transition: 'cross', mood: 'chill', pace: 1, caption: 'bold',
  },
  cinematic: {
    name: 'Cinematic', font: '"Playfair Display", Georgia, serif', weight: 700, upper: false,
    palettes: [['#07090f', '#1b2236', '#c99a5b'], ['#0b0b0b', '#2a1f17', '#d7a35a'], ['#060d12', '#16303a', '#89b4c2'], ['#100c0a', '#3a2219', '#e2a36b']],
    text: '#f4ede2', accent: '#e0b15c', grain: 0.09, transition: 'dip', mood: 'epic', pace: 1.2, caption: 'minimal', letterbox: true,
  },
  energetic: {
    name: 'Energetic', font: 'Inter, "Arial Black", sans-serif', weight: 900, upper: true,
    palettes: [['#ff3d5a', '#ff8a00', '#ffe14d'], ['#2b2dff', '#00c2ff', '#7dffb2'], ['#ff2bd6', '#7a2bff', '#2bd9ff'], ['#00b36b', '#00e0c6', '#fff35c']],
    text: '#ffffff', accent: '#111111', grain: 0, transition: 'whip', mood: 'upbeat', pace: 0.8, caption: 'karaoke', bright: true,
  },
  minimal: {
    name: 'Minimal', font: 'Inter, "Helvetica Neue", sans-serif', weight: 700, upper: false,
    palettes: [['#f6f3ee', '#ebe6dd', '#ff5a36'], ['#f2f4f7', '#e3e8ef', '#2f6bff'], ['#f7f5f0', '#ede7da', '#111111'], ['#eef3ef', '#dfe9e1', '#17803d']],
    text: '#111111', accent: '#ff5a36', grain: 0, transition: 'cut', mood: 'chill', pace: 1, caption: 'minimal', light: true,
  },
  neon: {
    name: 'Neon', font: 'Inter, "Arial Black", sans-serif', weight: 900, upper: true,
    palettes: [['#05000f', '#1a0033', '#ff2bd6'], ['#00060f', '#001f3a', '#00f0ff'], ['#08000a', '#2a0020', '#ff3b6b'], ['#000a05', '#00261a', '#39ff88']],
    text: '#ffffff', accent: '#00f0ff', grain: 0.03, transition: 'zoom', mood: 'dark', pace: 0.9, caption: 'neon', glow: true,
  },
  retro: {
    name: 'Retro', font: '"Courier New", Courier, monospace', weight: 700, upper: true,
    palettes: [['#2a1d12', '#5b3d22', '#e2a85f'], ['#1f2a24', '#3e5446', '#e9c46a'], ['#2b1a1a', '#5a2e2e', '#f4a261'], ['#1c1f2b', '#38405a', '#e9c46a']],
    text: '#f3e3c3', accent: '#e2533b', grain: 0.16, transition: 'dip', mood: 'lofi', pace: 1.1, caption: 'minimal',
  },
  documentary: {
    name: 'Documentary', font: 'Georgia, "Times New Roman", serif', weight: 700, upper: true,
    palettes: [['#1b140d', '#4a3826', '#c8a77a'], ['#15110c', '#3b2f22', '#b9986a'], ['#201812', '#55412c', '#d4b48a'], ['#17120e', '#433426', '#c29d6c']],
    text: '#f1e6d2', accent: '#c8302c', grain: 0.14, transition: 'cut', mood: 'epic', pace: 1.15, caption: 'bold',
  },
};

export const LOOKS = {
  none: 'None', warm: 'Warm Sun', cool: 'Cool Night', teal_orange: 'Teal & Orange', bw: 'Black & White',
  film: 'Film Emulation', vivid: 'Vivid', faded: 'Faded Matte', moody: 'Moody',
};

export const MOODS = { chill: 'Chill', upbeat: 'Upbeat', epic: 'Epic', dark: 'Dark', lofi: 'Lo-fi' };
export const TRANSITIONS = { cut: 'Cut', cross: 'Cross Dissolve', dip: 'Dip to Black', whip: 'Whip Pan', zoom: 'Zoom', flash: 'Camera Flash' };
export const CAPTION_STYLES = { block: 'Ink block', bold: 'Bold pop', karaoke: 'Karaoke box', minimal: 'Minimal', neon: 'Neon glow', ...Object.fromEntries(Object.entries(CAPTION_THEMES).map(([k, t]) => [k, t.name])) };

export const defaultTransform = () => ({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 });
export const defaultColor = () => ({
  exposure: 0, contrast: 1, saturation: 1, hue: 0, temp: 0, tint: 0,
  wheels: { lift: { x: 0, y: 0, m: 0 }, gamma: { x: 0, y: 0, m: 0 }, gain: { x: 0, y: 0, m: 0 }, offset: { x: 0, y: 0, m: 0 } },
});

export function newProject(name = 'Untitled short') {
  return {
    id: uid('p'), name, createdAt: Date.now(), updatedAt: Date.now(),
    settings: {
      aspect: '9:16', fps: 30, style: 'lib_clean_slate', look: 'none',
      captions: { on: true, style: 'bold' },
      music: { on: false, mood: 'chill', bpm: null, volume: 0.55 }, // music only comes in when the user asks for it
      transition: 'cross',
    },
    media: [],
    tracks: [
      { id: 'V1', kind: 'video', name: 'Video 1', role: 'main' },
      { id: 'V2', kind: 'video', name: 'Titles', role: 'titles' },
      { id: 'V3', kind: 'video', name: 'Captions', role: 'captions' },
      { id: 'A1', kind: 'audio', name: 'Audio 1', role: 'audio', volume: 1 },
      { id: 'A2', kind: 'audio', name: 'Music', role: 'music', volume: 1 },
    ],
    clips: [],
    markers: [],
    chat: [],
    thumb: null,
  };
}

export function makeClip(type, trackId, start, duration, extra = {}) {
  return {
    id: uid('c'), type, trackId, start: snapFrame(start), duration: snapFrame(duration), in: 0, speed: 1,
    name: extra.name || type, transform: defaultTransform(), color: defaultColor(),
    transition: { type: 'cut', duration: 0.4 }, volume: 1, keyframes: {}, ...extra,
  };
}

// ---------- persistence ----------
// Projects live in IndexedDB (project-db.js). localStorage is too small for them: it is only the old place they are
// moved out of, and the spare place for an edit made in the last moment before the page closes.
const IDX = 'zhorts.index.v1';
const PKEY = id => 'zhorts.p.' + id;

// One-time carry-over of projects saved before the rename (old 'sethorts.*' keys).
(function migrateOldKeys() {
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith('sethorts.')) continue;
      const nk = 'zhorts.' + k.slice(9);
      if (localStorage.getItem(nk) == null) localStorage.setItem(nk, localStorage.getItem(k));
      localStorage.removeItem(k);
    }
  } catch {}
})();

// ---------- client styles ("kits") ----------
// The AI designs a style for each new client from their first video; it is kept in the project (p.kit) and in a
// per-account library so the same client's next videos reuse it.
const KITS = () => 'zhorts.kits.' + (cloudHooks.uid() || 'local');
export function listKits() { try { return JSON.parse(localStorage.getItem(KITS()) || '[]'); } catch { return []; } }
export function kitById(id) { return listKits().find(k => k.id === id) || null; }
export function saveKit(raw) {
  const k = normalizeKit(raw);
  k.id ||= 'kit_' + uid().replace(/[^a-z0-9]/gi, '').slice(0, 8).toLowerCase();
  k.created ||= Date.now();
  const list = listKits().filter(x => x.id !== k.id);
  list.unshift(k);
  try { localStorage.setItem(KITS(), JSON.stringify(list.slice(0, 60))); } catch {}
  registerKit(k);
  return k;
}
export function deleteKit(id) { try { localStorage.setItem(KITS(), JSON.stringify(listKits().filter(k => k.id !== id))); } catch {} }
// make a kit usable everywhere a built-in style is (STYLES[id]) and fetch its fonts
export function registerKit(k) {
  if (!k?.id) return null;
  STYLES[k.id] = kitStyle(k);
  loadFonts([k.fonts.head, k.fonts.body, k.fonts.label, k.caption?.font].filter(Boolean)).then(() => bus.emit('fonts'));
  return k.id;
}
setTimeout(() => { try { listKits().forEach(registerKit); } catch {} }, 0);
// the style library: listed like built-in styles; fonts load when a project actually uses one
setTimeout(() => LIBRARY.forEach(k => { STYLES[k.id] ||= kitStyle(k); }), 0);
// keep p.kit in step with p.settings.style when that style is a kit (library or client)
export function adoptStyle(p) {
  let k = STYLES[p.settings.style]?.kit;
  if (k && p.brand) { k = brandKit(p.brand, k); p.settings.style = k.id; }
  if (k) { p.kit = k; registerKit(k); } else delete p.kit;
}
// Start a project in a brand look. `style` is the style picked for this one video, if any; else the brand's own look.
export function useBrand(p, b, style = '') {
  if (!b) return;
  const { looks, chosen, book, sample, ...own } = b, k = style ? null : brandLook(b);
  p.brand = { ...JSON.parse(JSON.stringify(own)), style };
  if (k) {
    registerKit(k); p.brand.style = k.id; Object.assign(p.settings, { transition: 'cut' });
    Object.assign(p.settings.captions, { on: true, style: 'block' });
    if (k.music) p.settings.music.mood = k.music; // the mood it gets if the user asks for music
  }
  if (STYLES[p.brand.style]) p.settings.style = p.brand.style; else p.brand.style = '';
  adoptStyle(p);
  if (b.logo) p.settings.mark = { brand: true, w: 0.26, opacity: 1 }; // a designed look knows its place; other styles show it top centre
}

// Cloud sync plugs in here (js/cloud.js). Without it everything stays on this device.
export const cloudHooks = {
  uid: () => null,      // signed-in user id, or null
  onSave: null,         // (project) after a local save
  onDelete: null,       // (id, mediaIds, owner) after a local delete
  onMedia: null,        // (project, mediaId, file) after an import
  brandsFile: null,     // { read() -> list file | null, write(file) }: brand looks kept in the account
  fetchMedia: null,     // (project, media, loaded => …) -> Blob | null when the account has none, for clips not on this device
};

const indexEntry = p => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, aspect: p.settings.aspect, thumb: p.thumb || null, owner: p.owner || null, folder: p.folder || null, secs: (p.clips || []).reduce((m, c) => (c.type === 'music' ? m : Math.max(m, c.start + c.duration || 0)), 0) }); // secs: how long the video is
let index = [];               // one small entry per project on this device, newest first
const unsaved = new Map();    // id -> { json, edited }: the newest copy while it isn't in IndexedDB (still being written, or it didn't fit)
const failed = new Set();     // ids whose newest copy could not be stored on this device at all
const gone = new Set();       // deleted in this tab: a save still queued must not bring them back
const setEntry = e => { index = [e, ...index.filter(x => x.id !== e.id)].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); };
const dropEntry = id => { index = index.filter(x => x.id !== id); };

// Other tabs hear about every save and delete, so their lists and their idea of "the newest copy" stay right.
const tabs = globalThis.BroadcastChannel ? new BroadcastChannel('zhorts.projects') : null;
if (tabs) tabs.onmessage = ({ data: { saved, deleted } }) => {
  if (deleted) dropEntry(deleted);
  if (!saved || saved.updatedAt <= (index.find(x => x.id === saved.id)?.updatedAt || 0)) return;
  setEntry(saved); bus.emit('saved-elsewhere', { id: saved.id });
};

// Call once, before anything lists or opens projects. Never fails: without IndexedDB it works from what localStorage has.
let opened;
export function openProjects() {
  return (opened ||= (async () => {
    const newer = e => (e.updatedAt || 0) >= (index.find(x => x.id === e.id)?.updatedAt || 0);
    try { (await disk.entries()).forEach(e => newer(e) && setEntry(e)); } catch (e) { console.warn('project storage not available', e); }
    // Move in what is in localStorage. Each one is removed there only after it is safely in its new place.
    const keys = Object.keys(localStorage).filter(k => k.startsWith(PKEY('')));
    await Promise.all(keys.map(async k => {
      const json = localStorage.getItem(k); let entry;
      try { entry = indexEntry(JSON.parse(json)); } catch { return; }
      if (PKEY(entry.id) !== k) return;
      try {
        setEntry(await disk.write(entry, json, { unlessNewer: true }));
        if (localStorage.getItem(k) === json) localStorage.removeItem(k);
      } catch (e) {
        console.warn('project stays in localStorage', entry.id, e);
        if (newer(entry)) { setEntry(entry); unsaved.set(entry.id, { json, edited: false }); }
      }
    }));
    localStorage.removeItem(IDX); // the list now comes from the projects themselves
  })().catch(e => console.warn('opening projects failed', e)));
}

// Projects the current person may see: their own, plus drafts nobody owns yet.
export function listProjects() {
  const uid = cloudHooks.uid();
  return index.filter(x => !x.owner || x.owner === uid);
}
export function allLocalProjects() { return [...index]; }

// Several tabs can hold the same project. A tab only writes when it has changes of its own, so an
// old tab left open can never put its stale copy over newer work saved elsewhere.
const seenAt = new WeakMap(), lastJson = new WeakMap(), dirty = new WeakSet();
const changed = p => dirty.has(p) || JSON.stringify(p) !== lastJson.get(p);
export const hasChanges = changed;
export async function loadProject(id) {
  let json = unsaved.get(id)?.json;
  if (!json) {
    try { json = await disk.read(id); } catch (e) { console.warn('could not read project', id, e); }
    json = unsaved.get(id)?.json || json; // saved again while it was being read
  }
  try {
    const p = migrate(JSON.parse(json));
    seenAt.set(p, p.updatedAt || 0); lastJson.set(p, JSON.stringify(p));
    return p;
  } catch { return null; }
}
function migrate(p) {
  p.markers ||= []; p.chat ||= []; p.media ||= [];
  if (p.kit) registerKit(p.kit);
  p.clips.forEach(c => { c.keyframes ||= {}; c.color ||= defaultColor(); c.color.wheels ||= defaultColor().wheels; c.transform ||= defaultTransform(); });
  return p;
}

// Resolves with whether the project is stored on this device. The list and loadProject() have the new copy at once.
export async function saveProjectNow(p) {
  if (gone.has(p.id)) return false;
  const stored = index.find(x => x.id === p.id)?.updatedAt || 0;
  if (seenAt.has(p) && stored > seenAt.get(p) && !dirty.has(p)) return true; // newer copy saved by another tab; we changed nothing
  p.updatedAt = Date.now();
  seenAt.set(p, p.updatedAt); dirty.delete(p);
  p.owner ||= cloudHooks.uid() || null;
  const stores = writeLocal(p, true);
  cloudHooks.onSave?.(p);
  const ok = await stores;
  if (!ok && !fullWarned++) toast(cloudHooks.uid() ? 'This browser couldn’t save your project here (its storage may be full), so your changes are only being saved to your account.'
    : 'This browser couldn’t save your last changes (its storage may be full). Export the project file or delete an old project.', 'error', 8000);
  return ok;
}
// Leaving a project: save it only if something changed. An untouched copy must never get a new time stamp,
// or an old copy that was only looked at would win over newer work in the account.
export async function flushProject(p) { if (changed(p)) return saveProjectNow(p); }
// The page is closing: the browser may stop a write to IndexedDB halfway, so what isn't stored yet also goes to
// localStorage, which is immediate. openProjects() picks it up next time.
export function saveBeforeLeaving(p) {
  if (p) flushProject(p);
  for (const [id, { json, edited }] of unsaved) if (edited) try { localStorage.setItem(PKEY(id), json); } catch (e) { console.warn('could not keep the last edit', id, e); }
}
// Keep a project from the account on this device. Resolves with whether it fitted; it opens either way until the page is reloaded.
export function putLocalProject(p) { gone.delete(p.id); return writeLocal(p, false); }
async function writeLocal(p, edited) {
  const { id } = p, json = JSON.stringify(p), entry = indexEntry(p), mine = { json, edited };
  lastJson.set(p, json);
  setEntry(entry); unsaved.set(id, mine);
  let ok = true, kept = null;
  try { kept = await disk.write(entry, json, { unlessNewer: !edited }); }
  catch (e) {
    console.warn('project not stored in IndexedDB', id, e);
    try { if (unsaved.get(id) === mine) localStorage.setItem(PKEY(id), json); } catch { ok = false; }
  }
  if (unsaved.get(id) !== mine) return ok; // saved again or deleted meanwhile
  if (kept) { unsaved.delete(id); localStorage.removeItem(PKEY(id)); setEntry(kept); tabs?.postMessage({ saved: kept }); }
  if (ok) failed.delete(id); else failed.add(id);
  bus.emit('saved', { id, ok });
  return ok;
}
// 'saving' · 'saved' (on this device) · 'failed' (it could not be stored on this device)
export const saveState = p => failed.has(p.id) ? 'failed' : dirty.has(p) || (unsaved.get(p.id)?.edited && !localStorage.getItem(PKEY(p.id))) ? 'saving' : 'saved';
const saveTimers = new WeakMap(); let fullWarned = 0;
export function saveProject(p) { dirty.add(p); clearTimeout(saveTimers.get(p)); saveTimers.set(p, setTimeout(() => { if (dirty.has(p)) saveProjectNow(p); }, 300)); }

// keep: ids of clips whose files stay on this device (only with local: they are not in the account)
// The project is out of the lists at once; the promise is for when its files are gone too.
export async function deleteProject(id, { local = false, keep = null } = {}) {
  const reading = loadProject(id), owner = index.find(x => x.id === id)?.owner || null;
  gone.add(id); dropEntry(id);
  const p = await reading;
  unsaved.delete(id); failed.delete(id); localStorage.removeItem(PKEY(id));
  dropJob(id); p?.media.forEach(m => localStorage.removeItem('zhorts.heard.' + m.id)); // unfinished work (js/awake.js, js/transcribe.js)
  p?.media.forEach(m => { if (!keep?.has(m.id)) mediaStore.del(m.id); });
  if (!local) cloudHooks.onDelete?.(id, p?.media.map(m => m.id) || [], p?.owner || owner);
  try { await disk.remove(id); } catch (e) { console.warn('project not removed', id, e); }
  tabs?.postMessage({ deleted: id });
}

// ---------- IndexedDB media blobs ----------
let dbp = null;
function db() {
  if (dbp) return dbp;
  const mine = dbp = new Promise((res, rej) => {
    const r = indexedDB.open('zhorts', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('media');
    r.onsuccess = () => { r.result.onclose = () => { if (dbp === mine) dbp = null; }; res(r.result); };
    r.onerror = () => rej(r.error);
  });
  return mine;
}
// A phone drops the connection while the page sleeps, and nothing works on it any more: then it is opened again, once.
const inMedia = (mode, fn) => overSleep(async () => {
  for (let again = false; ; again = true) {
    const mine = db();
    try {
      const d = await mine;
      return await new Promise((res, rej) => {
        const tx = d.transaction('media', mode), r = fn(tx.objectStore('media'));
        tx.oncomplete = () => res(r.result);
        tx.onabort = () => rej(tx.error || new Error('The clip could not be stored on this device.')); // abort, not error: a full disk only aborts
      });
    } catch (e) {
      if (dbp === mine) dbp = null;
      if (again || e?.name === 'QuotaExceededError') throw e;
      mine.then(d => d.close(), () => {});
    }
  }
}, 4000);
const loose = new Map(); // clips from the account that did not fit on this device: there until the page is closed
export const mediaStore = {
  put: (id, blob) => inMedia('readwrite', st => st.put(blob, id)),
  get: id => inMedia('readonly', st => st.get(id)).then(b => b || loose.get(id) || null, e => { console.warn('clip not read', id, e); return loose.get(id) || null; }),
  del: id => (loose.delete(id), inMedia('readwrite', st => st.delete(id))).catch(e => console.warn('clip not deleted', id, e)),
};

// Runtime media URLs (object URLs), keyed by media id
export const mediaURL = {};
// Waits only for what is on this device. The rest comes from the account while the project is open already: a big clip takes its time.
export async function hydrateMedia(p) {
  await Promise.all(p.media.map(async m => {
    if (mediaURL[m.id]) return;
    const blob = await mediaStore.get(m.id);
    if (blob) mediaURL[m.id] ||= URL.createObjectURL(blob); else bring(p, m);
  }));
}
// Clips on their way: id → { state, done, size, promise }. state: 'loading', 'failed' (it can be tried again) or 'missing'
// (the account does not have it, or not yet). The bus says "media" at every step.
const coming = new Map();
export const clipLoad = id => (mediaURL[id] ? null : coming.get(id) || null);
const late = m => ['loading', 'failed'].includes(clipLoad(m.id)?.state);
// the clips this video cannot be played or exported without yet
export const clipsComing = p => p.media.filter(m => late(m) && p.clips.some(c => c.mediaId === m.id));
function bring(p, m) {
  const uid = cloudHooks.uid(), was = coming.get(m.id); if (!cloudHooks.fetchMedia || !uid || was?.state === 'loading') return;
  const c = { state: 'loading', done: was?.done || 0, size: m.size || 0 }, say = () => bus.emit('media', { id: m.id }); coming.set(m.id, c);
  c.promise = (async () => {
    try {
      let blob = await cloudHooks.fetchMedia(p, m, done => { c.done = done; say(); });
      const left = () => gone.has(p.id) || cloudHooks.uid() !== uid; // deleted or logged out meanwhile: nothing stays behind
      if (left()) return void coming.delete(m.id);
      if (!blob) c.state = 'missing';
      else {
        // the copy on the disk is the one to use: the one that just came in takes up memory
        try { await mediaStore.put(m.id, blob); blob = await mediaStore.get(m.id) || blob; } catch (e) { console.warn('clip not kept on this device', e.message); loose.set(m.id, blob); }
        if (left()) { coming.delete(m.id); return void mediaStore.del(m.id); }
        mediaURL[m.id] ||= URL.createObjectURL(blob); coming.delete(m.id);
      }
    } catch (e) { console.warn('clip not loaded', e.message); c.state = 'failed'; }
    say();
  })();
  say();
}
// Tries the clips again that did not come.
export function bringAgain(p, states = ['failed', 'missing']) { for (const m of p.media) if (states.includes(clipLoad(m.id)?.state)) bring(p, m); }
// Resolves when no clip of the project is on its way any more → those that could not be loaded.
export async function clipsHere(p) { await Promise.all(p.media.map(m => coming.get(m.id)?.promise)); return p.media.filter(m => clipLoad(m.id)?.state === 'failed'); }
for (const on of [onWoke, fn => addEventListener('online', fn)]) on(() => { if (S.project) bringAgain(S.project, ['failed']); });

// A clip that no longer plays (its address can die while a phone sleeps) gets a new address from the stored file, twice at most each time.
const renewed = {}; onWoke(() => { for (const id in renewed) delete renewed[id]; });
export async function renewMedia(id) {
  if ((renewed[id] = (renewed[id] || 0) + 1) > 2) return false;
  const old = mediaURL[id], blob = await mediaStore.get(id); if (!blob || mediaURL[id] !== old) return false;
  mediaURL[id] = URL.createObjectURL(blob); if (old) URL.revokeObjectURL(old);
  return true;
}

export async function importFile(p, file) {
  const type = file.type.startsWith('video') ? 'video' : file.type.startsWith('audio') ? 'audio' : file.type.startsWith('image') ? 'image' : null;
  if (!type) { note('clip', { how: 'not supported', type: file.type || (/\.\w{1,5}$/.exec(file.name) || [''])[0], mb: +(file.size / 1e6).toFixed(1) }, 'warn', { p: p.id }); throw new Error('Unsupported file: ' + file.name); }
  const id = uid('m');
  await mediaStore.put(id, file);
  cloudHooks.onMedia?.(p, id, file);
  const url = URL.createObjectURL(file);
  mediaURL[id] = url;
  const meta = { id, name: file.name, type, duration: 5, width: 0, height: 0, hasAudio: type !== 'image', thumb: null, size: file.size, addedAt: Date.now() };
  let el = null;
  await new Promise(res => {
    if (type === 'image') {
      const img = new Image();
      img.onload = () => { meta.width = img.naturalWidth; meta.height = img.naturalHeight; meta.thumb = thumbFrom(img, img.naturalWidth, img.naturalHeight); res(); };
      img.onerror = res; img.src = url;
    } else {
      el = document.createElement(type === 'video' ? 'video' : 'audio');
      el.preload = 'auto'; el.muted = el.playsInline = true; el.src = url;
      el.onloadedmetadata = async () => {
        if (!isFinite(el.duration)) {
          // WebM from MediaRecorder has no duration header: seek far to force the browser to compute it
          await new Promise(r => { el.ondurationchange = () => isFinite(el.duration) && r(); el.currentTime = 1e7; setTimeout(r, 3000); });
          el.ondurationchange = null;
        }
        meta.duration = isFinite(el.duration) ? el.duration : 10;
        if (type === 'video') {
          meta.width = el.videoWidth; meta.height = el.videoHeight;
        }
        res();
      };
      el.onerror = res;
      setTimeout(res, 6000);
    }
  });
  if (el) { el.removeAttribute('src'); el.load(); } // a big clip that stays open costs a phone a lot of memory
  if (type === 'video') meta.thumb = await clipPicture(url, file, meta.duration);
  p.media.push(meta);
  const dead = type !== 'audio' && !meta.width; // this browser could not open it
  note('clip', { id, how: dead ? 'not opened' : 'added', type: file.type, mb: +(file.size / 1e6).toFixed(1), secs: Math.round(meta.duration), size: `${meta.width}×${meta.height}`, picture: !!meta.thumb }, dead ? 'error' : 'info', { p: p.id });
  return meta;
}
// the still that stands for a clip
export async function clipPicture(url, file, duration) {
  const film = openPictures({ url, file });
  try { const q = await film.at(Math.min(0.5, (duration || 1) / 3)); return q ? thumbFrom(q.src, q.w, q.h) : null; } catch { return null; } finally { film.close(); }
}
function thumbFrom(src, w, h) {
  const c = document.createElement('canvas');
  const s = 200 / Math.max(w, h || 1);
  c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
  try { c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7); } catch { return null; }
}

// ---------- the live session state ----------
export const S = {
  project: null,
  undo: [], redo: [],
  selection: new Set(),
};

// A snapshot carries the client style too: the style travels with the project (p.kit), so a version without it
// would come back pointing at a style that is gone after a reload.
const snap = p => JSON.stringify({ name: p.name, settings: p.settings, tracks: p.tracks, clips: p.clips, markers: p.markers, kit: p.kit || null, own: p.own?.made ? p.own : null });
export function restoreSnapshot(p, json) {
  const s = JSON.parse(json), hasKit = 'kit' in s, kit = s.kit;
  delete s.kit;
  // the video's own style goes and comes back with its version; the button itself stays as the user left it
  if ('own' in s) { if (s.own) p.own = s.own; else if (p.own) p.own = { on: !!p.own.on, ...(p.own.ways ? { ways: p.own.ways } : {}) }; }
  delete s.own;
  Object.assign(p, s);
  if (hasKit) { if (kit) { p.kit = kit; registerKit(kit); } else delete p.kit; }
  else { const k = STYLES[p.settings.style]?.kit; if (k) p.kit = k; } // a version saved before styles were kept in it
}

// All edits go through commit so they can be undone and saved.
export function commit(label, fn, { silent = false } = {}) {
  const p = S.project; if (!p) return;
  const before = snap(p);
  const r = fn(p);
  if (snap(p) !== before) {
    S.undo.push({ label, json: before }); if (S.undo.length > 150) S.undo.shift();
    S.redo = [];
  }
  saveProject(p);
  if (!silent) bus.emit('change', { label });
  return r;
}
export function undo() {
  const p = S.project; const u = S.undo.pop(); if (!p || !u) return null;
  S.redo.push({ label: u.label, json: snap(p) });
  restoreSnapshot(p, u.json); saveProject(p); bus.emit('change', { label: 'undo' });
  return u.label;
}
export function redo() {
  const p = S.project; const r = S.redo.pop(); if (!p || !r) return null;
  S.undo.push({ label: r.label, json: snap(p) });
  restoreSnapshot(p, r.json); saveProject(p); bus.emit('change', { label: 'redo' });
  return r.label;
}
export const snapshotOf = snap;
// "Undo that" in the chat: the last changes go, exactly as the arrow does it. The steps are not kept over a reload; then the
// versions in the chat say what was there before. → { labels: what was taken back } or { version: the message whose version is back } or null
const GONE = 'Restore version';
export function takeBack(times = 1) {
  const p = S.project, labels = [], last = p?.chat.filter(m => m.version).pop(), twice = last?.undid && S.undo[S.undo.length - 1]?.label === GONE; // went back to a version just now: one more goes further back
  if (!twice) while (labels.length < times) { const l = undo(); if (!l) break; labels.push(l); }
  if (labels.length) return { labels }; if (!p) return null;
  const line = []; // the versions as they followed each other, without those that were taken back
  for (const m of p.chat) if (m.version) { let i = m.undid || /^Reverted: /.test(m.edits?.[0] || '') ? line.length - 1 : -1; while (i >= 0 && !sameEdit(line[i].version, m.version)) i--; if (i >= 0) line.length = i + 1; else line.push(m); }
  const now = line[line.length - 1]; if (!now) return null; const asSaved = sameEdit(now.version, snap(p)), to = line[Math.max(0, line.length - times - (asSaved ? 1 : 0))]; // changed by hand since: that goes first
  if (!to || sameEdit(to.version, snap(p))) return null;
  commit(GONE, q => { restoreSnapshot(q, to.version); }); return { version: to, undone: asSaved ? now.vlabel : null };
}
// Is the video after an edit just as it was (a snapshot from before)? The captions are made anew every time, so ids and the
// order of clips don't count. Such an edit leaves nothing to undo either.
const seen = json => { const { clips, ...rest } = JSON.parse(json); return JSON.stringify([rest, clips.map(({ id, ...c }) => JSON.stringify(c)).sort()]); };
const sameEdit = (a, b) => a === b || seen(a) === seen(b);
export function nothingNew(p, was) {
  if (!sameEdit(snap(p), was)) return false;
  if (S.undo[S.undo.length - 1]?.json === was) S.undo.pop();
  return true;
}
// For interactive edits (drags/sliders) that mutate live: record the state from before the gesture.
export function pushUndo(label, beforeJson) {
  const p = S.project; if (!p || snap(p) === beforeJson) return;
  S.undo.push({ label, json: beforeJson }); if (S.undo.length > 150) S.undo.shift();
  S.redo = [];
  saveProject(p); bus.emit('change', { label });
}

// ---------- timeline helpers ----------
export const track = (p, id) => p.tracks.find(t => t.id === id);
export const clipsOn = (p, trackId) => p.clips.filter(c => c.trackId === trackId).sort((a, b) => a.start - b.start);
export const end = c => c.start + c.duration;
export function timelineDuration(p) {
  return p.clips.filter(c => c.type !== 'music').reduce((m, c) => Math.max(m, end(c)), 0);
}
export const roleTrack = (p, role) => p.tracks.find(t => t.role === role);
export const mainTrack = p => roleTrack(p, 'main') || p.tracks[0];
export const scenes = p => clipsOn(p, mainTrack(p).id);
export function mediaOf(p, id) { return p.media.find(m => m.id === id); }
export function canvasSize(p) { return ASPECTS[p.settings.aspect] || ASPECTS['9:16']; }

// Close gaps on the main track, keeping linked clips in sync
export function reflowMain(p) {
  let t = 0;
  for (const c of scenes(p)) {
    const d = t - c.start;
    if (Math.abs(d) > 1e-6) {
      c.start = snapFrame(t);
      if (c.linkId) p.clips.forEach(o => { if (o !== c && o.linkId === c.linkId) o.start = snapFrame(o.start + d); });
    }
    t = end(c);
  }
}

// Sets how long a clip plays. Footage can't run past the end of its file, and a clip's linked partner
// (a video's own sound) gets the same length so picture and sound stay together. Returns the length used.
export function setClipLength(p, c, d, fps = p.settings?.fps || 30) {
  const m = c.mediaId && (c.type === 'video' || c.type === 'audio') ? mediaOf(p, c.mediaId) : null;
  if (m?.duration) d = Math.min(d, (m.duration - (c.in || 0)) / (c.speed || 1));
  d = snapFrame(Math.max(1 / fps, d), fps);
  c.duration = d;
  if (c.linkId) p.clips.forEach(o => { if (o !== c && o.linkId === c.linkId) o.duration = d; });
  return d;
}

// Overwrite: carve [s,e) out of a track (used on drop / move)
export function carve(p, trackId, s, e, exclude = new Set()) {
  const out = [];
  for (const c of p.clips) {
    if (c.trackId !== trackId || exclude.has(c.id)) { out.push(c); continue; }
    const cs = c.start, ce = end(c);
    if (ce <= s + 1e-6 || cs >= e - 1e-6) { out.push(c); continue; }
    if (cs >= s && ce <= e) continue; // fully covered → removed
    if (cs < s && ce > e) { // split in two
      const right = JSON.parse(JSON.stringify(c)); right.id = uid('c');
      right.in = c.in + (e - cs) * (c.speed || 1); right.start = e; right.duration = ce - e;
      c.duration = s - cs; out.push(c, right); continue;
    }
    if (cs < s) { c.duration = s - cs; out.push(c); continue; }
    // cs >= s && ce > e
    c.in += (e - cs) * (c.speed || 1); c.duration = ce - e; c.start = e; out.push(c);
  }
  p.clips = out;
}

export function splitClip(p, c, t) {
  if (t <= c.start + 0.02 || t >= end(c) - 0.02) return null;
  t = snapFrame(t);
  const right = JSON.parse(JSON.stringify(c));
  right.id = uid('c');
  right.in = c.in + (t - c.start) * (c.speed || 1);
  right.start = t; right.duration = end(c) - t;
  right.transition = { type: 'cut', duration: 0.4 };
  // split keyframes
  for (const k in c.keyframes) {
    right.keyframes[k] = c.keyframes[k].filter(f => f.t >= t - c.start).map(f => ({ ...f, t: f.t - (t - c.start) }));
    c.keyframes[k] = c.keyframes[k].filter(f => f.t <= t - c.start);
  }
  c.duration = t - c.start;
  if (c.linkId) right.linkId = c.linkId + '_r';
  p.clips.push(right);
  return right;
}
