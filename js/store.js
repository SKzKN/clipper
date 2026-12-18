// Project model, persistence (localStorage + IndexedDB for media), undo/redo
import { uid, bus, snapFrame, toast } from './util.js';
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
  // Editorial "paper" look: pioneerlands.org paper, ink, one red accent, Source Serif + IBM Plex. Graphics sit with the speaker.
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
      music: { on: true, mood: 'chill', bpm: null, volume: 0.55 },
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
    if (k.music) Object.assign(p.settings.music, { on: true, mood: k.music, volume: Math.min(p.settings.music.volume ?? 0.3, 0.18) }); else p.settings.music.on = false;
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
  fetchMedia: null,     // (project, media) -> Blob | null, for clips not on this device
};

function readIndex() {
  try { return JSON.parse(localStorage.getItem(IDX) || '[]'); } catch { return []; }
}
// Projects the current person may see: their own, plus drafts nobody owns yet.
export function listProjects() {
  const uid = cloudHooks.uid();
  return readIndex().filter(x => !x.owner || x.owner === uid);
}
export function allLocalProjects() { return readIndex(); }
function writeIndex(list) { localStorage.setItem(IDX, JSON.stringify(list)); }
const indexEntry = p => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, aspect: p.settings.aspect, thumb: p.thumb || null, owner: p.owner || null, folder: p.folder || null });

// Several tabs can hold the same project. A tab only writes when it has changes of its own, so an
// old tab left open can never put its stale copy over newer work saved elsewhere.
const seenAt = new WeakMap(), dirty = new WeakSet();
export const isDirty = p => dirty.has(p);
export function loadProject(id) {
  try { const p = JSON.parse(localStorage.getItem(PKEY(id))); if (!p) return null; migrate(p); seenAt.set(p, p.updatedAt || 0); return p; } catch { return null; }
}
function migrate(p) {
  p.markers ||= []; p.chat ||= []; p.media ||= [];
  if (p.kit) registerKit(p.kit);
  p.clips.forEach(c => { c.keyframes ||= {}; c.color ||= defaultColor(); c.color.wheels ||= defaultColor().wheels; c.transform ||= defaultTransform(); });
  return p;
}

export function saveProjectNow(p) {
  const stored = readIndex().find(x => x.id === p.id)?.updatedAt || 0;
  if (!dirty.has(p) && seenAt.has(p) && stored > seenAt.get(p)) return; // newer copy saved by another tab; we changed nothing
  p.updatedAt = Date.now();
  seenAt.set(p, p.updatedAt); dirty.delete(p);
  p.owner ||= cloudHooks.uid() || null;
  writeLocal(p);
  cloudHooks.onSave?.(p);
}
// Write a project to this device only (used when pulling from the cloud).
export function putLocalProject(p) { writeLocal(p); }
function writeLocal(p) {
  const data = JSON.stringify(p);
  try {
    localStorage.setItem(PKEY(p.id), data);
  } catch (e) {
    // storage full: drop old version snapshots and retry
    p.chat.forEach((m, i) => { if (i < p.chat.length - 6) delete m.version; });
    try { localStorage.setItem(PKEY(p.id), JSON.stringify(p)); } catch {
      console.warn('save failed', e);
      if (!cloudHooks.uid() && !fullWarned++) toast('This browser’s storage is full, so the last changes couldn’t be saved. Export the project file or delete an old project.', 'error', 8000);
    }
  }
  const list = readIndex().filter(x => x.id !== p.id);
  list.unshift(indexEntry(p));
  list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  writeIndex(list);
}
let saveTimer, fullWarned = 0;
export function saveProject(p) { dirty.add(p); clearTimeout(saveTimer); saveTimer = setTimeout(() => saveProjectNow(p), 300); }

// keep: ids of clips whose files stay on this device (only with local: they are not in the account)
export function deleteProject(id, { local = false, keep = null } = {}) {
  const p = loadProject(id);
  p?.media.forEach(m => { if (!keep?.has(m.id)) mediaStore.del(m.id); });
  localStorage.removeItem(PKEY(id));
  writeIndex(readIndex().filter(x => x.id !== id));
  if (!local) cloudHooks.onDelete?.(id, p?.media.map(m => m.id) || [], p?.owner || null);
}

// ---------- IndexedDB media blobs ----------
let dbp;
function db() {
  return (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('zhorts', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('media');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}
export const mediaStore = {
  async put(id, blob) { const d = await db(); return new Promise((res, rej) => { const tx = d.transaction('media', 'readwrite'); tx.objectStore('media').put(blob, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); },
  async get(id) { const d = await db(); return new Promise(res => { const r = d.transaction('media').objectStore('media').get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); },
  async del(id) { const d = await db(); d.transaction('media', 'readwrite').objectStore('media').delete(id); },
};

// Runtime media URLs (object URLs), keyed by media id
export const mediaURL = {};
export async function hydrateMedia(p) {
  await Promise.all(p.media.map(async m => {
    if (mediaURL[m.id]) return;
    let blob = await mediaStore.get(m.id);
    if (!blob && cloudHooks.fetchMedia) {
      blob = await cloudHooks.fetchMedia(p, m).catch(() => null);
      if (blob) await mediaStore.put(m.id, blob);
    }
    if (blob) mediaURL[m.id] = URL.createObjectURL(blob);
  }));
}

export async function importFile(p, file) {
  const type = file.type.startsWith('video') ? 'video' : file.type.startsWith('audio') ? 'audio' : file.type.startsWith('image') ? 'image' : null;
  if (!type) throw new Error('Unsupported file: ' + file.name);
  const id = uid('m');
  await mediaStore.put(id, file);
  cloudHooks.onMedia?.(p, id, file);
  const url = URL.createObjectURL(file);
  mediaURL[id] = url;
  const meta = { id, name: file.name, type, duration: 5, width: 0, height: 0, hasAudio: type !== 'image', thumb: null, size: file.size, addedAt: Date.now() };
  await new Promise(res => {
    if (type === 'image') {
      const img = new Image();
      img.onload = () => { meta.width = img.naturalWidth; meta.height = img.naturalHeight; meta.thumb = thumbFrom(img, img.naturalWidth, img.naturalHeight); res(); };
      img.onerror = res; img.src = url;
    } else {
      const el = document.createElement(type === 'video' ? 'video' : 'audio');
      el.preload = 'auto'; el.muted = true; el.src = url;
      el.onloadedmetadata = async () => {
        if (!isFinite(el.duration)) {
          // WebM from MediaRecorder has no duration header: seek far to force the browser to compute it
          await new Promise(r => { el.ondurationchange = () => isFinite(el.duration) && r(); el.currentTime = 1e7; setTimeout(r, 3000); });
          el.ondurationchange = null;
        }
        meta.duration = isFinite(el.duration) ? el.duration : 10;
        if (type === 'video') {
          meta.width = el.videoWidth; meta.height = el.videoHeight;
          el.currentTime = Math.min(0.5, meta.duration / 3);
          el.onseeked = () => { meta.thumb = thumbFrom(el, el.videoWidth, el.videoHeight); res(); };
        } else res();
      };
      el.onerror = res;
      setTimeout(res, 6000);
    }
  });
  p.media.push(meta);
  return meta;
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
const snap = p => JSON.stringify({ name: p.name, settings: p.settings, tracks: p.tracks, clips: p.clips, markers: p.markers, kit: p.kit || null });
export function restoreSnapshot(p, json) {
  const s = JSON.parse(json), hasKit = 'kit' in s, kit = s.kit;
  delete s.kit;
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
