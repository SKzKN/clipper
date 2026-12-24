// Multi-track NLE timeline (used by Studio: Edit, Cut and Fairlight pages)
import { S, end, carve, splitClip, makeClip, mediaOf, mediaURL, snapshotOf, pushUndo, timelineDuration, roleTrack, mediaStore, commit, clipLoad } from './store.js';
import { engine } from './engine.js';
import { clamp, esc, tc, uid, snapFrame, bus } from './util.js';
import { MOOD_DEF } from './music.js';
import { openSound } from './sound.js';
import { tr as word } from './i18n.js';

export const TL = { tool: 'select', snap: true, linked: true };

const peaksCache = {};
async function peaks(mediaId) {
  if (peaksCache[mediaId]) return peaksCache[mediaId];
  peaksCache[mediaId] = 'loading';
  try {
    const blob = await mediaStore.get(mediaId);
    const buf = await openSound(blob, () => new OfflineAudioContext(1, 44100, 44100));
    const d = buf.getChannelData(0), N = Math.min(6000, Math.ceil(buf.duration * 100));
    const out = new Float32Array(N), step = Math.floor(d.length / N);
    for (let i = 0; i < N; i++) { let m = 0; for (let j = i * step; j < (i + 1) * step; j += 4) m = Math.max(m, Math.abs(d[j])); out[i] = m; }
    peaksCache[mediaId] = { data: out, dur: buf.duration };
    bus.emit('peaks');
  } catch { peaksCache[mediaId] = null; }
  return peaksCache[mediaId];
}

const sceneThumbCache = new Map();
function clipThumb(c, p) {
  if (c.type === 'video' || c.type === 'image') return mediaOf(p, c.mediaId)?.thumb;
  if (c.type !== 'scene' && c.type !== 'solid') return null;
  const key = JSON.stringify([c.scene, c.solid, c.color, p.settings.style, p.settings.look, p.settings.aspect, c.transform]);
  if (!sceneThumbCache.has(key)) {
    const t = c.start + Math.min(1.2, c.duration * 0.6);
    // render only this clip's track
    const cv = document.createElement('canvas'); const { width: W, height: H } = engine.canvas;
    cv.width = 120; cv.height = Math.round(120 * H / W);
    engine.renderFrame(cv.getContext('2d'), cv.width, cv.height, t, { onlyTrack: c.trackId });
    sceneThumbCache.set(key, cv.toDataURL('image/jpeg', 0.7));
    if (sceneThumbCache.size > 300) sceneThumbCache.delete(sceneThumbCache.keys().next().value);
  }
  return sceneThumbCache.get(key);
}

export function createTimeline(host, opts = {}) {
  const filter = opts.filter || (() => true);
  const hV = opts.videoH || 54, hA = opts.audioH || 46;
  let pps = opts.pps || 90;
  host.innerHTML = `
    <div class="tl">
      <div class="tl-heads"><div class="tl-ruler-spacer">${opts.label || ''}</div><div class="inner"></div></div>
      <div class="tl-scroll"><div class="tl-inner"><div class="tl-ruler"><canvas></canvas></div><div class="tl-rows"></div><div class="tl-playhead"></div><div class="tl-snapline"></div></div></div>
    </div>`;
  const heads = host.querySelector('.tl-heads .inner'), scroll = host.querySelector('.tl-scroll'), inner = host.querySelector('.tl-inner');
  const rows = host.querySelector('.tl-rows'), ruler = host.querySelector('.tl-ruler'), rc = ruler.querySelector('canvas');
  const ph = host.querySelector('.tl-playhead'), snapline = host.querySelector('.tl-snapline');
  scroll.addEventListener('scroll', () => { heads.style.top = 26 - scroll.scrollTop + 'px'; drawRuler(); });
  heads.style.top = '26px';

  const tracks = () => {
    const p = S.project;
    const v = p.tracks.filter(t => t.kind === 'video').reverse(), a = p.tracks.filter(t => t.kind === 'audio');
    return [...v, ...a].filter(filter);
  };
  const H = t => (t.kind === 'video' ? hV : hA);
  const fitPps = () => { const d = Math.max(5, timelineDuration(S.project) + 1); return Math.max(10, (scroll.clientWidth - 30) / d); };

  function render() {
    const p = S.project; if (!p) return;
    if (opts.fit) pps = fitPps();
    const dur = timelineDuration(p);
    const width = Math.max(scroll.clientWidth, (dur + (opts.fit ? 0.5 : 20)) * pps);
    inner.style.width = width + 'px';
    const ts = tracks();
    const anySolo = p.tracks.some(t => t.kind === 'audio' && t.solo);
    heads.innerHTML = ts.map(t => `
      <div class="tl-head" style="height:${H(t)}px" data-tid="${t.id}">
        <span class="tid">${t.id}</span><span class="tname" title="${esc(t.name)}">${esc(t.name)}</span>
        ${t.kind === 'video' ? `<button class="hb ${t.hidden ? 'on' : ''}" data-h="hidden" title="Toggle track visibility">◉</button>` : `<button class="hb ${t.mute ? 'on' : ''}" data-h="mute" title="Mute">M</button><button class="hb solo ${t.solo ? 'on' : ''}" data-h="solo" title="Solo">S</button>`}
        <button class="hb lock ${t.locked ? 'on' : ''}" data-h="locked" title="Lock track">L</button>
      </div>`).join('');
    rows.innerHTML = '';
    for (const t of ts) {
      const row = document.createElement('div');
      row.className = `tl-track ${t.kind}`; row.style.height = H(t) + 'px'; row.dataset.tid = t.id;
      if (t.kind === 'audio' && (t.mute || (anySolo && !t.solo))) row.style.opacity = 0.55;
      for (const c of p.clips.filter(c => c.trackId === t.id)) row.appendChild(clipEl(c, p));
      rows.appendChild(row);
    }
    for (const m of p.markers) {
      const mk = document.createElement('div'); mk.className = 'tl-marker'; mk.style.left = m.t * pps + 'px'; mk.style.background = m.color || '#3fa9f5'; mk.title = m.name; mk.dataset.mt = m.id;
      ruler.appendChild(mk);
    }
    ruler.querySelectorAll('.tl-marker').forEach(el => { if (!p.markers.find(m => m.id === el.dataset.mt)) el.remove(); });
    drawRuler(); movePlayhead(engine.t);
    host.classList.toggle('blade-mode', TL.tool === 'blade');
  }

  function clipEl(c, p) {
    const el = document.createElement('div');
    el.className = `clip t-${c.type}${S.selection.has(c.id) ? ' sel' : ''}${c.disabled ? ' disabled' : ''}`;
    el.dataset.id = c.id;
    el.style.left = c.start * pps + 'px'; el.style.width = Math.max(3, c.duration * pps) + 'px';
    const name = c.type === 'scene' ? (c.scene?.headline || c.name).replace(/\*/g, '') : c.type === 'title' || c.type === 'caption' ? c.text?.content : c.name;
    let body = '';
    const th = clipThumb(c, p);
    if (th) body = `<img src="${th}" draggable="false">`;
    const offline = c.mediaId && !mediaURL[c.mediaId];
    el.innerHTML = `<div class="cl-name">${c.speed && c.speed !== 1 ? `[${c.speed}x] ` : ''}${esc(name)}</div><div class="cl-body">${body}${offline ? `<div class="offline${['loading', 'failed'].includes(clipLoad(c.mediaId)?.state) ? ' coming' : ''}"></div>` : ''}</div><div class="edge l"></div><div class="edge r"></div>${c.transition && c.transition.type !== 'cut' && c.type !== 'audio' ? `<div class="tr-badge" style="width:${c.transition.duration * pps}px" title="${c.transition.type}"></div>` : ''}`;
    if (c.type === 'audio' || c.type === 'music') requestAnimationFrame(() => drawWave(el, c, p));
    return el;
  }
  function drawWave(el, c, p) {
    const body = el.querySelector('.cl-body'); if (!body || !body.clientWidth) return;
    const cv = document.createElement('canvas'); const w = Math.min(4000, body.clientWidth), h = body.clientHeight;
    cv.width = w; cv.height = h; cv.style.width = w + 'px';
    const g = cv.getContext('2d'); g.fillStyle = 'rgba(190,255,220,.75)';
    if (c.type === 'music') {
      const bpm = p.settings.music.bpm || MOOD_DEF[p.settings.music.mood]?.bpm || 100, beat = 60 / bpm;
      for (let x = 0; x < w; x++) { const t = x / pps; const ph = (t % beat) / beat; const a = (0.25 + 0.75 * Math.exp(-ph * 6)) * (0.6 + 0.4 * Math.sin(t * 1.3) ** 2) * Math.min(1, t / 0.8, (c.duration - t) / 1.5); g.fillRect(x, h / 2 - (a * h) / 2.2, 1, (a * h) / 1.1); }
    } else {
      const pk = peaksCache[c.mediaId];
      if (!pk) { peaks(c.mediaId); return; }
      if (pk === 'loading') return;
      for (let x = 0; x < w; x++) { const st = c.in + (x / pps) * (c.speed || 1); const i = Math.floor((st / pk.dur) * pk.data.length); const a = (pk.data[i] || 0) * (c.volume ?? 1); g.fillRect(x, h / 2 - (a * h) / 2, 1, Math.max(1, a * h)); }
    }
    body.appendChild(cv);
  }
  bus.on('peaks', () => host.isConnected && render());

  function drawRuler() {
    const p = S.project; if (!p) return;
    const w = scroll.clientWidth, x0 = scroll.scrollLeft;
    rc.width = w * devicePixelRatio; rc.height = 26 * devicePixelRatio; rc.style.width = w + 'px'; rc.style.height = '26px'; rc.style.left = x0 + 'px';
    const g = rc.getContext('2d'); g.scale(devicePixelRatio, devicePixelRatio);
    g.fillStyle = '#26262a'; g.fillRect(0, 0, w, 26);
    const fps = p.settings.fps;
    const steps = [1 / fps, 5 / fps, 0.5, 1, 2, 5, 10, 30, 60];
    const major = steps.find(s => s * pps >= 70) || 60, minor = major / 5;
    g.strokeStyle = '#555'; g.fillStyle = '#9a9aa0'; g.font = '10px JetBrains Mono, monospace'; g.lineWidth = 1;
    const tStart = Math.floor(x0 / pps / minor) * minor;
    for (let t = tStart; t * pps < x0 + w; t += minor) {
      const x = Math.round(t * pps - x0) + 0.5;
      const isMaj = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      g.beginPath(); g.moveTo(x, isMaj ? 12 : 19); g.lineTo(x, 26); g.stroke();
      if (isMaj) g.fillText(tc(t, fps).slice(3), x + 3, 10);
    }
  }
  function movePlayhead(t) {
    const x = t * pps; ph.style.left = x + 'px';
    if (engine.playing && !drag) {
      if (x > scroll.scrollLeft + scroll.clientWidth - 40 || x < scroll.scrollLeft) scroll.scrollLeft = Math.max(0, x - 80);
    }
  }
  const offTime = engine.onTime(movePlayhead);

  // ---------- interactions ----------
  const timeAt = clientX => (clientX - inner.getBoundingClientRect().left) / pps;
  const trackAtY = clientY => { for (const r of rows.children) { const b = r.getBoundingClientRect(); if (clientY >= b.top && clientY < b.bottom) return S.project.tracks.find(t => t.id === r.dataset.tid); } return null; };
  function snapPoints(exclude) {
    const p = S.project, pts = [0, engine.t];
    p.clips.forEach(c => { if (!exclude.has(c.id)) pts.push(c.start, end(c)); });
    p.markers.forEach(m => pts.push(m.t));
    return pts;
  }
  function snapT(t, pts) {
    if (!TL.snap) return { t, hit: null };
    let best = null, bd = 9 / pps;
    for (const s of pts) { const d = Math.abs(s - t); if (d < bd) { bd = d; best = s; } }
    return best != null ? { t: best, hit: best } : { t, hit: null };
  }
  const linkedOf = c => (TL.linked && c.linkId ? S.project.clips.filter(x => x.linkId === c.linkId && x !== c) : []);
  const showSnap = t => { if (t == null) snapline.style.display = 'none'; else { snapline.style.display = 'block'; snapline.style.left = t * pps + 'px'; } };

  let drag = null;
  rows.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const p = S.project;
    const el = e.target.closest('.clip');
    if (!el) { if (!e.shiftKey) { S.selection.clear(); bus.emit('select'); render(); } return; }
    const c = p.clips.find(x => x.id === el.dataset.id); if (!c) return;
    const tr = p.tracks.find(t => t.id === c.trackId);
    if (TL.tool === 'blade') {
      if (tr.locked) return;
      const t = snapT(timeAt(e.clientX), [engine.t]).t;
      commit('Blade', () => { [c, ...linkedOf(c)].forEach(x => splitClip(p, x, t)); });
      return;
    }
    // selection
    const group = [c, ...linkedOf(c)], tapped = e.pointerType === 'touch' && !S.selection.has(c.id); // touch: the first tap chooses, then it can be dragged
    if (e.shiftKey || e.metaKey) { const on = !S.selection.has(c.id); group.forEach(x => on ? S.selection.add(x.id) : S.selection.delete(x.id)); }
    else if (!S.selection.has(c.id)) { S.selection.clear(); group.forEach(x => S.selection.add(x.id)); }
    bus.emit('select');
    rows.querySelectorAll('.clip').forEach(x => x.classList.toggle('sel', S.selection.has(x.dataset.id)));
    if (tr.locked || tapped) return;
    const edge = e.target.classList.contains('edge') ? (e.target.classList.contains('l') ? 'l' : 'r') : null;
    const moving = edge ? group : p.clips.filter(x => S.selection.has(x.id) && !p.tracks.find(t => t.id === x.trackId)?.locked);
    drag = { mode: edge ? 'trim' : 'move', edge, c, x0: e.clientX, before: snapshotOf(p), moving, orig: new Map(moving.map(x => [x.id, { start: x.start, duration: x.duration, in: x.in, trackId: x.trackId }])), pts: snapPoints(new Set(moving.map(x => x.id))), moved: false, ripple: TL.tool === 'trim' };
    if (drag.ripple && edge) { drag.followers = p.clips.filter(x => !moving.includes(x) && moving.some(m => m.trackId === x.trackId && x.start >= end(m) - 1e-4)); drag.followers.forEach(x => drag.orig.set(x.id, { start: x.start, duration: x.duration, in: x.in, trackId: x.trackId })); }
    rows.setPointerCapture(e.pointerId);
  });
  rows.addEventListener('pointermove', e => {
    if (!drag) return;
    const p = S.project, dx = e.clientX - drag.x0;
    if (!drag.moved && Math.abs(dx) < 3) {
      const tt = trackAtY(e.clientY);
      if (drag.mode !== 'move' || !tt || tt.id === drag.c.trackId) return;
    }
    drag.moved = true;
    let dt = dx / pps;
    const o = drag.orig.get(drag.c.id), fps = p.settings.fps;
    if (drag.mode === 'move') {
      // snap either edge of the grabbed clip
      const s1 = snapT(o.start + dt, drag.pts), s2 = snapT(o.start + o.duration + dt, drag.pts);
      if (s1.hit != null) { dt = s1.t - o.start; showSnap(s1.hit); } else if (s2.hit != null) { dt = s2.t - o.start - o.duration; showSnap(s2.hit); } else showSnap(null);
      const minStart = Math.min(...drag.moving.map(x => drag.orig.get(x.id).start));
      dt = Math.max(dt, -minStart);
      // track change for the grabbed clip (same kind only)
      const tt = trackAtY(e.clientY);
      const curTr = p.tracks.find(t => t.id === o.trackId);
      let newTrack = o.trackId;
      if (tt && tt.kind === curTr.kind && !tt.locked) newTrack = tt.id;
      for (const x of drag.moving) {
        const ox = drag.orig.get(x.id);
        x.start = snapFrame(ox.start + dt, fps);
        if (x === drag.c) x.trackId = newTrack;
      }
    } else {
      const c = drag.c;
      const mDur = c.mediaId ? mediaOf(p, c.mediaId)?.duration : null;
      const limitMedia = c.type === 'video' || c.type === 'audio';
      if (drag.edge === 'l') {
        let ns = snapT(o.start + dt, drag.pts); if (ns.hit != null) showSnap(ns.hit); else showSnap(null);
        dt = ns.t - o.start;
        dt = clamp(dt, -o.start, o.duration - 1 / fps);
        if (limitMedia) dt = Math.max(dt, -o.in / (c.speed || 1));
      } else {
        let ne = snapT(o.start + o.duration + dt, drag.pts); if (ne.hit != null) showSnap(ne.hit); else showSnap(null);
        dt = ne.t - o.start - o.duration;
        dt = Math.max(dt, 1 / fps - o.duration);
        if (limitMedia && mDur) dt = Math.min(dt, (mDur - o.in) / (c.speed || 1) - o.duration);
      }
      for (const x of drag.moving) {
        const ox = drag.orig.get(x.id);
        if (drag.edge === 'l') {
          if (drag.ripple) { x.in = ox.in + dt * (x.speed || 1); x.duration = snapFrame(ox.duration - dt, fps); }
          else { x.start = snapFrame(ox.start + dt, fps); x.in = ox.in + dt * (x.speed || 1); x.duration = snapFrame(ox.duration - dt, fps); }
        } else x.duration = snapFrame(ox.duration + dt, fps);
      }
      if (drag.ripple) { const shift = drag.edge === 'l' ? -dt : dt; drag.followers.forEach(x => { x.start = snapFrame(drag.orig.get(x.id).start + shift, fps); }); }
    }
    // live update DOM
    for (const x of [...drag.moving, ...(drag.followers || [])]) {
      const el = rows.querySelector(`.clip[data-id="${x.id}"]`); if (!el) continue;
      el.style.left = x.start * pps + 'px'; el.style.width = Math.max(3, x.duration * pps) + 'px';
      const row = rows.querySelector(`.tl-track[data-tid="${x.trackId}"]`); if (row && el.parentNode !== row) row.appendChild(el);
    }
    engine.draw();
  });
  const endDrag = () => {
    if (!drag) return;
    const d = drag; drag = null; showSnap(null);
    if (!d.moved) return;
    const p = S.project;
    if (d.mode === 'move') { // overwrite whatever is underneath
      const ids = new Set(d.moving.map(x => x.id));
      for (const x of d.moving) carve(p, x.trackId, x.start, end(x), ids);
    } else if (!d.ripple) {
      const ids = new Set(d.moving.map(x => x.id));
      for (const x of d.moving) carve(p, x.trackId, x.start, end(x), ids);
    }
    pushUndo(d.mode === 'move' ? 'Move clip' : 'Trim clip', d.before);
  };
  rows.addEventListener('pointerup', endDrag);
  rows.addEventListener('pointercancel', () => { // the system took the gesture over: put everything back
    if (!drag) return;
    const d = drag; drag = null; showSnap(null);
    for (const x of [...d.moving, ...(d.followers || [])]) Object.assign(x, d.orig.get(x.id));
    render(); engine.draw();
  });
  rows.addEventListener('dblclick', e => { const el = e.target.closest('.clip'); if (el) { const c = S.project.clips.find(x => x.id === el.dataset.id); if (c) engine.seek(c.start); } });

  // ruler scrub + markers
  ruler.addEventListener('pointerdown', e => {
    const mk = e.target.closest('.tl-marker');
    if (mk) { const m = S.project.markers.find(x => x.id === mk.dataset.mt); if (m) engine.seek(m.t); return; }
    ruler.setPointerCapture(e.pointerId);
    const go = ev => engine.seek(Math.max(0, timeAt(ev.clientX)));
    engine.pause(); go(e);
    ruler.onpointermove = go; ruler.onpointerup = () => { ruler.onpointermove = null; };
  });
  ruler.addEventListener('contextmenu', e => { const mk = e.target.closest('.tl-marker'); if (!mk) return; e.preventDefault(); commit('Delete marker', p => { p.markers = p.markers.filter(m => m.id !== mk.dataset.mt); }); });

  // track header buttons
  heads.addEventListener('click', e => {
    const b = e.target.closest('[data-h]'); if (!b) return;
    const id = b.closest('[data-tid]').dataset.tid, k = b.dataset.h;
    commit('Track ' + k, p => { const t = p.tracks.find(x => x.id === id); t[k] = !t[k]; });
    engine.updateMix();
  });

  // zoom
  scroll.addEventListener('wheel', e => {
    if (!(e.ctrlKey || e.metaKey) || opts.fit) return;
    e.preventDefault();
    const t = timeAt(e.clientX), sx = e.clientX - scroll.getBoundingClientRect().left;
    setZoom(pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    scroll.scrollLeft = t * pps - sx;
  }, { passive: false });
  function setZoom(v) { pps = clamp(v, 8, 600); render(); opts.onZoom?.(pps); }

  // drag & drop from media pool / effects library
  rows.addEventListener('dragover', e => {
    if (!e.dataTransfer.types.includes('application/x-zhorts')) return;
    e.preventDefault();
    rows.querySelectorAll('.droptarget').forEach(r => r.classList.remove('droptarget'));
    e.target.closest('.tl-track')?.classList.add('droptarget');
  });
  rows.addEventListener('dragleave', () => rows.querySelectorAll('.droptarget').forEach(r => r.classList.remove('droptarget')));
  rows.addEventListener('drop', e => {
    rows.querySelectorAll('.droptarget').forEach(r => r.classList.remove('droptarget'));
    const raw = e.dataTransfer.getData('application/x-zhorts'); if (!raw) return;
    e.preventDefault();
    const data = JSON.parse(raw), p = S.project;
    const row = trackAtY(e.clientY);
    let t = Math.max(0, timeAt(e.clientX));
    t = snapT(t, snapPoints(new Set())).t;
    dropItem(p, data, row, t);
  });

  return { render, el: host, setZoom, get pps() { return pps; }, destroy: offTime };
}

export function dropItem(p, data, row, t) {
  const vDefault = p.tracks.find(x => x.kind === 'video');
  const aDefault = roleTrack(p, 'audio') || p.tracks.find(x => x.kind === 'audio');
  if (data.kind === 'media') {
    const m = mediaOf(p, data.id); if (!m) return;
    commit('Add ' + m.name, () => {
      const placeVideo = m.type !== 'audio';
      const vt = placeVideo ? (row?.kind === 'video' && !row.locked ? row : vDefault) : null;
      const at = m.type === 'audio' ? (row?.kind === 'audio' && !row.locked ? row : aDefault) : (row?.kind === 'audio' ? row : aDefault);
      const d = m.type === 'image' ? 4 : m.duration;
      const link = m.type === 'video' && m.hasAudio ? uid('lk') : undefined;
      if (vt) { carve(p, vt.id, t, t + d); const c = makeClip(m.type, vt.id, t, d, { name: m.name, mediaId: m.id, linkId: link, motion: m.type === 'image' ? 'push' : 'none' }); p.clips.push(c); S.selection.clear(); S.selection.add(c.id); }
      if ((m.type === 'audio' || link) && at) { carve(p, at.id, t, t + d); p.clips.push(makeClip('audio', at.id, t, d, { name: m.name, mediaId: m.id, linkId: link })); }
    });
    return;
  }
  if (data.kind === 'fx') {
    const fx = data.fx;
    if (fx.startsWith('tr:')) { // transition onto the clip under the drop point
      const type = fx.slice(3);
      const c = p.clips.find(c => c.trackId === row?.id && t >= c.start - 0.3 && t < end(c));
      if (!c) return;
      commit('Transition', () => { c.transition = { type, duration: c.transition?.duration && c.transition.type !== 'cut' ? c.transition.duration : 0.5 }; });
      return;
    }
    const titles = roleTrack(p, 'titles') || vDefault;
    const tr = row?.kind === 'video' && !row.locked ? row : fx === 'scene' || fx === 'solid' ? vDefault : titles;
    commit('Add ' + fx, () => {
      let c;
      if (fx === 'title') c = makeClip('title', tr.id, t, 3, { name: 'Text+', text: { content: word('Your title'), size: 84, y: 0.2, anim: 'pop', bg: 'none', color: '#ffffff' } });
      if (fx === 'lower') c = makeClip('title', tr.id, t, 4, { name: 'Lower third', text: { content: word('Name Surname\nTitle').replace(/^(\S+ \S+) /, '$1\n'), size: 48, y: 0.82, anim: 'slide', bg: 'box', layout: 'lower', color: '#111111', bgColor: '#ffffff' } });
      if (fx === 'caption') c = makeClip('caption', roleTrack(p, 'captions')?.id || tr.id, t, 1.5, { name: 'Caption', text: { content: word('Caption text here') } });
      if (fx === 'scene') c = makeClip('scene', tr.id, t, 3.5, { name: 'AI scene', scene: { headline: word('New *scene*'), sub: word('Edit me in the Inspector'), kicker: '', voiceover: '', emoji: '', pi: Math.floor(Math.random() * 4), layout: 'center', motion: 'push' } });
      if (fx === 'solid') c = makeClip('solid', tr.id, t, 3, { name: 'Solid Color', solid: { color: '#101018' } });
      carve(p, c.trackId, c.start, end(c)); p.clips.push(c); S.selection.clear(); S.selection.add(c.id);
    });
  }
}
