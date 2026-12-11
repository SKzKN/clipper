// Footer pages: #/youtube (YouTube creators), #/editors (video editors), #/pricing. Also the shared header/footer.
import { LOGO_SVG, WORDMARK, esc, toast, $ } from './util.js';
import { newProject, saveProjectNow, importFile, listProjects, STYLES } from './store.js';
import { I, openSettings, dropdown } from './ui.js';
import { cloudEnabled, user, signOut, creditsNow, refreshCredits, fmtCredits } from './cloud.js';
import { Engine } from './engine.js';
import { localPlan, applyOps } from './ai.js';

// ------------------------------------------------------------------ shared chrome
const YT_ICON = `<svg class="yt-ic" viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="20" rx="5.5" fill="#ff0033"/><path d="M11.2 5.6v8.8L18.6 10z" fill="#fff"/></svg>`;
const arrow = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;
const check = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

// The original Zhorts header, shared by every public page (projects home and footer pages).
export function headerHTML() {
  return `<nav class="nav">
      <a class="brand" href="#/">${LOGO_SVG(26)}${WORDMARK}</a>
      <div class="links"><a href="#/" data-scroll="templates">Templates</a><a href="#/" data-scroll="projects">Projects</a><a href="#" data-learn>Learn</a><a href="#" data-studio-info>Studio</a></div>
      <div class="spacer"></div>
      ${accountHTML()}
    </nav>`;
}
// Right side of the header: Log in / avatar when accounts are on, Connect Claude when running locally.
function accountHTML() {
  if (!cloudEnabled) return `<button class="btn ghost" data-settings>${I.key} Connect Claude</button><button class="btn primary" data-start>Get started</button>`;
  const u = user();
  if (!u) return `<a class="btn ghost" href="#/login">Log in</a><button class="btn primary" data-start>Get started</button>`;
  return `<button class="btn primary" data-start>New project</button><button class="avatar" data-account title="${esc(u.email || 'Account')}">${avatarInner(u)}</button>`;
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
  const onHome = !!root.querySelector('#projects');
  root.querySelectorAll('[data-scroll]').forEach(a => (a.onclick = e => {
    e.preventDefault();
    if (onHome) root.querySelector('#' + a.dataset.scroll)?.scrollIntoView({ behavior: 'smooth' });
    else { sessionStorage.setItem(SCROLL_KEY, a.dataset.scroll); location.hash = '#/'; }
  }));
  $('[data-learn]', root).onclick = e => { e.preventDefault(); toast('Type what you want, then keep chatting to refine. Open Studio for full control.', 'info', 4200); };
  // Studio: open the most recent project in the pro editor, or a fresh empty one.
  $('[data-studio-info]', root).onclick = e => {
    e.preventDefault();
    let id = listProjects()[0]?.id;
    if (!id) { const p = newProject('Untitled timeline'); p.settings.aspect = root.querySelector('#aspect')?.value || '9:16'; saveProjectNow(p); id = p.id; }
    location.hash = `#/studio/${id}/edit`;
  };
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
          if (g === 'projects') { if (onHome) root.querySelector('#projects')?.scrollIntoView({ behavior: 'smooth' }); else { sessionStorage.setItem(SCROLL_KEY, 'projects'); location.hash = '#/'; } }
          else if (g === 'pricing') location.hash = '#/pricing';
          else { await signOut(); toast('Logged out'); }
        }));
      },
    });
  };
  $('[data-start]', root).onclick = () => (onStart ? onStart() : (location.hash = '#/'));
  // arriving on the projects home from a Templates/Projects link elsewhere
  const pending = onHome && sessionStorage.getItem(SCROLL_KEY);
  if (pending) { sessionStorage.removeItem(SCROLL_KEY); setTimeout(() => root.querySelector('#' + pending)?.scrollIntoView({ behavior: 'smooth' }), 150); }
}
export function footerHTML() {
  return `<footer class="mk-foot">
    <div class="mk-foot-in">
      <div class="mk-foot-brand"><a class="brand" href="#/">${LOGO_SVG(24)}${WORDMARK}</a><p>Vibe editing for short-form video.<br>Chat in, Shorts out.</p></div>
      <div><h4>Product</h4><a href="#/youtube">For YouTubers</a><a href="#/editors">For video editors</a><a href="#/pricing">Pricing</a><a href="#/">Your projects</a></div>
      <div><h4>Exports</h4><a href="#/editors">DaVinci Resolve (.fcpxml)</a><a href="#/editors">Premiere Pro (.xml)</a><a href="#/editors">EDL · OpenTimelineIO</a><a href="#/youtube">MP4 for Shorts, TikTok, Reels</a></div>
    </div>
    <div class="mk-foot-bot">© 2026 Zhorts</div>
  </footer>`;
}
const faqHTML = items => `<div class="mk-faq">${items.map(([q, a]) => `<details><summary>${q}<span>+</span></summary><p>${a}</p></details>`).join('')}</div>`;

// ------------------------------------------------------------------ live previews (real engine)
const SAMPLES = {
  podcast: { title: 'Podcast clip', prompt: 'Make a 15 second short about why most people quit the gym in January', style: 'energetic', aspect: '9:16' },
  tutorial: { title: 'Tutorial', prompt: 'Make a 15 second short with 3 tips for better phone photos', style: 'minimal', aspect: '9:16' },
  vlog: { title: 'Vlog', prompt: 'Make a 15 second cinematic short about a sunrise hike in the Alps', style: 'cinematic', aspect: '9:16' },
  story: { title: 'Story', prompt: 'Make a 15 second documentary short about the history of the vinyl record', style: 'documentary', aspect: '9:16' },
  travel: { title: 'Travel', prompt: 'Cinematic travel recap about three days in Lisbon', style: 'cinematic', aspect: '16:9' },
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
const phone = (key, label) => `<figure class="mk-phone"><div class="mk-phone-in"><canvas data-live="${key}" width="270" height="480"></canvas></div>${label ? `<figcaption>${label}</figcaption>` : ''}</figure>`;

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
  <div class="landing mk">
    <div class="landing-glow"></div>
    ${headerHTML()}
    <section class="hero mk-hero">
      <div class="pill">YouTube → Shorts in one paste <span>New</span></div>
      <h1>Turn your YouTube videos<br>into <span class="grad-t">Shorts</span></h1>
      <p class="sub">Paste a link and chat your way to scroll-stopping vertical clips.<br>Hooks, captions and music included.</p>

      <div class="prompt-box yt-box" id="ytbox">
        <div class="yt-row">
          ${YT_ICON}
          <input id="yt" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="Paste your YouTube link — youtube.com/watch?v=…">
          <button class="btn grad yt-go" id="yt-go">Get my Shorts ${arrow}</button>
        </div>
        <div class="yt-preview" id="ytprev" hidden></div>
        <div class="yt-step" id="ytstep" hidden>
          <div class="yt-drop" id="ytdrop">
            <div class="yt-drop-ic">${I.film}</div>
            <div><b>Last step: drop the original video file</b>
            <small>YouTube doesn't let apps download videos, so Zhorts cuts from your own copy. Find it in YouTube Studio → Content → ⋮ → Download.</small></div>
            <button class="btn sm" id="ytpick">Choose file</button>
          </div>
          <div class="yt-step-alt">No file handy? <a href="#" id="ytdraft">Draft a Short from the title instead ${arrow}</a></div>
        </div>
        <input type="file" id="ytfile" accept="video/*" hidden>
      </div>
      <div class="mk-trust"><span>${check} Free to start</span><span>${check} No editing skills needed</span><span>${check} Shorts, TikTok &amp; Reels</span></div>
      <div class="mk-alt">No link? <a href="#" id="upl">Upload a video file</a></div>
    </section>

    <section class="mk-sec">
      <div class="mk-head"><div class="mk-eyebrow">What you get</div><h2>Your channel is already full of Shorts</h2><p>Every long video hides a dozen moments worth posting. Zhorts turns them into vertical clips built to stop the scroll.</p></div>
      <div class="mk-phones">${phone('podcast', 'A hook in the first second')}${phone('tutorial', 'Captions people actually read')}${phone('vlog', 'Music that matches the vibe')}</div>
    </section>

    <section class="mk-sec">
      <div class="mk-head"><div class="mk-eyebrow">How it works</div><h2>From long video to Short in three steps</h2></div>
      <div class="mk-steps">
        <div class="mk-step"><span class="n">01</span><h3>Paste your link</h3><p>Drop in any video from your channel. Zhorts sets up a vertical 9:16 project around it.</p></div>
        <div class="mk-step"><span class="n">02</span><h3>Chat to make it yours</h3><p>Ask for changes like you'd text an editor.</p><div class="mk-mini-chips"><span>Make the hook punchier</span><span>Bold yellow captions</span><span>Cut it to 30 seconds</span></div></div>
        <div class="mk-step"><span class="n">03</span><h3>Post everywhere</h3><p>Download a vertical MP4 ready for YouTube Shorts, TikTok and Instagram Reels.</p></div>
      </div>
    </section>

    <section class="mk-sec">
      <div class="mk-split">
        <div class="mk-chatdemo">
          <div class="mk-cd-msg u">Turn this into a 30s Short. Start with the funniest bit.</div>
          <div class="mk-cd-msg a"><div class="who">${LOGO_SVG(18)} Zhorts</div>Done! Cut to 30 seconds, opened on the punchline and added bold captions.
            <ul><li>Trimmed to 0:30</li><li>Moved the punchline to the start</li><li>Added Bold pop captions</li><li>Added an Upbeat music bed</li></ul></div>
          <div class="mk-cd-msg u">Make the captions yellow and a bit bigger</div>
          <div class="mk-cd-input">Ask Zhorts…<span class="send">${I.up}</span></div>
        </div>
        <div class="mk-split-copy"><div class="mk-eyebrow">Vibe editing</div><h2>Edit by asking.<br>Like texting an editor.</h2><p>No timeline to learn. Tell Zhorts what you want and watch the Short update. Every change is saved as a version, so you can always go back.</p><a class="btn primary" href="#" data-top>Try it with your video ${arrow}</a></div>
      </div>
    </section>

    <section class="mk-sec">
      <div class="mk-head"><div class="mk-eyebrow">Built for Shorts</div><h2>Everything a Short needs, done for you</h2></div>
      <div class="mk-grid">
        <div class="mk-feat"><div class="ic">${I.sparkle}</div><h3>Hooks that stop the scroll</h3><p>Every Short opens with a bold headline in the first second, so viewers know why to stay.</p></div>
        <div class="mk-feat"><div class="ic">${I.sliders}</div><h3>Captions in your style</h3><p>Bold pop, karaoke, minimal or neon, timed to the edit. Most people watch Shorts on mute.</p></div>
        <div class="mk-feat"><div class="ic">${I.phone}</div><h3>Vertical by default</h3><p>Projects start in 9:16. Switch to 1:1 or 4:5 for feeds with a single message.</p></div>
        <div class="mk-feat"><div class="ic">${I.music}</div><h3>Music that fits</h3><p>A music bed that matches the mood (chill, upbeat, epic, lo-fi) and ends with the cut.</p></div>
        <div class="mk-feat"><div class="ic">${I.undo}</div><h3>Every edit is a version</h3><p>Try a bolder look without worry. Restore any earlier version in one click.</p></div>
        <div class="mk-feat"><div class="ic">${I.download}</div><h3>Ready to post</h3><p>Export an MP4 sized for Shorts, TikTok and Reels. No watermark on paid plans.</p></div>
      </div>
    </section>

    <section class="mk-sec">
      <div class="mk-band">
        <div><h2>Start free. Upgrade when your Shorts take off.</h2><p>Make your first Shorts on the free plan. No credit card needed.</p></div>
        <div class="row"><a class="btn" href="#/pricing">See pricing</a><a class="btn primary" href="#" data-top>Paste a link ${arrow}</a></div>
      </div>
    </section>

    <section class="mk-sec">
      <div class="mk-head"><div class="mk-eyebrow">FAQ</div><h2>Questions creators ask</h2></div>
      ${faqHTML([
        ['Do I need the original video file?', 'For now, yes. YouTube doesn\'t let apps download videos, so you add your own copy. If you uploaded it, you can download it from YouTube Studio → Content → ⋮ → Download. No file handy? Zhorts can draft a Short from the video\'s title while you find it.'],
        ['Can I use videos from other channels?', 'Only use videos you own or have permission to reuse. Zhorts is built for creators repurposing their own content.'],
        ['Do I need editing experience?', 'No. You describe what you want in plain words, like "shorter" or "add captions", and Zhorts makes the edit. If you want more control, the Studio has a full timeline.'],
        ['Which platforms can I post to?', 'Any platform that takes vertical video: YouTube Shorts, TikTok, Instagram Reels and Facebook Reels. You download an MP4 and upload it wherever you like.'],
        ['How long can a Short be?', 'Anything from a few seconds up to 60 seconds. Just ask: "make it 20 seconds".'],
      ])}
    </section>

    <section class="mk-sec mk-final">
      <h2>Your next Short is already filmed.</h2>
      <p>Paste a link and see it in under a minute.</p>
      <a class="btn grad lg" href="#" data-top>${YT_ICON} Paste a YouTube link</a>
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
    if (!id) { prev.hidden = true; go.innerHTML = `Get my Shorts ${arrow}`; return; }
    const req = ++infoReq;
    prev.hidden = false;
    prev.innerHTML = `<img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt=""><div class="yt-meta"><b class="sk">Loading video…</b><small></small>
      <div class="yt-opts"><span class="lbl">Length</span>${[15, 30, 60].map(s => `<button class="chip ${s === len ? 'on' : ''}" data-len="${s}">${s}s</button>`).join('')}
      <select class="chip" id="ytstyle"><option value="">Auto style</option>${Object.entries(STYLES).map(([k, s]) => `<option value="${k}" ${k === style ? 'selected' : ''}>${s.name}</option>`).join('')}</select></div></div>`;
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
  <div class="landing mk">
    <div class="landing-glow alt"></div>
    ${headerHTML()}
    <section class="hero mk-hero">
      <div class="pill">For video editors <span>Studio</span></div>
      <h1>Don't just edit.<br><span class="grad-t">Vibe edit.</span></h1>
      <p class="sub">Describe the cut. Zhorts builds the timeline in seconds. Fine-tune it in a pro Studio,<br>or send it straight to DaVinci Resolve and Premiere Pro.</p>
      <div class="prompt-box" id="pb">
        <div class="attach-list" id="atts"></div>
        <textarea id="prompt" rows="3" placeholder="Describe the edit… e.g. “30 second promo from my clips, punchy cuts, teal and orange”"></textarea>
        <div class="prompt-actions">
          <button class="round" title="Attach clips, photos or audio" data-attach>${I.plus}</button>
          <select class="chip" id="aspect"><option value="16:9">16:9 Landscape</option><option value="9:16">9:16 Vertical</option><option value="1:1">1:1 Square</option><option value="4:5">4:5 Portrait</option></select>
          <div class="spacer"></div>
          <button class="send" id="go" disabled title="Build the timeline">${I.up}</button>
        </div>
        <input type="file" id="file" multiple accept="video/*,image/*,audio/*" hidden>
      </div>
      <div class="suggests">${EDITOR_SUGGEST.map(s => `<button class="chip" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    </section>

    <section class="mk-sec mk-wide">
      <div class="mk-studio">
        <div class="ms-top"><span>${LOGO_SVG(14)} <b>Zhorts</b> Studio</span><span class="ms-title">Lisbon recap · 16:9 · 30p</span><span class="ms-btns"><i>✦ Ask Zhorts</i><i class="acc">Export</i></span></div>
        <div class="ms-mid">
          <div class="ms-ai">
            <div class="ms-h">✦ Ask Zhorts</div>
            <div class="ms-u">Cinematic recap of my Lisbon clips, 30 seconds</div>
            <div class="ms-a">Done. Cut 6 shots, cinematic style, cross dissolves.<ul><li>Built a 6-shot sequence</li><li>Applied the Cinematic style</li><li>Added an Epic music bed</li></ul></div>
            <div class="ms-u">Faster cuts and a teal &amp; orange grade</div>
            <div class="ms-a">Tightened the pacing and graded every shot.<ul><li>Pacing ×1.3</li><li>Look: Teal &amp; Orange</li></ul></div>
          </div>
          <div class="ms-viewer"><canvas data-live="travel" width="640" height="360"></canvas></div>
          <div class="ms-insp"><div class="ms-h">Inspector</div>${['Zoom', 'Position', 'Rotation', 'Opacity', 'Exposure', 'Saturation'].map((n, i) => `<div class="ms-prop"><span>${n}</span><i style="--v:${[55, 40, 50, 100, 62, 70][i]}%"></i></div>`).join('')}</div>
        </div>
        <div class="ms-tl" id="mstl">
          <div class="ms-track"><span>V3</span><div class="ms-lane">${[[3, 14], [19, 12], [34, 15], [52, 13], [69, 12], [84, 12]].map(([l, w]) => `<b class="cap" style="left:${l}%;width:${w}%"></b>`).join('')}</div></div>
          <div class="ms-track"><span>V2</span><div class="ms-lane"><b class="ttl" style="left:0;width:17%">Title</b></div></div>
          <div class="ms-track"><span>V1</span><div class="ms-lane">${[0, 16.6, 33.3, 50, 66.6, 83.3].map((l, i) => `<b class="vid" style="left:${l}%;width:16.4%">Shot ${i + 1}</b>`).join('')}</div></div>
          <div class="ms-track"><span>A2</span><div class="ms-lane"><b class="mus" style="left:0;width:100%">Music · Epic</b></div></div>
          <div class="ms-ph" id="msph"></div>
        </div>
      </div>
    </section>

    <section class="mk-sec">
      <div class="mk-head"><div class="mk-eyebrow">The rough cut writes itself</div><h2>Skip the busywork. Keep the craft.</h2></div>
      <div class="mk-vs">
        <div class="mk-vs-col old"><h3>Plain editing</h3><ul><li>Scrub through every clip</li><li>Drag shots onto the timeline one by one</li><li>Hand-place every title and caption</li><li>Hunt for music and trim it to length</li><li>Re-cut for 9:16, 1:1 and 16:9</li></ul></div>
        <div class="mk-vs-col new"><h3>Vibe editing</h3><ul><li>Describe the edit in one sentence</li><li>Get a full timeline with titles, captions and music</li><li>Refine by chatting: “faster”, “warmer”, “swap shot 3”</li><li>Fine-tune frame by frame in Studio</li><li>Change aspect ratio with one prompt</li></ul></div>
      </div>
    </section>

    <section class="mk-sec">
      <div class="mk-head"><div class="mk-eyebrow">A real editor underneath</div><h2>The speed of AI. The control of an NLE.</h2><p>Zhorts isn't a black box. Every prompt becomes clips, keyframes and grades on a timeline you can grab and change.</p></div>
      <div class="mk-grid">
        <div class="mk-feat"><div class="ic">${I.blade}</div><h3>A proper timeline</h3><p>Video, title, caption, audio and music tracks. Blade, ripple trim, snapping, linked A/V, markers and keyframes.</p></div>
        <div class="mk-feat"><div class="ic">${I.key}</div><h3>Shortcuts you already know</h3><p>J/K/L, A, B, T, N, M, ⌘B. Resolve-style keys, so your hands already know where to go.</p></div>
        <div class="mk-feat"><div class="ic">${I.sparkle}</div><h3>Ask Zhorts, right in Studio</h3><p>A chat panel beside the timeline. Select a clip and ask for a change, or hide the panel with ⌘/.</p></div>
        <div class="mk-feat"><div class="ic">${I.sliders}</div><h3>Grade by asking</h3><p>“Teal and orange”, “warmer”, “more contrast”. Looks apply per clip or to the whole edit.</p></div>
        <div class="mk-feat"><div class="ic">${I.undo}</div><h3>Every prompt is a version</h3><p>Try a wild idea, then restore the last good cut in one click. Full undo history too.</p></div>
        <div class="mk-feat"><div class="ic">${I.eye}</div><h3>Your media stays with you</h3><p>Footage is processed in your browser. Only your text prompts go to the AI.</p></div>
      </div>
    </section>

    <section class="mk-sec">
      <div class="mk-head"><div class="mk-eyebrow">Round-trip</div><h2>Finish where you always finish</h2><p>Export the timeline, not just a video. Clips, titles and cuts land on the right tracks in your NLE.</p></div>
      <div class="mk-exports">
        <div class="mk-x"><b>DaVinci Resolve</b><span>.fcpxml</span><p>Spine edit with connected titles and audio lanes.</p></div>
        <div class="mk-x"><b>Premiere Pro</b><span>.xml</span><p>Sequence with clip items and text generators.</p></div>
        <div class="mk-x"><b>Any NLE</b><span>.edl</span><p>CMX3600 edit list with transitions noted.</p></div>
        <div class="mk-x"><b>Pipelines</b><span>.otio</span><p>OpenTimelineIO for custom tools and scripts.</p></div>
      </div>
    </section>

    <section class="mk-sec">
      <div class="mk-head"><div class="mk-eyebrow">FAQ</div><h2>Questions editors ask</h2></div>
      ${faqHTML([
        ['Does this replace my NLE?', 'No. Zhorts gets you to a strong first cut fast. Finish it in Zhorts Studio, or export the timeline and keep going in DaVinci Resolve or Premiere Pro.'],
        ['What comes across when I export a timeline?', 'Your cuts, clip timing, titles, captions and music land on matching tracks. Media is linked by file name, so you relink once after import. AI-generated scenes arrive as editable text titles.'],
        ['Can I bring my own footage?', 'Yes. Drop video, photos and audio into a prompt or the media pool. Ask for “a 30 second promo from my clips” and Zhorts cuts them together.'],
        ['Which AI does it use?', 'Connect your Claude API key for open-ended prompts and real scripts. Without a key, a built-in editing engine handles common requests offline.'],
      ])}
    </section>

    <section class="mk-sec mk-final">
      <h2>Your first cut, before your coffee cools.</h2>
      <p>Describe the edit. Watch the timeline build itself.</p>
      <a class="btn grad lg" href="#" data-top>Start vibe editing ${arrow}</a>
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
  const ph = $('#msph', root);
  return livePreviews(root, (it, t) => { ph.style.left = `calc(34px + (100% - 34px) * ${Math.min(1, t / it.dur)})`; });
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
  root.innerHTML = `
  <div class="landing mk">
    <div class="landing-glow soft"></div>
    ${headerHTML()}
    <section class="hero mk-hero mk-price-hero">
      <h1>Pricing</h1>
      <p class="sub">Start for free. Upgrade as your Shorts grow.</p>
      <div class="seg mk-bill"><button data-bill="m">Monthly</button><button data-bill="y">Yearly <em>Save 20%</em></button></div>
    </section>
    <section class="mk-sec mk-wide"><div class="mk-plans" id="plans"></div></section>

    <section class="mk-sec">
      <div class="mk-head"><h2>Compare plans</h2></div>
      <div class="mk-table-wrap"><table class="mk-table">
        <thead><tr><th></th>${PLANS.map(p => `<th>${p.name}</th>`).join('')}</tr></thead>
        <tbody>${COMPARE.map(r => `<tr><td>${r[0]}</td>${r.slice(1).map(v => `<td class="${v === '✓' ? 'y' : v === '—' ? 'n' : ''}">${v === '✓' ? check : v}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>
    </section>

    <section class="mk-sec">
      <div class="mk-head"><div class="mk-eyebrow">FAQ</div><h2>Billing questions</h2></div>
      ${faqHTML([
        ['What are AI credits?', 'Every time the AI edits your video it uses a few credits, depending on how much it reads and writes. A typical edit costs 1–3 credits, and writing a whole new script costs a bit more. You can see the cost under each reply. The built-in editor (no AI) is always free.'],
        ['What happens when I run out of credits?', 'Editing keeps working with the built-in engine. Your monthly credits refill on the 1st, or you can upgrade for more.'],
        ['What counts as a Short?', 'Each finished vertical video you export counts as one Short. Chatting, editing and previewing are free, so iterate as much as you like.'],
        ['Can I cancel anytime?', 'Yes. Cancel from your account settings and you keep your plan until the end of the billing period.'],
        ['Is there a student or non-profit discount?', 'Yes. Get in touch and we\'ll sort it out.'],
        ['Can I use my own Claude API key?', 'Yes, on any plan. Your key is stored only in your browser and sent straight to Anthropic.'],
        ['What happens to unused Shorts and credits?', 'Monthly Shorts and credits reset at the start of each month and don\'t roll over.'],
      ])}
    </section>

    <section class="mk-sec mk-final">
      <h2>Make your first Short free.</h2>
      <p>No credit card needed.</p>
      <div class="row" style="justify-content:center;gap:10px"><a class="btn grad lg" href="#/youtube">${YT_ICON} I have a YouTube video</a><a class="btn lg" href="#/editors">I'm a video editor</a></div>
    </section>
    ${footerHTML()}
  </div>`;

  bindHeader(root);
  const render = () => {
    root.querySelectorAll('[data-bill]').forEach(b => b.classList.toggle('on', (b.dataset.bill === 'y') === yearly));
    $('#plans', root).innerHTML = PLANS.map(p => {
      const price = p.m == null ? `<div class="amt">Custom</div>` : `<div class="amt">$${yearly ? p.y : p.m}<small>/month</small></div>`;
      const note = p.m == null ? 'Tailored to your team' : p.m === 0 ? 'Free forever' : yearly ? `$${p.y * 12} billed yearly` : 'Billed monthly';
      return `<div class="mk-plan ${p.pop ? 'pop' : ''}">
        ${p.pop ? '<div class="badge">Most popular</div>' : ''}
        <h3>${p.name}</h3><p class="blurb">${p.blurb}</p>
        ${price}<div class="note">${note}</div>
        <a class="btn ${p.pop ? 'grad' : p.key === 'free' ? 'primary' : ''} full" href="${p.key === 'team' ? '#/pricing' : '#/'}" data-plan="${p.key}">${p.cta}</a>
        <ul>${p.feats.map(f => `<li>${check}${f}</li>`).join('')}</ul>
      </div>`;
    }).join('');
  };
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-bill]'); if (b) { yearly = b.dataset.bill === 'y'; render(); }
    const t = e.target.closest('[data-plan="team"]'); if (t) { e.preventDefault(); toast('Teams is coming soon. We\'ll add a contact form here.', 'info', 3200); }
  });
  render();
  return () => {};
}
