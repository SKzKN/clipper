// Footer pages: #/youtube (YouTube creators), #/editors (video editors), #/pricing. Also the shared header/footer.
import { esc, toast, $, $$, bus } from './util.js';
import { IC, zMark, span, vidHTML, closingHTML, fitHeadlines, menuOver } from './site.js';
import { Live, DONE, LOUD, THREE, calm, takeVideo } from './take.js';
import { newProject, saveProjectNow, importFile, ASPECTS, STYLES, useBrand } from './store.js';
import { brandPillHTML, bindBrandPill, pickedBrand } from './brand-ui.js';
import { I, dropdown } from './ui.js';
import { chosenLook } from './ai.js';
import { cloudEnabled, user, signOut, creditsNow, refreshCredits, fmtCredits, billingEnabled, billing } from './cloud.js';
import { PIPELINES } from './config.js';
import { tr, lang, langHTML, dayOf } from './i18n.js';

// ------------------------------------------------------------------ shared chrome
export const IMPORT_IC = `<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>`;
// The one switch between the visitor pages and the signed-in home. Without accounts (running locally) projects live in this browser, so that counts as signed in.
export const isLoggedIn = () => (cloudEnabled ? !!user() : true);
// Header shared by every public page. `active` is the current page: styles | youtube | editors | pricing.
export function headerHTML(active = '') {
  const on = k => (k === active ? ' class="on" aria-current="page"' : '');
  const links = isLoggedIn()
    ? `<a href="#/templates">Templates</a><a href="#/styles"${on('styles')}>Styles</a><a href="#/projects">Projects</a><a href="#/pricing"${on('pricing')}>Pricing</a>`
    : `<a href="#/" data-scroll="how">How it works</a><a href="#/youtube"${on('youtube')}>For YouTubers</a><a href="#/editors"${on('editors')}>For editors</a><a href="#/pricing"${on('pricing')}>Pricing</a>`;
  // Narrow windows hide the links and Log in from the bar, so they live in a menu instead.
  const login = cloudEnabled && !user() ? `<a href="#/login" class="z-mnav-login">Log in</a>` : '';
  return `<header class="z-nav">
      <a class="z-brand" href="#/" aria-label="Zhorts home">${zMark(27)}<span>Zhorts</span></a>
      <nav class="z-navlinks" aria-label="Zhorts pages">${links}</nav>
      <div class="z-navright">${langHTML()}${accountHTML()}<button class="z-menu" type="button" aria-label="Menu" aria-expanded="false" aria-controls="z-mnav" data-menu>${IC.menu}</button></div>
      <div class="z-mnav" id="z-mnav" hidden>${links}${login}${langHTML()}</div>
    </header>`;
}
// Right side of the header: the account button when signed in, otherwise Log in and Get started.
export function accountHTML() {
  const u = cloudEnabled && user();
  if (u) return `<button class="avatar" data-account title="${esc(u.email || 'Account')}" aria-label="Account">${avatarInner(u)}</button>`;
  return `${cloudEnabled ? `<a class="z-login" href="#/login">Log in</a>` : ''}<button class="zb primary" type="button" data-start>Get started</button>`;
}
function creditsHTML(c) {
  if (!c) return `<div class="row"><span>AI credits</span><b>…</b></div>`;
  const pct = Math.max(0, Math.min(100, (Number(c.monthly) / Number(c.allowance || 1)) * 100));
  return `<div class="row"><span>AI credits · ${esc(c.plan_name || 'Free')}</span><b>${fmtCredits(c.total)}</b></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <small>${fmtCredits(c.monthly)} of ${fmtCredits(c.allowance)} monthly left${Number(c.extra) ? ` · ${fmtCredits(c.extra)} extra` : ''} · refills ${esc(dayOf(c.resets_on))}</small>`;
}
export function avatarInner(u) {
  const pic = u.user_metadata?.avatar_url;
  if (pic) return `<img src="${esc(pic)}" alt="" referrerpolicy="no-referrer">`;
  return esc((u.user_metadata?.full_name || u.email || '?').trim()[0].toUpperCase());
}
const SCROLL_KEY = 'zhorts.scrollTo';
// onStart: what "Get started" does on this page (the projects home focuses its prompt box).
export function bindHeader(root, { onStart } = {}) {
  // Go to a section of the home page: scroll if it is on this page, otherwise go home and scroll there.
  const goSection = id => {
    const el = root.querySelector('#' + id);
    if (el) el.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' });
    else if ((location.hash.replace(/^#/, '') || '/') === '/') { if (!isLoggedIn()) location.hash = '#/login'; } // the section belongs to the other home view
    else { sessionStorage.setItem(SCROLL_KEY, id); location.hash = '#/'; }
  };
  const menu = $('[data-menu]', root), mnav = $('#z-mnav', root);
  const setMenu = open => { if (!menu || !mnav) return; mnav.hidden = !open; menu.setAttribute('aria-expanded', String(open)); };
  if (menu) menu.onclick = () => setMenu(mnav.hidden);
  mnav?.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
  root.firstElementChild.addEventListener('pointerdown', e => { if (mnav && !mnav.hidden && !e.target.closest('.z-mnav, .z-menu')) setMenu(false); });
  root.firstElementChild.addEventListener('keydown', e => { if (e.key === 'Escape' && mnav && !mnav.hidden) { setMenu(false); menu.focus(); } });
  menuOver(root); fitHeadlines(root);
  root.querySelectorAll('[data-scroll]').forEach(a => (a.onclick = e => { e.preventDefault(); goSection(a.dataset.scroll); }));
  const acct = $('[data-account]', root);
  if (acct) acct.onclick = () => {
    const u = user();
    dropdown(acct, `<div class="acct-head"><span class="avatar">${avatarInner(u)}</span><div><b>${esc(u.user_metadata?.full_name || u.email.split('@')[0])}</b><small>${esc(u.email)}</small></div></div>
      <div class="acct-credits" id="acct-credits">${creditsHTML(creditsNow())}</div>
      <div class="sep"></div>
      <div class="it" data-go="projects">Your projects</div>
      <div class="it" data-go="pricing">Plans &amp; pricing</div>
      <div class="acct-lang"><span>Language</span>${langHTML()}</div>
      <div class="sep"></div>
      <div class="it" data-go="out">Log out</div>`, {
      align: acct.getBoundingClientRect().left < 320 ? 'left' : 'right', // in the workspace sidebar the menu opens to the right
      onMount(d, close) {
        refreshCredits().then(c => { const el = d.querySelector('#acct-credits'); if (el) el.innerHTML = creditsHTML(c); });
        d.querySelectorAll('[data-go]').forEach(it => (it.onclick = async () => {
          close();
          const g = it.dataset.go;
          if (g === 'projects') location.hash = '#/projects';
          else if (g === 'pricing') location.hash = '#/pricing';
          else { const { kept } = await signOut(); toast(kept ? `Logged out. ${kept === 1 ? 'One project has' : kept + ' projects have'} clips or changes that aren't in your account, so they stay on this computer. Log in here again to keep working on them.` : 'Logged out', kept ? 'info' : undefined, kept ? 9000 : undefined); }
        }));
      },
    });
  };
  root.querySelectorAll('[data-start]').forEach(b => (b.onclick = () => (onStart ? onStart() : (location.hash = '#/'))));
  // arriving on the home page from a section link elsewhere
  const pending = (location.hash.replace(/^#/, '') || '/') === '/' && sessionStorage.getItem(SCROLL_KEY);
  if (pending) { sessionStorage.removeItem(SCROLL_KEY); setTimeout(() => root.querySelector('#' + pending)?.scrollIntoView({ behavior: 'smooth' }), 150); }
}
export function footerHTML() {
  return `<footer class="z-foot"><div class="z-wrap">
    <div class="z-foot-a"><a class="z-brand" href="#/" aria-label="Zhorts home">${zMark(34)}<span>Zhorts</span></a><p>Vibe editing for short-form video.<br>Chat in, Shorts out.</p></div>
    <div><h3>Product</h3><a href="#/youtube">For YouTubers</a><a href="#/editors">For video editors</a><a href="#/styles">Styles</a><a href="#/pricing">Pricing</a><a href="#/projects">Your projects</a></div>
    <div><h3>Exports</h3><a href="#/editors">DaVinci Resolve (.fcpxml)</a><a href="#/editors">Premiere Pro (.xml)</a><a href="#/editors">EDL and OpenTimelineIO</a><a href="#/youtube">MP4 for Shorts, TikTok, Reels</a></div>
    <p class="z-foot-z"><span>© 2026 Zhorts</span><a href="#/privacy">Privacy</a><a href="#/terms">Terms</a></p>
  </div></footer>`;
}
// A list of the system behind a quiet label that shows only what is chosen. short: what to show for a choice, when its name in the list is longer.
export const pickHTML = (id, label, options, lead = '') => `<label class="zsel">${lead}<b></b><select id="${id}" aria-label="${label}">${options}</select></label>`;
const picked = sel => { const o = sel.selectedOptions[0], b = sel.parentElement.querySelector('b'); if (b && o) b.textContent = o.dataset.short || o.textContent; sel.parentElement.classList.toggle('set', !!sel.value); };
export function bindPicks(root) {
  const all = $$('.zsel > select', root); all.forEach(sel => { sel.addEventListener('change', () => picked(sel)); picked(sel); });
  Promise.resolve().then(() => all.forEach(picked)); // once more when the list is in the visitor's language
}
bus.on('lang', () => $$('.zsel > select').forEach(picked));
// The aspect-ratio list shows a small outlined rectangle in the chosen proportions.
const AR_BOX = { '9:16': [10, 17], '16:9': [17, 10], '1:1': [13, 13], '4:5': [12, 15] };
export const aspectHTML = keys => pickHTML('aspect', 'Aspect ratio', keys.map(k => `<option value="${k}" data-short="${k}">${k} ${ASPECTS[k].label.split(' ')[0]}</option>`).join(''), '<i class="ar" aria-hidden="true"></i>');
export function bindAspect(root) {
  const sel = root.querySelector('#aspect'), box = root.querySelector('.zsel .ar');
  if (!sel || !box) return;
  const upd = () => { const [w, h] = AR_BOX[sel.value] || AR_BOX['9:16']; box.style.width = w + 'px'; box.style.height = h + 'px'; };
  sel.addEventListener('change', upd); upd();
}
export const faqHTML = (title, items) => `<section class="z-faq z-wrap"><h2>${title}</h2><div>${items.map(([q, a], i) => `<details${i ? '' : ' open'}><summary><span>${q}</span><i aria-hidden="true"></i></summary><p>${a}</p></details>`).join('')}</div></section>`;
const rowsHTML = items => `<div class="z-rows">${items.map(([h, p, x = '']) => `<div><h3>${h}</h3><p>${p}</p>${x}</div>`).join('')}</div>`;

// ------------------------------------------------------------------ live previews (real engine)
// ------------------------------------------------------------------ project creation helper
async function startProject({ name, prompt, files = [], aspect = '9:16', style = '', source = null }) {
  const p = newProject(name || tr('Untitled short'));
  p.settings.aspect = aspect; if (style) p.settings.style = style;
  useBrand(p, pickedBrand(), style); p.own = { on: !style && !chosenLook(p) };
  if (source) p.source = source;
  const ids = [];
  for (const f of files) { try { ids.push((await importFile(p, f)).id); } catch (e) { toast(e.message, 'error'); } }
  saveProjectNow(p);
  localStorage.setItem('zhorts.pending.' + p.id, JSON.stringify({ text: prompt, attachments: ids }));
  location.hash = '#/p/' + p.id;
}

export const notStarted = e => { console.warn('not started', e); toast('This browser couldn’t start a new project (its storage may be full). Delete an old project and try again.', 'error', 8000); };

// ------------------------------------------------------------------ YouTube link helpers
export function youtubeId(url) {
  const m = String(url).trim().match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/i);
  return m ? m[1] : null;
}
async function youtubeInfo(id) {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}&format=json`);
    if (!r.ok) throw 0;
    const j = await r.json();
    return { title: j.title, author: j.author_name };
  } catch { return { title: null, author: null }; }
}

// ================================================================== #/youtube — YouTube creators
// The link box, shared by the public page and the signed-in one (mountYouTube in landing.js).
export const ytBoxHTML = () => `<div class="z-ytbox" id="ytbox">
          <div class="z-link">
            ${IC.link}
            <input id="yt" type="url" inputmode="url" autocomplete="off" spellcheck="false" aria-label="YouTube link" placeholder="Paste a YouTube link">
            <button class="zb primary" type="button" id="yt-go">Get my Shorts</button>
          </div>
          <div class="yt-preview" id="ytprev" hidden></div>
          <div class="yt-step" id="ytstep" hidden>
            <div class="yt-drop" id="ytdrop">
              <div><b>Last step: drop the original video file</b>
              <small>YouTube doesn't let apps download videos, so Zhorts cuts from your own copy. Find it in YouTube Studio → Content → ⋮ → Download.</small></div>
              <button class="zb md primary" type="button" id="ytpick">Choose file</button>
            </div>
            <div class="yt-step-alt">No file handy? <a href="#" id="ytdraft">Draft a Short from the title instead</a></div>
          </div>
          <div class="yt-tools">${brandPillHTML()}<button class="z-tool" type="button" id="upl">${IC.out}<span>Upload a video file</span></button></div>
          <input type="file" id="ytfile" accept="video/*" hidden>
        </div>`;
export const YT_LINK = 'zhorts.yt'; // a link (and what was asked) typed into the home prompt, carried over to the box
// → { input, off() }
export function bindYtBox(root) {
  const input = $('#yt', root), go = $('#yt-go', root), prev = $('#ytprev', root), step = $('#ytstep', root), fileIn = $('#ytfile', root), box = $('#ytbox', root);
  let vid = null, info = null, len = 30, style = '', infoReq = 0, ask = '';
  const shake = () => { box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); };
  for (const e of ['pointerdown', 'keydown', 'input']) $('.z-link', box).addEventListener(e, () => $('.z-link', box).classList.add('touched'));

  async function onLink() {
    const id = youtubeId(input.value);
    if (id === vid) return;
    vid = id; info = null; step.hidden = true;
    if (!id) { prev.hidden = true; return; }
    const req = ++infoReq;
    prev.hidden = false;
    prev.innerHTML = `<img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt=""><div class="yt-meta"><b class="sk">Loading video…</b><small></small>
      <div class="yt-opts"><span class="lbl">Length</span>${[15, 30, 60].map(s => `<button class="zchip ${s === len ? 'on' : ''}" type="button" data-len="${s}">${s}s</button>`).join('')}
      ${pickHTML('ytstyle', 'Style', `<option value="">Auto style</option>${Object.entries(STYLES).filter(([, s]) => s.kit && !s.kit.brand).map(([k, s]) => `<option value="${k}" ${k === style ? 'selected' : ''}>${s.name}</option>`).join('')}`, IC.look)}</div></div>`;
    bindPicks(prev);
    const i = await youtubeInfo(id);
    if (req !== infoReq) return;
    info = i;
    $('.yt-meta b', prev).textContent = i.title || 'YouTube video';
    $('.yt-meta b', prev).classList.remove('sk');
    $('.yt-meta small', prev).textContent = i.author ? `by ${i.author}` : `youtu.be/${id}`;
  }
  input.addEventListener('input', onLink);
  input.addEventListener('paste', () => setTimeout(onLink, 0));
  input.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
  prev.addEventListener('click', e => {
    const b = e.target.closest('[data-len]'); if (!b) return;
    len = +b.dataset.len; prev.querySelectorAll('[data-len]').forEach(x => x.classList.toggle('on', x === b));
  });
  prev.addEventListener('change', e => { if (e.target.id === 'ytstyle') style = e.target.value; });
  go.onclick = () => {
    if (!vid) { shake(); toast('Paste a YouTube link, like youtube.com/watch?v=… or youtu.be/…', 'error', 3200); input.focus(); return; }
    step.hidden = false;
  };
  const title = () => info?.title || tr('my YouTube video');
  const source = () => ({ type: 'youtube', id: vid, url: `https://www.youtube.com/watch?v=${vid}`, title: info?.title || null });
  async function fromFile(f) {
    if (!f) return;
    if (!f.type.startsWith('video/')) return toast('That isn\'t a video file', 'error');
    await startProject({ name: info?.title || f.name.replace(/\.\w+$/, ''), prompt: tr(`Make a ${len} second short from my clips${vid ? ` about "${title()}"` : ''}`) + (ask ? `. ${ask}` : ''), files: [f], style, source: vid ? source() : null }).catch(notStarted);
  }
  $('#ytpick', root).onclick = () => fileIn.click();
  fileIn.onchange = e => fromFile(e.target.files[0]);
  const drop = $('#ytdrop', root);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); fromFile(e.dataTransfer.files[0]); });
  $('#ytdraft', root).onclick = e => { e.preventDefault(); startProject({ name: info?.title || tr('YouTube short'), prompt: tr(`Make a ${len} second short about ${title()}`) + (ask ? `. ${ask}` : ''), style, source: source() }); };
  $('#upl', root).onclick = () => { vid = null; fileIn.click(); };
  const came = sessionStorage.getItem(YT_LINK);
  if (came) { sessionStorage.removeItem(YT_LINK); try { const c = JSON.parse(came); ask = c.ask || ''; input.value = c.url; onLink(); go.click(); } catch {} }
  return { input, off: bindBrandPill(root) };
}

// Three moments of a long video, and the Shorts made of them: x and w in % of its length.
const MOMENTS = [
  { x: 14, w: 10, at: '01:58', len: '0:30', t: 'A hook in the first second' },
  { x: 45, w: 9, at: '06:31', len: '0:24', t: 'Captions people actually read' },
  { x: 74, w: 11, at: '10:44', len: '0:41', t: 'Graphics that follow your words' },
];
const loud = i => { const a = Math.abs(Math.sin(i * .37) * Math.sin(i * .113 + 1) * 1.15), b = Math.abs(Math.sin(i * 1.71 + 2) * .55 + Math.sin(i * 4.3) * .45); return Math.min(1, .1 + .9 * (a * .55 + b * .45)); };
function drawWave(c, color, first = 0) { // the sound of the long video, bar by bar
  const d = Math.min(2, devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight, x = c.getContext('2d'); if (!W) return;
  c.width = W * d; c.height = H * d; x.scale(d, d); x.fillStyle = color;
  for (let i = 0, p = 0; p < W; i++, p += 9) { const h = Math.max(5, loud(i + first) * H * .94); x.beginPath(); x.roundRect(p, (H - h) / 2, 5, h, 2.5); x.fill(); }
}
const card = i => 4.8 + i * 30.8; // where the three Shorts stand, in % of the page's width; each is 28.8 wide (.z-drops)
const beams = () => `<svg class="z-beams" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="bm-run" gradientUnits="userSpaceOnUse" x1="0" x2="100" y1="0" y2="0"><stop stop-color="#5B8CFF"/><stop offset=".52" stop-color="#FF4F8B"/><stop offset="1" stop-color="#FF8A3D"/></linearGradient><linearGradient id="bm-calm" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="100"><stop class="to" stop-opacity="0"/><stop class="to" offset=".96"/></linearGradient></defs>${MOMENTS.map((m, i) => ['run', 'calm'].map(f => `<polygon points="${m.x},0 ${m.x + m.w},0 ${card(i) + 28.8},100 ${card(i)},100" fill="url(#bm-${f})"/>`).join('')).join('')}</svg>`;

export function mountCreators(root) {
  root.innerHTML = `<div class="landing z z-youtube">
    ${headerHTML('youtube')}
    <section class="z-yt">
      <div class="z-wrap z-yt-top"><h1 class="z-big">Turn your YouTube videos into Shorts</h1>
        <div class="z-yt-go"><p>Paste a link, add your copy of the video, then chat your way to a vertical Short with a hook, captions and graphics.</p>
          ${ytBoxHTML()}
          <p class="z-fine">Free to start, no editing skills needed.</p></div></div>
      <div class="z-film" role="img" aria-label="A 14 minute video with three moments picked out"><canvas></canvas>${MOMENTS.map(m => `<i style="left:${m.x}%;width:${m.w}%;${span(m.x, m.w)}"><canvas></canvas><u>${m.at}</u></i>`).join('')}<b class="z-head"></b></div>
      ${beams()}
      <div class="z-drops">${MOMENTS.map((m, i) => `<article>${vidHTML('drop' + i, 'A sample Short')}<div><b>${m.len}</b><span>from ${m.at}</span><h2>${m.t}</h2></div></article>`).join('')}</div>
    </section>

    <section class="z-wrap z-sec"><h2>From long video to Short in three steps</h2><div class="z-three">
      <article><div class="z-fig" aria-hidden="true"><span class="z-fl">${IC.link}<span>youtube.com/watch?v=…</span></span><span class="z-fl ink">${IC.plus}<span>your-video.mp4</span><small>14:32</small></span></div><h3>Paste your link</h3><p>Paste a video from your channel and add your copy of the file. Zhorts sets up a vertical 9:16 project around it.</p></article>
      <article><div class="z-fig" aria-hidden="true"><span class="z-bub me">Make the hook punchier</span><span class="z-bub me">Bold orange captions</span><span class="z-bub me">Cut it to 30 seconds</span></div><h3>Chat to make it yours</h3><p>Ask for changes like you’d text an editor.</p></article>
      <article><div class="z-fig z-trio" aria-hidden="true">${['Shorts', 'TikTok', 'Reels'].map((n, i) => `<span><canvas id="trio${i}"></canvas><small>${n}</small></span>`).join('')}</div><h3>Post everywhere</h3><p>Download a vertical MP4 ready for YouTube Shorts, TikTok and Instagram Reels.</p></article>
    </div></section>

    <section class="z-wrap z-sec-b"><div class="z-asker z-night"><div><h2>Edit by asking.<br>Like texting an editor.</h2><p>No timeline to learn. Press a request and watch the Short change.</p>
      <div class="z-thread" aria-live="polite"><div class="z-turns"></div></div><div class="z-quick"></div></div>${vidHTML('askvid', 'A sample Short that changes when you ask')}</div></section>

    <section class="z-wrap z-sec"><h2>Everything a Short needs, done for you</h2>
      ${rowsHTML([
        ['Hooks that stop the scroll', 'Every Short opens with a bold headline in the first second, so viewers know why to stay.'],
        ['Captions in your style', 'Bold pop, karaoke, minimal or neon, timed to the edit. Most people watch Shorts on mute.'],
        ['Vertical by default', 'Projects start in 9:16. Switch to 1:1 or 4:5 for feeds with a single message.'],
        ['Music when you want it', 'Ask for it and you get a music bed that matches the mood (chill, upbeat, epic, lo-fi) and ends with the cut.'],
        ['Every edit is a version', 'Try a bolder look without worry. Restore any earlier version in one click.'],
        ['Ready to post', 'Export an MP4 sized for Shorts, TikTok and Reels. No watermark on paid plans.'],
      ])}
    </section>
    ${faqHTML('Questions creators ask', [
      ['Do I need the original video file?', 'For now, yes. YouTube doesn’t let apps download videos, so you add your own copy. If you uploaded it, you can download it from YouTube Studio → Content → ⋮ → Download. No file handy? Zhorts can draft a Short from the video’s title while you find it.'],
      ['Can I use videos from other channels?', 'Only use videos you own or have permission to reuse. Zhorts is built for creators repurposing their own content.'],
      ['Do I need editing experience?', 'No. You describe what you want in plain words, like “shorter” or “add captions”, and Zhorts makes the edit. If you want more control, the Studio has a full timeline.'],
      ['Which platforms can I post to?', 'Any platform that takes vertical video: YouTube Shorts, TikTok, Instagram Reels and Facebook Reels. You download an MP4 and upload it wherever you like.'],
      ['How long can a Short be?', 'Anything from a few seconds up to 60 seconds. Just ask: “make it 20 seconds”.'],
    ])}
    ${closingHTML('Your next Short<br>is already filmed', 'Paste a link and add your copy of the video.', `<form class="z-link" id="yt2">${IC.link}<input type="url" inputmode="url" autocomplete="off" spellcheck="false" aria-label="YouTube link" placeholder="Paste a YouTube link"><button type="submit" class="zb primary">Get my Shorts</button></form>`)}
    ${footerHTML()}
  </div>`;

  const page = root.firstElementChild, { input, off } = bindYtBox(root);
  const toTop = () => { page.scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' }); input.focus({ preventScroll: true }); };
  bindHeader(root, { onStart: toTop });
  // the box at the end of the page hands its link to the one at the top, where the rest of the steps are
  const again = $('#yt2', root), last = $('input', again);
  again.noValidate = true; for (const e of ['pointerdown', 'keydown', 'input']) again.addEventListener(e, () => again.classList.add('touched'));
  again.addEventListener('submit', e => { e.preventDefault(); if (last.value.trim()) { input.value = last.value.trim(); input.dispatchEvent(new Event('input')); last.value = ''; } toTop(); $('#yt-go', root).click(); });
  setTimeout(() => input.focus({ preventScroll: true }), 60);

  const film = $('.z-film', root), wave = () => { drawWave($(':scope > canvas', film), '#8E8E98'); film.querySelectorAll('i').forEach((s, i) => drawWave($('canvas', s), '#0b0b0d', Math.round(film.clientWidth * MOMENTS[i].x / 900))); };
  wave(); const sized = new ResizeObserver(wave); sized.observe(film);
  MOMENTS.forEach((m, i) => takeVideo($('#drop' + i, root), { ...THREE[i], from: 1.6 }));
  [0, 1, 2].forEach(i => takeVideo($('#trio' + i, root), { on: DONE, fps: 24, from: 2 }));
  takeVideo($('#endvid', root), { on: DONE });
  const undo = askDemo(root);
  return () => { off(); sized.disconnect(); undo(); Live.clear(root); };
}

// A sample Short that really changes when you ask: the button, what it says for you, what is done, and what Zhorts answers.
const secs = s => `0:${String(Math.round(s)).padStart(2, '0')}`;
const ASKS = [
  ['Draw what I say', 'Draw what I say', v => { v.set('draw', 1); v.to(1, .9); return 'Your week now fills up as you talk.'; }],
  ['Orange captions', 'Bold orange captions, a bit bigger', v => { v.set('caps', 1); v.st.look = LOUD; v.to(1); return 'Captions are orange and larger.'; }],
  ['Shorter', 'Make it shorter', v => { const was = v.it.total; v.set('short', 1); v.to(1); return v.it.total < was - .1 ? `Cut from ${secs(was)} to ${secs(v.it.total)}. The point still lands.` : 'This is as short as it gets without losing the point.'; }],
  ['Add a title', 'Add a title', v => { v.set('hook', 1); v.to(1); return 'It opens with your point, from the first frame.'; }],
];
function askDemo(root) {
  const thread = $('.z-thread', root), turns = $('.z-turns', root), quick = $('.z-quick', root), timers = [];
  const v = takeVideo($('#askvid', root), { on: { cut: 1, caps: 1 } });
  const say = (who, text) => { const b = document.createElement('div'); b.className = 'z-bub ' + who; b.innerHTML = who === 'me' ? esc(text) : `${zMark(18)}<span>${text}</span>`; turns.append(b); thread.scrollTop = 0; return b; };
  say('me', 'Turn this into a Short. Skip the ums.'); say('says', 'Done. The pauses are gone, so it went from 0:18 to 0:10. Captions are on.');
  quick.innerHTML = ASKS.map(([t], i) => `<button type="button" data-ask="${i}">${t}</button>`).join('');
  quick.addEventListener('click', e => {
    const b = e.target.closest('[data-ask]'); if (!b) return; const [, q, act] = ASKS[+b.dataset.ask];
    say('me', q); const answer = say('says', '<i class="z-dots3"><b></b><b></b><b></b></i>');
    timers.push(setTimeout(() => { $('span', answer).textContent = act(v); thread.scrollTop = 0; }, calm.matches ? 0 : 620));
  });
  return () => timers.forEach(clearTimeout);
}

// ================================================================== #/editors — video editors
// Studio as it is today, small: the same Short as elsewhere on the site, on its timeline. Times are in seconds of its 10.
const TRACKS = [
  ['V3', 'Captions', 'cap', [[0, 1.1, 'Most people'], [1.1, 1.1, 'plan their week'], [2.2, .9, 'backwards'], [3.2, 1.2, 'They start with'], [4.4, 1, 'meetings and'], [5.4, 1, 'hope for time'], [6.5, 1.3, 'Block two hours'], [7.8, 1.2, 'for the real'], [9, 1, 'work first']]],
  ['V2', 'Titles', 'ttl', [[0, 10, 'Your week is backwards']]],
  ['V1', 'Video 1', 'vid', [[0, 3.1, 'your-take.mp4'], [3.15, 3.25, 'your-take.mp4'], [6.45, 3.55, 'your-take.mp4']]],
  ['A1', 'Audio 1', 'aud', [[0, 3.1, ''], [3.15, 3.25, ''], [6.45, 3.55, '']]],
];
const studioHTML = () => `<div class="z-studio" role="img" aria-label="Zhorts Studio with a chat panel, a viewer, an inspector and a timeline">
        <div class="zs-top"><span class="b">${zMark(18)}<b>Zhorts</b><span>Studio</span></span><span class="t">Your week is backwards · Vertical 9:16 · 30p</span><span class="btns"><span class="on">Ask Zhorts</span><span class="x">Export</span></span></div>
        <div class="zs-mid">
          <div class="zs-ai"><span class="zs-h">Ask Zhorts</span>
            <div class="u">Cut the pauses and add captions</div><div>Done. 8 seconds shorter.</div><div class="l"><span>Cut 3 parts from your clip</span><span>Captions on</span></div>
            <div class="u">Draw what I say</div><div>Your week now fills up as you talk.</div><div class="l"><span>Added a moving graphic</span></div></div>
          <div class="zs-view"><div class="zs-stage"><canvas id="stvid"></canvas></div><div class="tc z-num"><span>00:00:10:00</span><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg><b id="mstc">00:00:00:00</b></div></div>
          <div class="zs-insp"><span class="zs-h">Inspector</span>${['Zoom', 'Position', 'Rotation', 'Opacity', 'Exposure', 'Saturation'].map((n, i) => `<div><span>${n}</span><i style="--v:${[55, 40, 50, 100, 62, 70][i]}%"></i></div>`).join('')}</div>
        </div>
        <div class="zs-tl z-num"><div class="names">${TRACKS.map(([k, n]) => `<span><b>${k}</b><em>${n}</em></span>`).join('')}</div>
          <div class="lanes"><div class="ruler">${[0, 2, 4, 6, 8].map(s => `<span>00:00:0${s}</span>`).join('')}</div>${TRACKS.map(([, , c, parts]) => `<div class="lane">${parts.map(([at, d, t]) => `<b class="${c}" style="left:${at * 10}%;width:calc(${d * 10}% - 2px)">${t}</b>`).join('')}</div>`).join('')}<span class="ph" id="msph"></span></div></div>
      </div>`;

export function mountEditors(root) {
  const files = [];
  root.innerHTML = `<div class="landing z z-editors">
    ${headerHTML('editors')}
    <section class="z-edt z-night"><div class="z-wrap z-edt-top"><h1 class="z-big">Don’t just edit.<br>Vibe edit.</h1>
        <div><p>Describe the cut. Zhorts builds the timeline in seconds. Fine-tune it in a pro Studio, or send it straight to DaVinci Resolve and Premiere Pro.</p>
          <div class="z-box" id="pb">
            <div class="attach-list" id="atts"></div>
            <textarea id="prompt" rows="2" aria-label="Describe the edit" placeholder="Describe the edit… e.g. “30 second promo from my clips, punchy cuts, teal and orange”"></textarea>
            <div class="z-box-actions">
              <button class="z-tool z-add" type="button" title="Attach clips, photos or audio" data-attach>${IC.plus}<span>Add clips</span></button>
              ${aspectHTML(['16:9', '9:16', '1:1', '4:5'])}
              <button class="zb primary z-make" type="button" id="go"><span class="w">Build the timeline</span><span class="n">Build it</span>${IC.right}</button>
            </div>
            <input type="file" id="file" multiple accept="video/*,image/*,audio/*" hidden>
          </div></div></div>
      <div class="z-wrap">${studioHTML()}</div>
    </section>

    <section class="z-swap"><div class="z-wrap"><h2>Skip the busywork. Keep the craft.</h2><ul>${[
      ['Scrub through every clip', 'Describe the edit in one sentence'], ['Drag shots onto the timeline one by one', 'Get a full timeline with titles, captions and graphics'], ['Hand-place every title and caption', 'Refine by chatting: “faster”, “warmer”, “swap shot 3”'],
      ['Hunt for music and trim it to length', 'Fine-tune frame by frame in Studio'], ['Re-cut for 9:16, 1:1 and 16:9', 'Change aspect ratio with one prompt'],
    ].map(([was, now]) => `<li><s>${was}</s><b>${now}</b></li>`).join('')}</ul></div></section>

    <section class="z-wrap z-sec"><div class="z-split"><h2>The speed of AI. The control of an NLE.</h2><p>Zhorts isn’t a black box. Every prompt becomes clips, keyframes and grades on a timeline you can grab and change.</p></div>
      ${rowsHTML([
        ['A proper timeline', 'Video, title, caption, audio and music tracks. Blade, ripple trim, snapping, linked A/V, markers and keyframes.'],
        ['Shortcuts you already know', 'Resolve-style keys, so your hands already know where to go.', `<span class="z-keys" role="img" aria-label="J, K, L, A, B, T, N, M and Command B">${['J', 'K', 'L', 'A', 'B', 'T', 'N', 'M', '⌘B'].map(k => `<kbd>${k}</kbd>`).join('')}</span>`],
        ['Ask Zhorts, right in Studio', 'A chat panel beside the timeline. Select a clip and ask for a change, or hide the panel with ⌘/.'],
        ['Grade by asking', '“Teal and orange”, “warmer”, “more contrast”. Looks apply per clip or to the whole edit.'],
        ['Every prompt is a version', 'Try a wild idea, then restore the last good cut in one click. Full undo history too.'],
        ['Your media stays with you', 'Footage is processed in your browser. Only your text prompts go to the AI.'],
      ])}
    </section>

    <section class="z-files z-night"><div class="z-wrap"><div class="z-split"><h2>Finish where you always finish</h2><p>Export the timeline, not just a video. Clips, titles and cuts land on the right tracks in your NLE.</p></div>
      <ul>${[['.fcpxml', 'DaVinci Resolve', 'Spine edit with connected titles and audio lanes.'], ['.xml', 'Premiere Pro', 'Sequence with clip items and text generators.'], ['.edl', 'Any NLE', 'CMX3600 edit list with transitions noted.'], ['.otio', 'Pipelines', 'OpenTimelineIO for custom tools and scripts.']].map(([file, app, what]) => `<li><code>${file}</code><b>${app}</b><span>${what}</span></li>`).join('')}</ul></div></section>
    ${faqHTML('Questions editors ask', [
      ['Does this replace my NLE?', 'No. Zhorts gets you to a strong first cut fast. Finish it in Zhorts Studio, or export the timeline and keep going in DaVinci Resolve or Premiere Pro.'],
      ['What comes across when I export a timeline?', 'Your cuts, clip timing, titles, captions and music land on matching tracks. Media is linked by file name, so you relink once after import. AI-generated scenes arrive as editable text titles.'],
      ['Can I bring my own footage?', 'Yes. Drop video, photos and audio into a prompt or the media pool. Ask for “a 30 second promo from my clips” and Zhorts cuts them together.'],
      ['Which AI does it use?', 'Connect your Claude API key for open-ended prompts and real scripts. Without a key, a built-in editing engine handles common requests offline.'],
    ])}
    ${closingHTML('Your first cut,<br>before your<br>coffee cools', 'Describe the edit and watch the timeline build itself.', 'Start vibe editing')}
    ${footerHTML()}
  </div>`;

  const page = root.firstElementChild, ta = $('#prompt', root), go = $('#go', root), pb = $('#pb', root);
  bindHeader(root, { onStart: () => { page.scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' }); pb.classList.add('touched'); ta.focus({ preventScroll: true }); } });
  const upd = () => { ta.style.height = 'auto'; ta.style.height = Math.min(240, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', upd);
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!go.disabled) create(); } });
  for (const e of ['pointerdown', 'keydown', 'input']) pb.addEventListener(e, () => pb.classList.add('touched'));
  const renderAtts = () => {
    $('#atts', root).innerHTML = files.map((f, i) => `<div class="attach">${f.type.startsWith('image') ? `<img src="${URL.createObjectURL(f)}" alt="">` : `<div class="ph">${f.type.startsWith('audio') ? I.music : I.play}</div>`}<span>${esc(f.name)}</span><button type="button" data-rm="${i}" aria-label="Remove ${esc(f.name)}">${IC.x}</button></div>`).join('');
    upd();
  };
  const addFiles = list => { for (const f of list) if (/^(video|image|audio)\//.test(f.type)) files.push(f); renderAtts(); };
  $('[data-attach]', root).onclick = () => $('#file', root).click();
  $('#file', root).onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  $('#atts', root).onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { files.splice(+b.dataset.rm, 1); renderAtts(); } };
  pb.addEventListener('dragover', e => { e.preventDefault(); pb.classList.add('dragging'); });
  pb.addEventListener('dragleave', e => { if (!pb.contains(e.relatedTarget)) pb.classList.remove('dragging'); });
  pb.addEventListener('drop', e => { e.preventDefault(); pb.classList.remove('dragging'); addFiles(e.dataTransfer.files); });
  function create() {
    if (!ta.value.trim() && !files.length) { pb.classList.add('touched'); return ta.focus(); }
    go.disabled = true;
    const text = ta.value.trim() || tr('Make a short from my clips');
    startProject({ name: tr('Untitled edit'), prompt: text, files, aspect: $('#aspect', root).value }).catch(e => { go.disabled = false; notStarted(e); });
  }
  go.onclick = create;
  bindAspect(root); bindPicks(root); upd();

  // the playhead and the clock of the small Studio follow its viewer
  const ph = $('#msph', root), tc = $('#mstc', root), two = n => String(Math.floor(n)).padStart(2, '0');
  takeVideo($('#stvid', root), { on: DONE, time: (it, i, t) => { ph.style.left = (t / it.total * 100).toFixed(2) + '%'; tc.textContent = `00:00:${two(t)}:${two((t % 1) * 30)}`; } });
  takeVideo($('#endvid', root), { on: DONE });
  return () => Live.clear(root);
}

// ================================================================== #/pricing
// Only what the app really does today. Every plan has the same editor; plans differ by AI credits and Zhorts Max (credit_plans in
// supabase/migrations/0002_credits.sql). Prices come from Stripe (supabase/functions/billing); until paid plans are open
// the page says "Coming soon" and shows no price.
const PLANS = [
  { key: 'free', name: 'Free', credits: 100, blurb: 'Try vibe editing on your own videos.', cta: 'Start for free', feats: ['100 AI credits per month', 'Everything in the editor, below'] },
  { key: 'creator', name: 'Creator', credits: 2500, blurb: 'For YouTubers turning videos into Shorts every week.', feats: ['2,500 AI credits per month', 'Zhorts Max, our strongest model', 'Everything in Free'] },
  { key: 'pro', name: 'Pro', credits: 4500, blurb: 'For editors who vibe edit and finish in their NLE.', feats: ['4,500 AI credits per month', 'Zhorts Max, our strongest model', 'Everything in Free'] },
  { key: 'team', name: 'Teams', credits: Infinity, blurb: 'For agencies and channels with a crew.', feats: ['Pooled AI credits for the team', 'Everything in Pro'] },
];
const INCLUDED = [
  'Chat editing and the Studio timeline',
  'Upload your own clips, photos and audio',
  'All caption styles, looks and music',
  'Version history: restore any earlier cut',
  '1080p MP4 export for Shorts, TikTok and Reels',
  'Timeline export to Resolve, Premiere, EDL and OTIO',
  'Projects saved to your account',
  'Hand projects to a client with a link',
];

const WHEN = 'When can I upgrade?';
const money = p => new Intl.NumberFormat(lang() === 'en' ? 'en-US' : lang(), { style: 'currency', currency: p.currency, minimumFractionDigits: p.amount % 100 ? 2 : 0 }).format(p.amount / 100);

const OPEN_LEAD = 'Start for free. Upgrade when you need more AI credits, and cancel any time.', SOON_LEAD = 'Start for free. Paid plans with more AI credits are coming soon.';
export function mountPricing(root) {
  root.innerHTML = `<div class="landing z z-pricing">
    ${headerHTML('pricing')}
    <section class="z-prc"><div class="z-wrap">
      <div class="z-finder"><h1 class="z-big">How many Shorts a&nbsp;month?</h1><output id="much" for="howmany"></output>
        <input type="range" id="howmany" min="1" max="120" value="12" aria-label="Shorts a month">
        <div class="z-fit"><div class="z-seg" role="group" aria-label="AI model">${PIPELINES.map((m, i) => `<button type="button" data-model="${i}" aria-pressed="${!i}">${m.name}</button>`).join('')}</div><p aria-live="polite"><span></span> <b></b></p></div></div>
      <div class="z-plans" id="plans"></div>
      <p class="z-tax"><span id="plans-lead">${billingEnabled ? OPEN_LEAD : SOON_LEAD}</span> <span id="plans-tax" hidden>Prices are in US dollars, plus tax where it applies (VAT or sales tax, depending on where you live). You see the total before you pay.</span></p>
    </div></section>

    <section class="z-wrap z-sec"><h2>Every plan includes</h2><ul class="z-inc">${INCLUDED.map(f => `<li>${IC.check}<span>${f}</span></li>`).join('')}</ul></section>
    ${faqHTML('Billing questions', [
      ['What are AI credits?', 'Every time the AI edits your video it uses a few credits, depending on how much it reads and writes. A video where someone talks is drawn from scratch, so a longer one takes more. With Zhorts Lite, a new Short of 40 seconds takes about 40 credits and a small change 3–9. Zhorts Pro and Zhorts Max use stronger AI for the design, so they take more. Zhorts Max comes with the paid plans. You can see the cost under each reply. The built-in editor (no AI) is always free.'],
      ['What happens when I run out of credits?', 'Editing keeps working with the built-in engine, and you can still change anything by hand in Studio. Your monthly credits refill on the 1st.'],
      [WHEN, 'Paid plans aren’t open yet. Everyone is on Free for now. We’ll show the prices here when they open.'],
      ['Can I use my own Claude API key?', 'Yes. Add it under Settings in the editor. Your key is stored only in your browser and sent straight to Anthropic.'],
      ['What happens to unused credits?', 'Monthly credits reset at the start of each month and don’t roll over.'],
    ])}
    ${closingHTML('Make your first<br>Short free', 'No credit card needed.', 'Get started')}
    ${footerHTML()}
  </div>`;

  bindHeader(root); takeVideo($('#endvid', root), { on: DONE });
  let offer = null;   // { plan: { amount, currency } } once paid plans are open for this visitor
  let busy = '';      // the plan (or 'portal') whose Stripe page is being opened
  let gone = false;
  let waiting = billingEnabled; // asking Stripe for the prices
  let fits = 'free';  // the plan that covers what the slider says
  const button = p => {
    const c = user() && creditsNow(), sub = c?.subscription;
    if (p.key === 'free') return c?.plan && c.plan !== 'free' ? '' : `<a class="zb full primary" href="${user() ? '#/' : '#/login'}">${p.cta}</a>`;
    if (!offer?.[p.key]) return `<span class="zb full soon" aria-disabled="true">${waiting && p.key !== 'team' ? 'Loading…' : 'Coming soon'}</span>`;
    const mine = sub && c.plan === p.key;
    const set = mine || (sub?.next === p.key); // current, or already chosen for the next period
    const label = busy === p.key ? 'Opening Stripe…' : set ? 'Manage billing' : sub ? `Switch to ${p.name}` : `Get ${p.name}`;
    return `<button type="button" class="zb full${set ? ' line' : ' primary'}" data-plan="${p.key}"${busy ? ' disabled' : ''}>${label}</button>`;
  };
  const note = p => {
    const c = user() && creditsNow();
    if (c?.subscription?.next === p.key) return `<span class="renews">Starts ${esc(dayOf(c.resets_on))}</span>`;
    if (!c?.subscription || c.plan !== p.key) return '';
    if (c.subscription.status === 'past_due') return '<span class="renews warn">Your last payment didn’t go through. Update your card under Manage billing.</span>';
    const next = PLANS.find(x => x.key === c.subscription.next);
    return `<span class="renews">Your plan · ${next ? `switches to ${next.name} on` : c.subscription.ends ? 'ends' : 'renews'} ${esc(dayOf(c.resets_on))}</span>`;
  };
  const render = () => {
    if (gone) return;
    $('#plans', root).innerHTML = PLANS.map(p => `<article class="z-plan${p.key === fits ? ' fits' : ''}" data-key="${p.key}"><h2>${p.name}</h2>
        ${offer ? `<p class="z-pr">${offer[p.key] ? `<b>${money(offer[p.key])}</b> a month + tax` : p.key === 'free' ? `<b>${money({ amount: 0, currency: Object.values(offer)[0]?.currency || 'usd' })}</b>` : ''}</p>${note(p)}` : waiting ? `<p class="z-pr">${p.key === 'team' ? '' : '<b>&nbsp;</b>'}</p>` : ''/* the prices have their place before they are there */}
        <p>${p.blurb}</p><ul>${p.feats.map(f => `<li>${IC.check}<span>${f}</span></li>`).join('')}</ul>${button(p)}
      </article>`).join('');
  };
  // how many Shorts, with which model: what that takes, and which plan covers it
  const many = $('#howmany', root), says = $('.z-fit p', root); let model = 0;
  const count = () => {
    const n = +many.value, m = PIPELINES[model], c = n * m.short, plan = PLANS.find(p => c <= p.credits && !(m.paid && p.key === 'free')), num = new Intl.NumberFormat(lang() === 'en' ? 'en-US' : lang()).format(c);
    many.style.setProperty('--v', (n - 1) / 119 * 100 + '%'); $('#much', root).textContent = n;
    says.firstElementChild.textContent = n > 1 ? `${n} Shorts of 40 seconds with ${m.name} take about ${num} credits.` : `One Short of 40 seconds with ${m.name} takes about ${num} credits.`;
    says.lastElementChild.textContent = plan.key === 'team' ? 'That is more than one plan holds in a month.' : plan.key === 'free' ? 'Free covers it.' : `${plan.name} covers it.`;
    if (plan.key !== fits) { fits = plan.key; root.querySelectorAll('[data-key]').forEach(a => a.classList.toggle('fits', a.dataset.key === fits)); }
  };
  many.addEventListener('input', count);
  root.querySelectorAll('[data-model]').forEach(b => (b.onclick = () => { model = +b.dataset.model; root.querySelectorAll('[data-model]').forEach(x => x.setAttribute('aria-pressed', x === b)); count(); }));
  render(); count();
  if (!billingEnabled) return () => { gone = true; Live.clear(root); };

  const load = async () => {
    const back = new URLSearchParams(location.hash.split('?')[1] || '').get('billing'); // returning from Stripe
    const { open, plans } = await billing('plans');
    if (gone) return;
    if (!open) { waiting = false; $('#plans-lead', root).textContent = SOON_LEAD; return render(); }
    if (back && user()) await billing('sync').catch(() => {}); // don't wait for the webhook
    if (user()) await refreshCredits();
    if (gone) return;
    if (back) history.replaceState(null, '', '#/pricing'); // only now: the page is mounted twice while signing in, and the second one needs it too
    offer = plans; waiting = false;
    $('#plans-lead', root).textContent = OPEN_LEAD; $('#plans-tax', root).hidden = false;
    root.querySelectorAll('.z-faq details, details').forEach(d => { if ([WHEN, tr(WHEN)].some(w => d.querySelector('summary')?.textContent.trim().startsWith(w))) d.remove(); });
    render();
    if (back === 'paid') creditsNow()?.subscription ? toast(`You’re on ${creditsNow().plan_name} now. Your credits are ready.`, 'ok', 5000) : toast('Stripe is still confirming your payment. Your credits will show up here in a minute.', 'info', 6000);
  };
  load().catch(e => { console.warn('billing', e.message); waiting = false; render(); });
  root.firstElementChild.addEventListener('click', async e => {
    const b = e.target.closest('[data-plan]'); if (!b || busy || gone) return;
    if (!user()) { location.hash = '#/login'; return; }
    busy = b.dataset.plan; render();
    try {
      const { url } = await billing(creditsNow()?.subscription ? 'portal' : 'checkout', { plan: b.dataset.plan });
      location.href = url;
    } catch (err) { busy = ''; render(); toast(err.message, 'error', 5000); }
  });
  const shown = e => { if (e.persisted) { busy = ''; render(); } }; // back button from Stripe
  addEventListener('pageshow', shown);
  return () => { gone = true; removeEventListener('pageshow', shown); Live.clear(root); };
}
