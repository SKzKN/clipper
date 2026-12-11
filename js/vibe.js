// The Lovable-style workspace: chat on the left, live video preview on the right.
import { LOGO_SVG, esc, fmt, toast, $, bus, clamp } from './util.js';
import { S, commit, undo, scenes, end, ASPECTS, STYLES, importFile, saveProject, snapshotOf, restoreSnapshot, mediaOf, canvasSize } from './store.js';
import { engine } from './engine.js';
import { plan, applyOps, HELP, HELP_SHORT, SUGGESTIONS, aiSettings, finalize } from './ai.js';
import { I, openSettings, exportMenu } from './ui.js';

const INTROS = ['Done! Here’s what I changed:', 'Here you go — I updated your video:', 'All set. Changes:', 'Nice idea. I made these edits:'];
const GEN_INTROS = ['Your first cut is ready. Hit play and tell me what to tweak.', 'Here’s a first version — press play, then ask for changes like “faster” or “cinematic”.'];

export function mountVibe(root, { home, studio }) {
  const p = S.project;
  let view = 'preview', selected = null, busy = false;
  const pendingAtts = []; // media ids

  root.innerHTML = `
  <div class="ws">
    <header class="ws-top">
      <button class="btn ghost" data-home title="Home" style="padding:6px">${LOGO_SVG(24)}</button>
      <div class="proj"><div><input id="pname" value="${esc(p.name)}" spellcheck="false"><small id="saved">Auto-saved</small></div></div>
      <div class="spacer"></div>
      <div class="seg" id="views"><button data-v="preview" class="on">${I.eye} Preview</button><button data-v="board">${I.grid} Storyboard</button></div>
      <div class="spacer"></div>
      <div class="seg" id="aspects">${Object.keys(ASPECTS).map(a => `<button data-a="${a}" title="${ASPECTS[a].label}">${a === '9:16' ? I.phone : a === '16:9' ? I.monitor : I.square} ${a}</button>`).join('')}</div>
      <button class="btn ghost" data-settings title="AI settings">${I.gear}</button>
      <button class="btn" data-studio title="Open the full editor">${I.sliders} Studio</button>
      <button class="btn primary" data-export>${I.share} Export</button>
    </header>
    <div class="ws-main">
      <aside class="chat">
        <div class="chat-scroll" id="msgs"></div>
        <div class="composer-wrap">
          <div class="quick" id="quick">${SUGGESTIONS.map(s => `<button class="chip" data-q="${esc(s)}">${esc(s)}</button>`).join('')}</div>
          <div class="composer" id="composer">
            <div class="attach-list" id="atts"></div>
            <textarea id="input" rows="2" placeholder="Ask Zhorts…"></textarea>
            <div class="bar">
              <button class="round" data-attach title="Attach clips, photos, audio">${I.plus}</button>
              <span id="selpill"></span>
              <div class="spacer"></div>
              <span id="engine-tag" style="font-size:11.5px;color:var(--dim)"></span>
              <button class="send" id="send" disabled>${I.up}</button>
            </div>
            <input type="file" id="file" multiple accept="video/*,image/*,audio/*" hidden>
          </div>
        </div>
      </aside>
      <main class="preview">
        <div class="stage" id="stage"><div class="frame" id="frame"></div><div class="bigplay paused" id="bigplay"><div>${I.play}</div></div><div class="gen-overlay"><div class="spinner"></div><div class="shimmer" id="genmsg">Editing your video…</div></div></div>
        <div class="board" id="board" style="display:none"></div>
        <div class="transport">
          <button class="round" id="play" style="border:0;background:var(--panel2);color:var(--text)">${I.play}</button>
          <span class="tc" id="tc">0:00 / 0:00</span>
          <div class="scrub" id="scrub"><div class="track"><div class="fill" id="fill"></div></div><div class="knob" id="knob"></div></div>
          <button class="btn ghost sm" id="loop" title="Loop">${I.loop}</button>
        </div>
        <div class="strip" id="strip"></div>
      </main>
    </div>
  </div>`;

  const msgs = $('#msgs', root), input = $('#input', root), send = $('#send', root), stage = $('#stage', root);
  engine.attach($('#frame', root));
  engine.loop = false;

  // ---------- chat ----------
  const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  function renderMsgs() {
    if (!p.chat.length) {
      msgs.innerHTML = `<div class="msg-ai"><div class="who">${LOGO_SVG(20)} Zhorts</div><p>Hi! Describe the video you want — topic, length, vibe — or attach your clips with <b>+</b>. I’ll cut a first version, then we refine it together.</p><p style="color:var(--dim);font-size:13px">Try: “Make a 20s short about why sleep matters, energetic style”.</p></div>`;
      return;
    }
    let v = 0;
    msgs.innerHTML = p.chat.map((m, i) => {
      if (m.role === 'user') {
        const atts = (m.atts || []).map(id => mediaOf(p, id)).filter(Boolean);
        return `<div class="msg-user">${esc(m.text)}${atts.length ? `<div class="atts">${atts.map(a => a.thumb ? `<img src="${a.thumb}" title="${esc(a.name)}">` : `<span class="chip">${esc(a.name)}</span>`).join('')}</div>` : ''}</div>`;
      }
      if (m.version) v++;
      return `<div class="msg-ai">
        <div class="who">${LOGO_SVG(20)} Zhorts</div>
        ${m.thought ? `<div class="thought">${I.sparkle} Thought for ${m.thought}s${m.engine === 'claude' ? ' · Claude' : ''}</div>` : ''}
        ${m.warning ? `<p class="warn">${esc(m.warning)}</p>` : ''}
        <p>${md(m.text)}</p>
        ${m.edits?.length ? `<details class="edits" ${i === p.chat.length - 1 ? 'open' : ''}><summary>${I.check} ${m.edits.length} edit${m.edits.length > 1 ? 's' : ''} ${I.chev}</summary><ul>${m.edits.map((e, k) => `<li style="animation-delay:${k * 70}ms"><span class="ck">${I.check}</span>${esc(e)}</li>`).join('')}</ul></details>` : ''}
        ${m.version ? `<div class="version"><span class="vbadge">v${v}</span><b>${esc(m.vlabel || 'Edit')}</b><div class="spacer"></div>${i === lastVersionIdx() ? '<span style="font-size:11.5px">Current</span>' : `<button class="btn sm" data-restore="${i}">Restore</button>`}</div>` : ''}
      </div>`;
    }).join('');
    msgs.scrollTop = msgs.scrollHeight;
  }
  const lastVersionIdx = () => { for (let i = p.chat.length - 1; i >= 0; i--) if (p.chat[i].version) return i; return -1; };

  function typing(on, label = 'Thinking') {
    msgs.querySelector('.typing')?.remove();
    stage.classList.toggle('generating', !!on);
    if (on) {
      msgs.insertAdjacentHTML('beforeend', `<div class="msg-ai typing"><div class="who">${LOGO_SVG(20)} Zhorts</div><span class="shimmer">${label}…</span></div>`);
      msgs.scrollTop = msgs.scrollHeight;
    }
  }

  async function doSend(text, attachments = [...pendingAtts]) {
    text = text.trim();
    if ((!text && !attachments.length) || busy) return;
    if (!text) text = 'Make a short from my clips';
    busy = true; send.disabled = true;
    pendingAtts.length = 0; renderAtts();
    input.value = ''; autosize();
    p.chat.push({ role: 'user', text, atts: attachments, time: Date.now() });
    renderMsgs(); typing(true, 'Thinking');
    engine.pause();
    const t0 = performance.now();
    const ctx = { selected, attachments };
    let res;
    try { res = await plan(p, text, ctx); } catch (e) { res = { ops: [], reply: 'Something went wrong: ' + e.message }; }
    const minWait = res.engine === 'local' ? 650 + Math.random() * 500 : 0;
    await new Promise(r => setTimeout(r, Math.max(0, minWait - (performance.now() - t0))));
    typing(true, 'Editing');
    $('#genmsg', root).textContent = res.ops.some(o => o.op === 'generate') ? 'Writing the script and cutting scenes…' : 'Applying your edits…';
    await new Promise(r => setTimeout(r, res.engine === 'local' ? 450 : 100));
    let log = [];
    if (res.ops.length === 1 && res.ops[0].op === 'undo') {
      const l = undo(); log = l ? [`Reverted: ${l}`] : []; res.reply = l ? 'Undone.' : 'Nothing to undo.';
    } else if (res.ops.length) {
      log = commit('AI: ' + text.slice(0, 40), pp => applyOps(pp, res.ops, ctx)) || [];
    }
    const thought = ((performance.now() - t0) / 1000).toFixed(0);
    const generated = res.ops.some(o => o.op === 'generate' || o.op === 'use_media');
    const helpedBefore = p.chat.some(m => m.role === 'assistant' && m.text === HELP);
    const reply = res.reply || (!log.length ? (helpedBefore ? HELP_SHORT : HELP) : generated ? GEN_INTROS[Math.floor(Math.random() * GEN_INTROS.length)] : INTROS[Math.floor(Math.random() * INTROS.length)]);
    p.chat.push({ role: 'assistant', text: reply, edits: log, thought: Math.max(1, +thought), engine: res.engine, warning: res.warning, version: log.length ? snapshotOf(p) : null, vlabel: text.length > 38 ? text.slice(0, 38) + '…' : text, time: Date.now() });
    typing(false);
    if (log.length) updateThumb();
    saveProject(p);
    renderMsgs(); renderAll();
    busy = false; updSend();
    if (generated) { engine.seek(0); engine.play(); }
    else if (log.length && selected != null) { const c = scenes(p)[selected]; if (c) engine.seek(c.start + Math.min(0.8, c.duration / 2)); }
  }
  function updateThumb() {
    try { p.thumb = engine.still(Math.min(1.5, (scenes(p)[0]?.duration || 2) * 0.7), 260).toDataURL('image/jpeg', 0.75); } catch {}
  }

  // ---------- composer ----------
  const autosize = () => { input.style.height = 'auto'; input.style.height = Math.min(200, input.scrollHeight) + 'px'; };
  const updSend = () => { send.disabled = busy || (!input.value.trim() && !pendingAtts.length); };
  input.addEventListener('input', () => { autosize(); updSend(); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend(input.value); } });
  send.onclick = () => doSend(input.value);
  $('#quick', root).onclick = e => { const b = e.target.closest('[data-q]'); if (b) doSend(b.dataset.q); };
  function renderAtts() {
    $('#atts', root).innerHTML = pendingAtts.map(id => { const m = mediaOf(p, id); return m ? `<div class="attach">${m.thumb ? `<img src="${m.thumb}">` : `<div class="ph">${m.type === 'audio' ? '♪' : '▶'}</div>`}<span>${esc(m.name)}</span><button data-rm="${id}">${I.x}</button></div>` : ''; }).join('');
    updSend();
  }
  async function addFiles(list) {
    for (const f of list) {
      try { const m = await importFile(p, f); pendingAtts.push(m.id); } catch (e) { toast(e.message, 'error'); }
    }
    saveProject(p); renderAtts();
  }
  $('[data-attach]', root).onclick = () => $('#file', root).click();
  $('#file', root).onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
  $('#atts', root).onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { pendingAtts.splice(pendingAtts.indexOf(b.dataset.rm), 1); renderAtts(); } };
  const comp = $('#composer', root);
  comp.addEventListener('dragover', e => { e.preventDefault(); comp.classList.add('drag'); });
  comp.addEventListener('dragleave', () => comp.classList.remove('drag'));
  comp.addEventListener('drop', e => { e.preventDefault(); comp.classList.remove('drag'); addFiles([...e.dataTransfer.files]); });
  function renderSel() {
    $('#selpill', root).innerHTML = selected != null && scenes(p)[selected] ? `<span class="selpill">${I.cursor} Scene ${selected + 1}<button data-unsel>${I.x}</button></span>` : '';
    input.placeholder = selected != null ? `Ask for a change to scene ${selected + 1}…` : 'Ask Zhorts…';
  }
  $('#selpill', root).onclick = e => { if (e.target.closest('[data-unsel]')) { selected = null; renderSel(); renderStrip(); renderBoard(); } };

  msgs.addEventListener('click', e => {
    const r = e.target.closest('[data-restore]'); if (!r) return;
    const m = p.chat[+r.dataset.restore];
    commit('Restore version', pp => { restoreSnapshot(pp, m.version); });
    p.chat.push({ role: 'assistant', text: `Restored the version from “${m.vlabel}”.`, edits: [], version: snapshotOf(p), vlabel: 'Restore: ' + m.vlabel, time: Date.now() });
    saveProject(p); renderMsgs(); renderAll(); toast('Version restored');
  });

  // ---------- preview, strip, storyboard ----------
  const thumbH = 78;
  function renderStrip() {
    const list = scenes(p);
    const { w, h } = canvasSize(p);
    const tw = Math.round(thumbH * (w / h));
    const strip = $('#strip', root); strip.innerHTML = '';
    list.forEach((c, i) => {
      const card = document.createElement('div');
      card.className = 'scene-card' + (i === selected ? ' sel' : '');
      card.dataset.i = i;
      const cv = engine.still(c.start + Math.min(1.2, c.duration * 0.6), tw * 2);
      cv.style.height = thumbH + 'px'; cv.style.width = tw + 'px';
      card.appendChild(cv);
      card.insertAdjacentHTML('beforeend', `<span class="n">${i + 1}</span><span class="d">${c.duration.toFixed(1)}s</span>`);
      card.title = c.scene?.headline?.replace(/\*/g, '') || c.name;
      strip.appendChild(card);
    });
    if (list.length) strip.insertAdjacentHTML('beforeend', `<button class="add" title="Add a scene" data-addscene>${I.plus}</button>`);
    highlightPlaying();
  }
  $('#strip', root).onclick = e => {
    if (e.target.closest('[data-addscene]')) { doSend('add a scene "Your next idea"'); return; }
    const c = e.target.closest('.scene-card'); if (!c) return;
    const i = +c.dataset.i;
    selected = selected === i ? null : i;
    const s = scenes(p)[i]; if (s) { engine.pause(); engine.seek(s.start + Math.min(0.9, s.duration * 0.5)); }
    renderSel(); renderStrip(); input.focus();
  };
  function highlightPlaying() {
    const list = scenes(p), t = engine.t;
    root.querySelectorAll('.scene-card').forEach(el => { const c = list[+el.dataset.i]; el.classList.toggle('playing', !!c && t >= c.start && t < end(c)); });
  }
  function renderBoard() {
    if (view !== 'board') return;
    const list = scenes(p);
    $('#board', root).innerHTML = list.length ? list.map((c, i) => `
      <div class="board-card ${i === selected ? 'sel' : ''}" data-i="${i}">
        <div class="bthumb" data-seek="${i}"><img src="${engine.still(c.start + Math.min(1.2, c.duration * 0.6), 180).toDataURL('image/jpeg', .8)}"></div>
        <div class="bf">
          <div class="hd"><b style="color:var(--text)">Scene ${i + 1}</b> · <input type="number" step="0.1" min="0.5" value="${c.duration.toFixed(1)}" data-f="duration" style="width:62px;padding:2px 6px"> s<div class="spacer"></div>${c.type !== 'scene' ? esc(c.name) : ''}</div>
          ${c.scene ? `<input class="h" value="${esc(c.scene.headline)}" data-f="headline" placeholder="Headline (wrap a *word* to accent it)" title="Words wrapped in *stars* get the accent colour">
          <input value="${esc(c.scene.sub)}" data-f="sub" placeholder="Subtitle">
          <textarea rows="2" data-f="voiceover" placeholder="Voiceover / captions">${esc(c.scene.voiceover)}</textarea>` : `<textarea rows="2" data-f="caption" placeholder="Caption for this clip">${esc(c.caption || '')}</textarea>`}
        </div>
      </div>`).join('') : `<div style="color:var(--dim);padding:40px">No scenes yet — ask for a video in the chat.</div>`;
  }
  $('#board', root).addEventListener('change', e => {
    const f = e.target.dataset.f; if (!f) return;
    const i = +e.target.closest('[data-i]').dataset.i;
    commit('Edit scene', pp => {
      const c = scenes(pp)[i]; if (!c) return;
      if (f === 'duration') c.duration = clamp(+e.target.value || 1, 0.5, 30);
      else if (f === 'caption') c.caption = e.target.value;
      else { c.scene[f] = e.target.value; if (f === 'headline') c.name = e.target.value.replace(/\*/g, '').slice(0, 40); }
      finalize(pp);
    });
  });
  $('#board', root).addEventListener('click', e => { const s = e.target.closest('[data-seek]'); if (s) { const c = scenes(p)[+s.dataset.seek]; engine.seek(c.start + 0.8); setView('preview'); } });

  function setView(v) {
    view = v;
    root.querySelectorAll('#views button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    stage.style.display = v === 'preview' ? '' : 'none';
    $('#board', root).style.display = v === 'board' ? '' : 'none';
    $('#strip', root).style.display = v === 'preview' ? '' : 'none';
    renderBoard();
  }
  $('#views', root).onclick = e => { const b = e.target.closest('[data-v]'); if (b) setView(b.dataset.v); };
  $('#aspects', root).onclick = e => { const b = e.target.closest('[data-a]'); if (b && b.dataset.a !== p.settings.aspect) commit('Aspect ' + b.dataset.a, pp => { pp.settings.aspect = b.dataset.a; }); };

  // transport
  const playBtn = $('#play', root);
  const onTime = t => {
    const d = engine.duration();
    $('#tc', root).textContent = `${fmt(t)} / ${fmt(d)}`;
    const f = d ? (t / d) * 100 : 0;
    $('#fill', root).style.width = f + '%'; $('#knob', root).style.left = f + '%';
    highlightPlaying();
  };
  const onState = pl => { playBtn.innerHTML = pl ? I.pause : I.play; $('#bigplay', root).classList.toggle('paused', !pl); };
  const offT = engine.onTime(onTime), offS = engine.onState(onState);
  playBtn.onclick = () => engine.toggle();
  stage.onclick = e => { if (e.target.closest('.gen-overlay')) return; engine.toggle(); };
  $('#loop', root).onclick = e => { engine.loop = !engine.loop; e.currentTarget.classList.toggle('on', engine.loop); e.currentTarget.style.color = engine.loop ? 'var(--text)' : ''; };
  const scrub = $('#scrub', root);
  scrub.onpointerdown = e => {
    scrub.setPointerCapture(e.pointerId);
    const go = ev => { const r = scrub.getBoundingClientRect(); engine.seek(clamp((ev.clientX - r.left) / r.width, 0, 1) * engine.duration()); };
    go(e); scrub.onpointermove = go; scrub.onpointerup = () => { scrub.onpointermove = null; };
  };

  // top bar
  $('[data-home]', root).onclick = home;
  $('[data-settings]', root).onclick = () => { openSettings(); };
  $('[data-studio]', root).onclick = studio;
  $('[data-export]', root).onclick = e => exportMenu(e.currentTarget, { onStudio: studio });
  const pname = $('#pname', root);
  pname.onchange = () => commit('Rename', pp => { pp.name = pname.value.trim() || 'Untitled short'; });
  pname.onkeydown = e => { if (e.key === 'Enter') pname.blur(); };

  function renderAll() {
    engine.refresh();
    root.querySelectorAll('#aspects button').forEach(b => b.classList.toggle('on', b.dataset.a === p.settings.aspect));
    $('#engine-tag', root).textContent = aiSettings.get().key ? '● Claude' : 'Built-in AI';
    if (document.activeElement !== pname) pname.value = p.name;
    renderStrip(); renderBoard(); renderSel(); onTime(engine.t);
  }
  const offChange = bus.on('change', () => { renderAll(); const s = $('#saved', root); s.textContent = 'Saving…'; setTimeout(() => (s.textContent = 'Auto-saved'), 600); });

  const onKey = e => {
    if (e.target.closest('input,textarea,select')) return;
    if (e.code === 'Space') { e.preventDefault(); engine.toggle(); }
    if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); const l = undo(); toast(l ? 'Undid: ' + l : 'Nothing to undo'); }
  };
  addEventListener('keydown', onKey);

  renderMsgs(); renderAll(); setView('preview');
  (document.fonts?.ready || Promise.resolve()).then(() => { engine.draw(); renderStrip(); });

  // a prompt handed over from the landing page
  const pend = sessionStorage.getItem('zhorts.pending.' + p.id);
  if (pend) { sessionStorage.removeItem('zhorts.pending.' + p.id); const { text, attachments } = JSON.parse(pend); setTimeout(() => doSend(text, attachments || []), 250); }
  else setTimeout(() => input.focus(), 50);

  return () => { offT(); offS(); offChange(); removeEventListener('keydown', onKey); engine.pause(); };
}
