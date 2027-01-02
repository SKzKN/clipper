// Small shared helpers
export const uid = (p = 'id') => p + '_' + Math.random().toString(36).slice(2, 9);
// A number (UUID) that is always the same for the same text; undefined where the browser cannot make one
export async function numberFor(text) {
  if (!globalThis.crypto?.subtle) return undefined;
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
// Chance for what the AI is asked. Started from a seed, it falls the same way again, so work that is taken up later asks the same questions.
let roll = Math.random;
export const chance = () => roll();
export function seedChance(seed) {
  if (!seed) { roll = Math.random; return; }
  let a = 2166136261; for (const c of seed) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  roll = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeInOut = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export const easeOut = t => 1 - Math.pow(1 - t, 3);
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function tc(sec, fps = 30) {
  sec = Math.max(0, sec || 0);
  const f = Math.round(sec * fps);
  const ff = f % fps, s = Math.floor(f / fps);
  const p = n => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(ff)}`;
}
export function fmt(sec) {
  sec = Math.max(0, sec || 0);
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}
export const snapFrame = (t, fps = 30) => Math.round(t * fps) / fps;

export function timeAgo(ts) {
  const d = (Date.now() - ts) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return Math.floor(d / 60) + 'm ago';
  if (d < 86400) return Math.floor(d / 3600) + 'h ago';
  return Math.floor(d / 86400) + 'd ago';
}

export function toast(msg, kind = 'info', ms = 2600) {
  bus.emit('toast', { msg, kind });
  const root = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 300); }, ms);
}

export function download(name, data, type = 'text/plain') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function slug(s) {
  return String(s || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'untitled';
}

// The page's own letters (data-letters in index.html) come in their own time, so that no page waits for them.
// Over when the browser knows them, or when they are not going to come.
export const pageLetters = new Promise(ok => {
  const l = typeof document === 'undefined' ? null : document.querySelector('link[data-letters]'); if (!l) return ok();
  const here = () => { l.media = 'all'; ok(); };
  if (l.sheet) here(); else { l.addEventListener('load', here); l.addEventListener('error', ok); }
});

// Simple event bus
const handlers = {};
export const bus = {
  on(ev, fn) { (handlers[ev] ||= new Set()).add(fn); return () => handlers[ev].delete(fn); },
  emit(ev, data) { handlers[ev]?.forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); },
};

export function modal(html, { onMount, width = 460 } = {}) {
  const root = document.getElementById('modal-root');
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal" style="width:${width}px">${html}</div>`;
  root.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
  wrap.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  onMount?.(wrap.querySelector('.modal'), close);
  return close;
}

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// The Z mark (assets/zhorts-mark.svg is 356 by 384). `size` is its height in px.
export const LOGO_SVG = (size = 26) => `<img class="zlogo" src="assets/zhorts-mark.svg" alt="" width="${Math.round(size * 356 / 384)}" height="${size}" style="display:block;flex:none">`;
export const WORDMARK = `<span class="wordmark">Zhorts</span>`;
// A phone or tablet: little memory, and players that wait for a tap. (An iPad says it is a Mac.)
export const PHONE = /iPhone|iPod|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
// Safari's engine: Safari itself, and every browser on an iPhone
export const SAFARI = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent);
