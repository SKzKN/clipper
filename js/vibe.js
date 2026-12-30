// The chat editor: the talk on the left, the video beside it, and every scene as a strip of film below.
import { esc, fmt, toast, $, $$, bus, clamp, modal, pageLetters } from './util.js';
import { S, commit, undo, redo, setClipLength, scenes, end, ASPECTS, STYLES, importFile, saveProject, saveState, snapshotOf, nothingNew, restoreSnapshot, mediaOf, canvasSize, saveProjectNow, mediaURL, clipLoad, clipsHere, bringAgain } from './store.js';
import { engine, collectHits } from './engine.js';
import { plan, newShort, applyOps, notFound, HELP, HELP_SHORT, aiSettings, finalize, claudeMode, aiName, stepIn, takeStep, plainEdit } from './ai.js';
import { saysYes, claims } from './small-edits.js';
import { creditsNow, refreshCredits, onCredits, fmtCredits, user } from './cloud.js';
import { ensureTranscripts, awaitTranscripts, txStatus, retranscribe, transcribeMedia, askLanguage, unheard, SPEECH_LANGS } from './transcribe.js';
import { I, askPrice, openSettings, exportMenu, modelMenu, dropdown, clipLoadCard, clipsLoading } from './ui.js';
import { IC, zMark } from './site.js';
import { aspectHTML, bindPicks, bindAspect } from './marketing.js';
import { liveProgress } from './progress.js';
import { tr, dayOf } from './i18n.js';
import { keepAwake, keepJob, jobOf, dropJob, claimJob, freeJob } from './awake.js';

const SVG = d => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const PEN = SVG('<path d="M4 20l4.5-1L19 8.5 15.5 5 5 15.5z"/><path d="M13.5 7l3.5 3.5"/>');
const BOX = SVG('<rect x="4" y="5" width="16" height="14" rx="2"/>');
const ARROW = SVG('<path d="M5 19L19 5"/><path d="M10 5h9v9"/>');
const NOTE = SVG('<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-7l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z"/>');
const INK = ['#FF4F8B', '#FF8A3D', '#5B8CFF', '#ffffff'];
const KIND_LABEL = { headline: 'headline', sub: 'subtitle', kicker: 'label', emoji: 'emoji', caption: 'caption', title: 'title overlay', media: 'clip', background: 'background' };

// What is being made in this tab, by request: a workspace opened again waits for the same work instead of starting it once more.
const planning = new Map(), working = new Map();
const OLD = 12 * 3600e3; // a request from longer ago goes on only when asked to
const NO_CHANGE = 'That didn’t change anything in this video, so I left it as it is. Try saying exactly what to change, like “make it 15 seconds” or “scene 2 headline "…"”.';
const INTROS = ['Done! Here’s what I changed:', 'Here you go — I updated your video:', 'All set. Changes:', 'Nice idea. I made these edits:'];
const GEN_INTROS = ['Your first cut is ready. Hit play and tell me what to tweak.', 'Here’s a first version — press play, then ask for changes like “faster” or “cinematic”.'];

const MIC = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
export function mountVibe(root, { home, studio }) {
  const p = S.project;
  let view = 'preview', selected = null, busy = false, asking = false, live = null, gone = false; // live: what the AI is doing right now
  const pendingAtts = []; // media ids
  let markup = null;       // pending drawing on the preview: { img, t, scene, targets, region }

  root.innerHTML = `
  <div class="cp">
    <header class="cp-top">
      <button type="button" class="cp-home" data-home title="Home" aria-label="Home">${zMark(29)}</button>
      <div class="cp-name"><input id="pname" value="${esc(p.name)}" aria-label="Project name" autocomplete="off" spellcheck="false"><small id="saved">Saved</small></div>
      <div class="cp-tools" role="group" aria-label="Tools">
        ${aspectHTML(Object.keys(ASPECTS))}
        <button type="button" class="z-tool" id="cmbtn" title="Pin a comment to a moment (C)" aria-label="Comment" aria-pressed="false">${IC.talk}<span>Comment</span></button>
        <button type="button" class="z-tool" id="drawbtn" title="Draw on the frame to show what to change (D)" aria-label="Draw" aria-pressed="false">${IC.pen}<span>Draw</span></button>
        <button type="button" class="z-tool" id="boardbtn" title="All scenes, their words and their lengths" aria-label="Storyboard" aria-pressed="false">${IC.grid}<span>Storyboard</span></button>
      </div>
      <div class="cp-right">
        <button type="button" class="z-tool" data-settings title="AI settings" aria-label="AI settings">${IC.sliders}</button>
        <button type="button" class="zb line md" data-studio title="Open the full editor">Studio</button>
        <button type="button" class="z-tool" data-more title="More" aria-label="More" aria-haspopup="true">${IC.dots}</button>
        <button type="button" class="zb primary md" data-export aria-label="Export">${IC.out}<span>Export</span></button>
      </div>
    </header>
    <section class="cp-chat" aria-label="Chat">
      <div class="cp-thread" id="msgs"></div>
      <div class="tx" id="tx"></div>
      <div class="cp-ask" id="composer">
        <div class="cm-list" id="cmlist"></div>
        <div class="cp-about"><span id="selpill"></span><div class="attach-list" id="atts"></div></div>
        <textarea id="input" rows="2" aria-label="Ask for a change" placeholder="Ask Zhorts…"></textarea>
        <div class="cp-row">
          <button type="button" class="z-tool" data-attach title="Attach clips, photos, audio" aria-label="Attach clips, photos, audio">${IC.plus}</button>
          <button type="button" class="z-tool engine-tag" id="engine-tag"></button>
          <button type="button" class="zround cp-send" id="send" aria-label="Send" disabled>${IC.up}</button>
        </div>
        <input type="file" id="file" multiple accept="video/*,image/*,audio/*" hidden>
      </div>
    </section>
    <main class="cp-stage">
      <div class="stage" id="stage"><div class="frame" id="frame"></div><p class="cp-none">Your video shows up here.</p><div class="bigplay paused" id="bigplay"><div>${I.play}</div></div>
        <canvas class="draw-layer" id="drawlayer"></canvas>
        <div class="cm-layer" id="cmlayer"></div>
        <div class="cm-hint" id="cmhint">Click the frame, or drag along the timeline below</div>
        <div class="draw-bar" id="drawbar">
          <div><button type="button" data-dt="pen" title="Pen" aria-label="Pen">${IC.pen}</button><button type="button" data-dt="box" title="Box" aria-label="Box">${BOX}</button><button type="button" data-dt="arrow" title="Arrow" aria-label="Arrow">${ARROW}</button></div>
          <div>${INK.map(c => `<button type="button" class="sw" data-dc="${c}" style="--c:${c}" title="Colour" aria-label="Colour"></button>`).join('')}</div>
          <div><button type="button" data-dact="undo" title="Undo last mark (⌘Z)" aria-label="Undo last mark (⌘Z)">${I.undo}</button><button type="button" data-dact="clear" title="Clear all marks" aria-label="Clear all marks">${I.trash}</button></div>
          <div><button type="button" class="txt" data-dact="cancel">Cancel</button><button type="button" class="txt primary" data-dact="done">Add to chat</button></div>
        </div>
        <div class="draw-hint" id="drawhint">Circle, box or point at what should change</div><div class="gen-overlay"></div></div>
      <div class="cp-board" id="board" hidden></div>
    </main>
    <footer class="cp-film">
      <button type="button" class="zround" id="play" aria-label="Play">${I.play}</button>
      <div class="cp-time"><span class="tc" id="tc">0:00 / 0:00</span><button type="button" id="loop" title="Loop" aria-label="Loop" aria-pressed="false">${IC.loop}</button></div>
      <div class="cp-reel" id="scrub"><div id="strip"></div><div class="cm-marks" id="cmmarks"></div><button type="button" class="tag here" id="here" hidden></button><span class="ph" id="knob" role="slider" tabindex="0" aria-label="Place in the video" aria-valuemin="0"></span></div>
      <button type="button" class="zround" data-addscene title="Add a scene" aria-label="Add a scene">${IC.plus}</button>
    </footer>
  </div>`;

  const cp = root.firstElementChild, msgs = $('#msgs', root), input = $('#input', root), send = $('#send', root), stage = $('#stage', root);
  engine.attach($('#frame', cp));
  engine.loop = false;

  // ---------- chat ----------
  const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  const says = html => `<div class="msg-ai">${zMark(18)}${html}</div>`; // the Z stands beside what Zhorts says
  function renderMsgs() {
    if (!p.chat.length && finished()) {
      msgs.innerHTML = says('<p>This video is ready to watch: press play. If you want something changed, tell me here in plain words — a title, a caption word, a colour.</p><p class="hint">Try: “In the captions, "epoxi" should be "epoxy"”. Every change is saved as a version you can restore.</p>');
      return;
    }
    if (!p.chat.length) {
      msgs.innerHTML = says('<p>Hi! Describe the video you want — topic, length, vibe — or attach your clips with <b>+</b>. I’ll cut a first version, then we refine it together.</p><p class="hint">Try: “Make a 20s short about why sleep matters, energetic style”.</p>');
      return;
    }
    let v = 0;
    msgs.innerHTML = p.chat.map((m, i) => {
      if (m.role === 'user') {
        const atts = (m.atts || []).map(id => mediaOf(p, id)).filter(Boolean);
        const mk = m.markup ? `<div class="mk-shot"><img src="${m.markup.img}" alt="Markup"><span>${PEN} Scene ${m.markup.scene + 1}${m.markup.targets?.[0] ? ' · ' + KIND_LABEL[m.markup.targets[0].kind] : ''}</span></div>` : '';
        return `<div class="msg-user">${mk}${m.comments ? `${m.typed ? `<div>${esc(m.typed)}</div>` : ''}<ul class="cm-sent">${m.comments.map(c => `<li><span>${esc(c.when)}</span>${esc(c.text)}</li>`).join('')}</ul>` : esc(m.text)}${atts.length ? `<div class="atts">${atts.map(a => a.thumb ? `<img src="${a.thumb}" title="${esc(a.name)}">` : `<span class="chip">${esc(a.name)}</span>`).join('')}</div>` : ''}</div>`;
      }
      if (m.original) return `<div class="msg-ai"><div class="version"><span class="vbadge">v0</span><b>Original</b><button type="button" class="btn sm" data-restore="${i}">Restore</button></div></div>`;
      if (m.version) v++;
      return says(`
        ${m.thought ? `<div class="thought">Thought for ${m.thought}s${m.engine === 'claude' ? ' · ' + (m.engineName || 'Claude') : ''}${m.cost != null ? ` · ${fmtCredits(m.cost)} credit${m.cost === 1 ? '' : 's'}` : ''}</div>` : ''}
        ${m.warning ? m.warning.split('\n').map(w => `<p class="warn">${esc(w)}</p>`).join('') : ''}
        <p data-free>${md(m.text)}</p>
        ${m.shorts ? m.shorts.list.map(s => `<div class="version found"><span class="vbadge">${s.n}</span><div><b translate="no">${esc(s.title)}</b><p translate="no">${esc(s.why)}</p>${s.hook ? `<p>Opens with: <span translate="no">${esc(s.hook)}</span></p>` : ''}<small>${s.secs} s · from ${fmt(s.at)}</small></div><button type="button" class="btn sm primary" data-short="${i}:${s.n}">Make</button></div>`).join('') : ''}
        ${m.deaf && i === p.chat.length - 1 ? '<button type="button" class="btn sm" data-nowords>Edit without the words</button>' : ''}
        ${m.asks && i === p.chat.length - 1 ? '<button type="button" class="btn sm" data-yes>Yes, draw them again</button>' : ''}
        ${m.edits?.length ? `<details class="edits" ${i === p.chat.length - 1 ? 'open' : ''}><summary>${m.edits.length} edit${m.edits.length > 1 ? 's' : ''} ${IC.chev}</summary><ul>${m.edits.map((e, k) => `<li style="animation-delay:${k * 70}ms"><span class="ck">${I.check}</span>${esc(e)}</li>`).join('')}</ul></details>` : ''}
        ${m.version ? `<div class="version"><span class="vbadge">v${v}</span><b${/^(\d+ comments|Restore: )/.test(m.vlabel) ? '' : ' translate="no"'}>${esc(m.vlabel || 'Edit')}</b>${i === lastVersionIdx() ? '<small>Current</small>' : `<button type="button" class="btn sm" data-restore="${i}">Restore</button>`}</div>` : ''}`);
    }).join('');
    if (live) msgs.append(live.el);
    else if (!busy && p.chat.at(-1).role === 'user') msgs.insertAdjacentHTML('beforeend', says(`<p>${jobOf(p.id) ? 'This was cut off before it was finished. Your clips and your request are safe.' : 'This request has no answer yet. If it isn’t being made on another device right now, I can go on with it here.'}</p><button type="button" class="btn sm" data-goon>Carry on</button>`));
    msgs.scrollTop = msgs.scrollHeight;
  }
  const short = s => (s.length > 38 ? s.slice(0, 38) + '…' : s);
  const lastVersionIdx = () => { for (let i = p.chat.length - 1; i >= 0; i--) if (p.chat[i].version) return i; return -1; };

  // notes: the pinned comments go along (only from the composer; suggestion chips send just themselves)
  // back: a request that was cut off (js/awake.js), taken up again; its message is in the chat already
  async function doSend(text, attachments = [...pendingAtts], notes = false, pick = null, back = null) {
    text = text.trim();
    const sent = back?.sent || (notes ? comments() : []), at = back?.when || sent.map(moment), typed = back ? back.typed : text;
    if ((!text && !attachments.length && !sent.length) || busy || asking) return;
    const step = !attachments.length && !sent.length && !(back ? back.markup : markup) ? stepIn(text) : null, plain = !step && !attachments.length && !sent.length && !pick && !(back ? back.markup : markup) ? plainEdit(p, text) : null, free = !!(step || plain); // undo, redo, bigger subtitles: done here, at once
    const asked = p.chat.filter(m => m.role !== 'user').pop()?.asks, agreed = asked && saysYes(text) ? asked : null; // “yes” to what a change costs: then that change is made
    if (!back && !sent.length && !markup && !free && !agreed) { // a new Short says what it takes before it starts
      asking = true; let price = null, yes = true;
      try { if (claudeMode() === 'server' && !creditsNow()) await refreshCredits(); price = newShort(p, text || tr('Make a short from my clips'), { pick, attachments }); if (price?.models.some(x => x.enough)) yes = await askPrice(price); } finally { asking = false; }
      if (gone) return;
      if (!yes) { if (!pick) input.value = text; for (const a of attachments) if (!pendingAtts.includes(a)) pendingAtts.push(a); renderAtts(); autosize(); updSend(); renderEngineTag(); input.focus(); return; } // it waits in the box
      renderEngineTag();
    }
    if (back) { /* its words are complete */ } else if (sent.length) text = `${text ? text + '\n\n' : ''}${tr('My comments on the video:')}\n${sent.map((c, i) => `${i + 1}. [${when(at[i])}] ${c.text}`).join('\n')}`;
    else if (!text) text = tr('Make a short from my clips');
    busy = true; updSend();
    if (sent.length && !back) { p.comments = []; closeNote(); setNoting(false); renderNotes(); }
    const mk = back ? back.markup : markup, time = back?.time || Date.now(); if (!back) markup = null;
    if (!back) { pendingAtts.length = 0; renderAtts(); input.value = ''; autosize(); }
    if (!back) p.chat.push({ role: 'user', text, atts: attachments, ...(sent.length ? { typed, comments: sent.map((c, i) => ({ text: c.text, when: when(at[i]) })) } : {}), ...(mk ? { markup: { img: mk.img, scene: mk.scene, targets: mk.targets } } : {}), time });
    const release = keepAwake(), me = {}; working.set(p.id, me);
    const job = keepJob(p.id, { ...(back || { id: 'job_' + time.toString(36) + Math.random().toString(36).slice(2, 10), had: creditsNow()?.total, text, typed, attachments, selected, markup: mk, pick, sent, when: at, time }), tries: (back?.tries || 0) + (planning.has(back?.id) ? 0 : 1) });
    if (!back) claimJob(p.id);
    const offStep = bus.on('ai', e => { if (e.state === 'done' && S.project === p) saveProject(p); }); // what a step found out about the clips is kept
    saveProjectNow(p);
    // the work stops here, and stays to be taken up again
    const current = () => working.get(p.id) === me;
    const leave = () => { offStep(); release(); if (live) live.stop(); live = null; busy = false; if (current()) { working.delete(p.id); freeJob(p.id); } };
    renderMsgs(); live = liveProgress(p, { msgs, stage });
    engine.pause();
    const t0 = performance.now();
    const ctx = { job: { id: job.id, had: job.had, back: !!back, time: job.time }, selected: mk ? mk.scene : back ? back.selected : selected, attachments, markup: mk, ...(pick ? { pick } : {}), ...(sent.length ? { typed, comments: sent.map((c, i) => ({ text: c.text, ...at[i], ...(c.point ? { point: c.point, targets: c.targets, img: c.img } : {}) })) } : {}) };
    // the clips have to be here first
    let away = [];
    if (!free && p.media.some(m => clipLoad(m.id))) {
      const say = () => { const s = clipsLoading(p); live?.step('load', s ? `Loading your clip (${s.percent}%)` : ''); }, offLoad = bus.on('media', say);
      bringAgain(p); say(); away = await clipsHere(p); offLoad();
    }
    // let the AI hear the clips: try again where the words are missing, and wait for any transcription still running
    const deaf = () => !away.length && claudeMode() === 'server' && !free && unheard(p).length > 0;
    if (deaf()) unheard(p).forEach(m => transcribeMedia(p, m, m.transcript.lang));
    if (!free) ensureTranscripts(p);
    const listening = free ? [] : p.media.filter(m => txStatus(m.id)).map(m => m.id);
    if (listening.length) await awaitTranscripts(p, listening, t => live.step('listen', t));
    let res = step ? { ops: [step], engine: 'app' } : plain;
    // no paid edit on words that make no sense: ask for the language first, and keep the request ready to send again
    const unclear = !free && !away.length && claudeMode() === 'server' ? p.media.find(m => askLanguage(m)) : null;
    if (gone && (away.length || unclear || deaf())) return leave(); // nobody is here to read why it can’t start: it is taken up again when the project is opened
    if (res) { /* no need to ask anybody */ } else if (away.length) {
      res = { ops: [], reply: `I couldn’t load “${away[0].name}” from your account, so I haven’t started and this edit cost nothing. Check your internet connection and send your request again: it’s still in the box.` };
      if (!sent.length) { input.value = typed; autosize(); }
      pendingAtts.push(...attachments); renderAtts();
    } else if (unclear) {
      const g = askLanguage(unclear).guess;
      res = { ops: [], reply: `I couldn’t make out the speech in “${unclear.name}”, so I haven’t started and this edit cost nothing. Which language is it${g ? ` (it might be ${g})` : ''}? Choose it next to the clip, then send your request again: it’s still in the box.` };
      if (!sent.length) { input.value = typed; autosize(); }
      pendingAtts.push(...attachments); renderAtts();
    } else if (deaf()) {
      // the same when the words are missing altogether, or the AI makes a video about nothing; only the button goes on without them
      const m = unheard(p)[0], t = m.transcript;
      res = { ops: [], deaf: true, reply: `I listened again but couldn’t get the words from “${m.name}”, so I haven’t started and this edit cost nothing. ${t.code === 'sound' ? 'This browser couldn’t open its sound. Reload the page and send it again, or open this project in Chrome on a computer.' : t.message} Your request is still in the box.` };
      if (!sent.length) { input.value = typed; autosize(); }
      pendingAtts.push(...attachments); renderAtts();
    } else try {
      if (!planning.has(job.id)) planning.set(job.id, plan(p, agreed?.text || text, agreed ? { ...ctx, agreed: true } : ctx).finally(() => planning.delete(job.id)));
      res = await planning.get(job.id);
      if (back) await refreshCredits(); // answers from before carry the balance of before
    } catch (e) {
      if (e.gaveUp) { const here = current() && !gone; leave(); if (here) { renderMsgs(); updSend(); toast('The connection was lost. Press “Carry on” when you are online again.', 'error', 6000); } return; }
      res = { ops: [], reply: 'Something went wrong: ' + e.message };
    }
    const minWait = res.engine === 'local' ? 650 + Math.random() * 500 : 0;
    await new Promise(r => setTimeout(r, Math.max(0, minWait - (performance.now() - t0))));
    if (res.ops.length) live.step('apply');
    await new Promise(r => setTimeout(r, res.engine === 'local' ? 450 : 100));
    if (!current() || S.project !== p) return leave(); // opened again meanwhile, or another project is open: it is finished there, or when this one is opened
    let log = [];
    // the first change to a video that was already there keeps that video as "Original", so there is always a way back
    const before = p.clips.length && !p.chat.some(m => m.version) ? snapshotOf(p) : null;
    const back1 = res.ops.find(o => o.op === 'undo' || o.op === 'redo'), rest = res.ops.filter(o => o !== back1); let undone = [];
    if (back1) { const d = takeStep(back1); undone = d.log; if (!rest.length) { log = d.log; res.reply = d.reply; } else res.ops = rest; }
    if (rest.length) {
      const was = snapshotOf(p);
      log = commit('AI: ' + text.slice(0, 40), pp => applyOps(pp, res.ops, ctx)) || [];
      log = [...undone, ...log]; if (nothingNew(p, was)) { log = undone; res.reply = notFound(ctx.unheard, true) || NO_CHANGE; } // whatever was written about it: nothing is different
      else { res.warning = [res.warning, notFound(ctx.unheard)].filter(Boolean).join('\n') || undefined; if (!log.length) res.reply ||= NO_CHANGE; }
    }
    if (!res.ops.length && !back1 && !log.length && !res.shorts && !res.asks && !res.deaf && !away.length && claims(res.reply)) res.reply = NO_CHANGE;
    if (sent.length && !log.length) p.comments = [...sent, ...comments()]; // nothing was changed: keep them, to reword and send again
    if (before && log.length && !back1) p.chat.splice(p.chat.length - 1, 0, { role: 'assistant', original: true, text: '', version: before, vlabel: 'Original', time: Date.now() });
    const thought = ((performance.now() - t0) / 1000).toFixed(0);
    const generated = res.ops.some(o => o.op === 'generate' || o.op === 'use_media');
    const helpedBefore = p.chat.some(m => m.role === 'assistant' && m.text === HELP);
    const reply = res.reply || (!log.length ? (helpedBefore ? HELP_SHORT : HELP) : generated ? GEN_INTROS[Math.floor(Math.random() * GEN_INTROS.length)] : INTROS[Math.floor(Math.random() * INTROS.length)]);
    const now = creditsNow()?.total, spent = back && res.charged != null && job.had != null && now != null ? Math.max(res.charged, job.had - now) : res.charged; // with what was paid before it was cut off
    p.chat.push({ role: 'assistant', text: reply, edits: log, thought: Math.max(1, +thought), engine: res.engine, engineName: res.engineName, cost: spent, warning: res.warning, version: log.length ? snapshotOf(p) : null, ...(res.shorts ? { shorts: res.shorts } : {}), ...(res.deaf ? { deaf: true } : {}), ...(res.asks ? { asks: res.asks } : {}), ...(back1?.op === 'undo' && !rest.length ? { undid: true } : {}), vlabel: short(sent.length ? (sent.length > 1 ? `${sent.length} comments` : sent[0].text) : text), time: Date.now() });
    leave(); busy = true;
    if (log.length) updateThumb();
    saveProjectNow(p).then(() => dropJob(p.id, job.id));
    if (gone) return; // made while this project is open somewhere else in the app: there is nothing to show here
    renderMsgs(); renderAll(); renderSel();
    busy = false; updSend();
    if (generated) { engine.seek(0); engine.play(); }
    else if (log.length && selected != null) { const c = scenes(p)[selected]; if (c) engine.seek(c.start + Math.min(0.8, c.duration / 2)); }
  }
  // Takes up a request that was cut off: by itself when the project is opened again, or when asked to.
  async function goOn(asked) {
    const last = p.chat.at(-1), kept = jobOf(p.id), job = kept?.time === last?.time ? kept : null;
    if (busy || last?.role !== 'user') return;
    if (!asked && (!job || (!planning.has(job.id) && (job.tries > 2 || Date.now() - job.time > OLD)))) return; // it may be what made the page fall over
    if (!await claimJob(p.id)) { if (asked) toast('This is being made in another tab.'); return; }
    if (busy || gone) return;
    if (job && !planning.has(job.id)) toast('Carrying on where it was cut off.');
    const mk = last.markup;
    doSend(last.text, last.atts || [], false, job?.pick || null, job || { id: 'job_' + last.time.toString(36) + 'again', text: last.text, typed: last.typed ?? last.text, attachments: last.atts || [], selected: null, markup: mk || null, sent: [], when: [], time: last.time });
  }
  function updateThumb() {
    const t = Math.min(1.5, (scenes(p)[0]?.duration || 2) * 0.7), [aw, ah] = p.settings.aspect.split(':').map(Number), take = () => { try { p.thumb = engine.still(t, Math.round(260 * Math.sqrt(aw / ah * 16 / 9))).toDataURL('image/jpeg', 0.75); } catch {} }; // as many pixels for a wide video as for a tall one
    take(); engine.drawings([t])?.then(() => { if (engine.p === p) { take(); saveProject(p); } });
  }

  // ---------- composer ----------
  const autosize = () => { input.style.height = 'auto'; input.style.height = Math.min(200, input.scrollHeight) + 'px'; };
  const updSend = () => {
    send.disabled = busy || (!input.value.trim() && !pendingAtts.length && !comments().length);
    cmBtn.disabled = !noting && (busy || drawing || !scenes(p).length); drawBtn.disabled = $('[data-addscene]', cp).disabled = busy || !scenes(p).length; // there has to be a video to point at
  };
  input.addEventListener('input', () => { autosize(); updSend(); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend(input.value, undefined, true); } });
  send.onclick = () => doSend(input.value, undefined, true);
  const finished = () => p.clips.some(c => c.type === 'video') && p.clips.some(c => c.type === 'title' || c.type === 'graphic'); // footage with titles or graphics on it
  function renderAtts() {
    $('#atts', cp).innerHTML = (markup ? `<div class="attach markup-chip"><img src="${markup.img}"><span>${PEN} Scene ${markup.scene + 1}${markup.targets[0] ? ' · ' + KIND_LABEL[markup.targets[0].kind] : ''}</span><button data-rmmark title="Remove drawing">${I.x}</button></div>` : '') + pendingAtts.map(id => { const m = mediaOf(p, id); return m ? `<div class="attach">${m.thumb ? `<img src="${m.thumb}">` : `<div class="ph">${m.type === 'audio' ? '♪' : '▶'}</div>`}<span>${esc(m.name)}</span><button data-rm="${id}">${I.x}</button></div>` : ''; }).join('');
    updSend();
  }
  async function addFiles(list) {
    for (const f of list) {
      try { const m = await importFile(p, f); pendingAtts.push(m.id); } catch (e) { toast(e.message, 'error'); }
    }
    saveProject(p); renderAtts(); ensureTranscripts(p);
  }
  $('[data-attach]', cp).onclick = () => $('#file', cp).click();
  $('#file', cp).onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
  $('#atts', cp).onclick = e => { if (e.target.closest('[data-rmmark]')) { markup = null; renderAtts(); renderSel(); return; } const b = e.target.closest('[data-rm]'); if (b) { pendingAtts.splice(pendingAtts.indexOf(b.dataset.rm), 1); renderAtts(); } };
  const comp = $('#composer', cp);
  for (const e of ['pointerdown', 'keydown', 'input']) comp.addEventListener(e, () => comp.classList.add('touched')); // the field is ready from the start; its ring waits for a person
  comp.addEventListener('dragover', e => { e.preventDefault(); comp.classList.add('drag'); });
  comp.addEventListener('dragleave', () => comp.classList.remove('drag'));
  comp.addEventListener('drop', e => { e.preventDefault(); comp.classList.remove('drag'); addFiles([...e.dataTransfer.files]); });
  function renderSel() {
    $('#selpill', cp).innerHTML = selected != null && scenes(p)[selected] ? `<span class="attach sel-chip"><b>Scene ${selected + 1}</b><button type="button" data-unsel aria-label="Ask about the whole video">${I.x}</button></span>` : '';
    input.placeholder = comments().length ? 'Anything else? Or just send your comments.' : markup ? `What should change in the marked ${KIND_LABEL[markup.targets[0]?.kind] || 'area'}? e.g. “make this bigger”` : selected != null ? `Ask for a change to scene ${selected + 1}…` : scenes(p).length ? 'Ask for any change…' : 'Ask Zhorts…';
  }
  // The scene a request is about: chosen with its number on the film, or on the storyboard.
  function choose(i) {
    selected = i; const s = scenes(p)[i]; if (s) { engine.pause(); engine.seek(s.start + Math.min(0.9, s.duration * 0.5)); }
    renderSel(); markStrip(); renderBoard();
  }
  $('#selpill', cp).onclick = e => { if (e.target.closest('[data-unsel]')) { choose(null); input.focus(); } };

  msgs.addEventListener('click', e => {
    const mk = e.target.closest('[data-short]');
    if (mk) {
      const [i, n] = mk.dataset.short.split(':').map(Number), from = p.chat[i].shorts, s = from.list.find(x => x.n === n);
      if (!mediaOf(p, from.media)?.shorts?.list.some(x => x.n === n && x.title === s.title)) return toast('That list is out of date. Ask for the shorts again.', 'error');
      return doSend(tr(`Make short ${n}: “${s.title}”`), [], false, { media: from.media, n });
    }
    if (e.target.closest('[data-goon]')) return goOn(true);
    if (e.target.closest('[data-yes]')) return doSend(tr('Yes, draw them again'), []);
    if (e.target.closest('[data-nowords]')) {
      if (busy) return;
      unheard(p).forEach(m => { m.transcript.skip = true; });
      if (!input.value.trim() && !comments().length) input.value = p.chat.filter(m => m.role === 'user').pop()?.text || '';
      updSend(); return send.click();
    }
    const r = e.target.closest('[data-restore]'); if (!r) return;
    const m = p.chat[+r.dataset.restore];
    commit('Restore version', pp => { restoreSnapshot(pp, m.version); });
    p.chat.push({ role: 'assistant', text: m.original ? 'Back to the original video.' : `Restored the version from “${m.vlabel}”.`, edits: [], version: snapshotOf(p), vlabel: m.original ? 'Back to the original' : 'Restore: ' + m.vlabel, time: Date.now() });
    saveProject(p); renderMsgs(); renderAll(); toast('Version restored');
  });

  // ---------- preview, film, storyboard ----------
  // The film: every scene is as long as its time in the video, with its pictures side by side. Press or drag anywhere to move
  // through the video, also from a number; pressing the number of a scene asks for a change to that scene alone. A scene too short
  // for its number shows it at the marker, when the marker stands there.
  const scrub = $('#scrub', cp), strip = $('#strip', cp), here = $('#here', cp), knob = $('#knob', cp), board = $('#board', cp), boardBtn = $('#boardbtn', cp);
  engine.posters().then(() => renderStrip()); // the small pictures are drawn once, so draw them again when there is a still to show
  const stillAt = c => c.start + Math.min(1.2, c.duration * 0.6);
  const small = (t, w) => { const on = engine.playing; engine.playing = false; try { return engine.still(t, w); } finally { engine.playing = on; } }; // asks for its own drawing alone, also while the video plays: what plays needs the next ones first
  let filming = 0, filmed = '', perSec = 0;
  function renderStrip(again = true) {
    const list = scenes(p), total = engine.duration(), { w, h } = canvasSize(p), W = scrub.clientWidth, H = scrub.clientHeight, run = ++filming; filmed = W && H ? `${W} ${H}` : ''; if (!filmed) return;
    perSec = W / total; strip.style.setProperty('--gap', (W / list.length > 24 ? 1.5 : W / list.length > 8 ? 1 : 0.5) + 'px');
    const d = Math.min(2, devicePixelRatio || 1), one = H * w / h, old = $$('canvas', strip), todo = [];
    strip.innerHTML = list.map((c, i) => `<div class="scene-card" data-i="${i}" style="left:${c.start / total * 100}%;width:${c.duration / total * 100}%"><canvas title="${esc(c.scene?.headline && c.duration * perSec > 60 ? '' : c.scene?.headline?.replace(/\*/g, '') || c.name)}" translate="no"></canvas>${c.scene?.headline ? `<span class="nm" translate="no">${esc(c.scene.headline.replace(/\*/g, ''))}</span>` : ''}<button type="button" class="tag" title="Ask for a change to scene ${i + 1}" aria-label="Ask for a change to scene ${i + 1}">${i + 1}</button></div>`).join('');
    list.forEach((c, i) => {
      const cv = strip.children[i].firstChild, x = cv.getContext('2d'), wide = c.duration / total * W, n = Math.max(1, Math.ceil(wide / one - 0.05)), from = stillAt(c), to = Math.max(from, end(c) - 0.2);
      cv.width = Math.max(1, Math.round(wide * d)); cv.height = Math.round(H * d); if (old[i]?.width) x.drawImage(old[i], 0, 0, cv.width, cv.height); // what was there stays until the new one is drawn
      for (let k = 0; k < n; k++) todo.push({ x, k, left: n > 1 ? k * one : Math.min(0, (wide - one) / 2), t: from + (n > 1 ? k / (n - 1) : 0) * (to - from) }); // a short scene shows the middle of its picture
    });
    if (again) engine.drawings(todo.map(q => q.t))?.then(() => { if (cp.isConnected && engine.p === p) renderStrip(false); });
    todo.sort((a, b) => a.k - b.k); // one picture of every scene first; a few at a time, so nothing else has to wait
    (function some() {
      const t0 = performance.now(); if (run !== filming || !cp.isConnected || engine.p !== p) return;
      while (todo.length && performance.now() - t0 < 12) { const { x, left, t } = todo.shift(); x.drawImage(small(t, Math.max(2, Math.round(one * d))), Math.round(left * d), 0); }
      if (todo.length) setTimeout(some);
    })();
    markStrip();
  }
  const markStrip = () => { for (const el of strip.children) { const on = +el.dataset.i === selected; el.classList.toggle('sel', on); $('.tag', el).setAttribute('aria-pressed', on); } highlightPlaying(); };
  let slid = false; // the press began beside a number, or pulled it along (a phone gives a tap beside a button to the button); the keyboard has no detail
  strip.onclick = here.onclick = e => { const n = e.target.closest('.tag'); if (!n || (slid && e.detail)) return; const i = n.textContent - 1; choose(i === selected ? null : i); input.focus(); };
  $('[data-addscene]', cp).onclick = () => { if (!busy) doSend(tr('add a scene "Your next idea"')); };
  function highlightPlaying() {
    const list = scenes(p), t = engine.t, at = list.findIndex(c => t >= c.start && t < end(c)), n = at + 1;
    for (const el of strip.children) el.classList.toggle('playing', +el.dataset.i === at);
    here.hidden = !n || list[at].duration * perSec > 29; if (here.hidden) return;
    here.style.left = `clamp(14px, ${t * perSec}px, calc(100% - 14px))`; here.setAttribute('aria-pressed', at === selected);
    if (here.textContent !== String(n)) { here.textContent = n; here.title = `Ask for a change to scene ${n}`; here.setAttribute('aria-label', here.title); }
  }
  let room = 0; const sized = new ResizeObserver(() => { onResize(); clearTimeout(room); room = setTimeout(() => { if (cp.isConnected && filmed !== `${scrub.clientWidth} ${scrub.clientHeight}`) renderStrip(false); }, filmed ? 120 : 0); }); // another width asks for another number of pictures
  let typing = false; // a field of the storyboard was just changed: its fields stay as they are, or the next one would lose the cursor
  function renderBoard(again = true) {
    if (view !== 'board') return;
    const list = scenes(p), pic = c => small(stillAt(c), 240).toDataURL('image/jpeg', 0.8);
    if (again) engine.drawings(list.map(stillAt))?.then(() => { if (view === 'board' && cp.isConnected && engine.p === p && !board.contains(document.activeElement)) renderBoard(false); });
    if (typing) return $$('.bthumb img', board).forEach((im, i) => { if (list[i]) im.src = pic(list[i]); });
    board.innerHTML = `<header><h2>Storyboard</h2><button type="button" class="zb md" data-back>Back to the video</button></header>${list.length ? list.map((c, i) => `
      <article class="board-card ${i === selected ? 'sel' : ''}" data-i="${i}">
        <button type="button" class="bthumb" data-seek="${i}" title="Show scene ${i + 1}" aria-label="Show scene ${i + 1}"><img src="${pic(c)}" alt=""></button>
        <div class="bf">
          <div class="hd"><b>Scene ${i + 1}</b><label><input type="number" step="0.1" min="0.5" value="${c.duration.toFixed(1)}" data-f="duration" aria-label="Seconds"> s</label><button type="button" class="z-tool" data-ask="${i}" title="Ask for a change to scene ${i + 1}" aria-label="Ask for a change to scene ${i + 1}">${IC.talk}<span>Ask for a change</span></button></div>
          ${c.scene ? `<input class="h" value="${esc(c.scene.headline)}" data-f="headline" placeholder="Headline (wrap a *word* to accent it)" title="Words wrapped in *stars* get the accent colour">
          <input value="${esc(c.scene.sub)}" data-f="sub" placeholder="Subtitle">
          <textarea rows="2" data-f="voiceover" placeholder="Voiceover / captions">${esc(c.scene.voiceover)}</textarea>` : `<p class="cl-name">${esc(c.name)}</p><textarea rows="2" data-f="caption" placeholder="Caption for this clip">${esc(c.caption || '')}</textarea>`}
        </div>
      </article>`).join('') : '<p>No scenes yet — ask for a video in the chat.</p>'}`;
  }
  board.addEventListener('change', e => {
    const f = e.target.dataset.f; if (!f) return;
    const i = +e.target.closest('[data-i]').dataset.i;
    typing = true;
    commit('Edit scene', pp => {
      const c = scenes(pp)[i]; if (!c) return;
      if (f === 'duration') setClipLength(pp, c, clamp(+e.target.value || 1, 0.5, 30));
      else if (f === 'caption') c.caption = e.target.value;
      else { c.scene[f] = e.target.value; if (f === 'headline') c.name = e.target.value.replace(/\*/g, '').slice(0, 40); }
      finalize(pp);
    });
    typing = false; const now = scenes(p)[i]; if (f === 'duration' && now) e.target.value = now.duration.toFixed(1);
  });
  board.addEventListener('click', e => {
    const b = e.target.closest('[data-back], [data-seek], [data-ask]'); if (!b) return;
    const s = b.dataset.seek, a = b.dataset.ask; setView('preview');
    if (s) engine.seek(scenes(p)[+s].start + 0.8); else if (a) { choose(+a); input.focus(); } else boardBtn.focus({ preventScroll: true });
  });

  const setMode = () => { cp.dataset.mode = view === 'board' ? 'board' : drawing ? 'draw' : noting ? 'note' : 'watch'; }; // the layout follows this
  function setView(v) {
    view = v; if (v !== 'preview') setNoting(false); // a drawing waits until you are back
    boardBtn.setAttribute('aria-pressed', v === 'board'); setMode();
    stage.hidden = v !== 'preview'; board.hidden = v !== 'board';
    if (v === 'preview') placePins(); else board.scrollTop = 0;
    renderBoard(); updSend();
  }
  boardBtn.onclick = () => setView(view === 'board' ? 'preview' : 'board');
  const shape = $('#aspect', cp); shape.value = p.settings.aspect; bindPicks(root); bindAspect(root);
  shape.addEventListener('change', () => { const a = shape.value; if (a !== p.settings.aspect) commit('Aspect ' + a, pp => { pp.settings.aspect = a; }); });
  let byMouse = false; shape.addEventListener('pointerdown', () => { byMouse = true; }); shape.addEventListener('blur', () => { byMouse = false; }); // opened with the mouse, the keys still belong to the video

  // playing
  const playBtn = $('#play', cp), clock = $('#tc', cp);
  const onTime = t => {
    const d = engine.duration(), now = `${fmt(t)} / ${fmt(d)}`;
    if (clock.textContent !== now) { clock.innerHTML = `<b>${fmt(t)}</b> / ${fmt(d)}`; knob.setAttribute('aria-valuemax', Math.round(d)); knob.setAttribute('aria-valuenow', Math.round(t)); knob.setAttribute('aria-valuetext', now); }
    knob.style.left = (d ? (t / d) * 100 : 0) + '%';
    highlightPlaying(); renderPins();
  };
  const onState = pl => { playBtn.innerHTML = pl ? I.pause : I.play; playBtn.setAttribute('aria-label', pl ? 'Pause' : 'Play'); $('#bigplay', cp).classList.toggle('paused', !pl); };
  const offT = engine.onTime(onTime), offS = engine.onState(onState);
  playBtn.onclick = () => engine.toggle();
  stage.onclick = e => { if (drawing || noting || e.target.closest('.gen-overlay, .draw-bar, .cm-pin, .cm-pop, .clip-load .btn')) return; engine.toggle(); };
  $('#loop', cp).onclick = e => { engine.loop = !engine.loop; e.currentTarget.setAttribute('aria-pressed', engine.loop); };
  knob.onkeydown = e => {
    const d = engine.duration(), to = { ArrowLeft: engine.t - 1, ArrowRight: engine.t + 1, PageDown: engine.t - 5, PageUp: engine.t + 5, Home: 0, End: d }[e.key];
    if (to != null) { e.preventDefault(); engine.seek(clamp(to, 0, d)); }
  };
  scrub.onpointerdown = e => {
    if (e.button) return;
    const dot = e.target.closest('[data-cm]');
    if (dot && !noting) return showNote(dot.dataset.cm);
    slid = !e.target.closest('.tag'); if (slid) scrub.setPointerCapture(e.pointerId);
    const tAt = ev => { const r = scrub.getBoundingClientRect(); return clamp((ev.clientX - r.left) / r.width, 0, 1) * engine.duration(); };
    const from = tAt(e), go = ev => {
      if (ev.type === 'pointermove' && !ev.buttons && ev.pointerType !== 'touch') return scrub.onpointerup(); // let go outside, after a press on a number
      if (!slid) { if (Math.abs(ev.clientX - e.clientX) < 5) return; slid = true; scrub.setPointerCapture(e.pointerId); }
      const t = tAt(ev); engine.seek(t); if (noting) { closeNote(); range = [Math.min(from, t), Math.max(from, t)]; renderMarks(); }
    };
    go(e); scrub.onpointermove = go;
    scrub.onpointerup = scrub.onpointercancel = () => {
      scrub.onpointermove = scrub.onpointerup = scrub.onpointercancel = null;
      if (!noting || !range) return;
      const [a, b] = range; range = null;
      openNote(b - a >= 0.2 ? { from: a, to: b } : { from: b });
    };
  };

  // top bar
  $('[data-home]', cp).onclick = home;
  $('[data-settings]', cp).onclick = () => { openSettings(); };
  $('[data-studio]', cp).onclick = studio;
  $('[data-export]', cp).onclick = e => exportMenu(e.currentTarget, { onStudio: studio });
  $('[data-more]', cp).onclick = e => dropdown(e.currentTarget, `<div class="it" data-do="settings">${I.gear}<div>AI settings</div></div><div class="it" data-do="studio">${I.sliders}<div>Open in Studio<small>Full editor: timeline, color, audio, deliver</small></div></div>`, { // where there is no room for both
    onMount(d, close) { d.addEventListener('click', ev => { const it = ev.target.closest('[data-do]'); if (!it) return; close(); if (it.dataset.do === 'studio') studio(); else openSettings(); }); },
  });
  const pname = $('#pname', cp);
  pname.onchange = () => commit('Rename', pp => { pp.name = pname.value.trim() || 'Untitled short'; });
  pname.onkeydown = e => { if (e.key === 'Enter') pname.blur(); };

  // ---------- draw on the preview ----------
  // Shapes are stored in frame-relative coordinates (0..1) so they survive resizes.
  const layer = $('#drawlayer', cp), lctx = layer.getContext('2d'), bar = $('#drawbar', cp), drawBtn = $('#drawbtn', cp);
  let drawing = false, tool = 'pen', ink = INK[0], shapes = [], cur = null;
  function placeLayer() {
    const r = engine.canvas.getBoundingClientRect(), sr = stage.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    Object.assign(layer.style, { left: r.left - sr.left + 'px', top: r.top - sr.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    layer.width = Math.round(r.width * dpr); layer.height = Math.round(r.height * dpr);
    paint();
  }
  function drawShapes(ctx, w, h, list) {
    const lw = Math.max(3, Math.min(w, h) * 0.012);
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = lw;
    for (const s of list) {
      ctx.strokeStyle = s.color; ctx.fillStyle = s.color;
      ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = lw * 1.5;
      if (s.tool === 'pen') {
        ctx.beginPath(); s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h))); ctx.stroke();
      } else if (s.tool === 'box') {
        const x = Math.min(s.a[0], s.b[0]) * w, y = Math.min(s.a[1], s.b[1]) * h, bw = Math.abs(s.b[0] - s.a[0]) * w, bh = Math.abs(s.b[1] - s.a[1]) * h;
        ctx.beginPath(); ctx.roundRect(x, y, bw, bh, lw * 2); ctx.stroke();
        ctx.globalAlpha = 0.12; ctx.fill(); ctx.globalAlpha = 1;
      } else if (s.tool === 'arrow') {
        const ax = s.a[0] * w, ay = s.a[1] * h, bx = s.b[0] * w, by = s.b[1] * h, ang = Math.atan2(by - ay, bx - ax), hl = lw * 4.5;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx - hl * Math.cos(ang - 0.45), by - hl * Math.sin(ang - 0.45)); ctx.lineTo(bx - hl * Math.cos(ang + 0.45), by - hl * Math.sin(ang + 0.45)); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
  }
  function paint() { lctx.clearRect(0, 0, layer.width, layer.height); drawShapes(lctx, layer.width, layer.height, cur ? [...shapes, cur] : shapes); }
  function refreshBar() {
    bar.querySelectorAll('[data-dt]').forEach(b => b.classList.toggle('on', b.dataset.dt === tool));
    bar.querySelectorAll('[data-dc]').forEach(b => b.classList.toggle('on', b.dataset.dc === ink));
  }
  function startDraw() {
    if (drawing || busy || !scenes(p).length) return;
    setNoting(false);
    engine.pause(); drawing = true; shapes = []; cur = null;
    stage.classList.remove('marked'); stage.classList.add('drawing'); drawBtn.setAttribute('aria-pressed', 'true'); setMode(); placeLayer(); refreshBar(); updSend();
  }
  function stopDraw() { drawing = false; shapes = []; cur = null; stage.classList.remove('drawing'); drawBtn.setAttribute('aria-pressed', 'false'); setMode(); paint(); updSend(); }
  const relPt = e => { const r = layer.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)]; };
  layer.onpointerdown = e => {
    if (!drawing) return;
    e.preventDefault(); layer.setPointerCapture(e.pointerId);
    const pt = relPt(e);
    cur = tool === 'pen' ? { tool, color: ink, pts: [pt] } : { tool, color: ink, a: pt, b: pt };
    stage.classList.add('marked');
  };
  layer.onpointermove = e => {
    if (!cur) return;
    const pt = relPt(e);
    if (cur.tool === 'pen') cur.pts.push(pt); else cur.b = pt;
    paint();
  };
  layer.onpointerup = () => {
    if (!cur) return;
    const big = cur.tool === 'pen' ? cur.pts.length > 2 : Math.hypot(cur.b[0] - cur.a[0], cur.b[1] - cur.a[1]) > 0.015;
    if (big) shapes.push(cur);
    cur = null; paint();
  };
  bar.onclick = e => {
    const t = e.target.closest('[data-dt]'), c = e.target.closest('[data-dc]'), a = e.target.closest('[data-dact]');
    if (t) tool = t.dataset.dt;
    if (c) ink = c.dataset.dc;
    if (a) ({ undo: () => { shapes.pop(); paint(); }, clear: () => { shapes = []; paint(); }, cancel: stopDraw, done: finishDraw })[a.dataset.dact]();
    refreshBar();
  };
  drawBtn.onclick = () => { if (view !== 'preview') { setView('preview'); if (drawing) return; } if (drawing) stopDraw(); else startDraw(); }; // from the storyboard, back to a drawing that waits

  // What did the user mark? Compare their strokes with the element boxes the engine draws at this time.
  function shapeBox(s) {
    if (s.tool === 'pen') { const xs = s.pts.map(q => q[0]), ys = s.pts.map(q => q[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; }
    if (s.tool === 'arrow') return { x: s.b[0] - 0.04, y: s.b[1] - 0.04, w: 0.08, h: 0.08 }; // an arrow points at its tip
    return { x: Math.min(s.a[0], s.b[0]), y: Math.min(s.a[1], s.b[1]), w: Math.abs(s.b[0] - s.a[0]), h: Math.abs(s.b[1] - s.a[1]) };
  }
  function overlap(a, b) {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h : 0;
  }
  // what the engine draws at t, with the still it was drawn on
  function boxesAt(t) {
    let cv; const raw = collectHits(() => { cv = engine.still(t, 480); });
    return { cv, boxes: raw.map(h => ({ kind: h.kind, text: String(h.text || '').replace(/\*/g, ''), box: { x: h.x / cv.width, y: h.y / cv.height, w: h.w / cv.width, h: h.h / cv.height } })) };
  }
  function rank(boxes, regions) {
    const scored = boxes.map(({ kind, text, box }) => {
      const area = Math.max(1e-4, box.w * box.h), s = Math.max(...regions.map(r => overlap(box, r) / Math.min(area, Math.max(1e-4, r.w * r.h))));
      return { kind, text, score: kind === 'background' || kind === 'media' ? s * 0.3 : s };
    }).filter(h => h.score > 0.08).sort((a, b) => b.score - a.score);
    const seen = new Set();
    return scored.filter(h => !seen.has(h.kind + h.text) && seen.add(h.kind + h.text)).slice(0, 3).map(({ kind, text }) => ({ kind, text }));
  }
  function finishDraw() {
    if (!shapes.length) { toast('Draw on the frame first — circle, box or point at something', 'error', 2600); return; }
    const t = engine.t;
    const { cv, boxes } = boxesAt(t);
    drawShapes(cv.getContext('2d'), cv.width, cv.height, shapes);
    const regions = shapes.map(shapeBox), targets = rank(boxes, regions);
    const all = regions.reduce((u, r) => ({ x0: Math.min(u.x0, r.x), y0: Math.min(u.y0, r.y), x1: Math.max(u.x1, r.x + r.w), y1: Math.max(u.y1, r.y + r.h) }), { x0: 1, y0: 1, x1: 0, y1: 0 });
    const list = scenes(p);
    const scene = Math.max(0, list.findIndex(c => t >= c.start && t < end(c)));
    markup = { img: cv.toDataURL('image/jpeg', 0.78), t: +t.toFixed(2), scene, targets, region: { x: +all.x0.toFixed(3), y: +all.y0.toFixed(3), w: +(all.x1 - all.x0).toFixed(3), h: +(all.y1 - all.y0).toFixed(3) } };
    stopDraw();
    selected = scene;
    renderAtts(); renderSel(); markStrip();
    input.focus();
  }

  // ---------- comments pinned to a moment ----------
  // A comment is tied to a clip and a second inside it, so it stays on its moment when the edit around it changes.
  // They wait in the composer and are sent together: one round of changes, one new version.
  let noting = false, range = null, draft = null; // draft: the comment being written, { from, to?, point?, id? when editing }
  const comments = () => p.comments || [];
  const tie = t => { const list = scenes(p), c = list.find(k => t < end(k)) || list[list.length - 1]; return c ? { id: c.id, off: +clamp(t - c.start, 0, c.duration).toFixed(3) } : { id: null, off: t }; };
  const untie = a => { const c = p.clips.find(k => k.id === a.id); return clamp(c ? c.start + Math.min(a.off, c.duration) : a.t, 0, engine.duration()); };
  function moment(c) {
    const from = +untie(c.a).toFixed(2), to = c.b ? +untie(c.b).toFixed(2) : null, list = scenes(p);
    return { from, ...(to != null && to - from >= 0.1 ? { to } : {}), scene: Math.max(0, list.findIndex(k => from >= k.start - 1e-3 && from < end(k))) };
  }
  const tc = t => `${Math.floor(t / 60)}:${(Math.floor(t * 10) / 10 % 60).toFixed(1).padStart(4, '0')}`;
  const when = m => (m.to != null ? `${tc(m.from)}–${tc(m.to)}` : tc(m.from));
  const cmLayer = $('#cmlayer', cp), cmBtn = $('#cmbtn', cp);

  function setNoting(on) {
    if (on && (busy || drawing || !scenes(p).length)) return; if (on && view !== 'preview') setView('preview');
    noting = on; range = null;
    if (on) engine.pause(); else closeNote();
    cmBtn.style.minWidth = on ? cmBtn.offsetWidth + 'px' : ''; // the bar keeps its width
    stage.classList.toggle('noting', on); cmBtn.setAttribute('aria-pressed', String(on)); cmBtn.setAttribute('aria-label', $('span', cmBtn).textContent = on ? 'Done' : 'Comment'); setMode();
    renderPins(); renderMarks(); updSend();
  }
  // the pins sit over the frame, wherever the stage puts it
  function placePins() {
    const r = engine.canvas.getBoundingClientRect(), s = stage.getBoundingClientRect();
    Object.assign(cmLayer.style, { left: r.left - s.left + 'px', top: r.top - s.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  }
  function renderPins() {
    const t = engine.t, live = comments().map((c, i) => ({ c, i, m: moment(c) })).filter(({ c, m }) => c.point && draft?.id !== c.id && Math.abs(t - m.from) < 0.35);
    const html = live.map(({ c, i }) => `<button class="cm-pin" data-cm="${c.id}" style="left:${c.point.x * 100}%;top:${c.point.y * 100}%" title="${esc(c.text)}">${i + 1}</button>`).join('') + (draft?.point ? `<span class="cm-pin new" style="left:${draft.point.x * 100}%;top:${draft.point.y * 100}%"></span>` : '');
    if (html === renderPins.html) return; renderPins.html = html;
    placePins(); cmLayer.innerHTML = html;
  }
  function renderMarks() {
    const d = engine.duration() || 1, bar = (a, b, cls, attr = '', n = '') => `<i class="${cls}" ${attr} style="left:${a / d * 100}%;${b != null ? `width:${Math.max(0.4, (b - a) / d * 100)}%` : ''}">${n}</i>`;
    const sel = range || (draft && draft.to != null ? [draft.from, draft.to] : null);
    $('#cmmarks', cp).innerHTML = comments().map((c, i) => { const m = moment(c); return bar(m.from, m.to, m.to != null ? 'span' : 'dot', `data-cm="${c.id}" title="${esc(`${i + 1}. ${c.text}`)}"`); }).join('') + (sel ? bar(sel[0], sel[1], 'span new') : '');
  }
  function renderNotes() {
    const list = comments();
    $('#cmlist', cp).innerHTML = list.length ? `<div class="cm-head">${NOTE} ${list.length} comment${list.length > 1 ? 's' : ''}<div class="spacer"></div><button type="button" data-cmclear>Clear</button></div>${list.map((c, i) => `<div class="cm-row"><button type="button" class="go" data-cm="${c.id}" title="Show and edit"><b>${i + 1}</b><span class="t">${when(moment(c))}</span><span class="x">${esc(c.text)}</span></button><button type="button" class="rm" data-cmrm="${c.id}" aria-label="Remove comment ${i + 1}">${I.x}</button></div>`).join('')}` : '';
    renderPins(); renderMarks(); updSend(); renderSel();
  }
  function closeNote() { cp.querySelector('.cm-pop')?.remove(); draft = null; renderPins(); renderMarks(); }
  function openNote(d, text = '') {
    closeNote(); draft = d; engine.pause(); engine.seek(d.from);
    const pop = document.createElement('form'); pop.className = 'cm-pop';
    pop.innerHTML = `<textarea rows="2" aria-label="Your comment" placeholder="${d.to != null ? 'What should happen here? e.g. “cut this pause”' : d.point ? 'What should change here? e.g. “zoom in here”' : 'What should change at this moment?'}"></textarea>
      <div class="cm-acts"><span>${when(d)}</span><button type="button" class="btn ghost sm" data-no>Cancel</button><button class="btn primary sm">${d.id ? 'Save' : 'Add comment'}</button></div>`;
    stage.append(pop);
    const s = stage.getBoundingClientRect(), f = engine.canvas.getBoundingClientRect(), b = scrub.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    // next to the pin, or low over the stretch of the timeline it is about
    let x = b.left - s.left + ((d.from + (d.to ?? d.from)) / 2) / (engine.duration() || 1) * b.width - w / 2, y = s.height - h - 12;
    if (d.point) {
      const px = f.left - s.left + d.point.x * f.width, py = f.top - s.top + d.point.y * f.height;
      if (px + 26 + w < s.width - 10) { x = px + 26; y = py - 20; } else if (px - 26 - w > 10) { x = px - 26 - w; y = py - 20; } // on phones: under the pin, or over it
      else { x = px - w / 2; y = py + 24 + h < s.height - 10 ? py + 24 : py - 24 - h; }
    }
    pop.style.left = clamp(x, 10, Math.max(10, s.width - w - 10)) + 'px'; pop.style.top = clamp(y, 10, Math.max(10, s.height - h - 10)) + 'px';
    const ta = pop.querySelector('textarea'); ta.value = text; ta.focus();
    pop.onsubmit = e => { e.preventDefault(); saveNote(ta.value.trim()); };
    ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveNote(ta.value.trim()); } else if (e.key === 'Escape') { e.preventDefault(); closeNote(); } };
    pop.querySelector('[data-no]').onclick = () => closeNote();
    renderPins(); renderMarks();
  }
  function saveNote(text) {
    if (!text || !draft) return;
    const d = draft, old = comments().find(c => c.id === d.id);
    if (old) old.text = text;
    else {
      const c = { id: 'cm_' + Math.random().toString(36).slice(2, 9), text, a: { ...tie(d.from), t: d.from }, ...(d.to != null ? { b: { ...tie(d.to - 0.001), t: d.to } } : {}) };
      if (d.point) {
        const { cv, boxes } = boxesAt(d.from), g = cv.getContext('2d'), r = cv.width * 0.045;
        c.point = d.point; c.targets = rank(boxes, [{ x: d.point.x - 0.03, y: d.point.y - 0.02, w: 0.06, h: 0.04 }]);
        g.beginPath(); g.arc(d.point.x * cv.width, d.point.y * cv.height, r, 0, 7); g.lineWidth = r * 0.35; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = 'rgba(255,79,139,.8)'; g.fill();
        c.img = cv.toDataURL('image/jpeg', 0.7);
      }
      p.comments = [...comments(), c].sort((q, r) => moment(q).from - moment(r).from);
    }
    saveProject(p); closeNote(); renderNotes();
  }
  function showNote(id) {
    const c = comments().find(k => k.id === id); if (!c || busy) return;
    if (view !== 'preview') setView('preview');
    openNote({ ...moment(c), point: c.point, id }, c.text);
  }
  cmBtn.onclick = () => setNoting(!noting);
  cmLayer.onclick = e => {
    e.stopPropagation();
    const pin = e.target.closest('[data-cm]'); if (pin) return showNote(pin.dataset.cm);
    if (!noting) return;
    const r = cmLayer.getBoundingClientRect();
    openNote({ from: engine.t, point: { x: +clamp((e.clientX - r.left) / r.width, 0, 1).toFixed(3), y: +clamp((e.clientY - r.top) / r.height, 0, 1).toFixed(3) } });
  };
  $('#cmlist', cp).onclick = e => {
    const rm = e.target.closest('[data-cmrm]'), go = e.target.closest('[data-cm]');
    if (rm) p.comments = comments().filter(c => c.id !== rm.dataset.cmrm); else if (e.target.closest('[data-cmclear]')) p.comments = []; else return go && showNote(go.dataset.cm);
    closeNote(); saveProject(p); renderNotes();
  };
  function onResize() { if (drawing) placeLayer(); placePins(); }

  function renderAll() {
    engine.refresh();
    cp.classList.toggle('empty', !p.clips.length); cp.dataset.shape = p.settings.aspect; if (shape.value !== p.settings.aspect) { shape.value = p.settings.aspect; shape.dispatchEvent(new Event('change')); }
    renderEngineTag();
    if (document.activeElement !== pname) pname.value = p.name;
    renderStrip(); renderBoard(); renderNotes(); onTime(engine.t);
  }
  function renderEngineTag() {
    const c = claudeMode() === 'server' ? creditsNow() : null;
    const tag = $('#engine-tag', cp);
    tag.innerHTML = `<b>${claudeMode() ? aiName().replace(/^Zhorts /, '<i>$&</i>') : 'Built-in AI'}</b>${c ? `<span class="long">${fmtCredits(c.total)} credits</span><span class="short">${fmtCredits(c.total)}</span>` : ''}${I.chev}`;
    tag.title = c ? `${fmtCredits(c.monthly)} of ${fmtCredits(c.allowance)} monthly credits left${Number(c.extra) ? ` + ${fmtCredits(c.extra)} extra` : ''}. Refills ${dayOf(c.resets_on)}.` : '';
    tag.classList.toggle('low', !!c && Number(c.total) < 5);
  }
  $('#engine-tag', cp).onclick = e => (claudeMode() === 'server' ? modelMenu(e.currentTarget, () => input.focus()) : openSettings());
  const offCredits = onCredits(renderEngineTag), offModel = bus.on('model', renderEngineTag);

  // ---------- transcripts of the user's clips ----------
  const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  function renderTx() {
    const rows = p.media.filter(m => (m.type === 'video' || m.type === 'audio') && (txStatus(m.id) || (m.transcript && m.transcript.status !== 'none'))).slice(-3);
    const lost = p.media.filter(m => clipLoad(m.id)?.state === 'missing').slice(-3).map(m => `<div class="tx-row err"><span class="tx-ic">!</span><span class="tx-name" title="${esc(m.name)}">${esc(m.name)}</span><span class="tx-what" title="Open this project on the phone or computer you added the clip from.">This clip isn’t in your account yet</span><button class="tx-btn" data-bring>Try again</button></div>`).join('');
    $('#tx', cp).innerHTML = lost + rows.map(m => {
      const s = txStatus(m.id), t = m.transcript;
      const name = `<span class="tx-name" title="${esc(m.name)}">${esc(m.name)}</span>`;
      if (s) {
        const how = s.engine === 'deepseek' ? 'DeepSeek' : s.engine === 'whisper' ? 'Whisper, in your browser' : '';
        const what = s.phase === 'download' ? `Loading the speech model${s.size ? ` · ${Math.round(s.loaded / 1e6)} of ${Math.round(s.size / 1e6)} MB` : ''} (first time only)` : s.phase === 'decode' ? 'Reading the audio…' : s.phase === 'warm' ? 'Starting the speech server…' : `Transcribing${s.total ? ` ${Math.round(s.done / s.total * 100)}%` : '…'}`;
        return `<div class="tx-row busy"><span class="tx-ic">${MIC}</span>${name}<span class="tx-what">${what}${how ? ` · ${how}` : ''}</span></div>`;
      }
      if (t.status === 'error') return `<div class="tx-row err"><span class="tx-ic">!</span>${name}<span class="tx-what" title="${esc(t.message || '')}">Couldn’t transcribe${t.code === 'no_credits' ? ' (out of credits)' : t.code === 'busy' ? ': the server is busy' : ''}</span><button class="tx-btn" data-tx-retry="${m.id}">Retry</button></div>`;
      const ask = askLanguage(m);
      if (ask) return `<div class="tx-row err"><span class="tx-ic">?</span>${name}<span class="tx-what" title="The words Auto-detect heard don’t make sense in any one language.">Which language is spoken?${ask.guess ? ` ${ask.guess}?` : ''}</span><select class="tx-lang" data-tx-lang="${m.id}" title="Spoken language"><option value="" selected disabled>Choose…</option>${Object.entries(SPEECH_LANGS).map(([k, v]) => `<option value="${k}">${k === 'auto' ? 'Keep Auto-detect' : v}</option>`).join('')}</select></div>`;
      const langSel = `<select class="tx-lang" data-tx-lang="${m.id}" title="Spoken language: change it to transcribe again">${Object.entries(SPEECH_LANGS).map(([k, v]) => `<option value="${k}" ${k === (t.lang || 'auto') ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
      return `<div class="tx-row"><span class="tx-ic ok">${I.check}</span>${name}<span class="tx-what">${t.segments.length ? `${mmss(t.seconds || 0)} of speech` : 'No speech found'}${t.credits ? ` · ${fmtCredits(t.credits)} credits` : ''}${t.note === 'busy' ? ' · <span title="The Estonian speech server had no free machine, so the simpler model in your browser did it and may have misheard words.">rough version</span>' : ''}</span>${langSel}${t.note === 'busy' ? `<button class="tx-btn" data-tx-retry="${m.id}">Redo</button>` : ''}${t.segments.length ? `<button class="tx-btn" data-tx-view="${m.id}">Text</button>` : ''}</div>`;
    }).join('');
  }
  $('#tx', cp).addEventListener('change', e => {
    const sel = e.target.closest('[data-tx-lang]'); if (!sel) return;
    const m = mediaOf(p, sel.dataset.txLang);
    retranscribe(p, m.id, sel.value, sel.value === 'auto' && !!askLanguage(m)); renderTx();
  });
  $('#tx', cp).addEventListener('click', e => {
    if (e.target.closest('[data-bring]')) return bringAgain(p, ['missing']);
    const r = e.target.closest('[data-tx-retry]');
    if (r) { const m = mediaOf(p, r.dataset.txRetry); retranscribe(p, m.id, m.transcript?.lang || p.settings.speechLang || 'auto'); renderTx(); return; }
    const v = e.target.closest('[data-tx-view]'); if (!v) return;
    const m = mediaOf(p, v.dataset.txView);
    modal(`<h3 style="margin:0 0 4px">${esc(m.name)}</h3><p style="margin:0 0 12px;color:var(--dim);font-size:13px">Transcript · ${SPEECH_LANGS[m.transcript.lang] || 'Auto-detected'}${m.transcript.engine === 'taltech' ? '' : ` · ${m.transcript.engine === 'deepseek' ? 'DeepSeek' : 'Whisper (in your browser)'}`}. Ask Zhorts things like “cut it to the best 30 seconds” or “remove the ums”.</p>
      <div class="tx-full">${m.transcript.segments.map(s => `<p><span>${mmss(s.start)}</span>${esc(s.text)}</p>`).join('')}</div>
      <div style="display:flex;justify-content:flex-end;margin-top:14px"><button class="btn" data-close>Close</button></div>`, { width: 560 });
  });
  const offTx = bus.on('transcript', renderTx), card = clipLoadCard(p, () => stage);
  const offMedia = bus.on('media', ({ id }) => {
    if (!mediaOf(p, id)) return;
    if (mediaURL[id]) { renderAll(); ensureTranscripts(p); } // it is here
    else if (clipLoad(id)?.state === 'missing') engine.refresh();
    if (clipLoad(id)?.state !== 'loading' || !clipLoad(id).done) renderTx();
  });
  renderTx();
  ensureTranscripts(p);
  const SAVED = { saving: 'Saving…', saved: 'Saved', failed: user() ? 'Not saved on this device' : 'Not saved' };
  const showSaved = () => { const s = $('#saved', cp); if (s) s.textContent = SAVED[saveState(p)]; };
  const offSaved = bus.on('saved', ({ id }) => { if (id === p.id) showSaved(); });
  const offChange = bus.on('change', () => { renderAll(); showSaved(); });

  const onKey = e => {
    const box = e.target.closest('input,textarea,select'); if (box && !(box === shape && (byMouse || e.metaKey || e.ctrlKey))) return;
    if (drawing && view === 'preview') {
      if (e.key === 'Escape') { e.preventDefault(); stopDraw(); }
      else if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); shapes.pop(); paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); finishDraw(); }
      return;
    }
    if (noting && e.key === 'Escape') { e.preventDefault(); draft ? closeNote() : setNoting(false); return; }
    if (e.key.toLowerCase() === 'c' && !e.metaKey && !e.ctrlKey && view === 'preview') { e.preventDefault(); setNoting(!noting); return; }
    if (e.key.toLowerCase() === 'd' && !e.metaKey && !e.ctrlKey && view === 'preview') { e.preventDefault(); startDraw(); return; }
    if (e.code === 'Space') { e.preventDefault(); if (!drawing) engine.toggle(); }
    const k = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); const l = redo(); toast(l ? 'Redid: ' + l : 'Nothing to redo'); }
    else if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); const l = undo(); toast(l ? 'Undid: ' + l : 'Nothing to undo'); }
  };
  addEventListener('keydown', onKey);

  renderMsgs(); renderAll(); setView('preview'); for (const el of [scrub, stage, engine.canvas]) sized.observe(el);
  pageLetters.then(() => document.fonts?.ready).then(() => { engine.draw(); renderStrip(); });

  // a prompt handed over from the landing page
  const pend = localStorage.getItem('zhorts.pending.' + p.id);
  if (pend) setTimeout(() => { // left again before it went out, or taken by another tab: it is not sent from here, and the first keeps it for the next visit
    if (gone || !localStorage.getItem('zhorts.pending.' + p.id)) return;
    localStorage.removeItem('zhorts.pending.' + p.id); const { text, attachments } = JSON.parse(pend); input.value = text; doSend(text, attachments || []);
  }, 250);
  else if (p.chat.at(-1)?.role === 'user' && jobOf(p.id)) goOn(false);
  else setTimeout(() => input.focus(), 50);

  return () => { gone = true; offT(); offS(); offChange(); offSaved(); offCredits(); offModel(); offTx(); offMedia(); card.stop(); sized.disconnect(); clearTimeout(room); removeEventListener('keydown', onKey); engine.pause(); };
}
