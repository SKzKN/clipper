// Footer pages: #/youtube (YouTube creators), #/editors (video editors), #/pricing. Also the shared header/footer.
import { LOGO_SVG, WORDMARK, esc, toast, $ } from './util.js';
import { newProject, saveProjectNow, importFile, STYLES } from './store.js';
import { I, openSettings, dropdown } from './ui.js';
import { cloudEnabled, user, signOut, creditsNow, refreshCredits, fmtCredits } from './cloud.js';
import { Engine } from './engine.js';
import { localPlan, applyOps } from './ai.js';

// ------------------------------------------------------------------ shared chrome
const check = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

const KEY_IC = `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9"/><path d="M16 7l3 3"/></svg>`;
export const IMPORT_IC = `<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>`;
// The one switch between the visitor pages and the signed-in home. Without accounts (running locally) projects live in this browser, so that counts as signed in.
export const isLoggedIn = () => (cloudEnabled ? !!user() : true);
// Header shared by every public page. `active` is the current page: youtube | editors | pricing.
export function headerHTML(active = '') {
  const on = k => (k === active ? ' class="on"' : '');
  const links = isLoggedIn()
    ? `<a href="#/" data-scroll="templates">Templates</a><a href="#/" data-scroll="projects">Projects</a><a href="#/pricing"${on('pricing')}>Pricing</a>`
    : `<a href="#/" data-scroll="how">How it works</a><a href="#/youtube"${on('youtube')}>For YouTubers</a><a href="#/editors"${on('editors')}>For editors</a><a href="#/pricing"${on('pricing')}>Pricing</a>`;
  return `<nav class="z-nav">
      <a class="z-brand" href="#/" aria-label="Zhorts home">${LOGO_SVG(26)}${WORDMARK}</a>
      <div class="z-navlinks">${links}</div>
      <div class="z-navright"><button class="zb text" type="button" data-settings>${KEY_IC}<span class="z-keylabel">Connect Claude</span></button>${accountHTML()}</div>
    </nav>`;
}
// Right side of the header: the account button when signed in, otherwise Log in and Get started.
function accountHTML() {
  const u = cloudEnabled && user();
  if (u) return `<button class="avatar" data-account title="${esc(u.email || 'Account')}" aria-label="Account">${avatarInner(u)}</button>`;
  return `${cloudEnabled ? `<a class="z-login" href="#/login">Log in</a>` : ''}<button class="zb primary nav" type="button" data-start>Get started</button>`;
}
function creditsHTML(c) {
  if (!c) return `<div class="row"><span>AI credits</span><b>…</b></div>`;
  const pct = Math.max(0, Math.min(100, (Number(c.monthly) / Number(c.allowance || 1)) * 100));
  return `<div class="row"><span>AI credits · ${esc(c.plan_name || 'Free')}</span><b>${fmtCredits(c.total)}</b></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <small>${fmtCredits(c.monthly)} of ${fmtCredits(c.allowance)} monthly left${Number(c.extra) ? ` · ${fmtCredits(c.extra)} extra` : ''} · refills ${esc(c.resets_on)}</small>`;
}
function avatarInner(u) {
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
    if (el) el.scrollIntoView({ behavior: 'smooth' });
    else if ((location.hash.replace(/^#/, '') || '/') === '/') { if (!isLoggedIn()) location.hash = '#/login'; } // the section belongs to the other home view
    else { sessionStorage.setItem(SCROLL_KEY, id); location.hash = '#/'; }
  };
  root.querySelectorAll('[data-scroll]').forEach(a => (a.onclick = e => { e.preventDefault(); goSection(a.dataset.scroll); }));
  const st = $('[data-settings]', root); if (st) st.onclick = openSettings;
  const acct = $('[data-account]', root);
  if (acct) acct.onclick = () => {
    const u = user();
    dropdown(acct, `<div class="acct-head">${avatarInner(u)}<div><b>${esc(u.user_metadata?.full_name || u.email.split('@')[0])}</b><small>${esc(u.email)}</small></div></div>
      <div class="acct-credits" id="acct-credits">${creditsHTML(creditsNow())}</div>
      <div class="sep"></div>
      <div class="it" data-go="projects">Your projects</div>
      <div class="it" data-go="pricing">Plans &amp; pricing</div>
      <div class="sep"></div>
      <div class="it" data-go="out">Log out</div>`, {
      onMount(d, close) {
        refreshCredits().then(c => { const el = d.querySelector('#acct-credits'); if (el) el.innerHTML = creditsHTML(c); });
        d.querySelectorAll('[data-go]').forEach(it => (it.onclick = async () => {
          close();
          const g = it.dataset.go;
          if (g === 'projects') goSection('projects');
          else if (g === 'pricing') location.hash = '#/pricing';
          else { await signOut(); toast('Logged out'); }
        }));
      },
    });
  };
  const start = $('[data-start]', root); if (start) start.onclick = () => (onStart ? onStart() : (location.hash = '#/'));
  // arriving on the home page from a section link elsewhere
  const pending = (location.hash.replace(/^#/, '') || '/') === '/' && sessionStorage.getItem(SCROLL_KEY);
  if (pending) { sessionStorage.removeItem(SCROLL_KEY); setTimeout(() => root.querySelector('#' + pending)?.scrollIntoView({ behavior: 'smooth' }), 150); }
}
export function footerHTML() {
  return `<footer class="z-foot">
    <div class="z-foot-in">
      <div><a class="z-brand" href="#/" aria-label="Zhorts home">${LOGO_SVG(26)}${WORDMARK}</a><p>Vibe editing for short-form video.<br>Chat in, Shorts out.</p></div>
      <div><h4>Product</h4><a href="#/youtube">For YouTubers</a><a href="#/editors">For video editors</a><a href="#/pricing">Pricing</a><a href="#/" data-scroll="projects">Your projects</a></div>
      <div><h4>Exports</h4><a href="#/editors">DaVinci Resolve (.fcpxml)</a><a href="#/editors">Premiere Pro (.xml)</a><a href="#/editors">EDL and OpenTimelineIO</a><a href="#/youtube">MP4 for Shorts, TikTok, Reels</a></div>
    </div>
    <div class="z-foot-bot">© 2026 Zhorts</div>
  </footer>`;
}
// The aspect-ratio pill shows a small outlined rectangle in the chosen proportions.
const AR_BOX = { '9:16': [9, 16], '16:9': [16, 9], '1:1': [12, 12], '4:5': [11, 14] };
export function bindAspect(root) {
  const sel = root.querySelector('#aspect'), box = root.querySelector('.zsel .ar');
  if (!sel || !box) return;
  const upd = () => { const [w, h] = AR_BOX[sel.value] || AR_BOX['9:16']; box.style.width = w + 'px'; box.style.height = h + 'px'; };
  sel.addEventListener('change', upd); upd();
}
const faqHTML = (title, items) => `<div class="z-faq"><h2 class="z-h2">${title}</h2><div class="z-faq-list">${items.map(([q, a], i) => `<details${i ? '' : ' open'}><summary><span>${q}</span><span class="plus" aria-hidden="true">+</span></summary><p>${a}</p></details>`).join('')}</div></div>`;
const rowsHTML = items => `<div class="z-rows">${items.map(([h, p, extra]) => `<div><h3>${h}</h3><p>${p}${extra || ''}</p></div>`).join('')}</div>`;
const LINK_IC = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>`;

// ------------------------------------------------------------------ live previews (real engine)
const SAMPLES = {
  podcast: { title: 'Podcast clip', prompt: 'Make a 15 second short about why most people quit the gym in January', style: 'lib_booth', aspect: '9:16' },
  tutorial: { title: 'Tutorial', prompt: 'Make a 15 second short with 3 tips for better phone photos', style: 'lib_chalkboard', aspect: '9:16' },
  vlog: { title: 'Vlog', prompt: 'Make a 15 second cinematic short about a sunrise hike in the Alps', style: 'lib_daily', aspect: '9:16' },
  story: { title: 'Story', prompt: 'Make a 15 second documentary short about the history of the vinyl record', style: 'lib_broadsheet', aspect: '9:16' },
  travel: { title: 'Travel', prompt: 'Cinematic travel recap about three days in Lisbon', style: 'lib_field_notes', aspect: '16:9' },
};
function buildSample(key) {
  const s = SAMPLES[key];
  const p = newProject(s.title); p.settings.style = s.style; p.settings.aspect = s.aspect;
  applyOps(p, localPlan(p, s.prompt).ops.map(o => (o.op === 'generate' ? { ...o, style: s.style, aspect: s.aspect } : o)));
  return p;
}
// One engine renders every preview canvas on the page; stops when the page unmounts.
function livePreviews(root, onFrame) {
  const eng = new Engine();
  const items = [...root.querySelectorAll('canvas[data-live]')].map((c, i) => {
    const p = buildSample(c.dataset.live); eng.p = p;
    const dur = Math.max(4, p.clips.reduce((a, x) => Math.max(a, x.start + x.duration), 0));
    return { c, ctx: c.getContext('2d'), p, dur, off: i * 1.7 };
  });
  let raf = 0, last = 0, t0 = performance.now(), visible = new Set(items);
  const io = new IntersectionObserver(es => es.forEach(e => { const it = items.find(x => x.c === e.target); e.isIntersecting ? visible.add(it) : visible.delete(it); }));
  items.forEach(it => io.observe(it.c));
  const tick = now => {
    raf = requestAnimationFrame(tick);
    if (now - last < 33) return; last = now;
    const s = (now - t0) / 1000;
    for (const it of visible) { eng.p = it.p; const t = (s + it.off) % it.dur; eng.renderFrame(it.ctx, it.c.width, it.c.height, t); onFrame?.(it, t); }
  };
  (document.fonts?.ready || Promise.resolve()).then(() => { raf = requestAnimationFrame(tick); });
  return () => { cancelAnimationFrame(raf); io.disconnect(); };
}
const phone = (key, label, color, tag) => `<figure class="z-phone"><div class="tag z-num"><i aria-hidden="true" style="background:${color}"></i><span>${tag}</span></div><div class="frame"><canvas data-live="${key}" width="270" height="480"></canvas></div><figcaption>${label}</figcaption></figure>`;

// ------------------------------------------------------------------ project creation helper
async function startProject({ name, prompt, files = [], aspect = '9:16', style = '', source = null }) {
  const p = newProject(name || 'Untitled short');
  p.settings.aspect = aspect; if (style) p.settings.style = style;
  if (source) p.source = source;
  const ids = [];
  for (const f of files) { try { ids.push((await importFile(p, f)).id); } catch (e) { toast(e.message, 'error'); } }
  saveProjectNow(p);
  localStorage.setItem('zhorts.pending.' + p.id, JSON.stringify({ text: prompt, attachments: ids }));
  location.hash = '#/p/' + p.id;
}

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
export function mountCreators(root) {
  root.innerHTML = `
  <div class="landing z">
    ${headerHTML('youtube')}
    <header class="z-hero yt">
      <h1 class="z-h1">Turn your YouTube videos into Shorts</h1>
      <p class="z-lead">Paste a link and chat your way to vertical clips, each with a hook, captions and music.</p>
      <div class="z-box-wrap">
        <div class="z-glow" aria-hidden="true"></div>
        <div class="z-ytbox z-flow" id="ytbox">
          <div class="z-ytrow">
            ${LINK_IC}
            <input id="yt" type="url" inputmode="url" autocomplete="off" spellcheck="false" aria-label="YouTube link" placeholder="Paste your YouTube link, e.g. youtube.com/watch?v=…">
            <button class="zb primary" type="button" id="yt-go">Get my Shorts</button>
          </div>
          <div class="yt-preview" id="ytprev" hidden></div>
          <div class="yt-step" id="ytstep" hidden>
            <div class="yt-drop" id="ytdrop">
              <div class="yt-drop-ic">${I.film}</div>
              <div><b>Last step: drop the original video file</b>
              <small>YouTube doesn't let apps download videos, so Zhorts cuts from your own copy. Find it in YouTube Studio → Content → ⋮ → Download.</small></div>
              <button class="zb sm" type="button" id="ytpick">Choose file</button>
            </div>
            <div class="yt-step-alt">No file handy? <a href="#" id="ytdraft">Draft a Short from the title instead</a></div>
          </div>
          <input type="file" id="ytfile" accept="video/*" hidden>
        </div>
      </div>
      <p class="z-fine">Free to start, no editing skills needed. Exports for Shorts, TikTok and Reels.</p>
      <p class="z-fine alt">No link? <a href="#" id="upl">Upload a video file</a></p>
    </header>

    <section class="z-wrap z-sec" style="padding-top:40px">
      <h2 class="z-h2">Your channel is already full of Shorts</h2>
      <p class="z-sub">Every long video hides a dozen moments worth posting. Zhorts finds them and cuts each one as a vertical clip.</p>
      <div class="z-source z-num" aria-hidden="true">
        <div class="top"><span>your-video.mp4</span><span>14:32</span></div>
        <div class="bar"><i style="left:14%;width:10%;border-color:#FF4F8B;background:rgba(255,79,139,.36)"></i><i style="left:45%;width:9%;border-color:#FF8A3D;background:rgba(255,138,61,.36)"></i><i style="left:74%;width:11%;border-color:#5B8CFF;background:rgba(91,140,255,.36)"></i></div>
        <div class="times"><span style="left:14%;color:#ff9dbd">01:58</span><span style="left:45%;color:#ffb685">06:31</span><span style="left:74%;color:#a9c1ff">10:44</span></div>
      </div>
      <div class="z-phones">${phone('podcast', 'A hook in the first second', '#FF4F8B', '0:30, from 01:58')}${phone('tutorial', 'Captions people actually read', '#FF8A3D', '0:24, from 06:31')}${phone('vlog', 'Music that matches the vibe', '#5B8CFF', '0:41, from 10:44')}</div>
    </section>

    <section class="z-wrap z-sec">
      <h2 class="z-h2 gap">From long video to Short in three steps</h2>
      <div class="z-steps3">
        <div><span class="n">1</span><h3>Paste your link</h3><p>Drop in any video from your channel. Zhorts sets up a vertical 9:16 project around it.</p></div>
        <div><span class="n">2</span><h3>Chat to make it yours</h3><p>Ask for changes like you’d text an editor.</p><div class="z-bubbles"><span>Make the hook punchier</span><span>Bold yellow captions</span><span>Cut it to 30 seconds</span></div></div>
        <div><span class="n">3</span><h3>Post everywhere</h3><p>Download a vertical MP4 ready for YouTube Shorts, TikTok and Instagram Reels.</p></div>
      </div>
    </section>

    <section class="z-wrap z-sec">
      <div class="z-split">
        <div class="z-chat z-sweep" style="animation-delay:-2s">
          <div class="u">Turn this into a 30s Short. Start with the funniest bit.</div>
          <div class="a"><div class="who">${LOGO_SVG(17)}<span>Zhorts</span></div><div>Done! Cut to 30 seconds, opened on the punchline and added bold captions.</div>
            <ul><li>Trimmed to 0:30</li><li>Moved the punchline to the start</li><li>Added Bold pop captions</li><li>Added an Upbeat music bed</li></ul></div>
          <div class="u">Make the captions yellow and a bit bigger</div>
          <div class="in z-flow"><span>Ask Zhorts…</span><i aria-hidden="true">${I.up}</i></div>
        </div>
        <div class="z-split-copy"><h2 class="z-h2">Edit by asking.<br>Like texting an editor.</h2><p>No timeline to learn. Tell Zhorts what you want and watch the Short update. Every change is saved as a version, so you can always go back.</p><a class="zb primary" href="#" data-top>Try it with your video</a></div>
      </div>
    </section>

    <section class="z-wrap z-sec">
      <h2 class="z-h2" style="margin-bottom:36px">Everything a Short needs, done for you</h2>
      ${rowsHTML([
        ['Hooks that stop the scroll', 'Every Short opens with a bold headline in the first second, so viewers know why to stay.'],
        ['Captions in your style', 'Bold pop, karaoke, minimal or neon, timed to the edit. Most people watch Shorts on mute.'],
        ['Vertical by default', 'Projects start in 9:16. Switch to 1:1 or 4:5 for feeds with a single message.'],
        ['Music that fits', 'A music bed that matches the mood (chill, upbeat, epic, lo-fi) and ends with the cut.'],
        ['Every edit is a version', 'Try a bolder look without worry. Restore any earlier version in one click.'],
        ['Ready to post', 'Export an MP4 sized for Shorts, TikTok and Reels. No watermark on paid plans.'],
      ])}
    </section>

    <section class="z-wrap z-sec">
      <div class="z-band z-sweep" style="animation-delay:-9s">
        <div><h2>Start free. Upgrade when your Shorts take off.</h2><p>Make your first Shorts on the free plan. No credit card needed.</p></div>
        <div class="btns"><a class="zb" href="#/pricing">See pricing</a><a class="zb primary" href="#" data-top>Paste a link</a></div>
      </div>
    </section>

    <section class="z-wrap z-sec">
      ${faqHTML('Questions creators ask', [
        ['Do I need the original video file?', 'For now, yes. YouTube doesn’t let apps download videos, so you add your own copy. If you uploaded it, you can download it from YouTube Studio → Content → ⋮ → Download. No file handy? Zhorts can draft a Short from the video’s title while you find it.'],
        ['Can I use videos from other channels?', 'Only use videos you own or have permission to reuse. Zhorts is built for creators repurposing their own content.'],
        ['Do I need editing experience?', 'No. You describe what you want in plain words, like “shorter” or “add captions”, and Zhorts makes the edit. If you want more control, the Studio has a full timeline.'],
        ['Which platforms can I post to?', 'Any platform that takes vertical video: YouTube Shorts, TikTok, Instagram Reels and Facebook Reels. You download an MP4 and upload it wherever you like.'],
        ['How long can a Short be?', 'Anything from a few seconds up to 60 seconds. Just ask: “make it 20 seconds”.'],
      ])}
    </section>

    <section class="z-final">
      <h2>Your next Short is already filmed.</h2>
      <p>Paste a link and see it in under a minute.</p>
      <a class="zb primary lg" href="#" data-top>Paste a YouTube link</a>
    </section>
    ${footerHTML()}
  </div>`;

  bindHeader(root);
  const input = $('#yt', root), go = $('#yt-go', root), prev = $('#ytprev', root), step = $('#ytstep', root), fileIn = $('#ytfile', root), box = $('#ytbox', root);
  let vid = null, info = null, len = 30, style = '', infoReq = 0;
  const shake = () => { box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); };

  async function onLink() {
    const id = youtubeId(input.value);
    if (id === vid) return;
    vid = id; info = null; step.hidden = true;
    if (!id) { prev.hidden = true; return; }
    const req = ++infoReq;
    prev.hidden = false;
    prev.innerHTML = `<img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt=""><div class="yt-meta"><b class="sk">Loading video…</b><small></small>
      <div class="yt-opts"><span class="lbl">Length</span>${[15, 30, 60].map(s => `<button class="zchip ${s === len ? 'on' : ''}" type="button" data-len="${s}">${s}s</button>`).join('')}
      <label class="zsel"><select id="ytstyle" aria-label="Style"><option value="">Auto style</option>${Object.entries(STYLES).filter(([, s]) => s.kit).map(([k, s]) => `<option value="${k}" ${k === style ? 'selected' : ''}>${s.name}</option>`).join('')}</select></label></div></div>`;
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
  const title = () => info?.title || 'my YouTube video';
  const source = () => ({ type: 'youtube', id: vid, url: `https://www.youtube.com/watch?v=${vid}`, title: info?.title || null });
  async function fromFile(f) {
    if (!f) return;
    if (!f.type.startsWith('video/')) return toast('That isn\'t a video file', 'error');
    await startProject({ name: info?.title || f.name.replace(/\.\w+$/, ''), prompt: `Make a ${len} second short from my clips${vid ? ` about "${title()}"` : ''}`, files: [f], style, source: vid ? source() : null });
  }
  $('#ytpick', root).onclick = () => fileIn.click();
  fileIn.onchange = e => fromFile(e.target.files[0]);
  const drop = $('#ytdrop', root);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); fromFile(e.dataTransfer.files[0]); });
  $('#ytdraft', root).onclick = e => { e.preventDefault(); startProject({ name: info?.title || 'YouTube short', prompt: `Make a ${len} second short about ${title()}`, style, source: source() }); };
  $('#upl', root).onclick = e => { e.preventDefault(); vid = null; fileIn.click(); };
  root.querySelectorAll('[data-top]').forEach(a => (a.onclick = e => { e.preventDefault(); root.querySelector('.landing').scrollTo({ top: 0, behavior: 'smooth' }); setTimeout(() => input.focus(), 400); }));
  setTimeout(() => input.focus(), 60);
  return livePreviews(root);
}

// ================================================================== #/editors — video editors
const EDITOR_SUGGEST = ['Cut a 30s promo from my B-roll', 'Teal & orange grade, whip transitions', 'Make it feel like a movie trailer', 'Beat-synced travel recap, 16:9'];

export function mountEditors(root) {
  const files = [];
  root.innerHTML = `
  <div class="landing z">
    ${headerHTML('editors')}
    <header class="z-hero ed">
      <h1 class="z-h1">Don’t just edit.<br>Vibe edit.</h1>
      <p class="z-lead">Describe the cut. Zhorts builds the timeline in seconds. Fine-tune it in a pro Studio, or send it straight to DaVinci Resolve and Premiere Pro.</p>
      <div class="z-box-wrap">
        <div class="z-glow" aria-hidden="true"></div>
        <div class="z-box z-flow" id="pb">
          <div class="attach-list" id="atts"></div>
          <textarea id="prompt" rows="3" aria-label="Describe the edit" placeholder="Describe the edit… e.g. “30 second promo from my clips, punchy cuts, teal and orange”"></textarea>
          <div class="z-box-actions">
            <button class="zround" type="button" title="Attach clips, photos or audio" aria-label="Attach clips, photos or audio" data-attach>${I.plus}</button>
            <label class="zsel"><i class="ar" aria-hidden="true"></i><select id="aspect" aria-label="Aspect ratio"><option value="16:9">16:9 Landscape</option><option value="9:16">9:16 Vertical</option><option value="1:1">1:1 Square</option><option value="4:5">4:5 Portrait</option></select></label>
            <button class="zsend" type="button" id="go" disabled title="Build the timeline" aria-label="Build the timeline">${I.up}</button>
          </div>
          <input type="file" id="file" multiple accept="video/*,image/*,audio/*" hidden>
        </div>
      </div>
      <div class="z-suggests">${EDITOR_SUGGEST.map(s => `<button class="zchip" type="button" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    </header>

    <section class="z-wrap">
      <div class="z-studio z-sweep" role="img" aria-label="Zhorts Studio with a chat panel, a viewer, an inspector and a four-track timeline" style="animation-delay:-2s">
        <div class="z-studio-in">
          <div class="zs-top"><div class="b">${LOGO_SVG(16)}<b>Zhorts</b><span>Studio</span></div><span class="t z-num"><span>Lisbon recap</span><span>16:9</span><span>30p</span></span><div class="btns"><span>Ask Zhorts</span><span class="x">Export</span></div></div>
          <div class="zs-mid">
            <div class="zs-ai">
              <span class="zs-h">Ask Zhorts</span>
              <div class="u">Travel recap of my Lisbon clips, 30 seconds</div>
              <div>Done. Cut 6 shots, Field Notes style, cross dissolves.</div>
              <div class="l"><span>· Built a 6-shot sequence</span><span>· Applied the Field Notes style</span><span>· Added an Epic music bed</span></div>
              <div class="u">Faster cuts and a teal &amp; orange grade</div>
              <div>Tightened the pacing and graded every shot.</div>
              <div class="l"><span>· Pacing ×1.3</span><span>· Look: Teal &amp; Orange</span></div>
            </div>
            <div class="zs-view">
              <div class="stage"><canvas data-live="travel" width="640" height="360"></canvas></div>
              <div class="tc z-num"><span id="mstc">00:00:07:12</span><svg width="12" height="12" viewBox="0 0 24 24" fill="#ededee"><path d="M7 4v16l13-8z"/></svg><span>00:00:30:00</span></div>
            </div>
            <div class="zs-insp"><span class="zs-h">Inspector</span>${['Zoom', 'Position', 'Rotation', 'Opacity', 'Exposure', 'Saturation'].map((n, i) => `<div><span>${n}</span><i style="--v:${[55, 40, 50, 100, 62, 70][i]}%"></i></div>`).join('')}</div>
          </div>
          <div class="zs-tl z-num">
            <div class="names"><span>V3</span><span>V2</span><span>V1</span><span>A2</span></div>
            <div class="lanes">
              <div class="ruler">${['00:00', '00:05', '00:10', '00:15', '00:20', '00:25', '00:30'].map(t => `<span>${t}</span>`).join('')}</div>
              <div class="lane">${'<span></span><b class="cap"></b>'.repeat(6)}</div>
              <div class="lane"><b class="ttl">Title</b><span style="flex:5"></span></div>
              <div class="lane">${[1, 2, 3, 4, 5, 6].map(i => `<b class="vid">Shot ${i}</b>`).join('')}</div>
              <div class="lane"><b class="mus">Epic music bed</b></div>
              <span class="ph" id="msph"></span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="z-wrap z-sec">
      <h2 class="z-h2" style="margin-bottom:36px">Skip the busywork. Keep the craft.</h2>
      <div class="z-vs">
        <div class="old z-sweep" style="animation-delay:-9s"><h3>Plain editing</h3><ul><li>Scrub through every clip</li><li>Drag shots onto the timeline one by one</li><li>Hand-place every title and caption</li><li>Hunt for music and trim it to length</li><li>Re-cut for 9:16, 1:1 and 16:9</li></ul></div>
        <div class="new z-flow"><h3>Vibe editing</h3><ul><li>Describe the edit in one sentence</li><li>Get a full timeline with titles, captions and music</li><li>Refine by chatting: “faster”, “warmer”, “swap shot 3”</li><li>Fine-tune frame by frame in Studio</li><li>Change aspect ratio with one prompt</li></ul></div>
      </div>
    </section>

    <section class="z-wrap z-sec">
      <h2 class="z-h2">The speed of AI. The control of an NLE.</h2>
      <p class="z-sub" style="max-width:600px;margin-bottom:36px">Zhorts isn’t a black box. Every prompt becomes clips, keyframes and grades on a timeline you can grab and change.</p>
      ${rowsHTML([
        ['A proper timeline', 'Video, title, caption, audio and music tracks. Blade, ripple trim, snapping, linked A/V, markers and keyframes.'],
        ['Shortcuts you already know', 'Resolve-style keys, so your hands already know where to go.', `<span class="z-keys" aria-label="J, K, L, A, B, T, N, M and Command B">${['J', 'K', 'L', 'A', 'B', 'T', 'N', 'M', '⌘B'].map(k => `<kbd>${k}</kbd>`).join('')}</span>`],
        ['Ask Zhorts, right in Studio', 'A chat panel beside the timeline. Select a clip and ask for a change, or hide the panel with ⌘/.'],
        ['Grade by asking', '“Teal and orange”, “warmer”, “more contrast”. Looks apply per clip or to the whole edit.'],
        ['Every prompt is a version', 'Try a wild idea, then restore the last good cut in one click. Full undo history too.'],
        ['Your media stays with you', 'Footage is processed in your browser. Only your text prompts go to the AI.'],
      ])}
    </section>

    <section class="z-wrap z-sec">
      <h2 class="z-h2">Finish where you always finish</h2>
      <p class="z-sub" style="max-width:600px;margin-bottom:36px">Export the timeline, not just a video. Clips, titles and cuts land on the right tracks in your NLE.</p>
      <div class="z-table-wrap z-sweep" style="animation-delay:-5s"><table class="z-table">
        <thead><tr><th scope="col" style="width:28%">Where it goes</th><th scope="col" style="width:18%">File</th><th scope="col" style="width:54%">What comes across</th></tr></thead>
        <tbody>${[['DaVinci Resolve', '.fcpxml', 'Spine edit with connected titles and audio lanes.'], ['Premiere Pro', '.xml', 'Sequence with clip items and text generators.'], ['Any NLE', '.edl', 'CMX3600 edit list with transitions noted.'], ['Pipelines', '.otio', 'OpenTimelineIO for custom tools and scripts.']].map(r => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody>
      </table></div>
    </section>

    <section class="z-wrap z-sec">
      ${faqHTML('Questions editors ask', [
        ['Does this replace my NLE?', 'No. Zhorts gets you to a strong first cut fast. Finish it in Zhorts Studio, or export the timeline and keep going in DaVinci Resolve or Premiere Pro.'],
        ['What comes across when I export a timeline?', 'Your cuts, clip timing, titles, captions and music land on matching tracks. Media is linked by file name, so you relink once after import. AI-generated scenes arrive as editable text titles.'],
        ['Can I bring my own footage?', 'Yes. Drop video, photos and audio into a prompt or the media pool. Ask for “a 30 second promo from my clips” and Zhorts cuts them together.'],
        ['Which AI does it use?', 'Connect your Claude API key for open-ended prompts and real scripts. Without a key, a built-in editing engine handles common requests offline.'],
      ])}
    </section>

    <section class="z-final">
      <h2>Your first cut, before your coffee cools.</h2>
      <p>Describe the edit. Watch the timeline build itself.</p>
      <a class="zb primary lg" href="#" data-top>Start vibe editing</a>
    </section>
    ${footerHTML()}
  </div>`;

  bindHeader(root);
  const ta = $('#prompt', root), go = $('#go', root);
  const upd = () => { go.disabled = !ta.value.trim() && !files.length; ta.style.height = 'auto'; ta.style.height = Math.min(240, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', upd);
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!go.disabled) create(); } });
  const renderAtts = () => {
    $('#atts', root).innerHTML = files.map((f, i) => `<div class="attach">${f.type.startsWith('image') ? `<img src="${URL.createObjectURL(f)}">` : `<div class="ph">${f.type.startsWith('audio') ? '♪' : '▶'}</div>`}<span>${esc(f.name)}</span><button data-rm="${i}">${I.x}</button></div>`).join('');
    upd();
  };
  const addFiles = list => { for (const f of list) if (/^(video|image|audio)\//.test(f.type)) files.push(f); renderAtts(); };
  $('[data-attach]', root).onclick = () => $('#file', root).click();
  $('#file', root).onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  $('#atts', root).onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { files.splice(+b.dataset.rm, 1); renderAtts(); } };
  const pb = $('#pb', root);
  pb.addEventListener('dragover', e => { e.preventDefault(); pb.style.borderColor = 'var(--pink)'; });
  pb.addEventListener('dragleave', () => { pb.style.borderColor = ''; });
  pb.addEventListener('drop', e => { e.preventDefault(); pb.style.borderColor = ''; addFiles(e.dataTransfer.files); });
  function create() {
    go.disabled = true;
    const text = ta.value.trim() || 'Make a short from my clips';
    startProject({ name: 'Untitled edit', prompt: text, files, aspect: $('#aspect', root).value });
  }
  go.onclick = create;
  root.querySelectorAll('[data-sug]').forEach(b => (b.onclick = () => { ta.value = b.dataset.sug; upd(); ta.focus(); }));
  root.querySelectorAll('[data-top]').forEach(a => (a.onclick = e => { e.preventDefault(); root.querySelector('.landing').scrollTo({ top: 0, behavior: 'smooth' }); setTimeout(() => ta.focus(), 400); }));

  // playhead in the mock timeline follows the live viewer
  bindAspect(root);
  const ph = $('#msph', root), tc = $('#mstc', root);
  const two = n => String(Math.floor(n)).padStart(2, '0');
  return livePreviews(root, (it, t) => {
    const f = Math.min(1, t / it.dur), sec = f * 30; // the mock timeline is 30 seconds long
    ph.style.left = (f * 100).toFixed(2) + '%';
    tc.textContent = `00:00:${two(sec)}:${two((sec % 1) * 30)}`;
  });
}

// ================================================================== #/pricing
const PLANS = [
  { key: 'free', name: 'Free', blurb: 'Try vibe editing on your own videos.', m: 0, y: 0, cta: 'Start for free', feats: ['100 AI credits per month', '5 Shorts per month', '720p MP4 export', 'Chat editing + Studio', 'Zhorts watermark'] },
  { key: 'creator', name: 'Creator', blurb: 'For YouTubers turning videos into Shorts every week.', m: 19, y: 15, cta: 'Get Creator', pop: true, feats: ['1,500 AI credits per month', '60 Shorts per month', '1080p export, no watermark', 'YouTube link import', 'All caption styles and looks', 'Unlimited projects', 'Version history'] },
  { key: 'pro', name: 'Pro', blurb: 'For editors who vibe edit and finish in their NLE.', m: 39, y: 31, cta: 'Get Pro', feats: ['Everything in Creator', '3,100 AI credits per month', 'Unlimited Shorts', '4K export', 'Timeline export: Resolve, Premiere, EDL, OTIO', 'Priority AI and model choice', 'Music stem export'] },
  { key: 'team', name: 'Teams', blurb: 'For agencies and channels with a crew.', m: null, y: null, cta: 'Talk to us', feats: ['Everything in Pro', 'Pooled AI credits for the team', 'Shared projects and templates', 'Brand kits (fonts, colors, intros)', 'Seats for editors and reviewers', 'Central billing'] },
];
const COMPARE = [
  ['AI credits per month', '100', '1,500', '3,100', 'Custom'],
  ['Shorts per month', '5', '60', 'Unlimited', 'Unlimited'],
  ['Export quality', '720p', '1080p', '4K', '4K'],
  ['Watermark', 'Yes', 'No', 'No', 'No'],
  ['YouTube link import', '—', '✓', '✓', '✓'],
  ['Chat editing', '✓', '✓', '✓', '✓'],
  ['Studio (timeline, inspector, keyframes)', '✓', '✓', '✓', '✓'],
  ['Caption styles and looks', 'Basic', 'All', 'All', 'All'],
  ['Timeline export (Resolve, Premiere, EDL, OTIO)', '—', '—', '✓', '✓'],
  ['Music stem export', '—', '—', '✓', '✓'],
  ['Brand kits', '—', '—', '—', '✓'],
  ['Shared projects', '—', '—', '—', '✓'],
];

export function mountPricing(root) {
  let yearly = true;
  const cell = v => (v === '✓' ? `<span role="img" aria-label="Included">${check}</span>` : v === '—' ? `<span class="no" role="img" aria-label="Not included">–</span>` : v);
  root.innerHTML = `
  <div class="landing z">
    ${headerHTML('pricing')}
    <header class="z-hero pr">
      <h1 class="z-h1">Pricing</h1>
      <p class="z-lead">Start for free. Upgrade as your Shorts grow.</p>
      <div class="z-billrow"><div class="z-bill" role="group" aria-label="Billing period"><button type="button" data-bill="m">Monthly</button><button type="button" data-bill="y">Yearly</button></div><span>Save 20% yearly</span></div>
    </header>
    <section class="z-wrap"><div class="z-plans" id="plans"></div></section>

    <section class="z-wrap z-sec">
      <h2 class="z-h2" style="margin-bottom:28px">Compare plans</h2>
      <div class="z-table-wrap z-sweep" style="animation-delay:-13s"><table class="z-table cmp">
        <thead><tr><th scope="col" style="width:32%"><span class="sr">Feature</span></th>${PLANS.map(p => `<th scope="col" style="width:17%"${p.pop ? ' class="hl"' : ''}>${p.name}</th>`).join('')}</tr></thead>
        <tbody>${COMPARE.map(r => `<tr><th scope="row">${r[0]}</th>${r.slice(1).map((v, i) => `<td${PLANS[i].pop ? ' class="hl"' : ''}>${cell(v)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>
    </section>

    <section class="z-wrap z-sec">
      ${faqHTML('Billing questions', [
        ['What are AI credits?', 'Every time the AI edits your video it uses a few credits, depending on how much it reads and writes. A typical edit costs 1–3 credits, and writing a whole new script costs a bit more. You can see the cost under each reply. The built-in editor (no AI) is always free.'],
        ['What happens when I run out of credits?', 'Editing keeps working with the built-in engine. Your monthly credits refill on the 1st, or you can upgrade for more.'],
        ['What counts as a Short?', 'Each finished vertical video you export counts as one Short. Chatting, editing and previewing are free, so iterate as much as you like.'],
        ['Can I cancel anytime?', 'Yes. Cancel from your account settings and you keep your plan until the end of the billing period.'],
        ['Is there a student or non-profit discount?', 'Yes. Get in touch and we’ll sort it out.'],
        ['Can I use my own Claude API key?', 'Yes, on any plan. Your key is stored only in your browser and sent straight to Anthropic.'],
        ['What happens to unused Shorts and credits?', 'Monthly Shorts and credits reset at the start of each month and don’t roll over.'],
      ])}
    </section>

    <section class="z-final">
      <h2>Make your first Short free.</h2>
      <p>No credit card needed.</p>
      <div class="btns"><a class="zb primary lg" href="#/youtube">I have a YouTube video</a><a class="zb lg" href="#/editors">I’m a video editor</a></div>
    </section>
    ${footerHTML()}
  </div>`;

  bindHeader(root);
  const render = () => {
    root.querySelectorAll('[data-bill]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.bill === 'y') === yearly)));
    $('#plans', root).innerHTML = PLANS.map((p, i) => {
      const price = p.m == null ? `<div class="amt">Custom</div>` : `<div class="amt">$${yearly ? p.y : p.m}<small>/month</small></div>`;
      const note = p.m == null ? 'Tailored to your team' : p.m === 0 ? 'Free forever' : yearly ? `$${p.y * 12} billed yearly` : 'Billed monthly';
      return `<div class="z-plan ${p.pop ? 'z-flow' : 'z-sweep'}"${p.pop ? '' : ` style="animation-delay:${[-5, 0, -9, -2][i]}s"`}>
        ${p.pop ? '<span class="tag">Most popular</span>' : ''}
        <div><h2>${p.name}</h2><p class="blurb">${p.blurb}</p></div>
        <div>${price}<span class="note">${note}</span></div>
        <a class="zb md full ${p.pop ? 'primary' : ''}" href="${p.key === 'team' ? '#/pricing' : '#/'}" data-plan="${p.key}">${p.cta}</a>
        <ul>${p.feats.map(f => `<li>${/watermark/i.test(f) && p.key === 'free' ? '<span class="dash" aria-hidden="true">–</span>' : check}<span>${f}</span></li>`).join('')}</ul>
      </div>`;
    }).join('');
  };
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-bill]'); if (b) { yearly = b.dataset.bill === 'y'; render(); }
    const t = e.target.closest('[data-plan="team"]'); if (t) { e.preventDefault(); toast('Teams is coming soon. We’ll add a contact form here.', 'info', 3200); }
  });
  render();
  return () => {};
}
