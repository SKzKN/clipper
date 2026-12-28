// The technical log: what went wrong and how long things took, so that a problem somebody has can be found afterwards.
// It waits on this device and goes to the account in small parcels (js/cloud.js, supabase/migrations/0008_log.sql). How to read
// it: README, "Finding out what went wrong". Kept for 30 days.
// Never what people say, type or film: no words from a clip, no requests, no names of files or projects. Whatever is noted here
// passes clean(), and a new note() may only carry numbers, kinds and ids. The privacy policy (js/legal.js) promises this.
import { bus, uid, PHONE } from './util.js';

globalThis.JOURNAL = true; // from here on, errors are noted here and not by the inline script in index.html
const QUEUE = 'zhorts.log', OPEN = 'zhorts.open.', MOST = 200, ROOM = 100_000; // events kept on this device, and their size
const get = (k, was) => { try { return JSON.parse(localStorage.getItem(k)) ?? was; } catch { return was; } };
const put = (k, v) => { try { localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); return true; } catch { return false; } };
const drop = k => { try { localStorage.removeItem(k); } catch { /* no storage here */ } };

// Takes out what could be somebody's words: whatever stands in double quotes, file names, addresses, keys.
const FILE = /[^\s/\\:“][^/\\:“]*\.(mp4|mov|m4v|webm|mkv|avi|wav|mp3|m4a|aac|ogg|jpe?g|png|heic|gif|webp|json|srt|pdf|docx?|pptx?|xlsx?|pages|key|txt|zip|tiff?|svg|psd|mts|flv|wmv|3gp|flac|aiff?|opus)\b/gi;
export const clean = (s, n = 300) => String(s ?? '').replace(/[“"«„][^”"»“]*([”"»“]|$)/g, '“…”').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '(email)')
  .replace(/\b(eyJ|sk-|sb_|key-)[\w.-]{8,}/g, '(key)').replace(/data:[^\s)]{20,}/g, 'data:…').replace(/(https?:\/\/[^\s?#)]+)[?#][^\s)]*/g, '$1')
  .replace(FILE, (_, x) => `(file).${x.toLowerCase()}`).replace(/\b((?:file|fail)\w*: )(?!\(file\)).+/i, '$1…').slice(0, n);
const stackOf = e => clean(String(e?.stack || '').split('\n').filter(l => /:\d+/.test(l)).slice(0, 6).map(l => l.trim().replaceAll(location.origin, '')).join(' < '), 700);

// ---------------------------------------------------------------- where this is
const UA = navigator.userAgent, at = re => re.exec(UA)?.[1]?.replace(/_/g, '.');
const system = /iPhone|iPod/.test(UA) ? `iPhone ${at(/OS ([\d_]+)/) || ''}` : /iPad/.test(UA) || (PHONE && /Mac/.test(navigator.platform)) ? 'iPad' : /Android/.test(UA) ? `Android ${at(/Android ([\d.]+)/) || ''}` : /Mac/.test(UA) ? 'Mac' : /Windows/.test(UA) ? 'Windows' : /CrOS/.test(UA) ? 'Chromebook' : 'Linux';
const browser = /Edg\//.test(UA) ? `Edge ${at(/Edg\/(\d+)/)}` : /(CriOS|Chrome)\//.test(UA) ? `Chrome ${at(/(?:CriOS|Chrome)\/(\d+)/)}` : /(FxiOS|Firefox)\//.test(UA) ? `Firefox ${at(/(?:FxiOS|Firefox)\/(\d+)/)}` : /Safari\//.test(UA) ? `Safari ${at(/Version\/([\d.]+)/) || ''}` : 'other browser';
const device = `${system.trim()} · ${browser.trim()} · ${innerWidth}×${innerHeight}`;
// There is no build step, so the time the page was published stands for the version.
const version = (() => { const d = new Date(document.lastModified); return isNaN(d) ? '' : d.toISOString().slice(0, 16); })();
const newId = () => crypto.randomUUID?.() || '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));
const since = () => Math.round(performance.now() / 1000);
let person = () => null, page = '', project = null;

// ---------------------------------------------------------------- the notes
let spare = [], count = 0; // spare: when the browser has no room for the queue
const queue = () => [...get(QUEUE, []), ...spare];
function keep(all) {
  while (all.length > MOST) all.splice(Math.max(0, all.findIndex(e => e.l === 'info')), 1); // the least important go first
  let text = JSON.stringify(all); while (text.length > ROOM && all.length > 1) { all.splice(0, Math.ceil(all.length / 4)); text = JSON.stringify(all); }
  if (put(QUEUE, text)) spare = []; else { drop(QUEUE); spare = all; }
}
// kind: one word (run, heard, export, clip, upload, crash, trouble, told, start, undo) · data: numbers, kinds and ids · level: info, warn or error
export function note(kind, data = {}, level = 'info', about = {}) {
  try {
    if (count++ > 400) return; // something goes round in circles
    keep([...queue(), { id: newId(), t: Date.now(), k: kind, l: level, p: project, u: person(), s: tab, v: version, dev: device, ...about, d: data }]);
    soon(level === 'info' ? 15000 : 3000);
  } catch { /* the log never stands in the way */ }
}

// The last steps before something went wrong: pages, AI steps, imports. They go along with an error or a crash.
const crumbs = [];
export function crumb(text) { crumbs.push(`${since()}s ${clean(text, 80)}`); if (crumbs.length > 25) crumbs.shift(); beat(); }
// What is being made right now, for when the page is gone before it is over → call the answer when it is.
const busy = new Map();
export function doing(what) { const k = {}; busy.set(k, what); crumb(what + ' starts'); return () => { if (busy.delete(k)) crumb(what + ' ends'); }; }

// The same trouble again and again is noted three times, and then only now and then.
const seen = new Map();
function trouble(d, level, about) {
  const key = `${d.what}|${d.error}`, n = (seen.get(key) || 0) + 1; seen.set(key, n);
  if (n > 3 && ![10, 30, 100, 300].includes(n)) return;
  note('trouble', { ...d, ...(n > 1 ? { times: n } : {}), page, ...(busy.size ? { doing: [...busy.values()] } : {}), ...(level === 'error' && n === 1 ? { before: crumbs.slice(-12) } : {}) }, level, about);
}
// Everything in the app that goes wrong says so with console.warn('what', …, error). What stands between the two can be a name, so only ids are taken.
for (const level of ['warn', 'error']) {
  const say = console[level].bind(console);
  console[level] = (...a) => {
    say(...a);
    try {
      const e = a.at(-1), label = typeof a[0] === 'string' ? clean(a[0], 120) : '', id = a.find(x => typeof x === 'string' && /^(p|m|c|run|job)_\w{4,30}$/.test(x)), op = a.find(x => typeof x?.op === 'string')?.op;
      trouble({ what: label || e?.name || 'error', ...(a.length > 1 || !label ? { error: clean(typeof e === 'string' ? e : e?.message || e?.name || '', 300) } : {}), ...(e?.code ? { code: clean(e.code, 40) } : {}), ...(e?.why ? { why: clean(e.why, 200) } : {}), ...(id ? { id } : {}), ...(op ? { op } : {}), ...(e instanceof Error && e.stack ? { stack: stackOf(e) } : {}) }, level);
    } catch { /* it was said in the console */ }
  };
}
// Where a file should have come from: ours by its path, any other only by the place, and the id of a clip.
const whence = u => { try { const x = new URL(u); return /^(blob|data):/.test(u) ? x.protocol : x.origin === location.origin ? x.pathname.slice(0, 120) : [x.host, /\bm_\w{4,30}/.exec(x.pathname)?.[0]].filter(Boolean).join(' '); } catch { return ''; } };
const NOISE = /ResizeObserver loop|^Script error\.?$|-extension:\/\//;
addEventListener('error', e => {
  const el = e.target;
  if (el instanceof HTMLElement) { // a file that did not come, or a clip the browser cannot play
    const from = String(el.currentSrc || el.src || el.href || ''); if (!from || from === location.href || /-extension:/.test(from)) return;
    return trouble({ what: `${el.tagName.toLowerCase()} not loaded`, error: el.error ? clean(`${el.error.code} ${el.error.message || ''}`) : '', from: whence(from) }, 'warn');
  }
  if (NOISE.test(`${e.message} ${e.filename}`)) return;
  trouble({ what: 'page error', error: clean(e.message), at: `${clean(String(e.filename || '').replace(location.origin, ''), 120)}:${e.lineno || 0}`, stack: stackOf(e.error) }, 'error');
}, true);
addEventListener('unhandledrejection', e => {
  const r = e.reason; if (r?.name === 'AbortError' || NOISE.test(`${r?.message} ${r?.stack}`)) return;
  trouble({ what: 'promise', error: clean(r?.message || r), ...(r?.code ? { code: clean(r.code, 40) } : {}), stack: stackOf(r) }, 'error');
});
bus.on('toast', ({ msg, kind }) => { if (kind === 'error') note('told', { text: clean(msg, 160), page }, 'warn'); }); // what the person got to read
bus.on('ai', ({ step, state }) => crumb(`ai ${step} ${state}`));
bus.on('woke', () => crumb('woke up'));
let edited = 0; // an AI edit that is taken back soon was not a good one
bus.on('change', ({ label }) => {
  if (/^AI: /.test(label || '')) { edited = Date.now(); crumb('AI edit put in'); }
  else if (label === 'undo') { crumb('undo'); if (Date.now() - edited < 300_000) { note('undo', { after: Math.round((Date.now() - edited) / 1000) }); edited = 0; } }
});

// ---------------------------------------------------------------- a page that ended without a goodbye
// While it is open, a page keeps a record of itself. One that is closed takes it away; one that crashed cannot.
const tabOf = () => { try { return sessionStorage.getItem('zhorts.tab'); } catch { return null; } };
let tab = tabOf(), said = 0, left = false;
const memory = () => { const m = performance.memory?.usedJSHeapSize; return m ? { mb: Math.round(m / 1e6) } : {}; };
function beat() {
  if (!said || left) return; // not before the last one has been read, and not once the page is closed
  put(OPEN + tab, { b: Date.now(), up: since(), h: document.hidden, page, p: project, u: person(), v: version, dev: device, doing: [...busy.values()], crumbs: crumbs.slice(-15), ...memory() });
}
async function lastTime() {
  const held = await navigator.locks?.query().then(q => new Set(q.held.map(l => l.name)), () => null), alive = (k, r) => held ? held.has(k) : Date.now() - r.b < 60_000 && k !== OPEN + tab;
  const again = tab; if (!tab || held?.has(OPEN + tab)) tab = uid('t'); // a tab that was doubled has the name of the first one
  try { sessionStorage.setItem('zhorts.tab', tab); } catch { /* it has a name until it is closed */ }
  let keys = []; try { keys = Object.keys(localStorage).filter(k => k.startsWith(OPEN)); } catch { /* no storage here */ }
  for (const k of keys) {
    const r = get(k, null); if (!r || alive(k, r)) continue;
    drop(k);
    if (r.h && !r.doing?.length) continue; // a page in the background may be thrown away: nothing is lost
    note('crash', { ...(k === OPEN + again ? { reloaded: true } : {}), hidden: !!r.h, page: r.page, after: r.up, doing: r.doing, before: r.crumbs, ...(r.mb ? { mb: r.mb } : {}) }, r.h ? 'warn' : 'error', { t: r.b, p: r.p || null, u: r.u || null, s: k.slice(OPEN.length), v: r.v, dev: r.dev });
  }
  navigator.locks?.request(OPEN + tab, () => new Promise(() => {})).catch(() => {});
  said = 1; beat(); setInterval(beat, 10_000);
}
addEventListener('pagehide', () => { left = true; if (said) drop(OPEN + tab); });
addEventListener('pageshow', () => { left = false; beat(); });
document.addEventListener('visibilitychange', () => { beat(); if (document.hidden) send(); });
// what happened before this file was there (the inline script in index.html)
const early = get('zhorts.early', null); if (early) { drop('zhorts.early'); note('trouble', { what: 'page did not start', error: clean(early.m), at: clean(early.f, 120) }, 'error', { t: early.t }); }
lastTime().catch(() => { said = 1; });

// ---------------------------------------------------------------- what the page tells
// The address says what kind of page this is, and which project.
export function onPage(hash) {
  const [, kind = '', id] = String(hash).split(/[/?]/); project = /^(p|studio)$/.test(kind) && /^[\w-]{1,40}$/.test(id || '') ? id : null; page = kind.slice(0, 20) || 'home'; crumb('page ' + page);
}
let started = false;
export function onScreen() { // the first page is up
  if (started) return; started = true;
  const n = performance.getEntriesByType?.('navigation')[0], js = performance.getEntriesByType?.('resource').filter(r => /\/js\//.test(r.name)) || [];
  note('start', { screen: Math.round(performance.now()), page, ...(n ? { server: Math.round(n.responseStart), how: n.type } : {}), ...(js.length ? { files: Math.round(Math.max(...js.map(r => r.responseEnd))), fresh: js.filter(r => r.transferSize > 0).length } : {}), ...(navigator.connection?.effectiveType ? { line: navigator.connection.effectiveType } : {}) });
}
// One AI edit, step by step, without its words (the whole record stays on this device: listRuns in js/ai.js).
const SAFE = [/^(failed|nothing usable|the server does not|ops: |no usable|rejected|applied|whole sentences|left the clip|a clip under|part \d).*/, /^\d+ graphics: [\w, -]+/, /^\d+ (beats|faults found, \d+ scenes repaired)/, /^[\w ]{2,24}: \d+ (issues?|found)[^.]*/];
const plain = o => { const s = Array.isArray(o) ? 'ops: ' + o.join(', ') : String(o || ''); for (const re of SAFE) { const m = re.exec(s); if (m) return clean(m[0], 240); } };
export function noteRun(r) {
  const failed = r.steps.filter(s => !s.ok).length;
  note('run', {
    run: r.id, ...(r.job ? { job: r.job } : {}), by: r.editor, secs: r.secs, took: Math.round((Date.now() - r.at) / 1000), credits: r.credits, ...(r.error ? { error: clean(r.error) } : {}), ...(failed ? { failed } : {}),
    ops: r.ops, ...(r.cut ? { cut: { parts: r.cut.parts, kept: r.cut.kept, ...(r.cut.shape ? { shape: r.cut.shape } : {}) } } : {}), style: r.style ? r.style.split(' ')[0] : null, graphics: r.graphics?.length || 0, source: r.source?.map(s => s.seconds),
    steps: r.steps.map(s => { const n = plain(s.out); return { step: s.step, model: s.model || s.asked, ok: !!s.ok, secs: s.secs, credits: s.credits, ...(s.req ? { req: s.req } : {}), ...(s.error ? { error: clean(s.error, 200) } : {}), ...(n ? { note: n } : {}) }; }).slice(0, 60),
  }, r.error ? 'error' : failed ? 'warn' : 'info', { p: r.projectId });
}

// ---------------------------------------------------------------- on its way to the account
// js/cloud.js says who is here and how to send: a promise of true (taken), false (not now) or null (this server has no log).
let post = null, timer = 0, sending = false, off = false, wait = 0;
export function journalTo(how, who) { post = how; person = who; soon(2000); }
function soon(ms) { if (!post || off || timer) return; timer = setTimeout(() => { timer = 0; send(); }, Math.max(ms, wait)); }
export async function send() {
  const who = person(); if (!post || !who || off || sending) return;
  const mine = e => !e.u || e.u === who, lot = queue().filter(mine).slice(0, 40); if (!lot.length) return;
  sending = true; let ok = false;
  try { ok = await post(lot.map(e => ({ id: e.id, ago: Math.max(0, Date.now() - e.t), kind: e.k, level: e.l, project: e.p, tab: e.s, version: e.v, device: e.dev, data: e.d }))); } catch { /* later */ }
  sending = false; if (ok === null) { off = true; return; }
  if (ok) { const gone = new Set(lot.map(e => e.id)); keep(queue().filter(e => !gone.has(e.id))); wait = 0; if (queue().some(mine)) soon(1000); }
  else { wait = Math.min(600_000, (wait || 15_000) * 2); soon(wait); }
}
// Logging out leaves nothing behind on a shared computer.
export async function endJournal() { await Promise.race([send(), new Promise(r => setTimeout(r, 1500))]); const who = person(); keep(queue().filter(e => e.u && e.u !== who)); crumbs.length = 0; }
