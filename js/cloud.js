// Accounts and cloud sync via Supabase.
// Projects are also kept on this device (fast, works offline); when signed in, every save is
// also pushed to the `projects` table and imported clips to the private `media` bucket.
import { SUPABASE_URL, SUPABASE_ANON_KEY, BILLING } from './config.js';
import { S, cloudHooks, openProjects, allLocalProjects, loadProject, putLocalProject, saveProjectNow, flushProject, saveState, deleteProject, mediaStore } from './store.js';
import { toast, numberFor, bus } from './util.js';
import { overSleep, onWoke, online } from './awake.js';
import { lang } from './i18n.js';
import { note, crumb, journalTo, endJournal } from './journal.js';

export const cloudEnabled = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
const AFTER_LOGIN = 'zhorts.afterLogin', AUTH = 'zhorts.auth';

let sb = null, session = null;
let ready = Promise.resolve(); // over when the connection stands, or could not be made (then there is no sb)
const listeners = new Set();
// The login this browser has kept. With it the first screen is there at once, and the account is asked behind it.
const savedLogin = () => { try { const s = JSON.parse(localStorage.getItem(AUTH)); return s?.access_token && s.refresh_token && s.expires_at && s.user?.id ? s : null; } catch { return null; } };

export const user = () => session?.user || null;
// This person's id once the connection stands and the login is good (one that ran out is renewed on the way), otherwise null.
// Whatever goes to the account asks this first: to somebody without a good login the account looks empty, not closed.
async function account() {
  await ready; const uid = user()?.id; if (!sb || !uid) return null;
  const { data } = await sb.auth.getSession(); return data.session?.user?.id === uid && user()?.id === uid ? uid : null;
}

// ---- AI credits (balance lives in Supabase; see supabase/migrations/0002_credits.sql)
let credits = null;
const creditListeners = new Set();
export const creditsNow = () => credits;
export function onCredits(fn) { creditListeners.add(fn); return () => creditListeners.delete(fn); }
const emitCredits = () => creditListeners.forEach(f => { try { f(credits); } catch (e) { console.warn(e); } });
export async function refreshCredits() {
  if (!user()) { credits = null; emitCredits(); return null; }
  if (!await account()) return credits;
  const { data, error } = await sb.rpc('my_credits');
  if (error) console.warn('credits', error); else { credits = data; emitCredits(); }
  return credits;
}
function setBalance(b) {
  if (!b || credits == null) return refreshCredits();
  credits = { ...credits, monthly: b.monthly, extra: b.extra, total: b.total };
  emitCredits();
}
export const fmtCredits = n => { const v = Number(n) || 0, there = lang() === 'en' ? undefined : lang(); return Math.abs(v) >= 100 ? Math.round(v).toLocaleString(there) : (Math.round(v * 10) / 10).toLocaleString(there); };
export function onAuthChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => listeners.forEach(f => { try { f(user()); } catch (e) { console.warn(e); } });

// Where Supabase sends people back to after a magic link / Google sign-in.
const redirectURL = () => location.origin + location.pathname;

// The Supabase library ships with the site (js/vendor), pinned, so login never depends on a third-party CDN.
const SUPABASE_LIB = new URL('./vendor/supabase-2.120.0.js', import.meta.url).href;
function loadSupabase() {
  if (globalThis.supabase?.createClient) return Promise.resolve(globalThis.supabase);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SUPABASE_LIB;
    s.onload = () => globalThis.supabase?.createClient ? resolve(globalThis.supabase) : reject(new Error('Supabase library did not load'));
    s.onerror = () => reject(new Error('Supabase library did not load'));
    document.head.appendChild(s);
  });
}
// Accounts are switched on but the connection couldn't be set up (offline, blocked network).
export const CLOUD_DOWN = "We can't reach the Zhorts servers right now. Check your connection and reload the page.";
let cloudDown = false;
export const cloudUnavailable = () => cloudEnabled && cloudDown;
async function auth() {
  await ready; if (!sb) throw new Error(CLOUD_DOWN);
  return sb.auth;
}

// Over as soon as it is known who is here, which this device knows by itself. Only somebody who comes back from an email or
// from Google, or was on the way to a page before logging in, waits for the account.
export async function initCloud() {
  if (!cloudEnabled) return;
  const params = new URLSearchParams(location.search), urlError = params.get('error_description') || params.get('error'), cameBack = params.has('code');
  const kept = savedLogin(), wait = cameBack || !!urlError || !!(kept && localStorage.getItem(AFTER_LOGIN));
  if (!wait) session = kept;
  installHooks(); journalTo(keepLog, () => user()?.id || null);
  ready = connect(urlError, cameBack);
  const synced = ready.then(() => { if (session) { refreshCredits(); return afterSignIn(); } });
  if (wait) await synced;
}
// The technical log (js/journal.js) → true: taken, false: not now, null: this server does not keep one
async function keepLog(events) {
  if (!await account()) return false;
  const { error, status } = await sb.rpc('log_events', { p_events: events });
  if (!error) return true;
  if (error.code === 'PGRST202' || status === 404) return null;
  return status >= 400 && status < 500 && ![401, 403, 429].includes(status); // never going to be taken: it is let go
}
async function connect(urlError, cameBack) {
  const early = session;
  try {
    const { createClient } = await loadSupabase();
    // PKCE puts the login code in ?code= (not the #hash), so it doesn't clash with the hash router.
    sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, storageKey: AUTH }, global: { fetch: cutOnWake } });
    const { data } = await sb.auth.getSession(); // also finishes a login that just redirected back
    // A login that could not be renewed just now (no connection) is still kept, and the library tries again by itself.
    if (data.session || !(early && savedLogin())) session = data.session;
    // A password-reset link signs the person in; they still have to choose the new password.
    const asked = +localStorage.getItem(RESET_ASKED) || 0;
    if (session && cameBack && Date.now() - asked < 3600e3) resetPending = true;
    if (session) localStorage.removeItem(RESET_ASKED);
    if (location.search) history.replaceState(null, '', location.pathname + location.hash);
    if (urlError) toast('Sign-in failed: ' + urlError, 'error', 5000);
    sb.auth.onAuthStateChange((event, s) => {
      if (!s && session && savedLogin()) return; // not renewed yet, still kept
      const before = session?.user?.id;
      session = s;
      if (event === 'PASSWORD_RECOVERY' && !resetPending) { resetPending = true; emit(); }
      if (!s) resetPending = false;
      if (s?.user?.id !== before) { if (s) { afterSignIn(); refreshCredits(); } else { credits = null; emitCredits(); } emit(); }
      else if (s && unread) { afterSignIn(); refreshCredits(); } // the account could not be read before
    });
  } catch (e) {
    console.warn('Cloud unavailable, working locally', e);
    sb = null; session = null; cloudDown = true;
  }
  if ((early && !session) || (cloudDown && /^#\/login\b/.test(location.hash))) emit(); // the page that is up already has to know
}

// ---------------------------------------------------------------- sign in / out
const RESET_ASKED = 'zhorts.reset';
let resetPending = false;
export const passwordResetPending = () => resetPending;
// New account with a password chosen on the spot. Returns { signedIn } — false means Supabase wants the email confirmed first.
export async function signUpWithPassword(email, password) {
  const { data, error } = await (await auth()).signUp({ email, password, options: { emailRedirectTo: redirectURL() } });
  if (error) throw error;
  // Supabase hides whether an address is taken: an existing one comes back with no identities.
  if (data.user && !data.session && data.user.identities?.length === 0) throw new Error('That email already has an account. Log in instead.');
  return { signedIn: !!data.session };
}
export async function signInWithPassword(email, password) {
  const { error } = await (await auth()).signInWithPassword({ email, password });
  if (error) throw error;
}
export async function sendPasswordReset(email) {
  const { error } = await (await auth()).resetPasswordForEmail(email, { redirectTo: redirectURL() });
  if (error) throw error;
  localStorage.setItem(RESET_ASKED, String(Date.now()));
}
export async function setPassword(password) {
  const { error } = await (await auth()).updateUser({ password });
  if (error) throw error;
  resetPending = false;
}
export async function signInWithGoogle() {
  const { error } = await (await auth()).signInWithOAuth({ provider: 'google', options: { redirectTo: redirectURL() } });
  if (error) throw error;
}
// Returns how many projects keep something on this device because it isn't in the account.
export async function signOut() {
  const uid = user()?.id;
  if (S.project && (!S.project.owner || S.project.owner === uid)) flushProject(S.project); // an edit still waiting to be saved
  await ready;
  const safe = uid && sb ? await inAccount(uid) : null; // asked before the session ends: afterwards the account can't be read
  await endJournal(); await sb?.auth.signOut();
  session = null;
  credits = null; emitCredits(); begun.clear();
  // Don't leave someone's projects behind on a shared computer: they live in the cloud. But what never reached the
  // cloud (a clip too big to upload, an edit that couldn't be saved there) stays here, so nothing is ever lost.
  // It is still hidden from anyone else who logs in on this computer, and is back when this person logs in again.
  let kept = 0;
  for (const x of allLocalProjects()) {
    if (!x.owner || x.owner !== uid) continue;
    const p = await loadProject(x.id); if (!p) continue;
    const saved = !!safe?.projects && (safe.projects.get(p.id) || 0) >= (p.updatedAt || 0) - 1000;
    const here = new Set();
    for (const m of p.media) if (!safe?.files?.has(m.id) && await mediaStore.get(m.id)) here.add(m.id);
    if (saved) await deleteProject(p.id, { local: true, keep: here });
    if (!saved || here.size) kept++;
  }
  emit();
  return { kept };
}
// What this person's account holds right now: project id -> time saved, and the clip files. null where it can't be read.
async function inAccount(uid) {
  await Promise.all(Object.keys(pending).map(id => { clearTimeout(pushTimers[id]); return upload(pending[id], uid); })); // edits still queued go up first
  const out = { projects: null, files: null }; if (await account() !== uid) return out;
  try {
    const { data, error } = await sb.from('projects').select('id, updated_at');
    if (error) throw error;
    out.projects = new Map(data.map(r => [r.id, new Date(r.updated_at).getTime()]));
  } catch (e) { console.warn('could not read the projects in the account', e); }
  try {
    const files = new Set();
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await sb.storage.from('media').list(uid, { limit: 1000, offset });
      if (error) throw error;
      data.forEach(o => files.add(o.name));
      if (data.length < 1000) break;
    }
    out.files = files;
  } catch (e) { console.warn('could not read the clips in the account', e); }
  return out;
}
export function rememberAfterLogin(hash) { try { localStorage.setItem(AFTER_LOGIN, hash); } catch {} } // only a convenience: never stand in the way of the login page
// what a visitor asked for before logging in: their project waits behind the login page with its first prompt (js/landing.js)
export function waitingPrompt() {
  try { const id = (localStorage.getItem(AFTER_LOGIN) || '').match(/^#\/p\/([\w-]+)/)?.[1]; return id ? String(JSON.parse(localStorage.getItem('zhorts.pending.' + id) || '{}').text || '').split('\n')[0].slice(0, 140) : ''; } catch { return ''; }
}
function takeAfterLogin() { const h = localStorage.getItem(AFTER_LOGIN); localStorage.removeItem(AFTER_LOGIN); return h; }

// ---------------------------------------------------------------- sync
const warned = new Set();
// Says what went wrong once per kind of problem; the details are for the console.
const syncError = (kind, e, message) => {
  console.warn(`sync: ${kind} failed`, e);
  if (!warned.has(kind)) { warned.add(kind); toast(message, 'error', 7000); }
};

let asked = null, unread = false; // whose projects have been asked for by now, and whether that went wrong
let arriving = null;              // while it runs: { uid, first: the project somebody waits for, coming: → Map(id → { here }) }
export const projectsComing = () => !!user() && asked !== user().id;
// Before a project is opened: a newer copy in the account comes first. Over at once when there is nothing to wait for.
export async function projectHere(id) {
  if (projectsComing() && !arriving) await ready;
  const a = arriving; if (!a) return;
  a.first = id; await (await a.coming).get(id)?.here;
}
// Brings this device and the account together, behind the page that is up: its lists fill in as the projects come (bus 'projects').
async function afterSignIn() {
  const uid = user()?.id; if (!uid || arriving?.uid === uid) return;
  let known; const mine = arriving = { uid, first: null, coming: new Promise(ok => { known = ok; }) }, waits = new Map();
  const still = () => user()?.id === uid, onDevice = () => new Map(allLocalProjects().map(x => [x.id, x.updatedAt || 0]));
  asked = null; unread = false;
  try {
    await openProjects();
    // 1. Drafts made on this device before signing in become this person's projects.
    for (const x of allLocalProjects()) {
      if (x.owner) continue;
      const p = await loadProject(x.id); if (!p) continue;
      p.owner = uid; saveProjectNow(p);
      for (const m of p.media) uploadStoredMedia(p, m.id);
    }
    const next = takeAfterLogin();
    if (next && location.hash !== next) location.hash = next;
    // 2. What the account has: first only the times, then the projects that are newer there. The newer copy wins.
    const before = onDevice(), removed = id => deleted.has(id) || (before.has(id) && !onDevice().has(id)); // deleted while this runs: it must not come back
    if (await account() !== uid) throw NO_LINE.error; // (what is read is asked again by the library itself when the connection fails)
    const { data, error } = await sb.from('projects').select('id, updated_at').order('updated_at', { ascending: false });
    if (error) throw error;
    const inCloud = new Map(data.map(r => [r.id, new Date(r.updated_at).getTime()])), newer = id => !removed(id) && !(inCloud.get(id) <= (onDevice().get(id) ?? -Infinity) + 1000);
    const get = [...inCloud.keys()].filter(newer);
    for (const id of get) { let ok; const here = new Promise(r => { ok = r; }); waits.set(id, { here, ok }); }
    known(waits);
    let noRoom = 0, missed = null;
    const keep = async row => { // one project that can't be handled never stops the others
      try {
        if (!still() || !newer(row.id)) return;
        if (!await putLocalProject({ ...row.data, owner: uid, updatedAt: new Date(row.updated_at).getTime() })) noRoom++;
        if (S.project?.id === row.id) bus.emit('saved-elsewhere', { id: row.id }); // it was opened while the account could not be read
      }
      catch (e) { syncError('project', e, 'One of your projects couldn’t be loaded from your account. Reload the page to try again.'); }
    };
    const lane = async () => {
      while (get.length && still()) {
        const at = get.indexOf(mine.first), ids = at >= 0 ? get.splice(at, 1) : get.splice(0, 6); // the one somebody waits for goes first
        const { data: rows, error } = await sb.from('projects').select('id, data, updated_at').in('id', ids);
        if (error) missed = error; else await Promise.all(rows.map(keep));
        ids.forEach(id => waits.get(id).ok()); bus.emit('projects');
      }
    };
    await Promise.all([lane(), lane(), lane()]);
    if (noRoom) syncError('room', `${noRoom} not stored`, `This browser is out of storage, so ${noRoom === 1 ? 'one project is' : noRoom + ' projects are'} not kept on this device. You can still open ${noRoom === 1 ? 'it' : 'them'} from your account.`);
    // 3. Anything of theirs that is not in the account, or older there (edited offline), goes up.
    for (const x of allLocalProjects()) if (still() && x.owner === uid && !(inCloud.get(x.id) + 1000 >= (x.updatedAt || 0))) { const p = await loadProject(x.id); if (p) push(p); }
    if (missed) throw missed;
  } catch (e) {
    if (still()) { unread = true; syncError('load', e, 'Couldn’t load your projects from your account. You may be seeing older versions here, so reload the page before you edit.'); }
  } finally {
    known(waits); waits.forEach(w => w.ok());
    if (arriving === mine) { arriving = null; asked = uid; bus.emit('projects'); }
    if (unread && still()) setTimeout(async () => { await online(); if (unread && still()) afterSignIn(); }, 20000); // the connection may be back by then
  }
}

const NO_LINE = { error: new Error('not connected'), status: 0 };
const pushTimers = {}, pending = {}, deleted = new Set();
function push(p) {
  const uid = user()?.id;
  if (!uid || (p.owner && p.owner !== uid) || deleted.has(p.id)) return;
  clearTimeout(pushTimers[p.id]);
  pending[p.id] = p;
  pushTimers[p.id] = setTimeout(() => upload(p, uid), 1200);
}
async function upload(p, uid, tries = 0) {
  delete pending[p.id];
  const good = await account() === uid; if (user()?.id !== uid || deleted.has(p.id)) return;
  const { error, status } = !good ? NO_LINE : await sb.from('projects').upsert({ id: p.id, user_id: uid, name: p.name, data: p, thumb: p.thumb || null, updated_at: new Date(p.updatedAt || Date.now()).toISOString() });
  if (error && !status && tries < 3) { // no answer at all: cut off by a sleep or a bad connection
    await new Promise(r => setTimeout(r, 1500 * 2 ** tries)); await online();
    if (pending[p.id] || deleted.has(p.id) || user()?.id !== uid) return; // a newer copy is on its way
    return upload(p, uid, tries + 1);
  }
  if (error) syncError('save', error, saveState(p) === 'failed' ? 'Your last changes aren’t saved: this browser is out of storage and your account couldn’t be reached. Keep this tab open and export the project file.'
    : 'Couldn’t save to your account just now. Your changes are saved on this device.');
}

const BRANDS_FILE = 'brands.json', TASTE_FILE = 'taste.json';
const mediaPath = (owner, id) => `${owner}/${id}`;
// Logging in and saving: a connection that did not survive the sleep of a phone is cut, or everything after it would wait for ever.
function cutOnWake(url, o = {}) {
  if (!/\/(auth|rest)\/v1\//.test(String(url?.url || url))) return fetch(url, o);
  const c = new AbortController(), cut = () => c.abort(); let timer = 0;
  if (o.signal?.aborted) cut(); else o.signal?.addEventListener('abort', cut);
  const off = onWoke(() => { timer = setTimeout(cut, 6000); });
  return fetch(url, { ...o, signal: c.signal }).finally(() => { off(); clearTimeout(timer); });
}
async function uploadMedia(p, id, file) {
  const uid = user()?.id; if (!uid) return;
  let error, tries = 0; const t0 = Date.now(), about = () => ({ id, mb: +(file.size / 1e6).toFixed(1), secs: Math.round((Date.now() - t0) / 1000), tries: tries + 1 });
  for (; tries < 4; tries++) { // a phone that sleeps cuts the upload off
    if (tries) { await new Promise(r => setTimeout(r, 2000 * tries)); await online(); }
    ({ error } = await account() !== uid ? NO_LINE : await sb.storage.from('media').upload(mediaPath(uid, id), file, { upsert: true, contentType: file.type || 'application/octet-stream' }));
    if (!error || error.status || error.statusCode) break;
  }
  if (error) {
    const big = /size|large|exceed/i.test(error.message || '');
    toast(big ? `“${file.name}” is too big for cloud storage, so it's kept on this device only.` : `Couldn't upload “${file.name}”; it's kept on this device.`, 'error', 5000);
    console.warn('media upload failed', error); note('upload', { ...about(), error: big ? 'too big' : 'failed' }, big ? 'warn' : 'error', { p: p.id });
    return false;
  }
  note('upload', about(), 'info', { p: p.id });
  return true;
}
async function uploadStoredMedia(p, id) {
  const { mediaStore } = await import('./store.js');
  const blob = await mediaStore.get(id);
  const m = p.media.find(x => x.id === id);
  if (blob) uploadMedia(p, id, new File([blob], m?.name || id, { type: blob.type }));
}

function installHooks() {
  cloudHooks.uid = () => user()?.id || null;
  cloudHooks.onSave = p => push(p);
  cloudHooks.onMedia = (p, id, file) => uploadMedia(p, id, file);
  cloudHooks.onDelete = async (id, mediaIds, owner) => {
    clearTimeout(pushTimers[id]); deleted.add(id); // a save still queued must not bring it back
    const uid = user()?.id; if (!uid || (owner && owner !== uid)) return;
    const { error } = await account() !== uid ? NO_LINE : await sb.from('projects').delete().eq('id', id);
    if (error) return syncError('delete', error, 'Couldn’t delete that project from your account, so it may come back. Try again in a moment.');
    if (mediaIds.length) await sb.storage.from('media').remove(mediaIds.map(m => mediaPath(uid, m)));
  };
  // Brand looks, and what this person likes, are small private files next to their clips.
  const ownFile = (name, what) => ({
    async read() {
      const uid = await account(); if (!uid) throw new Error('Not signed in');
      const { data: have, error: le } = await sb.storage.from('media').list(uid, { search: name, limit: 10 });
      if (le) throw le; // not the same as "no file yet": never overwrite what could not be read
      if (!have?.some(o => o.name === name)) return null;
      // a plain download can be an older copy from the storage cache; a link made just now never is
      const { data, error } = await sb.storage.from('media').createSignedUrl(mediaPath(uid, name), 60);
      if (error) throw error;
      const r = await fetch(`${data.signedUrl}&t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(`${what} could not be read (${r.status})`);
      return r.json();
    },
    async write(file) {
      const uid = await account(); if (!uid) throw new Error('Not signed in');
      const { error } = await sb.storage.from('media').upload(mediaPath(uid, name), new Blob([JSON.stringify(file)], { type: 'application/json' }), { upsert: true, contentType: 'application/json', cacheControl: '0' });
      if (error) throw error;
    },
  });
  cloudHooks.brandsFile = ownFile(BRANDS_FILE, 'Brand looks'); cloudHooks.tasteFile = ownFile(TASTE_FILE, 'Taste');
  cloudHooks.fetchMedia = async (p, m, onLoaded) => {
    if (!user()) return null;
    const uid = await account(); if (!uid) throw NO_LINE.error;
    return downloadMedia(mediaPath(p.owner || uid, m.id), uid, onLoaded);
  };
}
// A clip out of the account, in parts: it can be said how far it is, and a phone that slept or lost the connection goes on
// where it was. → Blob, or null when the account does not have it.
const PART = 8 * 2 ** 20, begun = new Map(); // begun: path → the parts that are here already
async function downloadMedia(path, uid, onLoaded = () => {}) {
  const parts = begun.get(path) || []; begun.set(path, parts);
  const here = () => onLoaded(parts.reduce((n, b) => n + (b?.size || 0), 0));
  const stop = (message, more) => Object.assign(new Error(message), { stop: true, ...more });
  let link = null, whole = null, last = false;
  const sign = async () => {
    const { data, error } = await sb.storage.from('media').createSignedUrl(path, 3600); if (!error) return data.signedUrl;
    throw /not.?found/i.test(`${error.message} ${error.error || ''} ${error.code || ''}`) || +error.statusCode === 404 ? stop('not in the account', { missing: true }) : error;
  };
  const get = async (i, signal) => {
    if (user()?.id !== uid) throw stop('logged out');
    const from = link ||= await sign(), r = await fetch(from, { signal, headers: { Range: `bytes=${i * PART}-${(i + 1) * PART - 1}` } });
    if (r.status === 416) return null; // it ended with the part before
    if (!r.ok) { if (link === from) link = null; throw new Error(`the storage answered ${r.status}`); }
    const b = await r.blob(); if (r.status === 200) whole = b; return b;
  };
  const part = async i => {
    for (let tries = 0; ; tries++) {
      try { return await overSleep(signal => get(i, signal), 4000); } catch (e) {
        if (e.stop || tries > 3) throw e;
        await new Promise(r => setTimeout(r, 1000 * 2 ** tries)); await online();
      }
    }
  };
  let next = 0;
  const one = async () => {
    const i = next++, b = parts[i] || await part(i); if (whole) return;
    if (b?.size && !parts[i]) { parts[i] = b; here(); }
    if (!b || b.size < PART) last = true;
  };
  const lane = async () => { while (!last && !whole) await one(); };
  try {
    here(); await one(); await Promise.all([lane(), lane(), lane()]); // the first one alone: small clips end there
    if (!whole && Array.from(parts).some((b, i) => i < parts.length - 1 && b?.size !== PART)) { parts.length = 0; throw new Error('a part is not complete'); }
  } catch (e) { if (e.stop) begun.delete(path); if (e.missing) return null; throw e; }
  begun.delete(path);
  return whole || new Blob(parts, { type: parts[0]?.type || '' });
}

// ---------------------------------------------------------------- hand-off links (supabase/migrations/0003_handoffs.sql)
// Make a link that lets someone else copy these projects into their own account.
export async function createHandoff(projectIds, label = '') {
  const uid = await account(); if (!uid) throw new Error('Sign in first.');
  const { mediaStore } = await import('./store.js');
  const ps = (await Promise.all(projectIds.map(id => loadProject(id)))).filter(p => p && (!p.owner || p.owner === uid));
  if (!ps.length) throw new Error('Pick at least one project.');
  // the link copies from the account, so everything has to be there first
  for (const p of ps) {
    clearTimeout(pushTimers[p.id]);
    const { error } = await sb.from('projects').upsert({ id: p.id, user_id: uid, name: p.name, data: p, thumb: p.thumb || null, updated_at: new Date(p.updatedAt || Date.now()).toISOString() });
    if (error) throw error;
  }
  const { data: have, error: le } = await sb.storage.from('media').list(uid, { limit: 1000 });
  if (le) throw le;
  const stored = new Set((have || []).map(o => o.name));
  for (const p of ps) for (const m of p.media) {
    if (stored.has(m.id)) continue;
    const blob = await mediaStore.get(m.id);
    if (!blob) throw new Error(`“${m.name}” is not in your account or on this device, so it can't be handed off.`);
    if (await uploadMedia(p, m.id, new File([blob], m.name || m.id, { type: blob.type })) === false) throw new Error(`“${m.name}” could not be uploaded.`);
    stored.add(m.id);
  }
  const { data, error } = await sb.from('handoffs').insert({ label: String(label).slice(0, 80), project_ids: ps.map(p => p.id), media_ids: [...new Set(ps.flatMap(p => p.media.map(m => m.id)))] }).select('id').single();
  if (error) throw error;
  return data.id;
}
// What a link holds: { label, owner, mine, projects: [{ id, name, thumb, data }] } or null when the link is not valid.
export async function openHandoff(link) {
  if (!await account()) throw new Error('Sign in first.');
  const { data, error } = await sb.rpc('handoff_open', { link });
  if (error) throw error;
  return data;
}
export async function handoffMedia(owner, id) {
  await account();
  const { data, error } = await sb.storage.from('media').download(mediaPath(owner, id));
  if (error) throw error;
  return data;
}

// ---------------------------------------------------------------- paid plans (supabase/functions/billing)
export const billingEnabled = cloudEnabled && (BILLING || location.hostname === 'localhost');
// action: plans → { open, plans } · checkout {plan} / portal → { url } to go to · sync → { subscribed }
export async function billing(action, extra = {}) {
  await ready; if (!sb) throw new Error(CLOUD_DOWN);
  const { data, error } = await sb.functions.invoke('billing', { body: { action, ...extra } });
  if (!error) return data;
  let msg = 'Payments are having a problem right now. Try again in a moment.';
  try { msg = (await error.context.json()).error || msg; } catch {}
  throw new Error(msg);
}

// ---------------------------------------------------------------- AI through the server
// Provider keys live in the `ai` Edge Function (DeepSeek or Claude), never in the browser.
export const serverAIAvailable = () => !!user() && !cloudDown;
async function callAI(options) {
  await ready; if (!sb) throw new Error(CLOUD_DOWN);
  const { data, error } = await sb.functions.invoke('ai', options);
  if (error) {
    let msg = error.message, j = null;
    try { j = await error.context?.json?.(); if (j?.error) msg = j.error; } catch {}
    if (j?.credits?.balance) setBalance(j.credits.balance);
    else if (j?.code === 'no_credits') refreshCredits();
    throw Object.assign(new Error(msg), { code: j?.code, credits: j?.credits, lost: !error.context?.status });
  }
  // a long answer is sent as it is made, so the server says only at the end that something went wrong
  if (data?.error) { if (data.credits?.balance) setBalance(data.credits.balance); else if (data.code === 'no_credits') refreshCredits(); throw Object.assign(new Error(data.error), { code: data.code, credits: data.credits }); }
  setBalance(data?.credits?.balance);
  return data;
}
// What the server behind the app can do → { draw: [models that may draw], requests: true }. One from before this question
// answers "Bad request" (nothing is charged) and can do none of it.
let able = null;
export function abilities() {
  if (!serverAIAvailable()) return Promise.resolve({});
  return able ||= ready.then(() => sb.functions.invoke('ai', { body: {}, headers: { 'x-zhorts-action': 'abilities' } })).then(({ data, error }) => { if (error && !error.context?.status) able = null; return data?.abilities || {}; }, () => { able = null; return {}; });
}
// Every request has a number of its own. When the connection is lost on the way, or the phone slept, the same request is sent
// again: a server that knows the number gives back the answer it has already made, and charges for it once.
// project: only for the log on the server.
export async function invokeAI(body, number = crypto.randomUUID?.(), project = undefined) {
  let request = number, anew = false; keeps();
  for (let lost = 0, hidden = 0; ;) {
    const ask = signal => callAI({ body: { ...body, wait: true, request, project }, signal });
    try { return await (request && kept !== false ? overSleep(ask) : ask()); }
    catch (e) {
      if (e.lost && request && lost < 8 && hidden < 40) {
        crumb('ai connection lost');
        await online();
        if (await keeps()) { if (document.hidden) hidden++; else lost++; await new Promise(r => setTimeout(r, 1000 * Math.min(1 + lost, 5))); continue; }
      } else if (!anew && request && e.message === GONE) { anew = true; request = await numberFor(request + ' again'); continue; }
      if (e.lost && kept !== false) e.gaveUp = true; // no use in asking another model
      throw e;
    }
  }
}
const GONE = 'The connection was lost. Try again.'; // the server's word for: whoever worked on this request is gone
// Does the server keep its answers? null until it has said so.
let kept = null;
async function keeps() {
  for (let tries = 0; kept === null && tries < 6; tries++) {
    if (tries) { await new Promise(r => setTimeout(r, 1500)); await online(); }
    const a = await abilities(); if (able) kept = !!a.requests;
  }
  return kept;
}
// One speech segment (16 kHz mono WAV, ≤ 2 min) → { text, duration_ms, credits }
export const transcribeAudio = (wav, signal) => callAI({ signal, body: wav, headers: { 'x-zhorts-action': 'transcribe', 'Content-Type': 'audio/wav' } });
// Up to 2 min of Estonian speech → { words: [[start, end, text], …], credits }.
// code 'not_ready': no Estonian server behind the function (a function from before this answers "Bad request"); 'warming': try again.
export const transcribeEstonian = (wav, signal) => callAI({ signal, body: wav, headers: { 'x-zhorts-action': 'transcribe-et', 'Content-Type': 'audio/wav' } })
  .catch(e => { if (e.message === 'Bad request') e.code = 'not_ready'; throw e; });
