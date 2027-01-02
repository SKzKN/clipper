// Shared UI bits: icons, settings modal, export menu, render dialog
import { langHTML, translate } from './i18n.js';
import { modal, toast, download, slug, esc, bus, PHONE } from './util.js';
import { aiSettings, zhortsModel, zhortsModels, setModel } from './ai.js';
import { listTaste, forgetTaste } from './taste.js';
import { EDITOR_MODELS, DEFAULT_EDITOR, PIPELINES, pipelineOf } from './config.js';
import { LIBRARY } from './style-library.js';
import { serverAIAvailable, creditsNow, fmtCredits } from './cloud.js';
import { FORMATS, exportTimeline, exportMusic, exportProjectFile, renderVideo, makes } from './export.js';
import { engine } from './engine.js';
import { S, clipLoad, clipsComing, bringAgain } from './store.js';

const P = d => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const I = {
  play: `<svg class="icon" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12.5-7.5z"/></svg>`,
  pause: `<svg class="icon" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/></svg>`,
  toStart: P('<path d="M6 5v14M19 5L9 12l10 7z"/>'),
  toEnd: P('<path d="M18 5v14M5 5l10 7-10 7z"/>'),
  stepB: P('<path d="M15 6l-6 6 6 6"/>'),
  stepF: P('<path d="M9 6l6 6-6 6"/>'),
  loop: P('<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 01-3 3H3"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  up: P('<path d="M12 19V5M5 12l7-7 7 7"/>'),
  clip: P('<path d="M21.4 11.1l-9.2 9.2a6 6 0 01-8.5-8.5l9.2-9.2a4 4 0 015.7 5.7l-9.2 9.2a2 2 0 01-2.8-2.8l8.5-8.5"/>'),
  sparkle: P('<path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z"/><path d="M19 3v4M21 5h-4"/>'),
  share: P('<path d="M4 12v7a2 2 0 002 2h12a2 2 0 002-2v-7M16 6l-4-4-4 4M12 2v13"/>'),
  download: P('<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3"/>'),
  gear: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>'),
  undo: P('<path d="M3 7v6h6"/><path d="M21 17a9 9 0 00-15-6.7L3 13"/>'),
  redo: P('<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0115-6.7L21 13"/>'),
  trash: P('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>'),
  blade: P('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>'),
  cursor: P('<path d="M4 3l7 17 2.5-7.5L21 10z"/>'),
  trim: P('<path d="M7 4v16M17 4v16M3 12h4M17 12h4"/>'),
  magnet: P('<path d="M6 3v8a6 6 0 0012 0V3"/><path d="M6 7h4M14 7h4"/>'),
  link: P('<path d="M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7"/>'),
  marker: P('<path d="M5 3h14v12l-7 6-7-6z"/>'),
  film: P('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4"/>'),
  phone: P('<rect x="7" y="2" width="10" height="20" rx="2"/>'),
  monitor: P('<rect x="2" y="5" width="20" height="13" rx="2"/>'),
  square: P('<rect x="4" y="4" width="16" height="16" rx="2"/>'),
  eye: P('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'),
  grid: P('<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>'),
  check: P('<path d="M20 6L9 17l-5-5"/>'),
  x: P('<path d="M18 6L6 18M6 6l12 12"/>'),
  chev: P('<path d="M6 9l6 6 6-6"/>'),
  sliders: P('<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>'),
  home: P('<path d="M3 10l9-7 9 7v10a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>'),
  music: P('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'),
  media: P('<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3"/>'),
  cut: P('<path d="M3 6h18M3 12h12M3 18h7"/>'),
  edit: P('<rect x="2" y="4" width="20" height="5" rx="1"/><rect x="5" y="12" width="9" height="3" rx="1"/><rect x="10" y="17" width="12" height="3" rx="1"/>'),
  fusion: P('<circle cx="6" cy="12" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="18" cy="18" r="3"/><path d="M9 12h3l3-5M12 12l3 5"/>'),
  color: P('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="8" r="2"/><circle cx="8.5" cy="14" r="2"/><circle cx="15.5" cy="14" r="2"/>'),
  fairlight: P('<path d="M4 15v-4M8 19V5M12 16V8M16 20V4M20 14v-4"/>'),
  deliver: P('<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>'),
  key: P('<circle cx="7.5" cy="15.5" r="5.5"/><path d="M21 2l-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>'),
  diamond: `<svg viewBox="0 0 10 10"><path d="M5 0l5 5-5 5-5-5z" fill="currentColor"/></svg>`,
};

const aboutModel = id => { const m = PIPELINES.find(x => x.id === id) || (EDITOR_MODELS.some(x => x.id === id) ? null : pipelineOf()); return m ? `${m.name}: ${m.about} About ${m.per10} credits for every 10 seconds.` : 'This model plans the edit; Zhorts Lite does the rest.'; };
// Said before Zhorts Max is switched on: it takes many times what the others do. yes / no: what happens after the answer
function warnOfCost(m, yes, no) {
  const c = creditsNow(); let sure = false;
  modal(`<h3>${m.name} uses a lot of credits</h3><p>It takes about ${m.per10} credits for every 10 seconds of video, so a 30-second video takes about ${m.per10 * 3}.</p>${c ? `<p>You have ${fmtCredits(c.total)} credits left.</p>` : ''}
    <div class="row" style="margin-top:14px"><div class="spacer"></div><button class="btn" data-close>Cancel</button><button class="btn primary" id="sure">Use ${m.name}</button></div>`, {
    width: 420,
    onMount(box, close) {
      const b = box.querySelector('#sure'); b.onclick = () => { sure = true; close(); yes(); }; b.focus({ preventScroll: true });
      new MutationObserver((_, o) => { if (box.isConnected) return; o.disconnect(); if (!sure) no?.(); }).observe(document.getElementById('modal-root'), { childList: true });
    },
  });
}
// Said before a new Short is started: what it takes with each model. → true to start, with the model that was chosen
export function askPrice({ secs, models }) {
  const cur = zhortsModel().id, c = creditsNow(), first = models.find(x => x.m.id === cur && x.enough) || models.findLast(x => x.enough); let go = false;
  return new Promise(done => modal(`<h3>Start this Short?</h3><p>It will be about ${secs} seconds long.</p>
    <div class="prices" role="radiogroup" aria-label="Model">${models.map(({ m, cost, most, enough }) => `<label><input type="radio" name="price" value="${m.id}"${m === first?.m ? ' checked' : ''}${enough ? '' : ' disabled'}><span><b translate="no">${m.name}</b><small>${enough ? m.about : 'Not enough credits'}</small></span><em>${most > cost ? `${cost}–${most} credits` : `About ${cost} credits`}</em></label>`).join('')}</div>
    <p>It takes more when Zhorts has to draw something again.</p>
    ${c ? `<p>You have ${fmtCredits(c.total)} credits left.</p>` : ''}
    <div class="row"><div class="spacer"></div><button class="btn" data-close>Cancel</button><button class="btn primary" id="go">Make this Short</button></div>`, {
    width: 460,
    onMount(box, close) {
      const b = box.querySelector('#go'), shut = e => { if (e.key === 'Escape') close(); }; document.addEventListener('keydown', shut); b.focus({ preventScroll: true });
      b.onclick = () => { const id = box.querySelector('[name=price]:checked')?.value; if (id && id !== cur) setModel(id); go = true; close(); };
      new MutationObserver((_, o) => { if (box.isConnected) return; o.disconnect(); document.removeEventListener('keydown', shut); done(go); }).observe(document.getElementById('modal-root'), { childList: true });
    },
  }));
}
// What Zhorts has learned about this person's taste (js/taste.js); every line can be taken out.
const tasteHTML = () => { const l = listTaste(); return `<div class="field">Your taste<p class="tiny">${l.length ? 'Learned from the videos you export and from what you say you like. New videos lean this way.' : 'Nothing learned yet. Export a video, or say in the chat what you like, and new videos will lean that way.'}</p>${l.map(x => `<div class="taste-row"><span>${x.kind === 'look' ? 'Exported' : x.like ? 'Likes' : 'Avoids'}</span><b translate="no">${esc(x.kind === 'look' ? x.name : x.text)}</b><button type="button" class="tbtn" data-forget="${esc(x.id)}" title="Forget this" aria-label="Forget this">${I.x}</button></div>`).join('')}${l.length > 1 ? '<button type="button" class="btn sm" data-forget="">Forget all</button>' : ''}</div>`; };
export function openSettings() {
  const s = aiSettings.get();
  modal(`
    <h3>AI settings</h3>
    <div class="acct-lang set"><span>Language of the app</span>${langHTML()}</div>
    ${serverAIAvailable() ? `<div class="row">
      <div class="field" style="flex:1">Model<select id="ed">${(cur => `<optgroup label="Zhorts">${zhortsModels().map(m => `<option value="${m.id}" ${m.id === cur ? 'selected' : ''}>${m.name}</option>`).join('')}</optgroup><optgroup label="Single models">${EDITOR_MODELS.filter(m => !m.pipeline).map(m => `<option value="${m.id}" ${m.id === cur ? 'selected' : ''}>${m.name}</option>`).join('')}</optgroup>`)(EDITOR_MODELS.some(m => !m.pipeline && m.id === s.editor) ? s.editor : zhortsModel().id)}</select></div>
      ${true ? `<div class="field" style="flex:1">Look at the footage<select id="vi"><option value="1" ${s.vision !== false ? 'selected' : ''}>On (vision model)</option><option value="0" ${s.vision === false ? 'selected' : ''}>Off</option></select></div>` : ''}
      <div class="field" style="flex:1">Quality check<select id="qa"><option value="" ${s.qa !== 'off' ? 'selected' : ''}>On (every step is reviewed)</option><option value="off" ${s.qa === 'off' ? 'selected' : ''}>Off</option></select></div>
    </div>
    <div class="row"><div class="field" style="flex:1;min-width:0">Template<select id="tp" style="width:100%;min-width:0"><option value="">Auto (the AI picks or designs one)</option><optgroup label="Style library">${LIBRARY.map(k => `<option value="${k.id}" ${k.id === s.template ? 'selected' : ''}>${k.name}</option>`).join('')}</optgroup></select></div></div>
    <p class="tiny"><span id="ed-about">${aboutModel(EDITOR_MODELS.some(m => !m.pipeline && m.id === s.editor) ? s.editor : zhortsModel().id)}</span> <span>Edits run on the Zhorts server and use your credits. The fields below are only for using your own Claude key instead.</span></p>` : ''}
    <div id="taste">${tasteHTML()}</div>
    <p>Zhorts runs a built-in editing engine offline. Connect Claude for open-ended prompts and real, topic-specific scripts. Your key is stored only in this browser and sent straight to Anthropic.</p>
    <div class="field">Anthropic API key<input id="k" type="password" placeholder="sk-ant-…" value="${esc(s.key || '')}" autocomplete="off"></div>
    <div class="row">
      <div class="field" style="flex:1">Model<select id="m">
        ${['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'].map(m => `<option ${m === s.model ? 'selected' : ''}>${m}</option>`).join('')}
      </select></div>
      <div class="field" style="flex:1">Effort<select id="e">
        ${['low', 'medium', 'high'].map(m => `<option ${m === s.effort ? 'selected' : ''}>${m}</option>`).join('')}
      </select></div>
    </div>
    <div class="row" style="margin-top:6px"><span class="tiny">${s.key ? 'Claude connected' : 'Using built-in engine'}</span><div class="spacer"></div>
      ${s.key ? '<button class="btn" id="clr">Disconnect</button>' : ''}<button class="btn" data-close>Cancel</button><button class="btn primary" id="save">Save</button></div>
  `, {
    onMount(m, close) {
      m.querySelector('#save').onclick = () => { aiSettings.set({ ...s, key: m.querySelector('#k').value.trim(), model: m.querySelector('#m').value, effort: m.querySelector('#e').value, ...(m.querySelector('#ed') ? { editor: m.querySelector('#ed').value } : {}), ...(m.querySelector('#tp') ? { template: m.querySelector('#tp').value } : {}), ...(m.querySelector('#vi') ? { vision: m.querySelector('#vi').value === '1' } : {}), ...(m.querySelector('#qa') ? { qa: m.querySelector('#qa').value } : {}) }); bus.emit('model'); toast('Settings saved'); close(); };
      const ed = m.querySelector('#ed'); let had = ed?.value; const told = () => { had = ed.value; m.querySelector('#ed-about').textContent = aboutModel(had); };
      if (ed) ed.onchange = () => { const to = zhortsModels().find(x => x.id === ed.value); if (to?.paid) warnOfCost(to, told, () => { ed.value = had; }); else told(); };
      const box = m.querySelector('#taste'); box.onclick = e => { const b = e.target.closest('[data-forget]'); if (!b) return; forgetTaste(b.dataset.forget ? [b.dataset.forget] : listTaste().map(x => x.id)); box.innerHTML = tasteHTML(); };
      const c = m.querySelector('#clr'); if (c) c.onclick = () => { aiSettings.set({ ...s, key: '' }); toast('Claude disconnected'); close(); };
    },
  });
}

export function dropdown(anchor, html, { align = 'right', onMount } = {}) {
  document.querySelectorAll('.dropdown').forEach(d => d.remove());
  const d = document.createElement('div'); d.className = 'dropdown'; d.innerHTML = html;
  const r = anchor.getBoundingClientRect(), vw = innerWidth, vh = innerHeight; // measured first: a menu that sticks out makes a phone zoom out
  d.style.left = d.style.top = '0'; document.body.appendChild(d); translate(d); const w = d.offsetWidth, h = d.offsetHeight; d.style.left = '';
  if (align === 'right') d.style.right = Math.max(8, Math.min(vw - r.right, vw - w - 8)) + 'px'; else if (r.left + w > vw - 8) d.style.right = '8px'; else d.style.left = r.left + 'px';
  d.style.top = (r.bottom + 6 + h > vh ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
  const off = e => { if (!d.contains(e.target) && e.target !== anchor) { d.remove(); removeEventListener('mousedown', off, true); } };
  setTimeout(() => addEventListener('mousedown', off, true));
  onMount?.(d, () => { d.remove(); removeEventListener('mousedown', off, true); });
  return d;
}

// Zhorts Lite, Pro or Max, and what a video takes with each
export function modelMenu(anchor, done) {
  const cur = zhortsModel().id, single = EDITOR_MODELS.find(m => !m.pipeline && m.id === aiSettings.get().editor);
  dropdown(anchor, `<div class="lbl">Model</div>${zhortsModels().map(m => `<div class="it model-it${!single && m.id === cur ? ' on' : ''}" role="button" tabindex="0" data-model="${m.id}"><i aria-hidden="true">${!single && m.id === cur ? I.check : ''}</i><div>${m.name}<small>${m.about}</small><small>About ${m.per10} credits for every 10 seconds</small></div></div>`).join('')}`, {
    align: 'left',
    onMount(d, close) {
      const take = e => { const it = e.target.closest('[data-model]'); if (!it) return; const to = zhortsModels().find(m => m.id === it.dataset.model), use = () => { setModel(to.id); done?.(); }; close(); if (to.paid && (single || to.id !== cur)) warnOfCost(to, use, done); else use(); };
      d.addEventListener('click', take); d.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); take(e); } else if (e.key === 'Escape') { close(); anchor.focus(); } });
      d.querySelector('.it.on, .it')?.focus({ preventScroll: true });
    },
  });
}

export function exportMenu(anchor, { onStudio } = {}) {
  const p = S.project;
  const fmt = makes();
  dropdown(anchor, `
    <div class="it" data-x="render">${I.film}<div>Render video<small>${fmt} · full resolution with music</small></div></div>
    <div class="sep"></div><div class="lbl">Send timeline to an editor</div>
    ${Object.entries(FORMATS).map(([k, f]) => `<div class="it" data-x="${k}">${I.download}<div>${f.label} <span style="color:var(--dim)">.${f.ext}</span><small>${f.hint}</small></div></div>`).join('')}
    <div class="it" data-x="music">${I.music}<div>Music stem<small>Zhorts_Music.wav — put it next to your media</small></div></div>
    <div class="sep"></div>
    <div class="it" data-x="project">${I.share}<div>Project file<small>.zhorts.json — share or back up</small></div></div>
    ${onStudio ? `<div class="it" data-x="studio">${I.sliders}<div>Open in Studio<small>Full editor: timeline, color, audio, deliver</small></div></div>` : ''}
  `, {
    onMount(d, close) {
      d.addEventListener('click', async e => {
        const it = e.target.closest('[data-x]'); if (!it) return;
        const k = it.dataset.x; close();
        if (k === 'render') return renderDialog();
        if (FORMATS[k]) { exportTimeline(p, k); toast(`${FORMATS[k].label} timeline downloaded`); return; }
        if (k === 'music') { try { toast('Rendering music stem…'); await exportMusic(p); } catch (err) { toast(err.message, 'error'); } return; }
        if (k === 'project') return exportProjectFile(p);
        if (k === 'studio') return onStudio();
      });
    },
  });
}

// ---------------------------------------------------------------- clips on their way from the account
// How far they are → { name, percent, here, all (MB), failed } or null when none is on its way.
export function clipsLoading(p) {
  const on = p.media.map(m => ({ m, c: clipLoad(m.id) })).filter(x => ['loading', 'failed'].includes(x.c?.state)); if (!on.length) return null;
  const sum = k => on.reduce((n, x) => n + x.c[k], 0), done = sum('done'), all = Math.max(done, sum('size')), mb = n => Math.round(n / 1e6);
  return { name: on[0].m.name, count: on.length, percent: all ? Math.min(99, Math.floor(done / all * 100)) : 0, here: mb(done), all: mb(all), failed: !on.some(x => x.c.state === 'loading') };
}
// Over the preview until they are here. host() → the element it stands in, which can change. → { draw, stop }
export function clipLoadCard(p, host) {
  const el = document.createElement('div'); el.className = 'clip-load';
  el.innerHTML = '<b></b><div class="progress"><div></div></div><small></small><button class="btn sm" type="button">Try again</button>';
  const [title, bar, small, again] = el.children;
  const draw = () => {
    const s = clipsLoading(p); if (!s) return el.remove();
    const at = host(); if (at && el.parentNode !== at) at.append(el);
    el.classList.toggle('failed', s.failed);
    title.textContent = s.failed ? 'Your clip hasn’t loaded' : s.count > 1 ? `Loading ${s.count} clips` : 'Loading your clip';
    small.textContent = s.failed ? 'Check your internet connection.' : `${s.percent}% · ${s.here} of ${s.all} MB`;
    bar.firstChild.style.width = s.percent + '%';
  };
  again.onclick = e => { e.stopPropagation(); bringAgain(p, ['failed']); };
  const off = bus.on('media', draw); draw();
  return { draw, stop() { off(); el.remove(); } };
}
// Playing and exporting have to wait for them. → true when there is something to wait for
export function notYet(p = S.project) {
  if (!p || !clipsComing(p).length) return false;
  const s = clipsLoading(p); toast(s.failed ? 'Your clip hasn’t loaded. Check your internet connection and press “Try again”.' : `Your clip is still loading (${s.percent}%).`, s.failed ? 'error' : undefined); return true;
}

export const SLOW = 'This computer was too slow to record the whole video: in some places the picture stands still. Close other programs and export again.';
const AGAIN = { sound: 'The sound was cut off for a moment, so the export started again.', sleep: 'The screen went dark, so the export started again.', stopped: 'The browser stopped the export, so it started again.' };
export function renderDialog({ scale = 1, bitrate = 12e6, name } = {}) {
  const p = S.project;
  if (notYet(p)) return;
  if (engine.duration() <= 0) return toast('Nothing to render yet', 'error');
  let job;
  const close = modal(`
    <h3>Rendering “${esc(p.name)}”</h3>
    <p id="how"></p>
    <div class="progress"><div id="bar"></div></div>
    <div class="row" style="margin-top:14px"><span id="pct" class="tiny">0%</span><div class="spacer"></div><button class="btn" id="cancel">Cancel</button></div>
  `, {
    width: 420,
    onMount(m) {
      job = renderVideo(engine, { scale, bitrate, onProgress: f => { m.querySelector('#bar').style.width = (f * 100).toFixed(1) + '%'; m.querySelector('#pct').textContent = Math.round(f * 100) + '%'; }, onAgain: why => toast(AGAIN[why], 'info', 6000), onWay: way => { m.querySelector('#how').textContent = way === 'film' ? (PHONE ? 'Your video is being made. Keep this page open until it’s done.' : 'Your video is being made. You can use other tabs meanwhile, but don’t close this one.') : `Rendering in real time (${Math.ceil(engine.duration())}s). Keep this tab visible until it finishes.`; } });
      m.querySelector('#cancel').onclick = () => { job.cancel(); close(); };
      // a click beside the dialog closes it: stop the render too, or it keeps playing and downloads out of sight
      m.parentNode.addEventListener('mousedown', e => { if (e.target === m.parentNode) job.cancel(); });
      job.done.then(({ blob, ext, late }) => { download(`${name || slug(p.name)}.${ext}`, blob); toast('Render complete — downloaded'); close(); if (late > 1) toast(SLOW, 'error', 12000); }).catch(e => {
        if (e.message === 'cancelled') return;
        m.querySelector('#how').textContent = e.message; m.querySelector('.progress').remove(); m.querySelector('#pct').remove(); m.querySelector('#cancel').textContent = 'Close'; // it stays until it is read
      });
    },
  });
  return job;
}
