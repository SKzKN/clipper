// Zhorts Studio — the advanced, Resolve-style editor (Media · Cut · Edit · Fusion · Color · Fairlight · Deliver)
import { LOGO_SVG, esc, tc, toast, $, $$, bus, clamp, snapFrame, uid, download, slug, pageLetters } from './util.js';
import { S, commit, undo, redo, pushUndo, setClipLength, snapshotOf, nothingNew, end, clipsOn, timelineDuration, importFile, saveProject, mediaOf, mediaURL, makeClip, carve, splitClip, roleTrack, canvasSize, STYLES, adoptStyle, LOOKS, MOODS, TRANSITIONS, CAPTION_STYLES, ASPECTS, mediaStore, clipLoad, clipsHere, bringAgain } from './store.js';
import { engine, transformAt } from './engine.js';
import { isDrawn, drawnWords, reword } from './drawn.js';
import { openCaptionGallery } from './caption-ui.js';
import { createTimeline, TL, dropItem } from './timeline.js';
import { I, openSettings, exportMenu, dropdown, clipLoadCard, notYet, SLOW } from './ui.js';
import { finalize, syncCaptions, syncMusic, plan, applyOps, notFound, stepIn, takeStep, plainEdit } from './ai.js';
import { saysYes } from './small-edits.js';
import { ensureTranscripts } from './transcribe.js';
import { stepLabel } from './progress.js';
import { tr } from './i18n.js';
import { FORMATS, exportTimeline, exportMusic, exportProjectFile, renderVideo, makes, canFilm } from './export.js';

const PAGES = [['media', 'Media', I.media], ['edit', 'Edit', I.edit], ['fusion', 'Fusion', I.fusion], ['fairlight', 'Fairlight', I.fairlight], ['deliver', 'Deliver', I.deliver]];
// Pages kept in code but not shown in the page bar (still reachable via #/studio/:id/<page>).
const HIDDEN_PAGES = new Set(['fusion', 'fairlight']);
const AI_OPEN_KEY = 'zhorts.studio.aiOpen';
const KF = ['x', 'y', 'scale', 'rotation', 'opacity'];
const graded = c => ['scene', 'video', 'image', 'solid'].includes(c.type);

function viewerHTML(title = 'Timeline') {
  return `<div class="pnl viewer"><div class="pnl-h"><span>${title}</span><div class="spacer"></div><span class="vname" style="color:#888"></span></div>
    <div class="vscreen" data-slot></div>
    <div class="vbar"><span class="dur"></span>
      <button class="tbtn" data-t="start" title="Go to start (Home)">${I.toStart}</button>
      <button class="tbtn" data-t="back" title="Previous frame (←)">${I.stepB}</button>
      <button class="tbtn" data-t="play" title="Play / Pause (Space)">${I.play}</button>
      <button class="tbtn" data-t="fwd" title="Next frame (→)">${I.stepF}</button>
      <button class="tbtn" data-t="end" title="Go to end (End)">${I.toEnd}</button>
      <button class="tbtn" data-t="loop" title="Loop">${I.loop}</button>
      <span class="tcd">00:00:00:00</span></div></div>`;
}
const prop = (label, path, v, { min = 0, max = 1, step = 0.01, kf } = {}) => `
  <div class="prop"><label>${label}</label><input type="range" data-path="${path}" data-num min="${min}" max="${max}" step="${step}" value="${v}">
  <input type="number" data-path="${path}" data-num min="${min}" max="${max}" step="${step}" value="${(+v).toFixed(step < 0.1 ? 2 : step < 1 ? 1 : 0)}">
  ${kf ? `<button class="kf" data-kf="${kf}" title="Add / remove keyframe">${I.diamond}</button>` : '<span></span>'}</div>`;
const field = (label, html) => `<div class="prop wide"><label>${label}</label>${html}</div>`;
const sel = (path, obj, v) => `<select data-path="${path}">${Object.entries(obj).map(([k, n]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${typeof n === 'string' ? n : n.name || n.label}</option>`).join('')}</select>`;
const sec = (title, body, open = true) => `<div class="sec"><div class="sec-h"><span class="dot"></span>${title}</div><div class="sec-b" ${open ? '' : 'style="display:none"'}>${body}</div></div>`;

function getPath(o, path) { return path.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
function setPath(o, path, v) { const ks = path.split('.'); const last = ks.pop(); const t = ks.reduce((a, k) => (a[k] ??= {}), o); t[last] = v; }

export function mountStudio(root, { home, vibe, page: startPage }) {
  const p = S.project;
  let page = null, cleanup = [];
  root.innerHTML = `
  <div class="studio">
    <div class="st-top">
      <button class="sbtn st-back" data-a="home" title="Back to all projects">←<span>Projects</span></button>
      <a class="st-brand" href="#/" data-a="home" title="Back to all projects">${LOGO_SVG(18)}<span class="wordmark" style="font-size:13px">Zhorts</span><span style="color:#777">Studio</span></a>
      <button class="tbtn" data-a="undo" title="Undo (⌘Z)">${I.undo}</button><button class="tbtn" data-a="redo" title="Redo (⇧⌘Z)">${I.redo}</button>
      <div class="title" id="st-title"></div>
      <div class="spacer"></div>
      <button class="sbtn" data-a="ai" id="ai-toggle" title="Show / hide Ask Zhorts (⌘/)">${I.sparkle} Ask Zhorts</button>
      <button class="sbtn" data-a="vibe" title="Back to the chat editor">${I.sparkle} Vibe mode</button>
      <button class="tbtn" data-a="settings" title="AI settings">${I.gear}</button>
      <button class="sbtn acc" data-a="export">${I.share} Export</button>
    </div>
    <div class="st-mid">
      <aside class="st-ai" id="st-ai">
        <div class="ai-h">${I.sparkle}<span>Ask Zhorts</span><div class="spacer"></div><button class="tbtn" data-a="ai" title="Hide panel (⌘/)">${I.x}</button></div>
        <div class="ai-msgs" id="ai-msgs"></div>
        <div class="ai-comp">
          <textarea id="ai-cmd" rows="2" placeholder="Ask Zhorts to edit…"></textarea>
          <div class="ai-row"><span class="ai-ctx" id="ai-ctx"></span><button class="sbtn acc" id="ai-send" title="Send (Enter)">${I.up}</button></div>
        </div>
      </aside>
      <div class="st-body">${PAGES.map(([k]) => `<div class="st-page pg-${k}" data-page="${k}"></div>`).join('')}</div>
    </div>
    <div class="st-pages">
      <a class="left" href="#/" data-a="home" title="Back to all projects">${LOGO_SVG(16)} <span>Zhorts Studio</span></a>
      ${PAGES.filter(([k]) => !HIDDEN_PAGES.has(k)).map(([k, n, ic]) => `<button class="pg" data-pg="${k}">${ic}<span>${n}</span></button>`).join('')}
      <div class="right"><button class="tbtn" data-a="home" title="All projects">${I.home}</button></div>
    </div>
    <input type="file" id="st-import" multiple accept="video/*,image/*,audio/*" hidden>
  </div>`;
  const pageEl = k => root.querySelector(`[data-page="${k}"]`);
  const built = {};

  // ----------------------------------------------------------------- shared helpers
  const selClip = (pred = () => true) => p.clips.find(c => S.selection.has(c.id) && pred(c));
  const fps = () => p.settings.fps;
  const importBtn = () => root.querySelector('#st-import').click();
  root.querySelector('#st-import').onchange = async e => {
    for (const f of e.target.files) { try { await importFile(p, f); } catch (err) { toast(err.message, 'error'); } }
    ensureTranscripts(p);
    e.target.value = ''; saveProject(p); bus.emit('change', { label: 'import' }); toast('Media imported');
  };
  let poolSel = null;
  function poolHTML() {
    if (!p.media.length) return `<div class="drop-hint">Drop video, photos or audio here<br>or <a href="#" data-a="import" style="color:#e8643c">import media</a></div>`;
    return `<div class="pool">${p.media.map(m => `<div class="mi ${poolSel === m.id ? 'sel' : ''}" draggable="true" data-mid="${m.id}" title="${esc(m.name)}">
      <div class="th" style="${m.thumb ? `background-image:url(${m.thumb})` : ''}">${m.thumb ? '' : m.type === 'audio' ? '♪' : '▶'}<span class="badge">${m.type === 'image' ? 'IMG' : tc(m.duration, fps()).slice(3)}</span>${mediaURL[m.id] ? '' : ['loading', 'failed'].includes(clipLoad(m.id)?.state) ? '<span class="badge" style="left:3px;right:auto">LOADING</span>' : '<span class="badge" style="left:3px;right:auto;background:#a22">OFFLINE</span>'}</div>
      <div class="nm">${esc(m.name)}</div></div>`).join('')}</div>`;
  }
  function fxHTML() {
    const it = (fx, n, col) => `<div class="fx-item" draggable="true" data-fx="${fx}"><i style="background:${col}"></i>${n}</div>`;
    return `<div class="fx-list">
      <div class="fx-cat">Titles</div>${it('title', 'Text+', '#8a4f6c')}${it('lower', 'Lower Third', '#8a4f6c')}${it('caption', 'Caption', '#8a7637')}
      <div class="fx-cat">Generators</div>${it('scene', 'AI Scene (styled)', '#5a4b8f')}${it('solid', 'Solid Color', '#555')}
      <div class="fx-cat">Video Transitions — drop onto a clip</div>${Object.entries(TRANSITIONS).filter(([k]) => k !== 'cut').map(([k, n]) => it('tr:' + k, n, '#3c5a8a')).join('')}
      <div class="note">Drag items to the timeline. Double-click a media clip to append it to Video 1.</div></div>`;
  }
  root.addEventListener('dragstart', e => {
    const m = e.target.closest('[data-mid]'), f = e.target.closest('[data-fx]');
    if (m) e.dataTransfer.setData('application/x-zhorts', JSON.stringify({ kind: 'media', id: m.dataset.mid }));
    else if (f) e.dataTransfer.setData('application/x-zhorts', JSON.stringify({ kind: 'fx', fx: f.dataset.fx }));
    e.dataTransfer.effectAllowed = 'copy';
  });
  // OS file drops anywhere on a pool
  root.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files') && e.target.closest('.pool-drop')) e.preventDefault(); });
  root.addEventListener('drop', async e => {
    if (!e.dataTransfer.files.length || !e.target.closest('.pool-drop')) return;
    e.preventDefault();
    for (const f of e.dataTransfer.files) { try { await importFile(p, f); } catch (err) { toast(err.message, 'error'); } }
    ensureTranscripts(p);
    saveProject(p); bus.emit('change', { label: 'import' });
  });

  function appendMedia(id, where = 'append') {
    const m = mediaOf(p, id); if (!m) return;
    const v1 = p.tracks.find(t => t.kind === 'video');
    const t = where === 'append' ? clipsOn(p, v1.id).reduce((a, c) => Math.max(a, end(c)), 0) : engine.t;
    if (where === 'insert') {
      const d = m.type === 'image' ? 4 : m.duration;
      commit('Insert', () => {
        p.clips.filter(c => c.trackId === v1.id || (c.linkId && p.clips.some(v => v.trackId === v1.id && v.linkId === c.linkId))).forEach(c => { if (c.start < t && end(c) > t) splitClip(p, c, t); });
        p.clips.forEach(c => { if (c.start >= t - 1e-4 && (c.trackId === v1.id || (c.linkId && c.type === 'audio'))) c.start += d; });
      });
      dropItem(p, { kind: 'media', id }, v1, t);
      return;
    }
    dropItem(p, { kind: 'media', id }, where === 'top' ? roleTrack(p, 'titles') : v1, t);
    engine.seek(t);
  }

  // ----------------------------------------------------------------- inspector (Edit + Fusion)
  let before = null;
  function bindProps(el, target) {
    const apply = (inp, final) => {
      const path = inp.dataset.path; if (!path) return;
      let v = inp.type === 'checkbox' ? inp.checked : inp.dataset.num !== undefined ? +inp.value : inp.value;
      if (inp.dataset.num !== undefined && Number.isNaN(v)) return;
      const tgt = target();
      if (path.startsWith('p.')) {
        setPath(p, path.slice(2), v);
        if (final && /settings\.(captions|music|transition)|settings\.style/.test(path)) {
          if (path === 'p.settings.style') { const st = STYLES[v]; adoptStyle(p); p.settings.transition = st.transition; p.settings.captions.style = st.caption; p.settings.music.mood = st.mood; }
          if (path === 'p.settings.transition') finalize(p); else { syncCaptions(p); syncMusic(p); }
        }
        if (path === 'p.settings.aspect') engine.refresh();
      } else if (tgt) {
        const c = tgt;
        const k = path.split('.')[1];
        if (path.startsWith('transform.') && c.keyframes[k]?.length) {
          const lt = clamp(engine.t - c.start, 0, c.duration);
          const kf = c.keyframes[k]; const ex = kf.find(f => Math.abs(f.t - lt) < 0.5 / fps());
          if (ex) ex.v = v; else { kf.push({ t: lt, v }); kf.sort((a, b) => a.t - b.t); }
        } else if (path === 'speed') {
          const old = c.speed || 1; v = clamp(v, 0.1, 8);
          [c, ...p.clips.filter(x => c.linkId && x.linkId === c.linkId && x !== c)].forEach(x => { x.duration = snapFrame(x.duration * old / v); x.speed = v; });
        } else if (path.startsWith('word.')) { if (final) { const q = c.graphic.draw, w = drawnWords(q)[+path.slice(5)]; if (w) c.graphic = { ...c.graphic, draw: reword(q, w[0], String(v).slice(0, 200)) }; }
        } else if (path === 'duration') setClipLength(p, c, v, fps());
        else if (path.startsWith('scene.colors.')) {
          if (!c.scene.colors) { const pals = STYLES[p.settings.style].palettes; c.scene.colors = [...pals[(c.scene.pi || 0) % pals.length]]; }
          c.scene.colors[+path.split('.')[2]] = v;
        } else setPath(c, path, v);
        if (final && c.type === 'scene' && /scene\.(headline)/.test(path)) c.name = String(v).replace(/\*/g, '').slice(0, 40);
        if (final && c.type === 'scene' && /scene\.voiceover|duration/.test(path)) syncCaptions(p);
      }
      el.querySelectorAll(`[data-path="${CSS.escape(path)}"]`).forEach(o => { if (o !== inp && o.type !== 'checkbox') o.value = inp.dataset.num !== undefined ? (+v).toFixed(+o.step < 0.1 ? 2 : +o.step < 1 ? 1 : 0) : v; });
      engine.draw();
      if (final) { pushUndo('Inspector: ' + path, before || snapshotOf(p)); before = null; }
    };
    el.addEventListener('pointerdown', e => { if (e.target.dataset?.path) before = snapshotOf(p); });
    el.addEventListener('focusin', e => { if (e.target.dataset?.path) before = before || snapshotOf(p); });
    el.addEventListener('input', e => { const t = e.target; if (t.dataset.path && (t.type === 'range' || t.type === 'color')) apply(t, false); });
    el.addEventListener('change', e => { if (e.target.dataset.path) apply(e.target, true); });
    el.addEventListener('click', e => {
      const k = e.target.closest('[data-kf]'); if (!k) return;
      const c = target(); if (!c) return;
      const prop = k.dataset.kf, lt = clamp(engine.t - c.start, 0, c.duration);
      commit('Keyframe ' + prop, () => {
        const kf = (c.keyframes[prop] ||= []);
        const i = kf.findIndex(f => Math.abs(f.t - lt) < 0.5 / fps());
        if (i >= 0) kf.splice(i, 1); else { kf.push({ t: lt, v: transformAt(c, lt)[prop] }); kf.sort((a, b) => a.t - b.t); }
      });
    });
    el.addEventListener('click', e => { if (e.target.closest('[data-capgallery]')) openCaptionGallery(p, id => commit('Subtitle style', () => { Object.assign(p.settings.captions, { on: true, style: id }); syncCaptions(p); })); });
    el.addEventListener('click', e => { const h = e.target.closest('.sec-h'); if (h) { const b = h.nextElementSibling; b.style.display = b.style.display === 'none' ? '' : 'none'; } });
  }
  const kfState = (c, k) => { const kf = c.keyframes?.[k]; if (!kf?.length) return ''; const lt = engine.t - c.start; return kf.some(f => Math.abs(f.t - lt) < 0.5 / fps()) ? 'on' : 'has'; };
  const capField = () => field('Style', `<button type="button" class="cap-pick" data-capgallery title="Choose a subtitle style">${esc(CAPTION_STYLES[p.settings.captions.style] || 'Choose')}<span>Browse all</span></button>`);
  function inspectorHTML(c, focus = 'all') {
    if (!c) {
      const s = p.settings;
      return sec('Timeline', `
        ${field('Name', `<input type="text" data-path="p.name" value="${esc(p.name)}">`)}
        ${field('Format', sel('p.settings.aspect', ASPECTS, s.aspect))}
        ${field('Frame rate', `<select data-path="p.settings.fps" data-num>${[24, 25, 30, 60].map(f => `<option ${f === s.fps ? 'selected' : ''}>${f}</option>`).join('')}</select>`)}
        ${field('Duration', `<input type="text" disabled value="${tc(timelineDuration(p), s.fps)}">`)}`) +
        sec('Style (AI scenes)', `${field('Style', sel('p.settings.style', Object.fromEntries(Object.entries(STYLES).filter(([k, v]) => v.kit || k === s.style)), s.style))}${field('Speaker', sel('p.settings.frame', { stage: 'In a frame, graphics below', full: 'Full screen' }, s.frame || 'stage'))}${field('Closer at every other cut', `<input type="checkbox" data-path="p.settings.cutZoom" ${s.cutZoom === false ? '' : 'checked'}>`)}${field('Look', sel('p.settings.look', LOOKS, s.look))}${field('Transitions', sel('p.settings.transition', TRANSITIONS, s.transition))}`) +
        sec('Captions', `${field('Enabled', `<input type="checkbox" data-path="p.settings.captions.on" ${s.captions.on ? 'checked' : ''}>`)}${capField()}`) +
        sec('Music', `${field('Enabled', `<input type="checkbox" data-path="p.settings.music.on" ${s.music.on ? 'checked' : ''}>`)}${field('Mood', sel('p.settings.music.mood', MOODS, s.music.mood))}${prop('Volume', 'p.settings.music.volume', s.music.volume ?? 0.6, { max: 1 })}`) +
        `<div class="insp empty">Select a clip in the timeline to edit its transform, text, speed, transitions and colour.</div>`;
    }
    const tf = transformAt(c, engine.t - c.start);
    let h = sec(`${c.type === 'scene' ? 'AI Scene' : c.type[0].toUpperCase() + c.type.slice(1)} — ${esc((c.name || '').slice(0, 26))}`, `
      ${field('Name', `<input type="text" data-path="name" value="${esc(c.name)}">`)}
      ${field('Start', `<input type="text" disabled value="${tc(c.start, fps())}">`)}
      ${prop('Duration', 'duration', c.duration, { min: 0.1, max: 30, step: 0.1 })}
      ${field('Enabled', `<input type="checkbox" data-path="disabled" ${c.disabled ? '' : 'checked'} data-invert>`)}`);
    if (c.type === 'scene' && focus !== 'transform') {
      const pals = STYLES[p.settings.style].palettes, cols = c.scene.colors || pals[(c.scene.pi || 0) % pals.length];
      h += sec('Text+ (scene)', `
        ${field('Headline', `<textarea data-path="scene.headline" rows="2">${esc(c.scene.headline)}</textarea>`)}
        ${field('Subtitle', `<input type="text" data-path="scene.sub" value="${esc(c.scene.sub)}">`)}
        ${field('Kicker', `<input type="text" data-path="scene.kicker" value="${esc(c.scene.kicker)}">`)}
        ${field('Emoji', `<input type="text" data-path="scene.emoji" value="${esc(c.scene.emoji)}">`)}
        ${field('Voiceover', `<textarea data-path="scene.voiceover" rows="2">${esc(c.scene.voiceover)}</textarea>`)}
        ${field('Layout', sel('scene.layout', { center: 'Center', big: 'Big', top: 'Top', bottom: 'Bottom' }, c.scene.layout))}
        ${field('Motion', sel('scene.motion', { push: 'Push in', pull: 'Pull out', pan: 'Pan', none: 'Static' }, c.scene.motion))}`) +
        sec('Background', cols.map((col, i) => field(['Base', 'Gradient', 'Glow'][i], `<input type="color" data-path="scene.colors.${i}" value="${col}">`)).join(''));
    }
    if ((c.type === 'title' || c.type === 'caption') && focus !== 'transform') {
      const t = c.text;
      h += sec('Text+', `
        ${field('Text', `<textarea data-path="text.content" rows="2">${esc(t.content)}</textarea>`)}
        ${c.type === 'title' ? `${prop('Size', 'text.size', t.size || 72, { min: 16, max: 220, step: 1 })}${prop('Position Y', 'text.y', t.y ?? 0.2, { min: 0, max: 1 })}
        ${field('Color', `<input type="color" data-path="text.color" value="${t.color || '#ffffff'}">`)}
        ${field('Font', sel('text.font', { '': 'Style default', 'Inter, sans-serif': 'Inter', '"Playfair Display", serif': 'Playfair Display', 'Georgia, serif': 'Georgia', '"Courier New", monospace': 'Courier', '"Arial Black", sans-serif': 'Arial Black' }, t.font || ''))}
        ${field('Animation', sel('text.anim', { pop: 'Pop', fade: 'Fade', slide: 'Slide', type: 'Typewriter', none: 'None' }, t.anim))}
        ${field('Background', sel('text.bg', { none: 'None', box: 'Box', pill: 'Pill' }, t.bg || 'none'))}
        ${t.bg && t.bg !== 'none' ? field('BG color', `<input type="color" data-path="text.bgColor" value="${t.bgColor || '#000000'}">`) : ''}` : `${prop('Position Y', 'text.y', t.y ?? 0.72, { min: 0, max: 1 })}${capField()}`}`);
    }
    if (isDrawn(c) && focus !== 'transform') { // written as code by an AI designer: its words can be changed here, everything else by asking
      const q = c.graphic.draw, words = drawnWords(q);
      h += sec('Drawn from scratch', `${words.map(([, is], i) => field(i ? '' : 'Words', `<input type="text" data-path="word.${i}" value="${esc(is)}">`)).join('')}
        <p style="margin:6px 0 0;color:var(--dim);font-size:12px;line-height:1.45">To change anything else in it, ask for it in the chat.</p>`);
    } else if (c.type === 'graphic' && focus !== 'transform') {
      const g = c.graphic || {};
      h += sec('Motion graphic', `
        ${field('Kind', sel('graphic.kind', { ...(g.draw ? { infographic: 'Infographic' } : {}), page: 'Footage page', statement: 'Statement', points: 'Key points', cards: 'Cards', stat: 'Big number', chart: 'Bar chart', quote: 'Quote', article: 'Article', chapter: 'Chapter', lower: 'Lower third', cta: 'End card' }, g.kind))}
        ${['page', 'cta', 'lower'].includes(g.kind) ? '' : field('Layout', sel('graphic.layout', { full: 'Full page', split: 'Split with speaker', overlay: 'Card over speaker' }, g.layout || 'full'))}
        ${field('Kicker', `<input type="text" data-path="graphic.kicker" value="${esc(g.kicker || '')}">`)}
        ${field('Headline', `<textarea data-path="graphic.headline" rows="2">${esc(g.headline || '')}</textarea>`)}
        ${g.kind === 'stat' || g.kind === 'page' ? field('Number', `<input type="text" data-path="graphic.stat" value="${esc(g.stat ?? '')}">`) + field('Label', `<input type="text" data-path="graphic.label" value="${esc(g.label || '')}">`) : ''}
        ${field('Line', `<input type="text" data-path="graphic.dek" value="${esc(g.dek || '')}">`)}
        ${field('Source / date', `<input type="text" data-path="graphic.meta" value="${esc(g.meta || g.source || '')}">`)}
        ${g.kind === 'cta' ? field('URL', `<input type="text" data-path="graphic.url" value="${esc(g.url || '')}">`) : ''}`);
    }
    if (c.type === 'solid') h += sec('Generator', field('Color', `<input type="color" data-path="solid.color" value="${c.solid?.color || '#000000'}">`));
    if (graded(c) || c.type === 'title') {
      h += sec('Transform', `
        ${prop('Zoom', 'transform.scale', tf.scale, { min: 0.1, max: 4, kf: 'scale' })}
        ${prop('Position X', 'transform.x', tf.x, { min: -1, max: 1, kf: 'x' })}
        ${prop('Position Y', 'transform.y', tf.y, { min: -1, max: 1, kf: 'y' })}
        ${prop('Rotation', 'transform.rotation', tf.rotation, { min: -180, max: 180, step: 1, kf: 'rotation' })}
        ${prop('Opacity', 'transform.opacity', tf.opacity, { max: 1, kf: 'opacity' })}`.replace(/data-kf="(\w+)"/g, (m, k) => `data-kf="${k}" class="kf ${kfState(c, k)}"`).replace(/class="kf" data-kf/g, 'data-kf'));
      if (c.type !== 'title') h += sec('Ken Burns / Motion', field('Motion', sel(c.type === 'scene' ? 'scene.motion' : 'motion', { none: 'None', push: 'Push in', pull: 'Pull out', pan: 'Pan' }, c.type === 'scene' ? c.scene.motion : c.motion || 'none')));
    }
    if (c.type === 'video' || c.type === 'audio') h += sec('Speed', prop('Speed', 'speed', c.speed || 1, { min: 0.25, max: 4, step: 0.05 }));
    if (graded(c) && focus !== 'transform') h += sec('Video Transition (in)', `${field('Type', sel('transition.type', TRANSITIONS, c.transition?.type || 'cut'))}${prop('Duration', 'transition.duration', c.transition?.duration ?? 0.5, { min: 0.1, max: 2, step: 0.05 })}`);
    if (c.type === 'audio' || c.type === 'music') h += sec('Audio', prop('Volume', 'volume', c.volume ?? 1, { max: 2 }));
    return h;
  }
  function renderInspector(el, focus) {
    const c = p.clips.find(c => S.selection.has(c.id) && c.type !== 'audio') || selClip();
    const st = el.scrollTop;
    el.innerHTML = inspectorHTML(c, focus);
    el.querySelectorAll('[data-invert]').forEach(cb => { cb.addEventListener('change', ev => { ev.stopImmediatePropagation(); const b = snapshotOf(p); c.disabled = !cb.checked; pushUndo('Toggle clip', b); }, true); });
    el.scrollTop = st;
  }

  // ----------------------------------------------------------------- page: EDIT
  function buildEdit() {
    const el = pageEl('edit');
    el.innerHTML = `
      <div class="upper">
        <div class="pnl pool-drop"><div class="pnl-h"><span class="tab on" data-lt="pool">Media Pool</span><span class="tab" data-lt="fx">Effects</span><div class="spacer"></div><button class="sbtn" data-a="import">${I.plus} Import</button></div><div class="pnl-b" id="e-left"></div></div>
        ${viewerHTML('Timeline Viewer')}
        <div class="pnl"><div class="pnl-h">Inspector</div><div class="pnl-b insp" id="e-insp"></div></div>
      </div>
      <div class="m-tabs"><button type="button" data-mt="tl" class="on">Timeline</button><button type="button" data-mt="insp">Clip settings</button></div>
      <div class="tl-wrap">
        <div class="tl-tools">
          <span class="tcd"></span>
          <button class="tbtn" data-tool="select" title="Selection mode (A)">${I.cursor}</button>
          <button class="tbtn" data-tool="trim" title="Trim edit mode — ripple (T)">${I.trim}</button>
          <button class="tbtn" data-tool="blade" title="Blade edit mode (B)">${I.blade}</button>
          <div class="sep"></div>
          <button class="tbtn" data-tog="snap" title="Snapping (N)">${I.magnet}</button>
          <button class="tbtn" data-tog="linked" title="Linked selection">${I.link}</button>
          <div class="sep"></div>
          <button class="tbtn" data-a="split" title="Split at playhead (⌘B)">${I.blade}</button>
          <button class="tbtn" data-a="delete" title="Delete (⌫) — ⇧⌫ ripple delete">${I.trash}</button>
          <button class="tbtn" data-a="marker" title="Add marker (M)">${I.marker}</button>
          <div class="sep"></div>
          <div class="spacer"></div>
          <span style="color:#777">Zoom</span><input type="range" id="zoom" min="8" max="400" value="90">
          <button class="sbtn" data-a="fit">Fit</button>
        </div>
        <div id="e-tl" style="flex:1;min-height:0;display:flex;flex-direction:column"></div>
      </div>`;
    let leftTab = 'pool';
    const left = $('#e-left', el), insp = $('#e-insp', el);
    const tl = createTimeline($('#e-tl', el), { onZoom: v => ($('#zoom', el).value = v) });
    bindProps(insp, () => p.clips.find(c => S.selection.has(c.id) && c.type !== 'audio') || selClip());
    el.addEventListener('click', e => {
      const mt = e.target.closest('.m-tabs [data-mt]'); // phones show the timeline or the settings, not both
      if (mt) { el.dataset.m = mt.dataset.mt; el.querySelectorAll('.m-tabs button').forEach(x => x.classList.toggle('on', x === mt)); tl.render(); return; }
      const t = e.target.closest('[data-lt]'); if (t) { leftTab = t.dataset.lt; el.querySelectorAll('[data-lt]').forEach(x => x.classList.toggle('on', x === t)); renderLeft(); }
      const tool = e.target.closest('[data-tool]'); if (tool) { TL.tool = tool.dataset.tool; refreshTools(); tl.render(); }
      const tog = e.target.closest('[data-tog]'); if (tog) { TL[tog.dataset.tog] = !TL[tog.dataset.tog]; refreshTools(); }
    });
    left.addEventListener('dblclick', e => { const m = e.target.closest('[data-mid]'); if (m) appendMedia(m.dataset.mid); });
    $('#zoom', el).oninput = e => tl.setZoom(+e.target.value);
    function refreshTools() {
      el.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === TL.tool));
      el.querySelectorAll('[data-tog]').forEach(b => b.classList.toggle('on', TL[b.dataset.tog]));
    }
    function renderLeft() { left.innerHTML = leftTab === 'pool' ? poolHTML() : fxHTML(); }
    refreshTools();
    return { slot: el.querySelector('[data-slot]'), refresh() { renderLeft(); tl.render(); renderInspector(insp); }, select() { renderInspector(insp); tl.render(); }, tl };
  }

  // ----------------------------------------------------------------- page: MEDIA
  function buildMedia() {
    const el = pageEl('media');
    el.innerHTML = `
      <div class="pnl pool-drop"><div class="pnl-h">Media Pool — ${esc(p.name)}<div class="spacer"></div><button class="sbtn" data-a="import">${I.plus} Import Media</button></div><div class="pnl-b" id="m-pool"></div></div>
      <div class="pnl"><div class="pnl-h">Source Viewer<span class="vname" id="m-name" style="color:#888"></span><div class="spacer"></div><button class="sbtn" data-m="append">Append to Timeline</button><button class="sbtn" data-m="delete">${I.trash}</button></div>
        <div class="media-viewer" id="m-view"><span style="color:#666">Select a clip to preview</span></div>
        <div style="flex:none;max-height:40%;overflow:auto"><table class="meta-table" id="m-meta"></table></div></div>`;
    const show = () => {
      $('#m-pool', el).innerHTML = poolHTML() + (p.media.length ? '<div class="drop-hint">Drop more files here</div>' : '');
      const m = mediaOf(p, poolSel);
      $('#m-view', el).innerHTML = !m ? '<span style="color:#666">Select a clip to preview</span>' : !mediaURL[m.id] ? (['loading', 'failed'].includes(clipLoad(m.id)?.state) ? '<span style="color:#888">Loading…</span>' : '<span style="color:#c55">Media offline</span>') : m.type === 'image' ? `<img src="${mediaURL[m.id]}">` : m.type === 'audio' ? `<audio controls src="${mediaURL[m.id]}"></audio>` : `<video controls src="${mediaURL[m.id]}"></video>`;
      $('#m-name', el).textContent = m ? ' — ' + m.name : '';
      const used = m ? p.clips.filter(c => c.mediaId === m.id).length : 0;
      $('#m-meta', el).innerHTML = m ? [['File name', m.name], ['Type', m.type], ['Duration', tc(m.duration, fps())], ['Resolution', m.width ? `${m.width} × ${m.height}` : '—'], ['Audio', m.hasAudio ? 'Yes' : 'No'], ['Size', (m.size / 1048576).toFixed(1) + ' MB'], ['Used in timeline', used + ' clip(s)']].map(([a, b]) => `<tr><td>${a}</td><td>${esc(b)}</td></tr>`).join('') : '';
    };
    el.addEventListener('click', async e => {
      const m = e.target.closest('[data-mid]'); if (m) { poolSel = m.dataset.mid; show(); }
      const a = e.target.closest('[data-m]'); if (!a || !poolSel) return;
      if (a.dataset.m === 'append') { appendMedia(poolSel); toast('Appended to Video 1'); }
      if (a.dataset.m === 'delete') {
        const n = p.clips.filter(c => c.mediaId === poolSel).length;
        if (!confirm(tr(`Remove this media from the project${n ? ` and its ${n} timeline clip(s)` : ''}? This cannot be undone.`))) return;
        const id = poolSel; poolSel = null;
        commit('Remove media', () => { p.clips = p.clips.filter(c => c.mediaId !== id); p.media = p.media.filter(m => m.id !== id); });
        mediaStore.del(id);
      }
    });
    el.addEventListener('dblclick', e => { const m = e.target.closest('[data-mid]'); if (m) appendMedia(m.dataset.mid); });
    return { slot: null, refresh: show, select() {} };
  }

  // ----------------------------------------------------------------- page: FUSION
  function buildFusion() {
    const el = pageEl('fusion');
    el.innerHTML = `
      ${viewerHTML('Fusion Viewer')}
      <div class="pnl" style="grid-row:1/3;grid-column:2"><div class="pnl-h">Inspector</div><div class="pnl-b insp" id="f-insp"></div></div>
      <div class="pnl"><div class="pnl-h">Nodes<div class="spacer"></div><select id="f-clip" style="background:#19191b;border:1px solid #3a3a40;color:#ddd;font-size:11px;border-radius:3px;max-width:260px"></select><button class="sbtn" data-f="text">+ Text+</button></div><div class="nodes" id="f-nodes"></div></div>`;
    const insp = $('#f-insp', el);
    const target = () => p.clips.find(c => S.selection.has(c.id) && c.type !== 'audio' && c.type !== 'music');
    bindProps(insp, target);
    $('#f-clip', el).onchange = e => { S.selection.clear(); if (e.target.value) { S.selection.add(e.target.value); const c = p.clips.find(x => x.id === e.target.value); engine.seek(c.start + Math.min(1, c.duration / 2)); } bus.emit('select'); };
    el.addEventListener('click', e => {
      if (e.target.closest('[data-f="text"]')) { dropItem(p, { kind: 'fx', fx: 'title' }, roleTrack(p, 'titles'), engine.t); return; }
      const n = e.target.closest('.node'); if (!n) return;
      el.querySelectorAll('.node').forEach(x => x.classList.toggle('sel', x === n));
      const secs = [...insp.querySelectorAll('.sec-h')].find(h => h.textContent.toLowerCase().includes(n.dataset.sec));
      secs?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    function nodes() {
      const c = target();
      const list = p.clips.filter(x => x.type !== 'audio' && x.type !== 'music').sort((a, b) => a.start - b.start);
      $('#f-clip', el).innerHTML = `<option value="">— choose a clip —</option>` + list.map(x => `<option value="${x.id}" ${c?.id === x.id ? 'selected' : ''}>${x.trackId} · ${tc(x.start, fps()).slice(3)} · ${esc((x.type === 'scene' ? x.scene.headline : x.text?.content || x.name).replace(/\*/g, '').slice(0, 30))}</option>`).join('');
      let N = [];
      if (!c) N = [];
      else if (c.type === 'scene') N = [['Background1', 'bg', 'background', 60, 40], ['Text1', 'txt', 'text+', 60, 130], ['Merge1', 'merge', 'transform', 240, 85], ['Transform1', 'xf', 'transform', 400, 85], ['ColorCorrector1', 'merge', 'transition', 560, 85], ['MediaOut1', 'out', 'timeline', 720, 85]];
      else if (c.type === 'title' || c.type === 'caption') N = [['MediaIn1', 'in', 'timeline', 60, 40], ['Text+1', 'txt', 'text+', 60, 140], ['Merge1', 'merge', 'transform', 260, 90], ['MediaOut1', 'out', 'timeline', 460, 90]];
      else N = [['MediaIn1', 'in', 'timeline', 60, 85], ['Transform1', 'xf', 'transform', 240, 85], ['ColorCorrector1', 'merge', 'transition', 420, 85], ['MediaOut1', 'out', 'timeline', 600, 85]];
      const links = c?.type === 'scene' ? [[0, 2], [1, 2], [2, 3], [3, 4], [4, 5]] : c?.type === 'title' || c?.type === 'caption' ? [[0, 2], [1, 2], [2, 3]] : N.slice(1).map((_, i) => [i, i + 1]);
      const W = 104, Hh = 30;
      $('#f-nodes', el).innerHTML = !c ? `<div class="insp empty" style="position:relative">Pick a clip above (or select one on the Edit page) to see its node tree. Fusion here edits text, backgrounds, transforms and keyframes.</div>` :
        `<svg>${links.map(([a, b]) => `<path d="M${N[a][3] + W} ${N[a][4] + Hh / 2} C ${N[a][3] + W + 50} ${N[a][4] + Hh / 2}, ${N[b][3] - 50} ${N[b][4] + Hh / 2}, ${N[b][3]} ${N[b][4] + Hh / 2}" stroke="#9a9aa0" fill="none" stroke-width="1.5"/>`).join('')}</svg>` +
        N.map(([n, cls, s, x, y]) => `<div class="node ${cls}" data-sec="${s}" style="left:${x}px;top:${y}px;width:${W}px">${n}<small>${s === 'text+' ? 'Text' : cls === 'xf' ? 'Keyframes' : ''}</small></div>`).join('');
    }
    return { slot: el.querySelector('[data-slot]'), refresh() { nodes(); renderInspector(insp, 'all'); }, select() { nodes(); renderInspector(insp, 'all'); } };
  }

  // ----------------------------------------------------------------- page: FAIRLIGHT
  function buildFairlight() {
    const el = pageEl('fairlight');
    el.innerHTML = `
      <div class="tl-wrap"><div class="tl-tools"><span class="tcd"></span><button class="tbtn" data-t="play">${I.play}</button><div class="sep"></div><span style="color:#888">Fairlight — audio tracks</span><div class="spacer"></div><button class="sbtn" data-fl="addtrack">${I.plus} Add Track</button><button class="sbtn" data-a="import">${I.plus} Import audio</button></div><div id="fl-tl" style="flex:1;min-height:0;display:flex;flex-direction:column"></div></div>
      <div class="pnl"><div class="pnl-h">Mixer</div><div class="mixer" id="fl-mix"></div></div>`;
    const tl = createTimeline($('#fl-tl', el), { filter: t => t.kind === 'audio', audioH: 84, label: 'Audio' });
    const db = v => (v <= 0.0001 ? '-∞' : (20 * Math.log10(v)).toFixed(1));
    function mixer() {
      const auds = p.tracks.filter(t => t.kind === 'audio');
      $('#fl-mix', el).innerHTML = auds.map(t => `
        <div class="strip-ch"><span class="chn">${t.id}</span><span class="chs">${esc(t.name)}</span>
          <div class="btns"><button class="hb ${t.mute ? 'on' : ''}" data-ch="mute" data-tid="${t.id}" style="width:24px;height:20px">M</button><button class="hb solo ${t.solo ? 'on' : ''}" data-ch="solo" data-tid="${t.id}" style="width:24px;height:20px">S</button></div>
          <div class="fadebox"><canvas class="meter" data-meter="${t.id}" width="14" height="200"></canvas><input type="range" class="fader" min="0" max="1.5" step="0.01" value="${t.volume ?? 1}" data-fader="${t.id}"></div>
          <span class="db" data-db="${t.id}">${db(t.volume ?? 1)} dB</span></div>`).join('') + `
        <div class="strip-ch master"><span class="chn">Bus 1</span><span class="chs">Master</span><div class="btns" style="height:20px"></div>
          <div class="fadebox"><canvas class="meter" data-meter="master" width="14" height="200"></canvas><input type="range" class="fader" min="0" max="1.5" step="0.01" value="${p.masterVolume ?? 1}" data-fader="master"></div>
          <span class="db" data-db="master">${db(p.masterVolume ?? 1)} dB</span></div>`;
    }
    el.querySelector('#fl-mix').addEventListener('click', e => { const b = e.target.closest('[data-ch]'); if (b) { commit('Track ' + b.dataset.ch, () => { const t = p.tracks.find(x => x.id === b.dataset.tid); t[b.dataset.ch] = !t[b.dataset.ch]; }); engine.updateMix(); } });
    el.querySelector('#fl-mix').addEventListener('input', e => {
      const f = e.target.dataset.fader; if (!f) return;
      if (!before) before = snapshotOf(p);
      const v = +e.target.value;
      if (f === 'master') p.masterVolume = v; else p.tracks.find(t => t.id === f).volume = v;
      el.querySelector(`[data-db="${f}"]`).textContent = db(v) + ' dB';
      engine.ensureAudio(); engine.updateMix();
    });
    el.querySelector('#fl-mix').addEventListener('change', e => { if (e.target.dataset.fader) { pushUndo('Fader', before || snapshotOf(p)); before = null; } });
    el.addEventListener('click', e => {
      if (!e.target.closest('[data-fl="addtrack"]')) return;
      commit('Add audio track', () => { const n = p.tracks.filter(t => t.kind === 'audio').length + 1; p.tracks.push({ id: 'A' + n, kind: 'audio', name: 'Audio ' + n, role: 'extra', volume: 1 }); });
    });
    let raf;
    const meters = () => {
      raf = requestAnimationFrame(meters);
      if (page !== 'fairlight') return;
      el.querySelectorAll('[data-meter]').forEach(cv => {
        const lv = engine.playing ? engine.level(cv.dataset.meter) : 0;
        const dbv = lv > 0 ? 20 * Math.log10(lv) : -60, f = clamp((dbv + 60) / 60, 0, 1);
        const g = cv.getContext('2d'); g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, 14, 200);
        const grd = g.createLinearGradient(0, 200, 0, 0); grd.addColorStop(0, '#2ecc71'); grd.addColorStop(0.7, '#f1c40f'); grd.addColorStop(1, '#e74c3c');
        g.fillStyle = grd; g.fillRect(2, 200 - f * 200, 10, f * 200);
      });
    };
    raf = requestAnimationFrame(meters);
    cleanup.push(() => cancelAnimationFrame(raf));
    return { slot: null, refresh() { tl.render(); mixer(); }, select() { tl.render(); } };
  }

  // ----------------------------------------------------------------- page: DELIVER
  function buildDeliver() {
    const el = pageEl('deliver');
    const PRESETS = [['shorts', 'YouTube Shorts', '1080×1920', '9:16'], ['tiktok', 'TikTok', '1080×1920', '9:16'], ['reels', 'IG Reels', '1080×1920', '9:16'], ['youtube', 'YouTube', '1920×1080', '16:9'], ['square', 'IG Post', '1080×1080', '1:1'], ['portrait', 'IG Portrait', '1080×1350', '4:5']];
    const queue = [];
    let preset = PRESETS.find(x => x[3] === p.settings.aspect)?.[0] || 'shorts';
    el.innerHTML = `
      <div class="pnl"><div class="pnl-h">Render Settings</div><div class="pnl-b">
        <div class="presets">${PRESETS.map(([k, n, r]) => `<div class="preset" data-pre="${k}"><b>${n}</b>${r}</div>`).join('')}</div>
        <div class="insp"><div class="sec-b">
          ${field('Filename', `<input type="text" id="d-name" value="${esc(slug(p.name))}">`)}
          ${field('Format', `<input type="text" disabled value="${makes() === 'MP4' ? 'MP4 (H.264 / AAC)' : 'WebM (VP9 / Opus)'}">`)}
          ${field('Resolution', `<select id="d-res"><option value="1">Full (${canvasSize(p).w}×${canvasSize(p).h})</option><option value="0.5">Half</option></select>`)}
          ${field('Quality', `<select id="d-q"><option value="16000000">High (16 Mb/s)</option><option value="8000000" selected>Medium (8 Mb/s)</option><option value="4000000">Low (4 Mb/s)</option></select>`)}
          ${field('Frame rate', `<input type="text" disabled value="${p.settings.fps} fps">`)}
          <button class="sbtn acc" data-d="add" style="margin-top:8px;justify-content:center;padding:7px">Add to Render Queue</button>
        </div></div>
        <div class="note">${canFilm() ? 'Videos are made in your browser. You can use other tabs meanwhile, but don’t close this one until they’re done.' : 'Rendering happens in real time inside the browser (canvas + WebAudio), so keep this tab visible while it runs.'}</div></div></div>
      ${viewerHTML('Timeline')}
      <div class="pnl"><div class="pnl-h">Render Queue<div class="spacer"></div><button class="sbtn acc" data-d="renderall">Render All</button></div>
        <div class="pnl-b"><div id="d-queue"></div>
          <div class="pnl-h" style="margin-top:8px">Export Timeline</div>
          ${Object.entries(FORMATS).map(([k, f]) => `<div class="xport"><div><b>${f.label} (.${f.ext})</b><small>${f.hint}</small></div><button class="sbtn" data-xp="${k}">${I.download}</button></div>`).join('')}
          <div class="xport"><div><b>Music stem (.wav)</b><small>Referenced by the timelines as ${'Zhorts_Music.wav'}</small></div><button class="sbtn" data-xp="music">${I.download}</button></div>
          <div class="xport"><div><b>Zhorts project (.json)</b><small>Back up or share the edit</small></div><button class="sbtn" data-xp="project">${I.download}</button></div>
          <div class="note">Exported timelines reference your media by file name. After importing into DaVinci Resolve or Premiere Pro, relink to the folder that holds your clips and the music stem. AI scenes and captions come across as text titles; render the video for the exact look.</div>
        </div></div>`;
    const drawQueue = () => {
      $('#d-queue', el).innerHTML = queue.length ? queue.map((j, i) => `<div class="queue-item"><div class="row"><b>Job ${i + 1}</b><span style="color:#999">${esc(j.name)}</span><div class="spacer"></div><span style="color:#999">${j.status}</span>${j.status === 'Queued' ? `<button class="tbtn" data-rm="${i}">${I.x}</button>` : ''}</div><div style="color:#888">${j.label}</div><div class="progress"><div style="width:${(j.progress * 100).toFixed(1)}%"></div></div></div>`).join('') : '<div class="note" style="padding:14px">Queue is empty. Pick a preset and add a job.</div>';
    };
    const presetsUI = () => el.querySelectorAll('[data-pre]').forEach(x => x.classList.toggle('on', x.dataset.pre === preset));
    el.addEventListener('click', async e => {
      const pr = e.target.closest('[data-pre]');
      if (pr) {
        preset = pr.dataset.pre; presetsUI();
        const a = PRESETS.find(x => x[0] === preset)[3];
        if (a !== p.settings.aspect) { commit('Reframe ' + a, () => { p.settings.aspect = a; }); toast(`Timeline reframed to ${a}`); }
      }
      const d = e.target.closest('[data-d]');
      if (d?.dataset.d === 'add') { const pre = PRESETS.find(x => x[0] === preset); queue.push({ name: $('#d-name', el).value || slug(p.name), scale: +$('#d-res', el).value, bitrate: +$('#d-q', el).value, status: 'Queued', progress: 0, label: `${pre[1]} · ${$('#d-res', el).selectedOptions[0].text} · ${$('#d-q', el).selectedOptions[0].text}` }); drawQueue(); }
      if (d?.dataset.d === 'renderall') {
        const jobs = queue.filter(j => j.status === 'Queued'); if (!jobs.length) return toast('Add a job to the render queue first', 'error');
        if (notYet(p)) return;
        for (const j of jobs) {
          j.status = 'Rendering';
          const r = renderVideo(engine, { scale: j.scale, bitrate: j.bitrate, onProgress: f => { j.progress = f; drawQueue(); } });
          try { const { blob, ext, late } = await r.done; download(`${j.name}.${ext}`, blob); if (late > 1) toast(SLOW, 'error', 12000); j.status = 'Complete'; j.progress = 1; } catch (err) { j.status = err.message === 'cancelled' ? 'Cancelled' : 'Failed'; if (j.status === 'Failed') toast(err.message, 'error', 8000); }
          drawQueue();
        }
      }
      const rm = e.target.closest('[data-rm]'); if (rm) { queue.splice(+rm.dataset.rm, 1); drawQueue(); }
      const xp = e.target.closest('[data-xp]');
      if (xp) {
        const k = xp.dataset.xp;
        if (FORMATS[k]) { exportTimeline(p, k); toast(`${FORMATS[k].label} timeline exported`); }
        else if (k === 'music') { try { toast('Rendering music stem…'); await exportMusic(p); } catch (err) { toast(err.message, 'error'); } }
        else if (k === 'project') exportProjectFile(p);
      }
    });
    presetsUI(); drawQueue();
    return { slot: el.querySelector('[data-slot]'), refresh() { presetsUI(); }, select() {} };
  }

  const BUILDERS = { edit: buildEdit, media: buildMedia, fusion: buildFusion, fairlight: buildFairlight, deliver: buildDeliver };

  // ----------------------------------------------------------------- page switching / shared transport
  function setPage(k) {
    if (!BUILDERS[k] || HIDDEN_PAGES.has(k)) k = 'edit';
    page = k;
    built[k] ||= BUILDERS[k]();
    root.querySelectorAll('.st-page').forEach(el => el.classList.toggle('on', el.dataset.page === k));
    root.querySelectorAll('[data-pg]').forEach(b => b.classList.toggle('on', b.dataset.pg === k));
    if (built[k].slot) { engine.attach(built[k].slot); card.draw(); }
    built[k].refresh();
    updTransport();
    history.replaceState(null, '', `#/studio/${p.id}/${k}`);
  }
  function updTransport() {
    const t = engine.t, d = engine.duration();
    root.querySelectorAll('.tcd').forEach(x => (x.textContent = tc(t, fps())));
    root.querySelectorAll('.vbar .dur').forEach(x => (x.textContent = tc(d, fps())));
    root.querySelectorAll('[data-t="play"]').forEach(b => (b.innerHTML = engine.playing ? I.pause : I.play));
    root.querySelectorAll('[data-t="loop"]').forEach(b => b.classList.toggle('on', engine.loop));
    $('#st-title', root).textContent = `${p.name}  ·  ${tr(ASPECTS[p.settings.aspect].label)}  ·  ${p.settings.fps}p`;
  }
  cleanup.push(engine.onTime(updTransport));
  cleanup.push(engine.onState(updTransport));
  ensureTranscripts(p);
  cleanup.push(bus.on('change', () => { engine.refresh(); for (const k in built) if (k === page) built[k].refresh(); updTransport(); }));
  cleanup.push(bus.on('select', () => built[page]?.select()));
  const card = clipLoadCard(p, () => engine.canvas.parentNode); cleanup.push(() => card.stop());
  cleanup.push(bus.on('media', ({ id }) => {
    if (!mediaOf(p, id) || clipLoad(id)?.state === 'loading') return;
    engine.refresh(); built[page]?.refresh(); if (mediaURL[id]) ensureTranscripts(p);
  }));

  const editPoints = () => [...new Set(p.clips.flatMap(c => [c.start, end(c)]))].sort((a, b) => a - b);
  function act(a) {
    const sel = p.clips.filter(c => S.selection.has(c.id));
    switch (a) {
      case 'undo': { const l = undo(); toast(l ? 'Undo: ' + l : 'Nothing to undo'); break; }
      case 'redo': { const l = redo(); toast(l ? 'Redo: ' + l : 'Nothing to redo'); break; }
      case 'vibe': vibe(); break;
      case 'ai': setAI(!aiOpen); break;
      case 'home': home(); break;
      case 'settings': openSettings(); break;
      case 'import': importBtn(); break;
      case 'split': commit('Split', () => {
        const t = engine.t;
        const targets = sel.length ? sel : p.clips.filter(c => !p.tracks.find(x => x.id === c.trackId)?.locked);
        targets.filter(c => t > c.start && t < end(c)).forEach(c => splitClip(p, c, t));
      }); break;
      case 'delete': if (sel.length) { commit('Delete', () => { p.clips = p.clips.filter(c => !S.selection.has(c.id)); }); S.selection.clear(); } break;
      case 'ripple': if (sel.length) {
        commit('Ripple delete', () => {
          for (const c of [...sel].sort((a, b) => b.start - a.start)) {
            p.clips = p.clips.filter(x => x !== c);
            p.clips.forEach(x => { if (x.trackId === c.trackId && x.start >= end(c) - 1e-4) x.start = snapFrame(x.start - c.duration); });
          }
        }); S.selection.clear();
      } break;
      case 'marker': commit('Marker', () => { p.markers.push({ id: uid('mk'), t: engine.t, name: 'Marker ' + (p.markers.length + 1), color: ['#3fa9f5', '#e8643c', '#4ade80', '#f5c542'][p.markers.length % 4] }); }); break;
      case 'fit': built.edit?.tl.setZoom((built.edit.tl.el.querySelector('.tl-scroll').clientWidth - 40) / Math.max(5, timelineDuration(p) + 1)); break;
      case 'export': break;
    }
  }
  root.addEventListener('click', e => {
    const pg = e.target.closest('[data-pg]'); if (pg) return setPage(pg.dataset.pg);
    const t = e.target.closest('[data-t]');
    if (t) {
      const k = t.dataset.t;
      if (k === 'play') engine.toggle(); else if (k === 'start') engine.seek(0); else if (k === 'end') engine.seek(engine.duration());
      else if (k === 'back') engine.step(-1); else if (k === 'fwd') engine.step(1); else if (k === 'loop') { engine.loop = !engine.loop; updTransport(); }
      return;
    }
    const a = e.target.closest('[data-a]');
    if (a) { e.preventDefault(); if (a.dataset.a === 'export') exportMenu(a); else act(a.dataset.a); }
  });

  let clipboard = null;
  const onKey = e => {
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (mod && k === '/') { e.preventDefault(); setAI(!aiOpen); return; }
    if (e.target.closest('input,textarea,select')) return;
    if (e.code === 'Space') { e.preventDefault(); engine.rate = 1; engine.toggle(); return; }
    if (mod && (k === 'z' || k === 'y')) { e.preventDefault(); act(e.shiftKey || k === 'y' ? 'redo' : 'undo'); return; }
    if (mod && k === 'b') { e.preventDefault(); act('split'); return; }
    if (mod && k === 'a') { e.preventDefault(); p.clips.forEach(c => S.selection.add(c.id)); bus.emit('select'); return; }
    if (mod && k === 'c') { clipboard = p.clips.filter(c => S.selection.has(c.id)).map(c => JSON.parse(JSON.stringify(c))); if (clipboard.length) toast(`Copied ${clipboard.length} clip(s)`); return; }
    if (mod && k === 'v' && clipboard?.length) {
      const t0 = Math.min(...clipboard.map(c => c.start));
      commit('Paste', () => { S.selection.clear(); const links = {}; for (const c of clipboard) { const n = JSON.parse(JSON.stringify(c)); n.id = uid('c'); n.start = snapFrame(engine.t + (c.start - t0)); if (n.linkId) n.linkId = links[c.linkId] ||= uid('lk'); carve(p, n.trackId, n.start, end(n)); p.clips.push(n); S.selection.add(n.id); } });
      return;
    }
    if (mod) return;
    if (k === 'delete' || k === 'backspace') { e.preventDefault(); act(e.shiftKey ? 'ripple' : 'delete'); return; }
    if (k === 'arrowleft') { e.preventDefault(); e.shiftKey ? engine.seek(engine.t - 1) : engine.step(-1); }
    else if (k === 'arrowright') { e.preventDefault(); e.shiftKey ? engine.seek(engine.t + 1) : engine.step(1); }
    else if (k === 'arrowup') { e.preventDefault(); const pts = editPoints().filter(x => x < engine.t - 1e-3); if (pts.length) engine.seek(pts[pts.length - 1]); }
    else if (k === 'arrowdown') { e.preventDefault(); const pt = editPoints().find(x => x > engine.t + 1e-3); if (pt != null) engine.seek(pt); }
    else if (k === 'home') engine.seek(0);
    else if (k === 'end') engine.seek(engine.duration());
    else if (k === 'k') engine.pause();
    else if (k === 'l') { if (engine.playing) engine.rate = Math.min(4, (engine.rate || 1) * 2); else { engine.rate = 1; engine.play(); } }
    else if (k === 'j') { engine.pause(); engine.seek(engine.t - 1); }
    else if (k === 'a') { TL.tool = 'select'; built[page]?.refresh(); }
    else if (k === 'b') { TL.tool = 'blade'; built[page]?.refresh(); }
    else if (k === 't') { TL.tool = 'trim'; built[page]?.refresh(); }
    else if (k === 'n') { TL.snap = !TL.snap; toast('Snapping ' + (TL.snap ? 'on' : 'off')); built[page]?.refresh(); }
    else if (k === 'm') act('marker');
    else if (k === 'd') { const sel = p.clips.filter(c => S.selection.has(c.id)); if (sel.length) commit('Toggle clip', () => sel.forEach(c => { c.disabled = !c.disabled; })); }
    else if (k === 'escape') { S.selection.clear(); bus.emit('select'); }
    else if ((k === '=' || k === '+') && built.edit) built.edit.tl.setZoom(built.edit.tl.pps * 1.25);
    else if (k === '-' && built.edit) built.edit.tl.setZoom(built.edit.tl.pps / 1.25);
  };
  addEventListener('keydown', onKey);
  const onResize = () => built[page]?.refresh();
  addEventListener('resize', onResize);

  // ----------------------------------------------------------------- Ask Zhorts side panel
  const aiEl = $('#st-ai', root), aiMsgs = $('#ai-msgs', root), aiIn = $('#ai-cmd', root), aiSend = $('#ai-send', root);
  const phone = matchMedia('(max-width: 1000px)'); // phones and upright tablets: the panel covers the video, so it starts closed and is not remembered
  let aiOpen = !phone.matches && localStorage.getItem(AI_OPEN_KEY) !== '0', aiBusy = false, aiLabel = '';
  function setAI(open) {
    aiOpen = open; if (!phone.matches) localStorage.setItem(AI_OPEN_KEY, open ? '1' : '0');
    root.querySelector('.studio').classList.toggle('ai-off', !open);
    $('#ai-toggle', root).classList.toggle('on', open);
    requestAnimationFrame(() => built[page]?.refresh());   // timeline/viewer re-measure their width
    if (open) aiIn.focus();
  }
  function aiRender() {
    const msgs = p.chat.filter(m => !m.original).slice(-40);
    aiMsgs.innerHTML = msgs.length ? msgs.map(m => m.role === 'user'
      ? `<div class="ai-u">${esc(m.text)}</div>`
      : `<div class="ai-a"><p data-free>${esc(m.text)}</p>${m.shorts ? `<ol translate="no">${m.shorts.list.map(s => `<li>${esc(s.title)} (${s.secs} s)</li>`).join('')}</ol><p>Write “make short 1” to choose one.</p>` : ''}${m.edits?.length ? `<ul>${m.edits.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`).join('')
      : `<div class="ai-empty">Tell Zhorts what to change and it edits this timeline.<div class="ai-sugs">${['Make it faster', 'Teal and orange grade', 'Add karaoke captions', 'Upbeat music'].map(t => `<button class="ai-sug" data-sug="${esc(t)}">${t}</button>`).join('')}</div></div>`;
    if (aiBusy) aiMsgs.insertAdjacentHTML('beforeend', `<div class="ai-a ai-typing shimmer" role="status">${aiLabel}…</div>`);
    aiMsgs.scrollTop = aiMsgs.scrollHeight;
  }
  function aiCtx() {
    const sc = clipsOn(p, p.tracks[0].id), i = sc.findIndex(c => S.selection.has(c.id));
    $('#ai-ctx', root).textContent = i >= 0 ? `Editing clip ${i + 1}` : 'Whole timeline';
    return i >= 0 ? i : null;
  }
  async function aiSubmit() {
    const text = aiIn.value.trim(); if (!text || aiBusy) return;
    aiBusy = true; aiLabel = stepLabel('read'); aiSend.disabled = true; aiIn.value = '';
    p.chat.push({ role: 'user', text, time: Date.now() }); aiRender();
    let res;
    const off = bus.on('ai', e => { const t = e.state === 'start' && stepLabel(e.step); if (t && t !== aiLabel) { aiLabel = t; aiRender(); } });
    try {
      const step = stepIn(text) || plainEdit(p, text); // undo, redo: there is nothing to wait for
      if (!step && p.media.some(m => clipLoad(m.id))) { aiLabel = stepLabel('load'); aiRender(); bringAgain(p); }
      const away = step ? [] : await clipsHere(p);
      if (away.length) { aiIn.value = text; res = { ops: [], reply: `I couldn’t load “${away[0].name}” from your account, so I haven’t started and this edit cost nothing. Check your internet connection and send your request again: it’s still in the box.` }; }
      else { const asked = p.chat.filter(m => m.role !== 'user').pop()?.asks, yes = asked && saysYes(text); res = await plan(p, yes ? asked.text : text, { selected: aiCtx(), ...(yes ? { agreed: true } : {}) }); }
    } catch (err) { res = { ops: [], reply: 'Something went wrong: ' + err.message }; }
    off();
    let log = [];
    const back = res.ops.find(o => o.op === 'undo' || o.op === 'redo'); let undone = [];
    if (back) { const d = takeStep(back); undone = d.log; res.ops = res.ops.filter(o => o !== back); if (!res.ops.length) { log = d.log; res.reply = d.reply; } }
    if (res.ops.length) {
      const was = snapshotOf(p);
      const ctx = {}; log = commit('AI: ' + text.slice(0, 40), pp => applyOps(pp, res.ops, ctx)) || [];
      log = [...undone, ...log]; if (nothingNew(p, was)) { log = undone; res.reply = notFound(ctx.unheard, true) || 'That didn’t change anything on this timeline.'; } // nothing is different, whatever was written about it
      else if (ctx.unheard?.length) res.reply = [res.reply, notFound(ctx.unheard)].filter(Boolean).join('\n\n');
    }
    p.chat.push({ role: 'assistant', ...(res.shorts ? { shorts: res.shorts } : {}), text: res.reply || (log.length ? 'Done.' : 'I couldn’t map that to an edit. Try “faster”, “cinematic”, “16:9” or “remove scene 2”.'), edits: log, version: log.length ? snapshotOf(p) : null, ...(back?.op === 'undo' && !res.ops.length ? { undid: true } : {}), ...(res.asks ? { asks: res.asks } : {}), vlabel: text.slice(0, 38), time: Date.now() });
    saveProject(p);
    aiBusy = false; aiSend.disabled = false; aiRender();
  }
  aiSend.onclick = aiSubmit;
  aiIn.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); aiSubmit(); } };
  aiMsgs.addEventListener('click', e => { const b = e.target.closest('[data-sug]'); if (b) { aiIn.value = tr(b.dataset.sug); aiIn.focus(); } });
  cleanup.push(bus.on('select', aiCtx));
  aiRender(); aiCtx();
  setAI(aiOpen);

  engine.loop = false;
  setPage(startPage);
  pageLetters.then(() => document.fonts?.ready).then(() => engine.draw());

  return () => { cleanup.forEach(f => f()); removeEventListener('keydown', onKey); removeEventListener('resize', onResize); engine.pause(); engine.rate = 1; Object.values(built).forEach(b => b.tl?.destroy?.()); };
}
