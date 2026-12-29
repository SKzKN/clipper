// Counts a visit: one more for today, this page, this language and the site the visitor came from (supabase/migrations/0011_admin.sql).
// Only numbers are kept: no cookie, no id, nothing about the person. The operator reads them on admin.html.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const SEEN = 'zhorts.seen', APP = /^\/(p|studio|projects|templates|import)(\/|$)/, PUBLIC = ['pricing', 'editors', 'youtube', 'styles', 'login', 'privacy', 'terms', 'claim'];
// Where from, read before the login tidies the address: ?utm_source=name on a link we gave out, or the site that linked here.
const arrived = (() => {
  try {
    const q = new URLSearchParams(location.search);
    if (q.has('code') || q.has('error')) return ''; // coming back from logging in
    const named = (q.get('utm_source') || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
    if (named) return named;
    const from = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : '';
    return from && from !== location.hostname.replace(/^www\./, '') ? from.slice(0, 60) : '';
  } catch { return ''; }
})();
let counted = false;

export function countVisit(lang) {
  if (counted || !SUPABASE_URL || navigator.webdriver || /^(localhost|127\.|\[::1\]|.*\.(localhost|test)$)/.test(location.hostname)) return;
  counted = true;
  const path = location.hash.replace(/^#/, '').split(/[?#]/)[0] || '/', part = path.split('/')[1] || '';
  let loggedIn = false, isNew = false;
  const today = new Date().toLocaleDateString('sv');
  try { loggedIn = !!localStorage.getItem('zhorts.auth'); isNew = localStorage.getItem(SEEN) !== today; localStorage.setItem(SEEN, today); } catch {}
  const page = APP.test(path) ? 'app' : path === '/' ? (loggedIn ? 'app' : 'home') : PUBLIC.includes(part) ? part : 'other';
  const send = () => fetch(SUPABASE_URL + '/rest/v1/rpc/note_visit', {
    method: 'POST', keepalive: true, headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_page: page, p_source: arrived, p_lang: String(lang || '').slice(0, 2), p_new: isNew }),
  }).catch(() => {});
  (globalThis.requestIdleCallback || (f => setTimeout(f, 1500)))(send, { timeout: 4000 }); // never in the way of the first screen
}
