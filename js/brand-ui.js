// Saving brand looks (this device + the account) and the two places they are used: the picker in a prompt box and the editor window.
import { esc, modal, toast, $, bus, uid } from './util.js';
import { cloudHooks } from './store.js';
import { FONTS, loadFonts, themeFor, drawGraphic, drawBlockCaption } from './graphics.js';
import { designFonts, drawDesignFootage, drawDesignLogo, brandLogo } from './design.js';
import { kitNow } from './brand.js';
import { claudeMode } from './ai.js';
import { designLooks, refineLook } from './look-ai.js';
import { tr } from './i18n.js';
import { dropdown, I } from './ui.js';

// ---------------------------------------------------------------- storage
// A file is { looks: [...], gone: { id: time } }. Two copies merge by newest edit, so no device can wipe another's looks.
const KEY = who => 'zhorts.brands.' + who, me = () => cloudHooks.uid() || 'local';
const empty = () => ({ looks: [], gone: {} });
const read = who => { try { const f = JSON.parse(localStorage.getItem(KEY(who))); return Array.isArray(f?.looks) ? { looks: f.looks, gone: f.gone || {} } : empty(); } catch { return empty(); } };
const write = (who, f) => { try { localStorage.setItem(KEY(who), JSON.stringify(f)); return true; } catch { toast('This device is out of storage, so the brand look could not be saved here.', 'error', 5000); return false; } };
export function mergeBrands(a, b) {
  const gone = { ...a.gone }, byId = new Map();
  for (const [id, t] of Object.entries(b.gone || {})) gone[id] = Math.max(gone[id] || 0, t);
  for (const l of [...a.looks, ...b.looks]) if (l?.id && !((byId.get(l.id)?.updatedAt || 0) >= (l.updatedAt || 0) && byId.has(l.id))) byId.set(l.id, l);
  return { looks: [...byId.values()].filter(l => (l.updatedAt || 0) > (gone[l.id] || 0)).sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0)), gone };
}
export const listBrands = () => read(me()).looks;
export const brandById = id => listBrands().find(b => b.id === id) || null;

let syncing = Promise.resolve();
// Bring this device and the account together. Runs after signing in and after every change.
export function syncBrands() {
  syncing = syncing.then(async () => {
    const who = me(); if (who === 'local' || !cloudHooks.brandsFile) return;
    // looks made before signing in become this person's
    const draft = read('local');
    if (draft.looks.length && write(who, mergeBrands(read(who), draft))) {
      const was = localStorage.getItem('zhorts.brand.local'); if (was && !pickedId()) pickBrand(was);
      localStorage.removeItem(KEY('local')); bus.emit('brands');
    }
    try {
      const cloud = await cloudHooks.brandsFile.read();
      if (me() !== who) return;
      const before = JSON.stringify(read(who)), all = mergeBrands(read(who), cloud || empty());
      if (JSON.stringify(all) !== before) { write(who, all); bus.emit('brands'); }
      if ((all.looks.length || Object.keys(all.gone).length) && JSON.stringify(all) !== JSON.stringify(cloud)) await cloudHooks.brandsFile.write(all);
    } catch (e) { console.warn('brand looks not synced', e); if (me() === who) toast('Your brand looks are saved on this device, but could not reach your account yet.', 'error', 5000); }
  });
  return syncing;
}
export function saveBrand(b, pick = true) {
  const look = { ...b, id: b.id || uid('b').replace(/[^a-z0-9]/gi, '').toLowerCase(), updatedAt: Date.now() };
  if (!write(me(), mergeBrands(read(me()), { looks: [look], gone: {} }))) return null;
  if (pick) pickBrand(look.id); bus.emit('brands'); syncBrands();
  return look;
}
export function deleteBrand(id) {
  write(me(), mergeBrands(read(me()), { looks: [], gone: { [id]: Date.now() } }));
  if (pickedId() === id) pickBrand('');
  bus.emit('brands'); syncBrands();
}
// The look the next video starts in: the last one picked stays picked.
const PICKED = () => 'zhorts.brand.' + me();
const pickedId = () => localStorage.getItem(PICKED()) || '';
export const pickBrand = id => localStorage.setItem(PICKED(), id || '');
export const pickedBrand = () => brandById(pickedId());

// ---------------------------------------------------------------- the picker in a prompt box
const PENCIL = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l4.5-1L19 8.5 15.5 5 5 15.5z"/></svg>';
const face = b => (b.logo ? `<span class="br-face"><img src="${esc(b.logo)}" alt=""></span>` : `<span class="br-face" style="background:${esc(b.colors?.accent || '#5B8CFF')}"></span>`);
export const brandPillHTML = () => `<button class="zsel br-pill" type="button" data-brand aria-haspopup="menu"></button>`;
export function bindBrandPill(root) {
  const btn = $('[data-brand]', root); if (!btn) return () => {};
  const draw = () => {
    const b = pickedBrand();
    btn.innerHTML = b ? `${face(b)}<span class="n">${esc(b.name)}</span>` : `<span class="br-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="n">${listBrands().length ? 'No brand look' : 'Add your brand look'}</span>`;
    btn.setAttribute('aria-label', b ? `Brand look: ${b.name}` : 'Brand look');
    btn.title = b ? 'Your logo, colours, font and rules, used from the first cut' : 'Set your logo, colours and font before the video is made';
  };
  btn.onclick = () => {
    const list = listBrands(), cur = pickedBrand();
    if (!list.length) return openBrandEditor();
    dropdown(btn, `<div class="lbl">Brand look</div>${list.map(b => `<div class="it br-it${cur?.id === b.id ? ' on' : ''}" data-use="${esc(b.id)}" tabindex="0" role="menuitem">${face(b)}<span class="n">${esc(b.name)}</span><button type="button" class="br-edit" data-edit="${esc(b.id)}" aria-label="Edit ${esc(b.name)}" title="Edit">${PENCIL}</button></div>`).join('')}
      <div class="it${cur ? '' : ' on'}" data-use="" tabindex="0" role="menuitem">No brand look</div>
      <div class="sep"></div><div class="it" data-new tabindex="0" role="menuitem">New brand look…</div>`, {
      align: 'left',
      onMount(d, close) {
        d.addEventListener('click', e => {
          const ed = e.target.closest('[data-edit]'), use = e.target.closest('[data-use]');
          if (ed) { close(); openBrandEditor(brandById(ed.dataset.edit)); }
          else if (use) { close(); pickBrand(use.dataset.use); draw(); btn.focus(); }
          else if (e.target.closest('[data-new]')) { close(); openBrandEditor(); }
        });
        d.addEventListener('keydown', e => {
          if (e.key === 'Escape') { close(); btn.focus(); }
          else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.it')) { e.preventDefault(); e.target.click(); }
        });
      },
    });
  };
  draw();
  return bus.on('brands', draw);
}

// ---------------------------------------------------------------- the editor
const HEX = /^#?([0-9a-f]{6})$/i;
const asHex = v => { const m = HEX.exec(String(v).trim()); return m ? '#' + m[1].toUpperCase() : null; };
// Any picture → a small transparent image (kept inside the look and every project that uses it) and its strongest colours.
async function readLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url;
    await img.decode().catch(() => { throw new Error('That picture could not be opened. Use a PNG, JPG, WebP or SVG.'); });
    const iw = img.naturalWidth || 400, ih = img.naturalHeight || 400, s = Math.min(420 / Math.max(iw, ih), /svg/.test(file.type) ? 9 : 1);
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(iw * s)); c.height = Math.max(1, Math.round(ih * s));
    const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height);
    const px = x.getImageData(0, 0, c.width, c.height).data, bins = new Map();
    for (let i = 0; i < px.length; i += 8) {
      const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]]; if (a < 160) continue;
      const hi = Math.max(r, g, b), lo = Math.min(r, g, b); if (hi - lo < 28) continue; // greys, black and white are not a brand colour
      const k = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5), o = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 };
      o.n++; o.r += r; o.g += g; o.b += b; bins.set(k, o);
    }
    const out = [];
    for (const o of [...bins.values()].sort((a, b) => b.n - a.n)) {
      const rgb = [o.r, o.g, o.b].map(v => Math.round(v / o.n));
      if (out.every(q => Math.hypot(...q.map((v, i) => v - rgb[i])) > 70)) out.push(rgb);
      if (out.length === 4) break;
    }
    let data = c.toDataURL('image/webp', 0.92); if (!data.startsWith('data:image/webp')) data = c.toDataURL('image/png');
    return { data, colors: out.map(q => '#' + q.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()) };
  } finally { URL.revokeObjectURL(url); }
}

// Brandbook pages (pictures or a PDF) → small pictures for the designer to look at. They are not kept.
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
const MAX_PAGES = 8;
async function readPages(files) {
  const out = [], shrink = (src, w, h) => { const k = Math.min(1, 1000 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.8); };
  for (const f of files) {
    if (out.length >= MAX_PAGES) break;
    if (/pdf/.test(f.type) || /\.pdf$/i.test(f.name)) {
      const lib = await import(PDFJS + 'pdf.min.mjs').catch(() => { throw new Error('The PDF reader could not be loaded. Check your connection, or add pictures of the pages instead.'); });
      lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
      const doc = await lib.getDocument({ data: await f.arrayBuffer() }).promise.catch(e => { throw new Error(e?.name === 'PasswordException' ? 'That PDF has a password. Add pictures of the pages instead.' : 'That PDF could not be opened.'); });
      const room = Math.min(MAX_PAGES - out.length, doc.numPages), at = [...new Set(Array.from({ length: room }, (_, i) => 1 + Math.round(i * (doc.numPages - 1) / Math.max(1, room - 1))))]; // spread over a long book
      for (const n of at) { const pg = await doc.getPage(n), v0 = pg.getViewport({ scale: 1 }), v = pg.getViewport({ scale: 1000 / Math.max(v0.width, v0.height) }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height; await pg.render({ canvasContext: c.getContext('2d'), viewport: v }).promise; out.push(shrink(c, c.width, c.height)); }
      doc.destroy();
    } else {
      const url = URL.createObjectURL(f);
      try { const img = new Image(); img.src = url; await img.decode(); out.push(shrink(img, img.naturalWidth || 1000, img.naturalHeight || 1000)); } catch { throw new Error(`“${f.name}” could not be opened. Use a PDF, PNG, JPG or WebP.`); } finally { URL.revokeObjectURL(url); }
    }
  }
  return out;
}

// ---------------------------------------------------------------- screenshots of a look
// Drawn by the same code that draws the videos, with example words and a stand-in for the person on camera.
let PERSON;
function person() {
  if (PERSON) return PERSON;
  const c = PERSON = document.createElement('canvas'); c.width = 720; c.height = 1280; const x = c.getContext('2d');
  const lin = (x0, y0, x1, y1, ...s) => { const g = x.createLinearGradient(x0, y0, x1, y1); s.forEach((v, i) => g.addColorStop(i / (s.length - 1), v)); return g; };
  x.fillStyle = lin(0, 0, 720, 1280, '#8E979B', '#6F777B', '#4B5256'); x.fillRect(0, 0, 720, 1280);
  x.filter = 'blur(26px)'; x.fillStyle = '#C9CFCE'; x.fillRect(40, 90, 210, 420); x.fillStyle = '#5C6367'; x.fillRect(500, 60, 170, 700); x.fillStyle = '#7F888B'; x.fillRect(0, 860, 720, 60);
  x.filter = 'blur(1.5px)'; x.fillStyle = lin(120, 800, 620, 1280, '#39424A', '#262D33'); x.beginPath(); x.moveTo(40, 1280); x.bezierCurveTo(60, 950, 170, 890, 300, 850); x.lineTo(430, 850); x.bezierCurveTo(560, 890, 665, 950, 690, 1280); x.fill();
  x.fillStyle = lin(290, 700, 440, 900, '#A88570', '#8C6B59'); x.beginPath(); x.moveTo(298, 690); x.lineTo(432, 690); x.lineTo(440, 862); x.quadraticCurveTo(365, 925, 290, 862); x.fill();
  x.fillStyle = lin(230, 400, 500, 760, '#C9A48D', '#A88570'); x.beginPath(); x.ellipse(365, 560, 122, 168, 0, 0, 7); x.fill();
  x.fillStyle = '#2E2723'; x.beginPath(); x.moveTo(238, 560); x.bezierCurveTo(205, 350, 320, 330, 375, 345); x.bezierCurveTo(480, 330, 525, 420, 492, 560); x.bezierCurveTo(478, 470, 440, 450, 400, 452); x.bezierCurveTo(330, 470, 262, 450, 238, 560); x.fill(); x.filter = 'none';
  return c;
}
const WORDS = { kicker: 'New video', hook: 'One idea, *your* way', sub: 'A line that says a little more', caption: 'this is how', list_title: 'Three things to *know*', points: ['Start with one', 'Keep it simple', 'Show the result'], stat: '10', stat_label: 'minutes from start to finish', photo_title: 'See it up *close*', end: 'Make the *next* one yours', button: 'Get in touch' };
const FRAMES = [['hook', 'Opening'], ['talk', 'Speaking'], ['list', 'List'], ['stat', 'Number'], ['photo', 'Picture'], ['end', 'Ending']];
function drawFrame(canvas, b, kit, kind) {
  const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height, w = Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, typeof b.sample?.[k] === 'string' && b.sample[k].trim() ? b.sample[k] : k === 'points' && b.sample?.points?.length ? b.sample.points.slice(0, 4).map(String) : k === 'stat' && b.sample?.stat ? String(b.sample.stat) : Array.isArray(v) ? v.map(tr) : tr(v)]));
  const T = themeFor({ brand: { name: b.name, logo: b.logo }, settings: { mark: b.logo ? {} : null } }, { kit }), face = person(), say = (txt, pos) => drawBlockCaption(ctx, W, H, txt, 9, T, pos);
  ctx.save(); ctx.clearRect(0, 0, W, H);
  const footage = () => drawDesignFootage(ctx, W, H, T, (x, y, fw, fh) => { const k = Math.max(fw / 720, fh / 1280), sw = fw / k, sh = fh / k; ctx.drawImage(face, (720 - sw) / 2, Math.min(1280 - sh, Math.max(0, 1280 * 0.45 - sh / 2)), sw, sh, x, y, fw, fh); }, 3);
  const page = (g, o = {}) => drawGraphic(ctx, W, H, g, 9, 99, T, { static: true, capsOn: g.kind !== 'cta', index: 1, count: 5, ...o });
  if (kind === 'hook') page({ kind: 'statement', kicker: w.kicker, headline: w.hook, dek: w.sub }, { first: true });
  else if (kind === 'talk') { footage(); say(w.caption); }
  else if (kind === 'list') page({ kind: 'points', kicker: w.kicker, headline: w.list_title, points: w.points }, { index: 2 });
  else if (kind === 'stat') page({ kind: 'stat', kicker: w.kicker, stat: w.stat, label: w.stat_label }, { index: 3 });
  else if (kind === 'photo') page({ kind: 'page', headline: w.photo_title, dek: w.sub }, { index: 4, media: face });
  else page({ kind: 'cta', headline: w.end, button: w.button, kicker: w.kicker }, { index: 5, capsOn: false });
  if (b.logo) drawDesignLogo(ctx, W, H, T, b.logo, kind === 'talk' ? 'footage' : kind);
  ctx.restore();
}
// Draw now, and again as the look's fonts and the logo arrive.
function paintFrames(list, b, kit) {
  const go = () => list.forEach(([c, kind]) => c._kit === kit && drawFrame(c, b, kit, kind));
  list.forEach(([c]) => { c._kit = kit; }); brandLogo(b.logo); go();
  loadFonts(designFonts(kit)).then(go); [400, 1200, 3000].forEach(ms => setTimeout(() => list.some(([c]) => c.isConnected) && go(), ms));
}
function sheet(b, kit) { // the pages side by side, for the designer to see what it is changing
  const c = document.createElement('canvas'), n = FRAMES.length; c.width = 270 * n + 10 * (n - 1); c.height = 480; const x = c.getContext('2d');
  FRAMES.forEach(([kind], i) => { const f = document.createElement('canvas'); f.width = 270; f.height = 480; drawFrame(f, b, kit, kind); x.drawImage(f, i * 280, 0); });
  return c.toDataURL('image/jpeg', 0.82);
}

// ---------------------------------------------------------------- the window: first the brand, then its looks
const MAX_LOOKS = 30, MAX_VERSIONS = 8;
const working = new Map(); // brand id → { total, left, error }: designing goes on when the window is closed
const spent = n => (n > 0 ? ` · ${n < 10 ? n.toFixed(1) : Math.round(n)} credits` : '');
// Change the saved copy of a brand, so work that finishes later never brings back an older version of it (or a deleted one).
function change(id, fn) { const b = brandById(id); if (!b) return null; fn(b); return saveBrand(b, false); }
async function design(id, pages = []) {
  if (working.has(id)) return;
  const b0 = brandById(id), job = { total: 5, left: 5, error: '' }; if (!b0) return;
  working.set(id, job); bus.emit('looks', id);
  try {
    const r = await designLooks(b0, {
      pages, count: 5, had: (b0.looks || []).map(l => ({ name: l.name, idea: l.idea })),
      onBrief: ({ sample, book }) => change(id, b => {
        if (sample && !b.looks?.length) b.sample = sample;
        if (book?.seen) b.book = String(book.seen).slice(0, 700);
        if (pages.length && book) { // what the brandbook says fills in what was left open
          b.colors ||= {}; const cs = (Array.isArray(book.colors) ? book.colors : []).map(asHex).filter(Boolean); if (!b.colors.accent && cs[0]) b.colors.accent = cs[0]; if (!b.colors.accent2 && cs[1]) b.colors.accent2 = cs[1];
          if (!b.font && FONTS[book.font]) b.font = book.font;
        }
      }),
      onLook: look => { job.left--; if (look) change(id, b => { (b.looks ||= []).push({ id: uid('l').replace(/[^a-z0-9]/gi, '').toLowerCase(), name: look.name, idea: look.idea, v: [look.kit] }); b.chosen ||= b.looks[0].id; }); bus.emit('looks', id); },
    });
    if (r.failed) toast(`${r.made} of 5 looks were made. The others failed: ${r.failed.message}`, 'error', 6000); else toast(`5 new looks${spent(r.charged)}`);
  } catch (e) { job.error = e.message; toast(e.message, 'error', 6000); }
  working.delete(id); bus.emit('looks', id);
}

export function openBrandEditor(b = null) {
  if (b?.looks?.length || (b && working.has(b.id))) return openLooks(b.id);
  openBrandForm(b);
}
function openBrandForm(b = null) {
  const look = { name: '', about: '', logo: '', colors: {}, font: '', notes: '', ...JSON.parse(JSON.stringify(b || {})) };
  let found = [], pages = [], reading = false;
  const colour = (key, label) => `<div class="br-col"><span id="br-l-${key}">${label}</span><div class="br-colin"><input type="color" data-pick="${key}" aria-labelledby="br-l-${key}"><input type="text" data-hex="${key}" maxlength="7" spellcheck="false" placeholder="Any" aria-label="${label} colour code"><button type="button" data-clear="${key}" aria-label="Clear ${label.toLowerCase()} colour" title="Clear">${I.x}</button></div></div>`;
  modal(`<form class="br-form" novalidate>
      <h3>${b ? esc(b.name) : 'Your brand look'}</h3>
      <p>Give Zhorts your brand and it designs five new looks for your videos. Pick one, ask for more, or have one changed.</p>
      <label class="ho-field"><span>Brand name</span><input type="text" id="br-name" maxlength="40" autocomplete="off" value="${esc(look.name)}"></label>
      <label class="ho-field"><span>What you do and how it should feel</span><textarea id="br-about" rows="2" maxlength="400" placeholder="For example: we roast coffee in small batches. Warm, precise, a little playful.">${esc(look.about)}</textarea></label>
      <div class="br-row">
        <div class="ho-field"><span>Logo</span><div class="br-logo"><button type="button" id="br-logo-btn" class="br-drop"></button><button type="button" class="btn" id="br-logo-x">Remove</button><input type="file" id="br-logo" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden></div></div>
        <div class="ho-field"><span>Brandbook</span><div class="br-logo"><button type="button" id="br-book-btn" class="br-drop"></button><button type="button" class="btn" id="br-book-x">Remove</button><input type="file" id="br-book" accept="application/pdf,image/png,image/jpeg,image/webp" multiple hidden></div></div>
      </div>
      <div class="br-found" id="br-found" hidden></div>
      <div class="br-cols">${colour('accent', 'Main')}${colour('accent2', 'Second')}${colour('bg', 'Background')}</div>
      <div class="br-row one"><label class="ho-field"><span>Font</span><select id="br-font"><option value="">Let the designer choose</option>${Object.keys(FONTS).sort().map(f => `<option${f === look.font ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></label></div>
      <label class="ho-field"><span>Rules to always follow</span><textarea id="br-notes" rows="2" maxlength="600" placeholder="For example: no emojis, end with “Book a call”.">${esc(look.notes)}</textarea></label>
      <div class="ho-actions br-acts">${b ? '<button class="btn br-del" type="button" id="br-del">Delete</button>' : ''}<button class="btn" data-close type="button">Cancel</button><button class="btn" type="submit" value="save">Save</button><button class="btn primary" type="submit" value="design">${b?.looks?.length ? 'Save and design 5 more' : 'Design 5 looks'}</button></div>
    </form>`, {
    width: 600,
    onMount(el, close) {
      const g = id => $('#' + id, el);
      const fill = () => {
        for (const key of ['accent', 'accent2', 'bg']) {
          const own = look.colors[key], hex = el.querySelector(`[data-hex="${key}"]`), pick = el.querySelector(`[data-pick="${key}"]`);
          pick.value = (own || '#3A3A40').toLowerCase(); pick.classList.toggle('none', !own);
          if (document.activeElement !== hex) hex.value = own || '';
          el.querySelector(`[data-clear="${key}"]`).style.visibility = own ? '' : 'hidden';
        }
        g('br-logo-btn').innerHTML = look.logo ? `<img src="${esc(look.logo)}" alt="Your logo">` : 'Upload logo'; g('br-logo-x').hidden = !look.logo;
        g('br-book-btn').textContent = reading ? 'Reading…' : pages.length ? `${pages.length} page${pages.length > 1 ? 's' : ''} ready` : look.book ? 'Already read. Add a new one' : 'Add PDF or pictures'; g('br-book-x').hidden = !pages.length;
        g('br-found').hidden = !found.length;
        g('br-found').innerHTML = found.length ? `<span>From your logo</span>${found.map(c => `<button type="button" data-found="${c}" style="background:${c}" aria-label="Use ${c} as the main colour" title="${c}"></button>`).join('')}` : '';
      };
      for (const k of ['name', 'about', 'notes']) g('br-' + k).oninput = e => { look[k] = e.target.value; e.target.removeAttribute('aria-invalid'); };
      g('br-font').onchange = e => { look.font = e.target.value; };
      el.addEventListener('input', e => {
        const { pick, hex } = e.target.dataset;
        if (pick) { look.colors[pick] = e.target.value.toUpperCase(); fill(); }
        else if (hex) { const v = asHex(e.target.value); if (v) look.colors[hex] = v; else if (!e.target.value.trim()) delete look.colors[hex]; else return; fill(); }
      });
      el.addEventListener('focusout', e => { if (e.target.dataset.hex) setTimeout(fill); }); // an unfinished code goes back to the colour in use
      el.addEventListener('click', e => {
        const c = e.target.closest('[data-clear]'), f = e.target.closest('[data-found]');
        if (c) { delete look.colors[c.dataset.clear]; fill(); } else if (f) { look.colors.accent = f.dataset.found; fill(); }
      });
      const logo = async f => {
        if (!f) return;
        try { const r = await readLogo(f); look.logo = r.data; found = r.colors; if (!look.colors.accent && found[0]) look.colors.accent = found[0]; fill(); } catch (err) { toast(err.message, 'error', 4000); }
      };
      const book = async fs => { fs = [...fs]; if (!fs.length || reading) return; reading = true; fill(); try { pages = await readPages(fs); } catch (err) { toast(err.message, 'error', 5000); } reading = false; fill(); };
      for (const [id, take] of [['br-logo', fs => logo(fs[0])], ['br-book', book]]) {
        g(id + '-btn').onclick = () => g(id).click();
        g(id).onchange = e => { take([...e.target.files]); e.target.value = ''; };
        g(id + '-btn').ondragover = e => e.preventDefault(); g(id + '-btn').ondrop = e => { e.preventDefault(); take([...e.dataTransfer.files]); };
      }
      g('br-logo-x').onclick = () => { look.logo = ''; found = []; fill(); };
      g('br-book-x').onclick = () => { pages = []; fill(); };
      if (g('br-del')) g('br-del').onclick = () => { if (confirm(tr(`Delete the brand look “${b.name}”? Videos already made with it keep their look.`))) { deleteBrand(b.id); close(); toast('Brand look deleted'); } };
      el.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
      $('form', el).onsubmit = e => {
        e.preventDefault();
        if (reading) return toast('Still reading the brandbook');
        look.name = look.name.trim().replace(/\s+/g, ' '); look.notes = look.notes.trim(); look.about = look.about.trim();
        if (!look.name) { g('br-name').setAttribute('aria-invalid', 'true'); g('br-name').focus(); return toast('Give the brand look a name', 'error'); }
        const now = b && brandById(b.id), saved = saveBrand({ ...look, ...(now ? { looks: now.looks, chosen: now.chosen, sample: now.sample, book: now.book } : {}) }); if (!saved) return;
        close();
        if (e.submitter?.value === 'save') return saved.looks?.length ? openLooks(saved.id) : toast(`“${saved.name}” is on for your next video`);
        if (!claudeMode()) { toast('Your brand is saved. Log in and it is waiting there to be designed.', '', 5000); location.hash = '#/login'; return; }
        if ((saved.looks?.length || 0) + 5 > MAX_LOOKS) toast(`A brand keeps up to ${MAX_LOOKS} looks. Remove a few first.`, 'error', 5000); else design(saved.id, pages);
        openLooks(saved.id);
      };
      fill(); if (!b) setTimeout(() => g('br-name').focus(), 40);
    },
  });
}

function openLooks(id) {
  const b0 = brandById(id); if (!b0) return;
  let sel = b0.chosen, busy = false, off = [];
  modal(`<div class="br-looks">
      <div class="br-head"><div><h3></h3><p id="lk-sub"></p></div><button class="btn" type="button" id="lk-edit">Edit brand</button></div>
      <div class="br-grid" id="lk-grid" role="listbox" aria-label="Looks"></div>
      <div class="br-one" id="lk-one"></div>
      <div class="ho-actions br-acts"><button class="btn br-more" type="button" id="lk-more">Generate 5 more</button><button class="btn" data-close type="button">Close</button><button class="btn primary" type="button" id="lk-use">Use this look</button></div>
    </div>`, {
    width: 1080,
    onMount(el, close) {
      const g = q => $('#' + q, el), cards = new Map(); let shown = null;
      const brand = () => brandById(id), cur = b => b?.looks?.find(l => l.id === sel) || null;
      const pick = lid => { sel = lid; draw(); };
      const draw = () => {
        const b = brand(); if (!b) return close();
        const job = working.get(id), looks = b.looks || []; if (!cur(b)) sel = looks[0]?.id || null; const l = cur(b);
        $('h3', el).textContent = `Looks for ${b.name}`;
        g('lk-sub').textContent = job ? (job.left === job.total ? 'Reading your brand and working out five directions. This takes about a minute.' : `Building the looks: ${job.total - job.left} of ${job.total} done.`) : looks.length ? 'Pick the one your videos should be made in.' : 'No looks yet.';
        // cards stay in place and are only redrawn when their look changes
        const grid = g('lk-grid'); grid.querySelectorAll('.wait').forEach(n => n.remove());
        for (const [lid, c] of cards) if (!looks.some(x => x.id === lid)) { c.remove(); cards.delete(lid); }
        for (const x of looks) {
          let c = cards.get(x.id);
          if (!c) { c = document.createElement('button'); c.type = 'button'; c.className = 'br-card'; c.dataset.look = x.id; c.setAttribute('role', 'option'); c.innerHTML = '<canvas width="360" height="640"></canvas><span class="n"></span>'; cards.set(x.id, c); grid.append(c); }
          const kit = JSON.stringify(kitNow(x)); if (c._k !== kit) { c._k = kit; paintFrames([[c.firstChild, 'hook']], b, kitNow(x)); }
          $('.n', c).textContent = x.name; c.setAttribute('aria-selected', x.id === sel); c.classList.toggle('used', x.id === b.chosen); c.title = x.idea || '';
        }
        for (let i = 0; i < (job?.left || 0); i++) grid.insertAdjacentHTML('beforeend', '<div class="br-card wait" aria-hidden="true"><i></i><span class="n">&nbsp;</span></div>');
        const key = l ? l.id + JSON.stringify(kitNow(l)) + l.v.length : '';
        if (shown !== key) {
          shown = key; const kept = g('lk-ask')?.value || '', one = g('lk-one');
          one.innerHTML = l ? `<p class="idea">${esc(l.idea)}</p>
            <div class="br-frames">${FRAMES.map(([k, n]) => `<figure><canvas width="360" height="640" data-f="${k}" role="img" aria-label="${n}"></canvas><figcaption>${n}</figcaption></figure>`).join('')}</div>
            <form class="br-ask"><input type="text" id="lk-ask" maxlength="400" autocomplete="off" aria-label="What to change in this look" placeholder="Change this look: “bigger headline, darker, logo bottom right”"><button class="btn primary" type="submit">Change it</button></form>
            <div class="br-ver">${l.v.length > 1 ? `<button type="button" data-v="-1" aria-label="Previous version">‹</button><span>Version ${(l.at ?? l.v.length - 1) + 1} of ${l.v.length}</span><button type="button" data-v="1" aria-label="Next version">›</button>` : ''}<button type="button" class="rm" data-rm>Remove this look</button></div>` : '';
          if (l) { paintFrames([...one.querySelectorAll('canvas')].map(c => [c, c.dataset.f]), b, kitNow(l)); $('#lk-ask', el).value = busy ? kept : ''; }
        }
        const ask = $('.br-ask', el); if (ask) { ask.querySelectorAll('input,button').forEach(n => { n.disabled = busy; }); $('button', ask).textContent = busy ? 'Changing…' : 'Change it'; }
        const at = l ? l.at ?? l.v.length - 1 : 0; el.querySelectorAll('[data-v]').forEach(n => { n.disabled = busy || at + +n.dataset.v < 0 || at + +n.dataset.v >= l.v.length; });
        g('lk-more').disabled = !!job; g('lk-more').textContent = job ? 'Designing…' : looks.length ? 'Generate 5 more' : 'Design 5 looks';
        g('lk-use').disabled = !l; g('lk-use').textContent = 'Use this look';
      };
      g('lk-grid').onclick = e => { const c = e.target.closest('[data-look]'); if (c && !busy) pick(c.dataset.look); };
      g('lk-one').addEventListener('click', e => {
        const v = e.target.closest('[data-v]'); if (busy) return;
        if (v) change(id, b => { const l = cur(b); l.at = Math.min(l.v.length - 1, Math.max(0, (l.at ?? l.v.length - 1) + +v.dataset.v)); });
        else if (e.target.closest('[data-rm]')) change(id, b => { b.looks = b.looks.filter(l => l.id !== sel); if (b.chosen === sel) b.chosen = b.looks[0]?.id || ''; });
        else return; draw();
      });
      g('lk-one').addEventListener('submit', async e => {
        e.preventDefault(); const ask = $('#lk-ask', el).value.trim(), b = brand(), l = cur(b); if (!ask || busy) return;
        if (!claudeMode()) return toast('Log in to have this look changed.', 'error');
        busy = true; draw();
        try {
          const r = await refineLook(b, l, kitNow(l), ask, [sheet(b, kitNow(l))]);
          change(id, x => { const q = x.looks.find(y => y.id === l.id); if (!q) return; q.v = [...q.v.slice(0, (q.at ?? q.v.length - 1) + 1), r.kit].slice(-MAX_VERSIONS); delete q.at; });
          toast(`${r.reply || 'Changed'}${spent(r.charged)}`, '', 5000); busy = false;
        } catch (err) { toast(err.message, 'error', 6000); const i = $('#lk-ask', el); busy = false; if (i) setTimeout(() => { i.value = ask; }); }
        if (el.isConnected) { draw(); $('#lk-ask', el)?.focus(); }
      });
      g('lk-more').onclick = () => {
        if (!claudeMode()) return toast('Log in to have Zhorts design looks for you.', 'error');
        if ((brand()?.looks?.length || 0) + 5 > MAX_LOOKS) return toast(`A brand keeps up to ${MAX_LOOKS} looks. Remove a few first.`, 'error', 5000);
        design(id);
      };
      g('lk-use').onclick = () => { const b = change(id, x => { x.chosen = sel; }); if (!b) return; pickBrand(id); bus.emit('brands'); close(); toast(`Your next video starts in “${cur(b).name}”`); };
      g('lk-edit').onclick = () => { close(); openBrandForm(brand()); };
      el.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
      off = [bus.on('looks', x => { if (!el.isConnected) return off.forEach(f => f?.()); if (x === id) draw(); })];
      draw();
    },
  });
}
