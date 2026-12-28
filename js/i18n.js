// The interface in other languages. The code keeps its texts in English; in another language they are swapped on the page,
// before it is drawn, with the dictionary in js/lang/<code>.js. So a new text needs one new line there and nothing else.
// What people write or name themselves is never touched (OWN), and projects keep the English of the app's own lines.
import { bus } from './util.js';

export const LANGS = [['en', 'English'], ['et', 'Eesti']];
const KEY = 'zhorts.lang', ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'label'];
// Texts that belong to the user, and the app's own texts found inside such places.
const OWN = '[translate="no"], .msg-user, .ai-u, .cm-row .x, .cm-sent, .tx-name, .tx-full p, .attach span, .z-pcard .t, .z-pcard .bd, .z-side-sec .it, .z-folder .n, [data-move], .acct-head, .br-it .n, .br-pill .br-face + .n, .br-card .n, .br-looks .idea, .pool .nm, .cl-name, #st-title, #m-name, .z-import-list li > span, .lp-tiles.made, .mk-txt';
const APP = '.mk-shot, .attach.tpl small, .markup-chip span, .z-folder[data-folder=""] .n, .z-folder[data-folder$="none"] .n, [data-move=""]';
const RULES = `${OWN}, ${APP}`;

let now = 'en', words = null, patterns = [], inside = [], memo = new Map(), names = new Set(), legal = null, asks = [], writes = null, months = null, steps = {};
export const lang = () => now;
const known = k => LANGS.some(([c]) => c === k);
const save = code => { try { localStorage.setItem(KEY, code); } catch {} };
// A first visit: the first language of the browser that is here. Many people in Estonia keep their phone in English, so with
// English first it is Estonian when that is on their list too, or when their clock is set to Tallinn. Nothing is looked up or
// sent anywhere for this. index.html has the same rule in short, to fetch the words early: change both.
export function guess(langs, zone) {
  const mine = langs.map(l => String(l).slice(0, 2).toLowerCase()), first = mine.find(known) || 'en';
  return mine[0] === 'en' && (mine.includes('et') || zone === 'Europe/Tallinn') ? 'et' : first;
}
const wanted = () => {
  let saved = null; try { saved = localStorage.getItem(KEY); } catch {}
  if (known(saved)) return saved;
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language || '']; let zone = ''; try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch {}
  const code = guess(langs, zone); if (code !== guess(langs, '')) save(code); // known by the clock only: kept, so the site doesn't change its language on a trip abroad
  return code;
};

// ---------------------------------------------------------------- finding a translation
const flat = s => String(s).replace(/\s+/g, ' ').trim();
const hasWords = s => /\p{L}{2}/u.test(s);
// "{0} of {1} left" → a pattern. {s} is an English plural ending that may be missing. What is counted ({0:n|…}, {0:c}) has to be a number.
function compile(key, out) {
  const num = new Set([...out.matchAll(/\{(\d):[nc]/g)].map(m => m[1]));
  const src = key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{s\}/g, 's?').replace(/\{(\d)\}/g, (_, i) => (num.has(i) ? '(\\d[\\d., ]*?)' : '(.+?)'));
  const need = key.split(/\{\w\}/).reduce((a, b) => (b.length > a.length ? b : a), '');
  return { re: new RegExp(`^${src}$`), need, fixed: key.replace(/\{\w\}/g, '').length, long: (need.match(/\p{L}+/gu) || []).length > 2, order: [...key.matchAll(/\{(\d)\}/g)].map(m => +m[1]) };
}
const HOW = {
  t: v => find(v) ?? v,                                                    // a word of the app inside the sentence
  l: v => v.split(', ').map(x => find(x) ?? x).join(', '),                 // a list of them
  n: (v, one, many) => `${v} ${v === '1' ? one : many}`,                   // 1 klipp, 2 klippi
  r: v => v.replace(/ to /g, '–'),                                         // 0:01 to 0:04
  d: v => { const d = new Date(v + ', 2024 12:00'); return isNaN(d) ? v : months ? `${d.getDate()}. ${months[d.getMonth()]}` : d.toLocaleDateString(now, { day: 'numeric', month: 'long' }); },   // January 1, as dayOf() writes it
  c: v => v.replace('.', ','),                                             // 1.5 seconds
  q: v => v.replace(/“([^“”]*)”/g, '„$1“').replace(/“ and „/g, `“ ${find('and') ?? 'and'} „`), // “this” and “that”
  s: v => { const k = Object.keys(steps).find(x => (x.endsWith('*') ? v.startsWith(x.slice(0, -1)) : v === x)); return k ? steps[k].replace('*', () => v.slice(k.length - 1)) : find(v) ?? v; }, // what was undone
};
const fill = (out, got) => out.replace(/\{(\d)(?::(\w)(?:\|([^|}]*)\|([^}]*))?)?\}/g, (_, i, how, a, b) => (HOW[how] ? HOW[how](got[i], a, b) : got[i]));
// free: a place where the AI writes in its own words, maybe in English. There "Edited {0}" would turn half of its sentence into another language, so only long patterns count.
function find(s, free = false) {
  if (!words) return null;
  const key = flat(s), at = free ? '\n' + key : key; if (Object.hasOwn(words, key)) return words[key];
  if (memo.has(at)) return memo.get(at);
  let out = null;
  if (hasWords(key)) for (const p of patterns) {
    if (free && !p.long || !key.includes(p.need)) continue;
    const m = p.re.exec(key); if (!m) continue;
    const got = []; p.order.forEach((n, i) => { got[n] = m[i + 1]; });
    out = fill(p.out, got); break;
  }
  if (memo.size > 3000) memo.clear();
  memo.set(at, out); return out;
}
// For texts that don't go through the page: words drawn into a picture, a question of the browser, the name of something new.
export const tr = s => (words && find(s)) ?? s;
// The built-in engine reads English requests only: the common words of a request in English, what stands in quotes as it was.
const ENGLISH = /(?<!\p{L})(the|an?|make|create|about|for|with|my|of|to|how|add|remove|change|and|is)(?!\p{L})/iu;
export const isEnglish = text => ENGLISH.test(String(text).replace(/[„“"][^“”"„]*[“”"]/g, ' '));
export function understand(text) {
  if (!asks.length || isEnglish(text)) return text;
  return String(text).replace(/[„“]([^“”"„]*)[“”"]/g, '“$1”').split(/(["“][^"”]*["”])/)
    .map((part, i) => (i % 2 ? part : asks.reduce((t, [re, en]) => t.replace(re, en), part))).join('');
}
// 2027-01-01 → January 1
export const dayOf = iso => { const d = new Date(iso + 'T12:00:00'); return isNaN(d) ? String(iso ?? '') : d.toLocaleDateString('en-US', { day: 'numeric', month: 'long' }); };
export const script = () => writes; // what the built-in engine writes when it makes a new short
export const legalPages = () => legal; // the privacy policy and the terms are translated whole

// ---------------------------------------------------------------- the page
const texts = new WeakMap(), attrs = new WeakMap(); // what was there in English, and what was put in its place
function swap(en, el) {
  if (!words || !hasWords(en)) return en;
  const near = el?.closest?.(RULES), key = flat(en);
  if (near && !near.matches(APP) && !names.has(key)) return en;
  const out = inside.find(([sel, list]) => Object.hasOwn(list, key) && el?.closest?.(sel))?.[1][key] ?? find(en, !!el?.closest?.('[data-free]'));
  return out == null ? en : en.match(/^\s*/)[0] + out + en.match(/\s*$/)[0];
}
const english = (was, cur) => (was && was.out === cur ? was.en : cur);
function text(n) {
  const el = n.parentElement; if (!el || /^(SCRIPT|STYLE|TEXTAREA)$/.test(el.tagName)) return;
  const was = texts.get(n), en = english(was, n.data), out = swap(en, el);
  if (out !== en && el.tagName === 'OPTION' && !el.hasAttribute('value')) el.value = en.trim(); // the choice itself stays what the code expects
  if (was || out !== en) texts.set(n, { en, out });
  if (out !== n.data) n.data = out;
}
function attr(el, name) {
  const cur = el.getAttribute(name); if (cur == null) return;
  const all = attrs.get(el) || {}, en = english(all[name], cur), out = swap(en, el);
  if (all[name] || out !== en) { all[name] = { en, out }; attrs.set(el, all); }
  if (out !== cur) el.setAttribute(name, out);
}
function walk(root) {
  if (root.nodeType === 3) return text(root);
  if (root.nodeType !== 1) return;
  const w = document.createTreeWalker(root, 5, { acceptNode: n => (n.nodeType === 1 && /^svg$/i.test(n.tagName) ? 2 : 1) });
  for (let n = root; n; n = w.nextNode()) if (n.nodeType === 3) text(n); else for (const a of ATTRS) if (n.hasAttribute(a)) attr(n, a);
}
export const translate = walk; // at once, for what is measured before the page's own turn comes (a menu that must stay on the screen)
const watch = new MutationObserver(list => {
  for (const m of list) {
    if (m.type === 'childList') m.addedNodes.forEach(n => n.isConnected && walk(n));
    else if (m.type === 'characterData') text(m.target);
    else attr(m.target, m.attributeName);
  }
});

async function load(code) {
  const d = code === 'en' ? null : (await import(`./lang/${code}.js`)).default;
  now = code; words = d?.words || null; inside = d?.inside || []; names = new Set(d?.names || []); legal = d?.legal || null; asks = d?.asks || []; writes = d?.script || null; months = d?.months || null; steps = d?.steps || {}; memo = new Map();
  patterns = d ? Object.entries(words).filter(([k]) => /\{\d\}/.test(k)).map(([k, out]) => ({ ...compile(k, out), out })).sort((a, b) => b.need.length - a.need.length || b.fixed - a.fixed) : [];
  document.documentElement.lang = code;
  watch.disconnect(); walk(document.documentElement); // back to English this puts the first texts back
  if (words) watch.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  mark();
}

// ---------------------------------------------------------------- the switcher
// One click on the other language; it works wherever it stands, on every page.
export const langHTML = () => `<div class="z-lang" role="group" aria-label="Language">${LANGS.map(([k, n]) => `<button type="button" data-lang="${k}" lang="${k}" title="${n}" aria-label="${n}" aria-pressed="${k === now}">${k.toUpperCase()}</button>`).join('')}</div>`;
const mark = () => document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === now)));
export async function setLang(code) {
  if (!known(code) || code === now) return;
  try { await load(code); } catch (e) { console.warn('language not loaded', e); return; }
  save(code);
  bus.emit('lang', code);
}
document.addEventListener('click', e => { const b = e.target.closest?.('[data-lang]'); if (b) setLang(b.dataset.lang); });
// The first page waits for this, so it never appears in one language and jumps to the other.
const start = wanted();
export const langReady = start === 'en' ? Promise.resolve() : load(start).catch(e => console.warn('language not loaded', e));
