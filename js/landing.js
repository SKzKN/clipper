// Landing page: hero prompt box, your projects, community templates
import { LOGO_SVG, WORDMARK, esc, timeAgo, toast, $ } from './util.js';
import { newProject, saveProjectNow, listProjects, deleteProject, importFile, ASPECTS, STYLES } from './store.js';
import { I, openSettings } from './ui.js';
import { Engine } from './engine.js';
import { localPlan, applyOps } from './ai.js';

export const TEMPLATES = [
  { title: 'Compound interest in 20s', prompt: 'Make a 20 second explainer short about compound interest', style: 'energetic', aspect: '9:16', by: 'finance' },
  { title: 'Product launch teaser', prompt: 'Create a product launch teaser for Nimbus, a note-taking app', style: 'neon', aspect: '9:16', by: 'startups' },
  { title: 'Morning routine', prompt: 'Make a calm short about a 5 minute morning routine', style: 'dreamy', aspect: '9:16', by: 'wellness' },
  { title: 'History of the espresso', prompt: 'Documentary short about the history of espresso coffee', style: 'documentary', aspect: '9:16', by: 'history' },
  { title: 'Travel diary: Lisbon', prompt: 'Cinematic travel recap about three days in Lisbon', style: 'cinematic', aspect: '16:9', by: 'travel' },
  { title: 'Design tips', prompt: 'Minimal short with 4 design tips for beginners', style: 'minimal', aspect: '1:1', by: 'design' },
  { title: '90s game facts', prompt: 'Retro short about retro game facts from the 90s', style: 'retro', aspect: '9:16', by: 'gaming' },
  { title: 'How to sleep better', prompt: 'How to sleep better in 4 steps, 25 seconds', style: 'dreamy', aspect: '4:5', by: 'health' },
];

const SUGGEST = ['Explainer about black holes', 'Launch teaser for my app', 'Recap video from my clips', 'Top 3 tips for public speaking', 'Recipe short: 10-minute ramen'];

let thumbEngine;
function templateThumb(t) {
  thumbEngine ||= new Engine();
  const p = newProject(t.title); p.settings.style = t.style; p.settings.aspect = t.aspect;
  applyOps(p, localPlan(p, t.prompt).ops.map(o => (o.op === 'generate' ? { ...o, style: t.style, aspect: t.aspect } : o)));
  thumbEngine.p = p; thumbEngine.resize(0.5);
  const c = thumbEngine.still(Math.min(1.6, p.clips[0]?.duration * 0.7 || 1), 240);
  return c.toDataURL('image/jpeg', 0.8);
}

export function mountLanding(root, { open }) {
  const files = [];
  root.innerHTML = `
  <div class="landing">
    <div class="landing-glow"></div>
    <nav class="nav">
      <a class="brand" href="#/">${LOGO_SVG(26)}${WORDMARK}</a>
      <div class="links"><a href="#/app" data-scroll="templates">Templates</a><a href="#/app" data-scroll="projects">Projects</a><a href="#" data-studio-info>Studio</a><a href="#/pricing">Pricing</a><a href="#" data-learn>Learn</a></div>
      <div class="spacer"></div>
      <button class="btn ghost" data-settings>${I.key} Connect Claude</button>
      <button class="btn primary" data-focus>Get started</button>
    </nav>
    <section class="hero">
      <div class="pill">Vibe editing is here <span>New</span></div>
      <h1>Edit something <span class="logo-inline">${LOGO_SVG(56)}<span class="wordmark" style="font-size:inherit"><b>Z</b>horts</span></span></h1>
      <p class="sub">Create shorts and videos by chatting with AI</p>
      <div class="prompt-box" id="pb">
        <div class="attach-list" id="atts"></div>
        <textarea id="prompt" rows="3" placeholder="Ask Zhorts to create a short about…"></textarea>
        <div class="prompt-actions">
          <button class="round" title="Attach clips, photos or audio" data-attach>${I.plus}</button>
          <select class="chip" id="aspect">${Object.entries(ASPECTS).map(([k, a]) => `<option value="${k}">${k} ${a.label.split(' ')[0]}</option>`).join('')}</select>
          <select class="chip" id="style"><option value="">Auto style</option>${Object.entries(STYLES).map(([k, s]) => `<option value="${k}">${s.name}</option>`).join('')}</select>
          <div class="spacer"></div>
          <button class="send" id="go" disabled title="Create">${I.up}</button>
        </div>
        <input type="file" id="file" multiple accept="video/*,image/*,audio/*" hidden>
      </div>
      <div class="suggests">${SUGGEST.map(s => `<button class="chip" data-sug="${esc(s)}">${esc(s)} ${I.up.replace('class="icon"', 'class="icon" style="transform:rotate(45deg);width:12px;height:12px"')}</button>`).join('')}</div>
    </section>
    <section class="section" id="projects">
      <div class="section-card">
        <div class="row"><h2>Your projects</h2><div class="spacer"></div><label class="btn sm">${I.share} Import project<input type="file" id="imp" accept=".json" hidden></label></div>
        <div class="grid" id="mine"></div>
      </div>
    </section>
    <section class="section" id="templates" style="padding-top:0">
      <div class="section-card">
        <div class="row"><h2>From the community</h2><div class="spacer"></div><span style="color:var(--dim);font-size:13px">Click a template to remix it</span></div>
        <div class="grid" id="tpl"></div>
      </div>
    </section>
    <div class="footer">Zhorts · vibe editing prototype · timelines export to DaVinci Resolve & Premiere Pro</div>
  </div>`;

  const ta = $('#prompt', root), go = $('#go', root);
  const upd = () => { go.disabled = !ta.value.trim() && !files.length; ta.style.height = 'auto'; ta.style.height = Math.min(240, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', upd);
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!go.disabled) create(); } });
  setTimeout(() => ta.focus(), 50);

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
  root.querySelectorAll('[data-sug]').forEach(b => (b.onclick = () => { ta.value = b.dataset.sug; upd(); ta.focus(); }));
  $('[data-settings]', root).onclick = openSettings;
  $('[data-focus]', root).onclick = () => ta.focus();
  root.querySelectorAll('[data-scroll]').forEach(a => (a.onclick = e => { e.preventDefault(); $('#' + a.dataset.scroll, root)?.scrollIntoView({ behavior: 'smooth' }); }));
  $('[data-learn]', root).onclick = e => { e.preventDefault(); toast('Type what you want, then keep chatting to refine. Open Studio for full control.', 'info', 4200); };
  // Studio: open the most recent project in the pro editor, or a fresh empty one.
  $('[data-studio-info]', root).onclick = e => {
    e.preventDefault();
    let id = listProjects()[0]?.id;
    if (!id) { const p = newProject('Untitled timeline'); p.settings.aspect = $('#aspect', root).value; saveProjectNow(p); id = p.id; }
    location.hash = `#/studio/${id}/edit`;
  };

  // projects
  const renderMine = () => {
    const list = listProjects();
    $('#mine', root).innerHTML = list.length ? list.map(x => `
      <div class="card" data-open="${x.id}">
        <div class="thumb">${x.thumb ? `<div class="bgblur" style="background-image:url(${x.thumb})"></div><img src="${x.thumb}">` : `<div style="color:var(--dim)">${I.film}</div>`}</div>
        <div class="meta"><div class="av">${esc((x.name || 'U')[0].toUpperCase())}</div><div style="min-width:0"><b>${esc(x.name)}</b><small>Edited ${timeAgo(x.updatedAt)} · ${x.aspect}</small></div><button class="del" data-del="${x.id}" title="Delete">${I.trash}</button></div>
      </div>`).join('') : `<div class="empty-note" style="grid-column:1/-1">No projects yet — describe a video above and Zhorts will cut it for you.</div>`;
  };
  renderMine();
  $('#mine', root).onclick = e => {
    const d = e.target.closest('[data-del]');
    if (d) { e.stopPropagation(); if (confirm('Delete this project? This cannot be undone.')) { deleteProject(d.dataset.del); renderMine(); } return; }
    const c = e.target.closest('[data-open]'); if (c) open(c.dataset.open);
  };
  $('#imp', root).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const p = JSON.parse(await f.text()); if (!p.clips || !p.settings) throw new Error('Not a Zhorts project');
      p.id = 'p_' + Math.random().toString(36).slice(2, 9); saveProjectNow(p); toast('Project imported (media must be re-imported)'); renderMine();
    } catch (err) { toast(err.message, 'error'); }
  };

  // templates (thumbnails rendered by the real engine)
  const tpl = $('#tpl', root);
  tpl.innerHTML = TEMPLATES.map((t, i) => `<div class="card" data-tpl="${i}"><div class="thumb" id="tt${i}"></div><div class="meta"><div class="av">${esc(t.by[0].toUpperCase())}</div><div style="min-width:0"><b>${esc(t.title)}</b><small>@${t.by} · ${STYLES[t.style].name} · ${t.aspect}</small></div></div></div>`).join('');
  const draw = () => TEMPLATES.forEach((t, i) => { const url = templateThumb(t); const el = $('#tt' + i, root); if (el) el.innerHTML = `<div class="bgblur" style="background-image:url(${url})"></div><img src="${url}">`; });
  (document.fonts?.ready || Promise.resolve()).then(() => setTimeout(draw, 30));
  tpl.onclick = e => { const c = e.target.closest('[data-tpl]'); if (!c) return; const t = TEMPLATES[+c.dataset.tpl]; create(t.prompt, { style: t.style, aspect: t.aspect }); };
  return () => {};
}
