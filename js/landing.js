// The home page: for visitors (js/home.js under the menu) and, signed in, the place to start: the prompt box, projects and templates.
// Also #/youtube and #/templates for someone signed in.
import { esc, toast, $, bus } from './util.js';
import { newProject, saveProjectNow, listProjects, importFile, ASPECTS, STYLES, useBrand } from './store.js';
import { I, modelMenu, warnOwn } from './ui.js';
import { onCredits } from './cloud.js';
import { LIBRARY, libraryKit } from './style-library.js';
import { Engine } from './engine.js';
import { loadFonts } from './graphics.js';
import { tr, lang } from './i18n.js';
import { localPlan, applyOps, claudeMode, aiName, zhortsModel } from './ai.js';
import { headerHTML, bindHeader, footerHTML, pickHTML, aspectHTML, bindPicks, bindAspect, isLoggedIn, IMPORT_IC, ytBoxHTML, bindYtBox, youtubeId, YT_LINK, notStarted } from './marketing.js';
import { publicHomeHTML, bindPublicHome } from './home.js';
import { IC, zArt } from './site.js';
import { Live, calm } from './take.js';
import { brandPillHTML, bindBrandPill, pickedBrand } from './brand-ui.js';
import { PICK_STYLE, playCards } from './gallery.js';
import { sideHTML, fillSide, sideCredits, sideJumps, firstName, projectCard } from './dashboard.js';

// hook: the headline on the card, where the prompt alone would not give a good one
export const TEMPLATES = [
  { title: 'Four steps to better sleep', prompt: 'How to sleep better in 4 steps, 25 seconds', style: 'lib_tidewater', aspect: '9:16', by: 'wellness', hook: 'Sleep *better* tonight' },
  { title: 'Surprising animal facts', prompt: 'Fun quick short about the most surprising facts about sharks', style: 'lib_comic_pop', aspect: '9:16', by: 'entertainment', hook: 'Sharks are *older* than trees' },
  { title: 'Weekend city trip', prompt: 'Travel short about a weekend in Copenhagen', style: 'lib_boarding_pass', aspect: '9:16', by: 'travel', hook: '48 hours in *Copenhagen*' },
  { title: 'The story of a record', prompt: 'Documentary short about the history of vinyl records', style: 'lib_seventies', aspect: '9:16', by: 'music', hook: 'Why vinyl came *back*' },
  { title: 'Car buying checklist', prompt: 'Make a short with 3 things to check before buying a used car', style: 'lib_night_drive', aspect: '9:16', by: 'cars', hook: 'Check this *before* you buy' },
  { title: 'Typography tips', prompt: 'Minimal short with 4 typography tips for beginners', style: 'lib_swiss_red', aspect: '9:16', by: 'design', hook: 'Four rules for *better* type' },
  { title: 'Fix it yourself', prompt: 'How to fix a leaking tap in 3 steps', style: 'lib_hard_hat', aspect: '9:16', by: 'trades', hook: 'Fix a *leaking* tap' },
  { title: 'Festival teaser', prompt: 'Create a launch teaser for Solstice, a summer beach festival', style: 'lib_heatwave', aspect: '9:16', by: 'events', hook: 'The beach is *calling*' },
  { title: 'What it really costs', prompt: 'Make a 20 second explainer short about the real cost of daily coffee', style: 'lib_receipt', aspect: '9:16', by: 'money', hook: 'What your coffee *really* costs' },
  { title: 'City guide, stop by stop', prompt: 'Short city guide with 4 stops in Lisbon', style: 'lib_metro_line', aspect: '9:16', by: 'city', hook: 'Lisbon in *four* stops' },
  { title: 'Design history in a minute', prompt: 'Explainer short about the Bauhaus school', style: 'lib_bauhaus', aspect: '9:16', by: 'education', hook: 'The school that *changed* design' },
  { title: 'Made by hand', prompt: 'Make a short about how a small book is printed by hand', style: 'lib_riso_print', aspect: '9:16', by: 'makers', hook: 'How a book gets *made*' },
  { title: 'Compound interest in 20s', prompt: 'Make a 20 second explainer short about compound interest', style: 'lib_terminal', aspect: '9:16', by: 'finance' },
  { title: 'Product launch teaser', prompt: 'Create a product launch teaser for Nimbus, a note-taking app', style: 'lib_clean_slate', aspect: '9:16', by: 'startups' },
  { title: 'Morning routine', prompt: 'Make a calm short about a 5 minute morning routine', style: 'lib_daily', aspect: '9:16', by: 'wellness' },
  { title: 'History of the espresso', prompt: 'Documentary short about the history of espresso coffee', style: 'lib_broadsheet', aspect: '9:16', by: 'history' },
  { title: 'Travel diary: Lisbon', prompt: 'Cinematic travel recap about three days in Lisbon', style: 'lib_field_notes', aspect: '16:9', by: 'travel' },
  { title: 'Design tips', prompt: 'Minimal short with 4 design tips for beginners', style: 'lib_atelier', aspect: '1:1', by: 'design' },
  { title: '90s game facts', prompt: 'Retro short about retro game facts from the 90s', style: 'lib_arcade', aspect: '9:16', by: 'gaming' },
  { title: 'How to sleep better', prompt: 'How to sleep better in 4 steps, 25 seconds', style: 'lib_clinic', aspect: '4:5', by: 'health' },
];

const SUGGEST = ['Explainer about black holes', 'Launch teaser for my app', 'Recap video from my clips', 'Top 3 tips for public speaking', 'Recipe short: 10-minute ramen'];
const importBtn = () => `<label class="zb text" tabindex="0" title="Import project">${IMPORT_IC}<span>Import project</span><input type="file" class="imp" accept=".json" hidden></label>`;

// ---------------------------------------------------------------- templates: every picture is drawn by the real engine
let tplEngine;
const tplVideos = new Map();
// a template's own little video in this language: { p, dur, url (a picture of it) }
function templateVideo(t) {
  const id = lang() + t.title; if (tplVideos.has(id)) return tplVideos.get(id);
  tplEngine ||= new Engine();
  const p = newProject(t.title); p.settings.style = t.style; p.settings.aspect = t.aspect;
  applyOps(p, localPlan(p, t.prompt).ops.map(o => (o.op === 'generate' ? { ...o, style: t.style, aspect: t.aspect } : o)));
  const hook = tr(t.hook || (lang() === 'en' ? '' : t.title));
  if (hook && p.clips[0]?.scene) { p.clips[0].scene.headline = hook; p.clips = p.clips.filter(c => c.type !== 'caption'); p.settings.captions.on = false; }
  tplEngine.p = p; tplEngine.resize(0.5);
  const [aw, ah] = t.aspect.split(':').map(Number), c = tplEngine.still(Math.min(1.6, p.clips[0]?.duration * 0.7 || 1), Math.min(900, Math.round(600 * aw / ah)));
  const it = { p, dur: p.clips.reduce((m, x) => Math.max(m, x.start + x.duration), 0), url: c.toDataURL('image/jpeg', 0.8) };
  tplVideos.set(id, it);
  return it;
}
const templateThumb = t => templateVideo(t).url;
const PICK = 'zhorts.tpl'; // the template chosen on the Templates page, attached to the home prompt on arrival
const HOME_TEMPLATES = 8; // the home page shows the first ones and links to the rest
const tplCards = (n = TEMPLATES.length) => TEMPLATES.slice(0, n).map((t, i) => `<div class="z-card${t.aspect === '16:9' ? ' wide' : ''}" data-tpl="${i}" style="--ar:${t.aspect.replace(':', '/')}" tabindex="0" role="button" aria-label="Use the ${esc(t.title)} template"><div class="z-thumb" id="tt${i}"></div><div class="t">${esc(t.title)}</div><div class="m"><span>${libraryKit(t.style)?.name || ''}</span><span class="z-num">${t.aspect}</span></div></div>`).join('');
// the cards are drawn once their fonts are there
const tplFonts = () => loadFonts(TEMPLATES.flatMap(t => Object.values(libraryKit(t.style)?.fonts || {})));
const drawTplThumbs = root => tplFonts().then(() => document.fonts?.ready).then(() => setTimeout(() => TEMPLATES.forEach((t, i) => { const el = $('#tt' + i, root); if (el) el.innerHTML = `<img src="${templateThumb(t)}" alt="">`; }), 30));
// the template under the pointer plays: a canvas over its picture
const playTpls = root => playCards([...root.querySelectorAll('[data-tpl]')], card => {
  const t = TEMPLATES[+card.dataset.tpl], pic = card.querySelector('.z-thumb'); if (!pic.firstChild) return null;
  const [aw, ah] = t.aspect.split(':').map(Number), h = Math.round(Math.min(640, 640 * ah / aw)), w = Math.round(h * aw / ah), c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const it = templateVideo(t), next = it.p.clips.map(x => x.start).filter(s => s > 1).sort((a, b) => a - b)[0] || 0;
  pic.append(c); return { ...it, ctx: c.getContext('2d'), w, h, from: Math.max(0, next - 0.4), end: () => c.remove() }; // most opening scenes stand still, so it starts just before the second one
}).stop;

// ---------------------------------------------------------------- the prompt box
const styleHTML = () => {
  const mine = Object.entries(STYLES).filter(([, s]) => s.kit && !s.kit.library && !s.kit.brand && s.kit.way !== 'drawn');
  return pickHTML('style', 'Style', `<option value="">Auto style</option>${mine.length ? `<optgroup label="Client styles">${mine.map(([k, s]) => `<option value="${k}">${s.name}</option>`).join('')}</optgroup>` : ''}<optgroup label="Style library">${LIBRARY.map(k => `<option value="${k.id}">${k.name}</option>`).join('')}</optgroup>`, IC.look);
};
const ownHTML = () => `<button class="zsel own-btn" type="button" id="own" aria-pressed="false">${IC.pen}<span>Own style</span></button>`;
// Visitors get a calm one: clips, shape and the button, with the looks behind one more. In the app the looks are out in the open.
const boxHTML = signedIn => `<div class="z-box" id="pb">
      <div class="attach-list" id="atts"></div>
      <textarea id="prompt" rows="2" aria-label="Describe the video you want" placeholder="Ask Zhorts to create a short about…"></textarea>
      <div class="z-box-actions">
        <button class="z-tool z-add" type="button" title="Attach clips, photos or audio" data-attach>${IC.plus}<span>Add clips</span></button>
        ${aspectHTML(Object.keys(ASPECTS))}
        ${signedIn ? styleHTML() : `<button class="z-tool z-looks" type="button" title="Style and brand look" aria-label="Style and brand look" aria-expanded="false" aria-controls="z-more" data-looks>${IC.sliders}</button>`}
        <button class="zb primary z-make" type="button" id="go">${signedIn ? '<span>Make it</span>' : '<span class="w">Make my Short</span><span class="n">Make it</span>'}${IC.right}</button>
      </div>
      ${signedIn ? '' : `<div class="z-more" id="z-more" hidden>${styleHTML()}${ownHTML()}${brandPillHTML()}</div>`}
      <input type="file" id="file" multiple accept="video/*,image/*,audio/*" hidden>
    </div>`;
// → { ta, pick(template), off() }
function bindBox(root, { open }) {
  const files = [], pb = $('#pb', root), ta = $('#prompt', root), go = $('#go', root), looks = $('[data-looks]', root);
  let picked = null; // the attached template: the prompt builds on its style, format and structure
  const empty = () => !ta.value.trim() && !files.length && !picked;
  const upd = () => { ta.style.height = 'auto'; ta.style.height = Math.min(240, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', upd);
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!go.disabled) create(); } });
  setTimeout(() => ta.focus({ preventScroll: true }), 50);
  for (const e of ['pointerdown', 'keydown', 'input']) pb.addEventListener(e, () => pb.classList.add('touched')); // the mark of the field in use waits for a person
  const showLooks = on => { if (!looks) return; looks.setAttribute('aria-expanded', on); $('#z-more', root).hidden = !on; };
  if (looks) looks.onclick = () => showLooks(looks.getAttribute('aria-expanded') !== 'true');

  const renderAtts = () => {
    $('#atts', root).innerHTML = (picked ? `<div class="attach tpl"><img src="${templateThumb(picked)}" alt=""><span><small>Template</small>${esc(picked.title)}</span><button type="button" data-rm-tpl aria-label="Remove template">${IC.x}</button></div>` : '') + files.map((f, i) => `<div class="attach">${f.type.startsWith('image') ? `<img src="${URL.createObjectURL(f)}" alt="">` : `<div class="ph">${f.type.startsWith('audio') ? I.music : I.play}</div>`}<span>${esc(f.name)}</span><button type="button" data-rm="${i}" aria-label="Remove ${esc(f.name)}">${IC.x}</button></div>`).join('');
    upd();
  };
  const addFiles = list => { for (const f of list) if (/^(video|image|audio)\//.test(f.type)) files.push(f); renderAtts(); };
  $('[data-attach]', root).onclick = () => $('#file', root).click();
  $('#file', root).onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  // a style designed for this one video (ownStyle in js/ai.js) instead of one from the list
  const ownBtn = $('#own', root), styleSel = $('#style', root), choose = (sel, v) => { sel.value = v; sel.dispatchEvent(new Event('change')); };
  const isOwn = () => ownBtn.getAttribute('aria-pressed') === 'true';
  const modelBtn = $('#model', root), renderModel = () => { if (modelBtn) modelBtn.firstElementChild.textContent = aiName(); ownBtn.title = `Have this video drawn from scratch, from what is said in it. Takes about ${zhortsModel().per10} credits for every 10 seconds.`; };
  if (modelBtn) modelBtn.onclick = () => modelMenu(modelBtn, () => ta.focus(), isOwn());
  renderModel(); const offs = [bus.on('model', renderModel), onCredits(renderModel)];
  const setOwn = on => { ownBtn.classList.toggle('on', on); ownBtn.setAttribute('aria-pressed', on); if (on) { choose(styleSel, ''); if (picked) pick(null); } };
  ownBtn.onclick = () => { setOwn(!isOwn()); if (isOwn()) warnOwn(); ta.focus(); };
  styleSel.addEventListener('change', () => { if (styleSel.value) setOwn(false); });
  const pick = t => {
    picked = t || null; if (picked) setOwn(false);
    if (picked) { choose($('#aspect', root), picked.aspect); if ([...styleSel.options].some(o => o.value === picked.style)) choose(styleSel, picked.style); }
    ta.placeholder = picked ? 'What should this one be about? Or send it as it is.' : 'Ask Zhorts to create a short about…';
    renderAtts();
  };
  $('#atts', root).onclick = e => { if (e.target.closest('[data-rm-tpl]')) return pick(null); const b = e.target.closest('[data-rm]'); if (b) { files.splice(+b.dataset.rm, 1); renderAtts(); } };
  pb.addEventListener('dragover', e => { e.preventDefault(); pb.classList.add('dragging'); });
  pb.addEventListener('dragleave', e => { if (!pb.contains(e.relatedTarget)) pb.classList.remove('dragging'); });
  pb.addEventListener('drop', e => { e.preventDefault(); pb.classList.remove('dragging'); addFiles(e.dataTransfer.files); });

  const create = () => make().catch(e => { go.disabled = false; notStarted(e); });
  async function make() {
    if (empty()) { pb.classList.add('touched'); return ta.focus(); } // nothing to make yet: show where to write
    const text = ta.value.trim();
    // a YouTube link can't be downloaded, so it goes to the page that asks for the creator's own copy
    const link = !files.length && !picked && text.split(/\s+/).find(w => youtubeId(w));
    if (link) { sessionStorage.setItem(YT_LINK, JSON.stringify({ url: link, ask: text.replace(link, '').replace(/\s+/g, ' ').trim() })); location.hash = '#/youtube'; return; }
    const p = newProject(tr('Untitled short'));
    p.settings.aspect = $('#aspect', root).value;
    const st = styleSel.value;
    if (st) p.settings.style = st;
    useBrand(p, pickedBrand(), st);
    if (isOwn() && !st) p.own = { on: true };
    go.disabled = true;
    if (picked && files.some(f => f.type.startsWith('video/'))) p.settings.template = picked.title;
    const ids = [];
    for (const f of files) { try { ids.push((await importFile(p, f)).id); } catch (e) { toast(e.message, 'error'); } }
    // With a template attached: its own brief when nothing is typed, otherwise the user's idea built on the template.
    const clips = files.some(f => f.type.startsWith('video/')); // with clips attached a template is a look, never a script that replaces them
    let prompt = picked && clips ? `${text || tr('Make an engaging short from my clip.')}\n\n${tr(`My clip is the video: keep me on screen and cut it. I picked the “${picked.title}” template for its look, and the project is already set to it (current_style): keep that style, and make moving infographics and b-roll about what I say in it.`)}` : picked ? (text ? `${text}\n\n${tr(`Build it on the “${picked.title}” template: same look, format and structure as “${picked.prompt}”.`)}` : tr(picked.prompt)) : text || tr('Make a short from my clips');
    if (st && !new RegExp(STYLES[st].name, 'i').test(prompt)) prompt += ' ' + tr(`(${STYLES[st].name.toLowerCase()} style)`);
    saveProjectNow(p);
    localStorage.setItem('zhorts.pending.' + p.id, JSON.stringify({ text: prompt, attachments: ids }));
    open(p.id);
  }
  go.onclick = () => create();
  root.querySelectorAll('[data-sug]').forEach(b => (b.onclick = () => { ta.value = tr(b.dataset.sug); upd(); ta.focus(); }));
  bindAspect(root); bindPicks(root);
  // a style chosen in the gallery
  const look = libraryKit(sessionStorage.getItem(PICK_STYLE)); sessionStorage.removeItem(PICK_STYLE);
  if (look) { choose(styleSel, look.id); showLooks(true); ta.placeholder = `What should your ${look.name} video be about? Or attach your clips with +`; }
  offs.push(bindBrandPill(root)); if (pickedBrand()) showLooks(true); upd();
  return { ta, pick, off: () => offs.forEach(f => f?.()) };
}

// ---------------------------------------------------------------- pages
export function mountLanding(root, { open }) {
  if (isLoggedIn()) return mountStart(root, { open });
  root.innerHTML = `<div class="landing z z-home">
    ${headerHTML()}
    ${publicHomeHTML(boxHTML(false))}
    ${footerHTML()}
  </div>`;
  const page = root.firstElementChild, { ta, off } = bindBox(root, { open });
  bindHeader(root, { onStart: () => { page.scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' }); $('#pb', root).classList.add('touched'); ta.focus({ preventScroll: true }); } });
  const undo = bindPublicHome(root, ta);
  return () => { off(); undo(); Live.clear(root); };
}

function mountStart(root, { open }) {
  root.innerHTML = `<div class="landing z z-app z-p-start">
    ${sideHTML('new')}
    <main class="z-main">
      <section class="z-start z-on">${zArt()}
        <h1 class="z-mega">${esc(firstName() ? `What should we make, ${firstName()}?` : 'What should we make?')}</h1>
        ${boxHTML(true)}
        <div class="z-under">
          <div class="z-try" role="group" aria-label="Ideas to start from">${SUGGEST.slice(0, 2).map(s => `<button type="button" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>
          <div class="z-own">${ownHTML()}${brandPillHTML()}${claudeMode() === 'server' ? `<button class="zsel model-btn" type="button" id="model" aria-label="Model"><span></span>${IC.chev}</button>` : ''}</div>
        </div>
      </section>
      <section class="z-row" id="projects"></section>
      <section class="z-row" id="templates">
        <header><h2>Start from a template</h2><a class="zb line" href="#/templates"><span>All templates</span>${IC.right}</a></header>
        <div class="z-cards slide" id="tpl">${tplCards(HOME_TEMPLATES)}</div>
      </section>
    </main>
  </div>`;
  const page = root.firstElementChild, { ta, pick, off } = bindBox(root, { open });
  const toTop = () => { page.scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' }); ta.focus({ preventScroll: true }); };
  bindHeader(root, { onStart: toTop });

  const mine = $('#projects', root);
  const renderMine = () => {
    const list = listProjects();
    mine.innerHTML = `<header><h2>${list.length ? 'Keep going' : 'Your projects'}</h2><div class="z-acts">${importBtn()}${list.length ? `<a class="zb line" href="#/projects"><span>All projects</span>${IC.right}</a>` : ''}</div></header>
      ${list.length ? `<div class="z-pj-row">${list.slice(0, 8).map(x => projectCard(x, { more: false })).join('')}</div>` : '<p class="z-none">No projects yet. Describe a video above and Zhorts will cut it for you.</p>'}`;
    fillSide(root);
  };
  renderMine(); sideCredits(root); sideJumps(page); drawTplThumbs(root); const stop = playTpls(root);
  $('[data-side-new]', root)?.addEventListener('click', e => { e.preventDefault(); toTop(); });
  // choosing a template attaches it to the prompt; the video is made when the prompt is sent
  const attach = t => { pick(t); toTop(); };
  page.addEventListener('click', e => {
    const p = e.target.closest('.z-pcard[data-open]'), t = e.target.closest('[data-tpl]');
    if (p) open(p.dataset.open); else if (t) attach(TEMPLATES[+t.dataset.tpl]);
  });
  page.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target.closest?.('.z-card[tabindex], .z-pcard[tabindex], label.zb'); if (!el || e.target !== el) return;
    e.preventDefault(); el.matches('label') ? el.querySelector('input').click() : el.click();
  });
  page.addEventListener('change', async e => {
    if (!e.target.matches?.('.imp')) return;
    const f = e.target.files[0]; if (!f) return;
    try {
      const p = JSON.parse(await f.text()); if (!p.clips || !p.settings) throw new Error('Not a Zhorts project');
      p.id = 'p_' + Math.random().toString(36).slice(2, 9); saveProjectNow(p); toast('Project imported (media must be re-imported)'); renderMine();
    } catch (err) { toast(err.message, 'error'); }
    e.target.value = '';
  });
  const came = sessionStorage.getItem(PICK);
  if (came !== null) { sessionStorage.removeItem(PICK); if (TEMPLATES[+came]) (document.fonts?.ready || Promise.resolve()).then(() => { if (page.isConnected) attach(TEMPLATES[+came]); }); }
  return () => { off(); stop(); };
}

// #/youtube for someone signed in: the same link box as the public page, inside the workspace.
export function mountYouTube(root) {
  root.innerHTML = `<div class="landing z z-app z-p-youtube">
    ${sideHTML('youtube')}
    <main class="z-main">
      <section class="z-start z-on">${zArt()}
        <h1 class="z-mega">Turn a YouTube video into a Short</h1>
        <p class="z-lead">Paste a link, add your copy of the video, then chat your way to a vertical Short with a hook, captions and graphics.</p>
        ${ytBoxHTML()}
      </section>
    </main>
  </div>`;
  bindHeader(root); fillSide(root); sideCredits(root); sideJumps(root.firstElementChild);
  const { input, off } = bindYtBox(root);
  setTimeout(() => input.focus({ preventScroll: true }), 60);
  return off;
}

// #/templates — every template; choosing one goes to the home prompt with it attached.
export function mountTemplates(root) {
  root.innerHTML = `<div class="landing z z-app z-p-templates">
    ${sideHTML('templates')}
    <main class="z-main">
      <section class="z-row z-page">
        <header><h1>Templates</h1></header>
        <p class="z-intro">Pick one and it is attached to your prompt. Say what your video is about and Zhorts builds it on the template's look, format and structure.</p>
        <div class="z-cards" id="tpl">${tplCards()}</div>
      </section>
    </main>
  </div>`;
  bindHeader(root); fillSide(root); sideCredits(root); sideJumps(root.firstElementChild);
  drawTplThumbs(root); const stop = playTpls(root);
  const use = c => { sessionStorage.setItem(PICK, c.dataset.tpl); location.hash = '#/'; };
  const page = root.firstElementChild;
  page.addEventListener('click', e => { const c = e.target.closest('[data-tpl]'); if (c) use(c); });
  page.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-tpl]')) { e.preventDefault(); use(e.target); } });
  return stop;
}
