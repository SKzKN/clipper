// Landing page: hero prompt box, your projects, community templates
import { esc, timeAgo, toast, $, bus } from './util.js';
import { newProject, saveProjectNow, listProjects, importFile, ASPECTS, STYLES, useBrand } from './store.js';
import { I, openSettings, modelMenu, warnOwn } from './ui.js';
import { onCredits } from './cloud.js';
import { LIBRARY, libraryKit } from './style-library.js';
import { Engine } from './engine.js';
import { loadFonts } from './graphics.js';
import { tr, lang } from './i18n.js';
import { localPlan, applyOps, claudeMode, aiName, zhortsModel } from './ai.js';
import { headerHTML, bindHeader, footerHTML, bindAspect, isLoggedIn, IMPORT_IC, ytBoxHTML, bindYtBox, youtubeId, YT_LINK, faqHTML } from './marketing.js';
import { brandPillHTML, bindBrandPill, pickedBrand } from './brand-ui.js';
import { PICK_STYLE } from './gallery.js';
import { beforeAfterHTML, bindBeforeAfter } from './before-after.js';
import { sideHTML, fillSide, sideCredits, sideJumps, firstName, projectCard } from './dashboard.js';
import { PIC_DESCRIBE, PIC_CUT, PIC_ASK, PIC_EXPORT, PIC_YOUTUBE, PIC_EDITOR } from './site-art.js';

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

const CARD_H = 276; // every thumbnail is shown whole, in its true aspect ratio, at this height
const cardBox = aspect => { const [w, h] = String(aspect || '9:16').split(':').map(Number); return `width:${Math.round(CARD_H * w / h)}px;--ar:${w}/${h}`; };
const HOW = [
  ['Describe the video', 'Type what you want, paste a YouTube link, or attach your own clips, photos and audio.', PIC_DESCRIBE, -3],
  ['Get a finished cut', 'Zhorts builds it with a hook, captions and graphics, in the aspect ratio you picked.', PIC_CUT, -8],
  ['Change anything by asking', 'Ask like you’d text an editor. Every change is saved as a version, so you can always go back.', PIC_ASK, -12],
  ['Post it, or finish in your editor', 'Download an MP4 for Shorts, TikTok and Reels, or send the timeline to DaVinci Resolve or Premiere Pro.', PIC_EXPORT, -6],
];
const CONN = ['#FF4F8B', '#FF8A3D', '#5B8CFF'];
const howHTML = () => `<section class="z-wrap z-how" id="how">
      <h2 class="z-h2">How Zhorts works</h2>
      ${HOW.map(([title, text, pic, delay], i) => `<div class="z-step ${i % 2 ? 'flip' : ''}">
        <div class="z-pic z-sweep" aria-hidden="true" style="animation-delay:${delay}s">${pic}</div>
        <div class="z-step-copy"><span class="n">${i + 1}</span><h3>${title}</h3><p>${text}</p></div>
      </div>${i < 3 ? `<svg class="z-conn" aria-hidden="true" viewBox="0 0 400 88" preserveAspectRatio="none" fill="none"><path class="z-dash" d="${i % 2 ? 'M392 4 C 392 60, 8 28, 8 84' : 'M8 4 C 8 60, 392 28, 392 84'}" stroke="${CONN[i]}" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="2 10" vector-effect="non-scaling-stroke"/></svg>` : ''}`).join('')}
    </section>
    <section class="z-wrap z-which">
      <h2 class="z-h2">Which one are you?</h2>
      <div class="z-which-grid">
        <a class="z-which-card z-sweep" href="#/youtube" style="animation-delay:-13s"><div aria-hidden="true" style="display:flex;align-items:center;flex-wrap:wrap;gap:14px;min-height:108px">${PIC_YOUTUBE}</div><div><h3>I have a YouTube video</h3><p>Paste a link and get vertical Shorts cut from it, each with a hook, captions and music.</p><span class="more">See Zhorts for YouTubers</span></div></a>
        <a class="z-which-card z-sweep" href="#/editors" style="animation-delay:-5s"><div aria-hidden="true" class="z-num" style="display:flex;flex-direction:column;justify-content:center;gap:6px;min-height:108px;font-size:10px">${PIC_EDITOR}</div><div><h3>I’m a video editor</h3><p>Describe the cut and get a real timeline. Finish it in Studio, or send it to DaVinci Resolve or Premiere Pro.</p><span class="more">See Zhorts for editors</span></div></a>
      </div>
    </section>`;
const FAQ = [
  ['Do I need to know how to edit?', 'No. You describe what you want in plain words, like “shorter” or “bigger captions”, and Zhorts makes the change. If you want more control, Studio has a full timeline.'],
  ['Does it make up footage of me?', 'No. When you add your own clips, those clips are the video: Zhorts cuts them and puts captions, titles and graphics on top. Music only comes in if you ask for it. Without clips it builds the Short from text and motion graphics.'],
  ['What can I upload?', 'Video, photos and audio, in any shape. Files up to 1 GB are saved to your account. Larger ones stay on the device you added them from.'],
  ['What if I don’t like the result?', 'Say so. You can comment on a moment in the video, draw on the frame or just type. Every change is saved as a version, so you can go back to any earlier one.'],
  ['What does it cost?', 'You can start for free, with AI credits that refill every month. <a href="#/pricing">See the plans</a> if you need more.'],
  ['Can I finish the video somewhere else?', 'Yes. Download an MP4 for Shorts, TikTok and Reels, or send the timeline to DaVinci Resolve or Premiere Pro.'],
];
const homeHTML = () => `<section id="projects"></section>
    <section id="templates">
      <div class="z-sec-head" style="align-items:center"><h2>Start from a template</h2><a class="zb text" href="#/templates">All templates <span aria-hidden="true">→</span></a></div>
      <div class="z-cards" id="tpl"></div>
    </section>`;
const importBtn = cls => `<label class="zb ${cls}" tabindex="0">${IMPORT_IC}<span>Import project</span><input type="file" class="imp" accept=".json" hidden></label>`;

let thumbEngine;
const thumbCache = new Map();
function templateThumb(t) {
  const id = lang() + t.title; if (thumbCache.has(id)) return thumbCache.get(id);
  thumbEngine ||= new Engine();
  const p = newProject(t.title); p.settings.style = t.style; p.settings.aspect = t.aspect;
  applyOps(p, localPlan(p, t.prompt).ops.map(o => (o.op === 'generate' ? { ...o, style: t.style, aspect: t.aspect } : o)));
  const hook = tr(t.hook || (lang() === 'en' ? '' : t.title));
  if (hook && p.clips[0]?.scene) { p.clips[0].scene.headline = hook; p.clips = p.clips.filter(c => c.type !== 'caption'); p.settings.captions.on = false; }
  thumbEngine.p = p; thumbEngine.resize(0.5);
  const [aw, ah] = t.aspect.split(':').map(Number);
  const c = thumbEngine.still(Math.min(1.6, p.clips[0]?.duration * 0.7 || 1), Math.min(900, Math.round(CARD_H * 2 * aw / ah)));
  const url = c.toDataURL('image/jpeg', 0.8); thumbCache.set(id, url);
  return url;
}
const PICK = 'zhorts.tpl'; // the template chosen on the Templates page, attached to the home prompt on arrival
const HOME_TEMPLATES = 8; // the home page shows the first ones and links to the rest
const tplCards = (n = TEMPLATES.length) => TEMPLATES.slice(0, n).map((t, i) => `<div class="z-card" data-tpl="${i}" style="${cardBox(t.aspect)}" tabindex="0" role="button" aria-label="Use the ${esc(t.title)} template"><div class="z-thumb" id="tt${i}"></div><div><div class="t">${esc(t.title)}</div><div class="m"><span>${libraryKit(t.style)?.name || ''}</span><span class="z-num">${t.aspect}</span></div></div></div>`).join('');
// the cards are drawn once their fonts are there
const tplFonts = () => loadFonts(TEMPLATES.flatMap(t => Object.values(libraryKit(t.style)?.fonts || {})));
const drawTplThumbs = root => tplFonts().then(() => document.fonts?.ready).then(() => setTimeout(() => TEMPLATES.forEach((t, i) => { const el = $('#tt' + i, root); if (el) el.innerHTML = `<img src="${templateThumb(t)}" alt="">`; }), 30));

export function mountLanding(root, { open }) {
  const files = [];
  const signedIn = isLoggedIn();
  const boxHTML = `
      <div class="z-box-wrap">
${signedIn ? '' : '<div class="z-glow" aria-hidden="true"></div>'}
        <div class="z-box z-flow" id="pb">
          <div class="attach-list" id="atts"></div>
          <textarea id="prompt" rows="3" aria-label="Describe the video you want" placeholder="Ask Zhorts to create a short about…"></textarea>
          <div class="z-box-actions">
            <button class="zround" type="button" title="Attach clips, photos or audio" aria-label="Attach clips, photos or audio" data-attach>${I.plus}</button>
            <label class="zsel"><i class="ar" aria-hidden="true"></i><select id="aspect" aria-label="Aspect ratio">${Object.entries(ASPECTS).map(([k, a]) => `<option value="${k}">${k} ${a.label.split(' ')[0]}</option>`).join('')}</select></label>
            <label class="zsel"><select id="style" aria-label="Style"><option value="">Auto style</option>${Object.entries(STYLES).some(([, s]) => s.kit && !s.kit.library && !s.kit.brand && s.kit.way !== 'drawn') ? `<optgroup label="Client styles">${Object.entries(STYLES).filter(([, s]) => s.kit && !s.kit.library && !s.kit.brand && s.kit.way !== 'drawn').map(([k, s]) => `<option value="${k}">${s.name}</option>`).join('')}</optgroup>` : ''}<optgroup label="Style library">${LIBRARY.map(k => `<option value="${k.id}">${k.name}</option>`).join('')}</optgroup></select></label>
            <button class="zsel own-btn" type="button" id="own" aria-pressed="false">${I.sparkle}<span>Own style</span></button>
            ${signedIn && claudeMode() === 'server' ? `<button class="zsel model-btn" type="button" id="model" aria-label="Model"><span></span>${I.chev}</button>` : ''}
            ${brandPillHTML()}
            <button class="zsend" type="button" id="go" disabled title="Create" aria-label="Create">${I.up}</button>
          </div>
          <input type="file" id="file" multiple accept="video/*,image/*,audio/*" hidden>
        </div>
      </div>
      <div class="z-suggests">${signedIn ? '' : `<a class="zchip yt" href="#/youtube"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="4"/><path d="M10.2 9.3l4.6 2.7-4.6 2.7z" fill="currentColor"/></svg>YouTube to Shorts</a>`}${SUGGEST.map(s => `<button class="zchip" type="button" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>
`;
  // Signed in: the workspace (rail, prompt on the aurora, projects sheet). Signed out: the marketing page.
  root.innerHTML = signedIn ? `
  <div class="landing z z-dash z-home">
    ${sideHTML('new')}
    <main class="z-dash-main z-home-main">
      <div class="z-aurora" aria-hidden="true"></div>
      <header class="z-home-hero">
        <h1>${esc(firstName() ? `What should we make, ${firstName()}?` : 'What should we make?')}</h1>
        ${boxHTML}
      </header>
      <div class="z-sheet">${homeHTML()}</div>
    </main>
  </div>` : `
  <div class="landing z">
    ${headerHTML()}
    <header class="z-hero">
      <h1 class="z-h1">Vibe edit your <span style="white-space:nowrap"><img class="zmark" src="assets/zhorts-mark.svg" alt="Z">horts</span></h1>
      <p class="z-lead">Describe a Short or drop in your clips. Zhorts cuts it, captions it and adds the graphics. Then you change anything by asking.</p>
      ${boxHTML}
    </header>
    ${beforeAfterHTML()}
    ${howHTML()}
    <section class="z-wrap">${faqHTML('Questions people ask', FAQ)}</section>
    ${footerHTML()}
  </div>`;

  const ta = $('#prompt', root), go = $('#go', root);
  let picked = null; // the attached template: the prompt builds on its style, format and structure
  const upd = () => { go.disabled = !ta.value.trim() && !files.length && !picked; ta.style.height = 'auto'; ta.style.height = Math.min(240, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', upd);
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!go.disabled) create(); } });
  setTimeout(() => ta.focus(), 50);

  const renderAtts = () => {
    $('#atts', root).innerHTML = (picked ? `<div class="attach tpl"><img src="${templateThumb(picked)}" alt=""><span><small>Template</small>${esc(picked.title)}</span><button type="button" data-rm-tpl aria-label="Remove template">${I.x}</button></div>` : '') + files.map((f, i) => `<div class="attach">${f.type.startsWith('image') ? `<img src="${URL.createObjectURL(f)}">` : `<div class="ph">${f.type.startsWith('audio') ? '♪' : '▶'}</div>`}<span>${esc(f.name)}</span><button data-rm="${i}">${I.x}</button></div>`).join('');
    upd();
  };
  const addFiles = list => { for (const f of list) if (/^(video|image|audio)\//.test(f.type)) files.push(f); renderAtts(); };
  $('[data-attach]', root).onclick = () => $('#file', root).click();
  $('#file', root).onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  // a style designed for this one video (ownStyle in js/ai.js) instead of one from the list
  const ownBtn = $('#own', root), styleSel = $('#style', root);
  const modelBtn = $('#model', root), renderModel = () => { if (modelBtn) modelBtn.firstElementChild.textContent = aiName(); ownBtn.title = `Have this video drawn from scratch, from what is said in it. Takes about ${zhortsModel().per10} credits for every 10 seconds.`; };
  if (modelBtn) modelBtn.onclick = () => modelMenu(modelBtn, () => ta.focus(), ownBtn.getAttribute('aria-pressed') === 'true'); renderModel(); const offs = [bus.on('model', renderModel), onCredits(renderModel)], offModel = () => offs.forEach(f => f());
  const setOwn = on => { ownBtn.classList.toggle('on', on); ownBtn.setAttribute('aria-pressed', on); if (on) { styleSel.value = ''; if (picked) pick(null); } };
  ownBtn.onclick = () => { setOwn(ownBtn.getAttribute('aria-pressed') !== 'true'); if (ownBtn.getAttribute('aria-pressed') === 'true') warnOwn(); ta.focus(); };
  styleSel.addEventListener('change', () => { if (styleSel.value) setOwn(false); });
  const pick = t => {
    picked = t || null; if (picked) setOwn(false);
    if (picked) { const a = $('#aspect', root), s = $('#style', root); a.value = picked.aspect; a.dispatchEvent(new Event('change')); if ([...s.options].some(o => o.value === picked.style)) s.value = picked.style; }
    ta.placeholder = picked ? 'What should this one be about? Or send it as it is.' : 'Ask Zhorts to create a short about…';
    renderAtts();
  };
  $('#atts', root).onclick = e => { if (e.target.closest('[data-rm-tpl]')) return pick(null); const b = e.target.closest('[data-rm]'); if (b) { files.splice(+b.dataset.rm, 1); renderAtts(); } };
  const pb = $('#pb', root);
  pb.addEventListener('dragover', e => { e.preventDefault(); pb.style.borderColor = 'var(--pink)'; });
  pb.addEventListener('dragleave', () => { pb.style.borderColor = ''; });
  pb.addEventListener('drop', e => { e.preventDefault(); pb.style.borderColor = ''; addFiles(e.dataTransfer.files); });

  async function create(text = ta.value.trim(), opts = {}) {
    // a YouTube link can't be downloaded, so it goes to the page that asks for the creator's own copy
    const link = !files.length && !picked && text.split(/\s+/).find(w => youtubeId(w));
    if (link) { sessionStorage.setItem(YT_LINK, JSON.stringify({ url: link, ask: text.replace(link, '').replace(/\s+/g, ' ').trim() })); location.hash = '#/youtube'; return; }
    const p = newProject(tr('Untitled short'));
    p.settings.aspect = opts.aspect || $('#aspect', root).value;
    const st = opts.style || $('#style', root).value;
    if (st) p.settings.style = st;
    useBrand(p, pickedBrand(), st);
    if (ownBtn.getAttribute('aria-pressed') === 'true' && !st) p.own = { on: true };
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
  bindHeader(root, { onStart: () => ta.focus() });

  bindAspect(root);
  // a style chosen in the gallery
  const look = libraryKit(sessionStorage.getItem(PICK_STYLE)); sessionStorage.removeItem(PICK_STYLE);
  if (look) { $('#style', root).value = look.id; ta.placeholder = `What should your ${look.name} video be about? Or attach your clips with +`; }
  const offBrand = bindBrandPill(root);
  if (!signedIn) { const offDemo = bindBeforeAfter(root); return () => { offBrand?.(); offModel(); offDemo(); }; }

  // projects: a slim strip when there are none, cards like the templates otherwise
  const mine = $('#projects', root);
  const renderMine = () => {
    const list = listProjects();
    mine.innerHTML = list.length ? `<div class="z-sheet-head"><h2>Your projects</h2><div class="z-sec-acts">${importBtn('outline')}<a class="zb text" href="#/projects">View all <span aria-hidden="true">→</span></a></div></div>
      <div class="z-dash-grid">${list.slice(0, 8).map(x => projectCard(x, { more: false })).join('')}</div>`
      : `<div class="z-sheet-head"><h2>Your projects</h2><div class="z-sec-acts">${importBtn('outline')}</div></div><p class="z-sheet-empty">No projects yet. Describe a video above and Zhorts will cut it for you.</p>`;
    fillSide(root);
  };
  renderMine();
  mine.onclick = e => { const c = e.target.closest('[data-open]'); if (c) open(c.dataset.open); };
  sideCredits(root); sideJumps(root.firstElementChild);
  $('[data-side-new]', root)?.addEventListener('click', e => { e.preventDefault(); $('.z-home-main', root)?.scrollTo({ top: 0, behavior: 'smooth' }); ta.focus(); });
  root.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target.closest?.('.z-card[tabindex], .z-pcard[tabindex], label.zb'); if (!el || e.target !== el) return;
    e.preventDefault(); el.matches('label') ? el.querySelector('input').click() : el.click();
  });
  root.addEventListener('change', async e => {
    if (!e.target.matches?.('.imp')) return;
    const f = e.target.files[0]; if (!f) return;
    try {
      const p = JSON.parse(await f.text()); if (!p.clips || !p.settings) throw new Error('Not a Zhorts project');
      p.id = 'p_' + Math.random().toString(36).slice(2, 9); saveProjectNow(p); toast('Project imported (media must be re-imported)'); renderMine();
    } catch (err) { toast(err.message, 'error'); }
    e.target.value = '';
  });

  // templates (thumbnails rendered by the real engine), each shown whole in its true aspect ratio
  const tpl = $('#tpl', root);
  tpl.innerHTML = tplCards(HOME_TEMPLATES)
    + `<div class="z-own z-sweep" style="animation-delay:-9s"><h3 class="z-h3">Or bring your own footage</h3><p>Attach clips, photos or audio to your prompt and ask for a cut. A project from Zhorts or another editor can be imported too.</p>${importBtn('md')}</div>`;
  drawTplThumbs(root);
  // choosing a template attaches it to the prompt; the video is made when the prompt is sent
  const attach = t => { pick(t); $('.z-home-main', root)?.scrollTo({ top: 0, behavior: 'smooth' }); ta.focus(); };
  tpl.onclick = e => { const c = e.target.closest('[data-tpl]'); if (c) attach(TEMPLATES[+c.dataset.tpl]); };
  const came = sessionStorage.getItem(PICK);
  if (came !== null) { sessionStorage.removeItem(PICK); if (TEMPLATES[+came]) (document.fonts?.ready || Promise.resolve()).then(() => attach(TEMPLATES[+came])); }
  return offBrand;
}

// #/youtube for someone signed in: the same link box as the public page, inside the workspace.
export function mountYouTube(root) {
  root.innerHTML = `<div class="landing z z-dash z-home">
    ${sideHTML('youtube')}
    <main class="z-dash-main z-home-main">
      <div class="z-aurora" aria-hidden="true"></div>
      <header class="z-home-hero z-yt-home">
        <h1>Turn a YouTube video into a Short</h1>
        <div class="z-box-wrap">${ytBoxHTML()}</div>
        <p class="z-fine alt">No link? <a href="#" id="upl">Upload a video file</a></p>
      </header>
    </main>
  </div>`;
  bindHeader(root); fillSide(root); sideCredits(root); sideJumps(root.firstElementChild);
  const input = bindYtBox(root);
  setTimeout(() => input.focus(), 60);
  return () => {};
}

// #/templates — every template; choosing one goes to the home prompt with it attached.
export function mountTemplates(root) {
  root.innerHTML = `<div class="landing z z-dash">
    ${sideHTML('templates')}
    <main class="z-dash-main">
      <div class="z-dash-in z-tpl-in">
        <header class="z-dash-head"><h1>Templates</h1></header>
        <p class="z-tpl-lead">Pick one and it is attached to your prompt. Say what your video is about and Zhorts builds it on the template's look, format and structure.</p>
        <div class="z-cards" id="tpl">${tplCards()}</div>
      </div>
    </main>
  </div>`;
  bindHeader(root); fillSide(root); sideCredits(root); sideJumps(root.firstElementChild);
  drawTplThumbs(root);
  const use = c => { sessionStorage.setItem(PICK, c.dataset.tpl); location.hash = '#/'; };
  const page = root.firstElementChild;
  page.addEventListener('click', e => { const c = e.target.closest('[data-tpl]'); if (c) use(c); });
  page.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-tpl]')) { e.preventDefault(); use(e.target); } });
  return () => {};
}
