// #/next — "Cutting room" redesign mockup of the home page. Lives beside the current home (#/) for comparison.
import { esc, timeAgo, toast, $ } from './util.js';
import { newProject, saveProjectNow, listProjects, importFile, ASPECTS, STYLES } from './store.js';
import { I } from './ui.js';
import { Engine } from './engine.js';
import { localPlan, applyOps } from './ai.js';
import { TEMPLATES } from './landing.js';

const MARK = `<svg class="cr-mark" viewBox="0 0 28 28" aria-hidden="true"><rect x="1" y="1" width="26" height="26" rx="7" fill="#141414"/><rect x="13" y="6" width="2.4" height="16" rx="1.2" fill="#ff4a1c"/><circle cx="14.2" cy="6.4" r="3" fill="#ff4a1c"/></svg>`;
export const CR_LOGO = `<a class="cr-brand" href="#/next">${MARK}<span>zhorts</span></a>`;

// Prompt → frame pairs. Each frame is rendered live by the real engine from exactly this prompt.
const EXAMPLES = [
  { prompt: 'Three tips for better phone photos: "Clean your lens" "Tap to set exposure" "Shoot in the shade"', style: 'minimal', at: 1 },
  { prompt: 'Cinematic recap of a sunrise hike: "4:50am, headlamps on" "The last ridge" "Worth every step"', style: 'cinematic', at: 2 },
  { prompt: 'Energetic gym clip: "Nobody quits in week one" "They quit in week three" "Plan for week three"', style: 'energetic', at: 2 },
  { prompt: 'Retro facts short: "The Game Boy launched in 1989" "It ran on four AA batteries" "Tetris came in the box"', style: 'retro', at: 1 },
  { prompt: 'Documentary short about vinyl: "1948: the first LP" "1991: CDs take over" "2023: vinyl outsells CDs again"', style: 'documentary', at: 3 },
];

function buildProject(prompt, style, aspect = '9:16') {
  const p = newProject('Example'); p.settings.style = style; p.settings.aspect = aspect;
  applyOps(p, localPlan(p, prompt).ops.map(o => (o.op === 'generate' ? { ...o, style, aspect } : o)));
  p.clips.forEach(c => { if (c.scene) c.scene.emoji = ''; }); // redesign: no default emoji
  return p;
}
function frameAt(eng, p, sceneIndex, w) {
  const scenes = p.clips.filter(c => c.type === 'scene').sort((a, b) => a.start - b.start);
  const c = scenes[Math.min(sceneIndex, scenes.length - 1)];
  eng.p = p; eng.resize(0.5);
  return eng.still(c ? c.start + c.duration * 0.55 : 1, w);
}

export function mountLandingNext(root, { open }) {
  const files = [];
  const mine = listProjects();
  root.innerHTML = `
  <div class="cr">
    <nav class="cr-nav">
      ${CR_LOGO}
      <div class="cr-links"><a href="#templates" data-jump="templates">Templates</a><a href="#/youtube">For YouTubers</a><a href="#/editors">For editors</a></div>
      <div class="cr-sp"></div>
      <a class="cr-link" href="#" data-studio>Open Studio</a>
      <button class="cr-btn" data-start>Start editing</button>
    </nav>

    <header class="cr-hero">
      <h1>Describe the edit.<br>Get the timeline.</h1>
      <p>Write what you want, add your clips, and Zhorts cuts a first version you can keep refining by chat or finish in DaVinci Resolve and Premiere.</p>
      <div class="cr-prompt" id="pb">
        <div class="cr-atts" id="atts"></div>
        <textarea id="prompt" rows="2" placeholder="A 30 second Short from my clips. Open on the funniest moment, bold captions."></textarea>
        <div class="cr-prompt-bar">
          <button class="cr-icon" title="Add clips, photos or audio" data-attach>${I.plus}</button>
          <select class="cr-sel" id="aspect">${Object.entries(ASPECTS).map(([k, a]) => `<option value="${k}">${a.label}</option>`).join('')}</select>
          <select class="cr-sel" id="style"><option value="">Any style</option>${Object.entries(STYLES).map(([k, s]) => `<option value="${k}">${s.name}</option>`).join('')}</select>
          <div class="cr-sp"></div>
          <button class="cr-send" id="go" disabled title="Create">${I.up}</button>
        </div>
        <input type="file" id="file" multiple accept="video/*,image/*,audio/*" hidden>
      </div>
    </header>

    <section class="cr-strip-wrap" aria-label="Examples">
      <div class="cr-strip">${EXAMPLES.map((e, i) => `
        <figure class="cr-ex" data-ex="${i}">
          <div class="cr-ex-frame" id="ex${i}"></div>
          <figcaption><q>${esc(e.prompt)}</q><span>${STYLES[e.style].name} · 9:16</span></figcaption>
        </figure>`).join('')}
      </div>
      <p class="cr-note">Every frame above was rendered by Zhorts from the sentence under it. Click one to open it.</p>
    </section>

    <section class="cr-facts">
      <div><h3>Exports a real timeline</h3><p>.fcpxml for DaVinci Resolve, .xml for Premiere Pro, plus EDL and OpenTimelineIO. Clips, titles and music land on their own tracks.</p></div>
      <div><h3>Your footage stays with you</h3><p>Clips are stored in your browser. Only your written prompts and the project outline are sent to the AI.</p></div>
      <div><h3>Every prompt is a version</h3><p>Try a bolder cut without worrying. Any earlier version is one click away.</p></div>
    </section>

    ${mine.length ? `<section class="cr-sec" id="projects">
      <div class="cr-sec-head"><h2>Your projects</h2></div>
      <div class="cr-grid">${mine.slice(0, 8).map(x => `
        <a class="cr-card" href="#/p/${x.id}"><div class="cr-thumb">${x.thumb ? `<img src="${x.thumb}" alt="">` : ''}</div><b>${esc(x.name)}</b><small>Edited ${timeAgo(x.updatedAt)} · ${x.aspect}</small></a>`).join('')}
      </div></section>` : ''}

    <section class="cr-sec" id="templates">
      <div class="cr-sec-head"><h2>Start from a template</h2><span>Opens as a new project you can change.</span></div>
      <div class="cr-grid" id="tpl">${TEMPLATES.map((t, i) => `
        <button class="cr-card" data-tpl="${i}"><div class="cr-thumb" id="tt${i}"></div><b>${esc(t.title)}</b><small>${STYLES[t.style].name} · ${t.aspect}</small></button>`).join('')}
      </div>
    </section>

    <footer class="cr-foot">
      ${CR_LOGO}
      <div class="cr-foot-links"><a href="#/youtube">For YouTubers</a><a href="#/editors">For editors</a><a href="#/">Current design</a></div>
      <small>Free while in beta. Runs in your browser.</small>
    </footer>
  </div>`;

  const ta = $('#prompt', root), go = $('#go', root);
  const upd = () => { go.disabled = !ta.value.trim() && !files.length; ta.style.height = 'auto'; ta.style.height = Math.min(220, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', upd);
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!go.disabled) create(); } });

  const renderAtts = () => {
    $('#atts', root).innerHTML = files.map((f, i) => `<span class="cr-att">${esc(f.name)}<button data-rm="${i}" title="Remove">${I.x}</button></span>`).join('');
    upd();
  };
  const addFiles = list => { for (const f of list) if (/^(video|image|audio)\//.test(f.type)) files.push(f); renderAtts(); };
  $('[data-attach]', root).onclick = () => $('#file', root).click();
  $('#file', root).onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  $('#atts', root).onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { files.splice(+b.dataset.rm, 1); renderAtts(); } };
  const pb = $('#pb', root);
  pb.addEventListener('dragover', e => { e.preventDefault(); pb.classList.add('drag'); });
  pb.addEventListener('dragleave', () => pb.classList.remove('drag'));
  pb.addEventListener('drop', e => { e.preventDefault(); pb.classList.remove('drag'); addFiles(e.dataTransfer.files); });

  async function create(text = ta.value.trim(), opts = {}) {
    const p = newProject();
    p.settings.aspect = opts.aspect || $('#aspect', root).value;
    const st = opts.style || $('#style', root).value;
    if (st) p.settings.style = st;
    go.disabled = true;
    const ids = [];
    for (const f of files) { try { ids.push((await importFile(p, f)).id); } catch (e) { toast(e.message, 'error'); } }
    let prompt = text || 'Make a short from my clips';
    if (st && !new RegExp(STYLES[st].name, 'i').test(prompt)) prompt += ` (${STYLES[st].name.toLowerCase()} style)`;
    saveProjectNow(p);
    sessionStorage.setItem('zhorts.pending.' + p.id, JSON.stringify({ text: prompt, attachments: ids }));
    open(p.id);
  }
  go.onclick = () => create();
  $('[data-start]', root).onclick = () => { ta.focus(); ta.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  $('[data-studio]', root).onclick = e => {
    e.preventDefault();
    let id = listProjects()[0]?.id;
    if (!id) { const p = newProject('Untitled timeline'); p.settings.aspect = $('#aspect', root).value; saveProjectNow(p); id = p.id; }
    location.hash = `#/studio/${id}/edit`;
  };
  root.querySelectorAll('[data-jump]').forEach(a => (a.onclick = e => { e.preventDefault(); $('#' + a.dataset.jump, root)?.scrollIntoView({ behavior: 'smooth' }); }));
  root.querySelector('.cr-strip').onclick = e => { const f = e.target.closest('[data-ex]'); if (f) { const x = EXAMPLES[+f.dataset.ex]; create(x.prompt, { style: x.style, aspect: '9:16' }); } };
  $('#tpl', root).onclick = e => { const c = e.target.closest('[data-tpl]'); if (c) { const t = TEMPLATES[+c.dataset.tpl]; create(t.prompt, { style: t.style, aspect: t.aspect }); } };

  // render example frames and template thumbnails with the real engine
  const draw = () => {
    const eng = new Engine();
    EXAMPLES.forEach((x, i) => { const el = $('#ex' + i, root); if (el) el.replaceChildren(frameAt(eng, buildProject(x.prompt, x.style), x.at, 360)); });
    TEMPLATES.forEach((t, i) => {
      const el = $('#tt' + i, root); if (!el) return;
      const p = buildProject(t.prompt, t.style, t.aspect);
      const c = frameAt(eng, p, 1, 320); el.replaceChildren(c);
    });
  };
  (document.fonts?.ready || Promise.resolve()).then(() => setTimeout(draw, 30));
  return () => {};
}
