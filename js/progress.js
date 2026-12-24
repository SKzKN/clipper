// What Zhorts is doing while the AI works: the real steps in the chat, and a little scene being built over the video.
// The steps come from the "ai" events that js/ai.js sends when each request starts and ends; nothing here is made up.
import { LOGO_SVG, esc, bus, $ } from './util.js';
import { I } from './ui.js';

const STEPS = {
  read: ['Reading your request', 'Read your request'],
  load: ['Loading your clip', 'Loaded your clip'],
  listen: ['Listening to your clips', 'Listened to your clips'],
  watch: ['Watching your clips', 'Watched your clips'],
  find: ['Looking for the best moments', 'Found the best moments'],
  style: ['Designing a style for this video', 'Designed a style for this video'],
  edit: ['Planning your edit', 'Planned your edit'],
  cut: ['Checking the cut', 'Checked the cut'],
  ideas: ['Planning the graphics', 'Planned the graphics'],
  build: ['Creating the graphics', 'Created the graphics'],
  draw: ['Drawing your video', 'Drew your video'],
  check: ['Checking every detail', 'Checked every detail'],
  apply: ['Putting it together', 'Put it together'],
};
const OF = { polish: 'listen', qa_transcript: 'listen', vision: 'watch', find: 'find', looks: 'style', edit: 'edit', qa_cut: 'cut', director: 'ideas', qa_direction: 'ideas', graphics: 'build', story: 'ideas', scenes: 'build', look_over: 'check', draw: 'draw', draw_look: 'check', qa: 'check' };
export const stepLabel = step => STEPS[OF[step] || step]?.[0];

const NAMES = { generate: 'Script', clip_ranges: 'Cut', use_media: 'Clips', captions: 'Captions', keywords: 'Key words', music: 'Music', look: 'Look', color: 'Colour', transitions: 'Transitions', graphics: 'Graphics', cutaways: 'Cutaways', set_style: 'Style', use_style: 'Style', design_style: 'New style', add_title: 'Title', update_scene: 'Scene', add_scene: 'New scene', pacing: 'Pacing', set_duration: 'Length', set_aspect: 'Format', watermark: 'Logo', fix_caption: 'Caption fix', brand: 'Brand colour' };
const plain = s => String(s ?? '').replace(/\*/g, '').trim();
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const opOf = (r, name) => (Array.isArray(r?.ops) ? r.ops : []).find(o => o?.op === name);
const itemText = it => plain(it?.headline || it?.stat || it?.value || it?.quote || it?.name || it?.kicker).slice(0, 60);

// What an answer contained: a short detail for its line, and the elements to show as tiles (text: words that will be on screen).
function found(step, r) {
  if (step === 'edit') {
    const cut = opOf(r, 'clip_ranges'), gen = opOf(r, 'generate'), names = [...new Set((r?.ops || []).map(o => NAMES[o?.op]).filter(Boolean))];
    const secs = Array.isArray(cut?.ranges) ? cut.ranges.reduce((n, x) => n + Math.max(0, x.end - x.start || 0), 0) : 0;
    return {
      detail: secs ? `${count(cut.ranges.length, 'part')} · ${Math.round(secs)} s` : Array.isArray(gen?.scenes) ? count(gen.scenes.length, 'scene') : '',
      ...(Array.isArray(gen?.scenes) ? { tiles: gen.scenes.map(s => plain(s?.headline).slice(0, 60)).filter(Boolean), text: true } : { tiles: names }),
    };
  }
  if (step === 'looks') { const d = opOf(r, 'direction'); return d?.name ? { detail: plain(d.name).slice(0, 40), tiles: [plain(d.name).slice(0, 60)], text: true } : {}; }
  if (step === 'find') { const s = opOf(r, 'shorts')?.items; if (Array.isArray(s)) return { detail: count(s.length, 'short'), tiles: s.map(x => plain(x?.title).slice(0, 60)).filter(Boolean), text: true }; }
  if (step === 'director') { const b = opOf(r, 'direction')?.beats; if (Array.isArray(b)) { const t = b.map(x => itemText(x?.on_screen)).filter(Boolean); return { detail: count(b.length, 'idea'), tiles: t, text: true }; } }
  if (step === 'story') { const m = opOf(r, 'story')?.moments; if (Array.isArray(m)) return { detail: count(m.length, 'idea'), tiles: m.map(x => plain(x?.words || x?.said).slice(0, 60)).filter(Boolean), text: true }; }
  if (step === 'scenes') { const n = (Array.isArray(r?.ops) ? r.ops : []).filter(o => o?.op === 'scene').length; if (n) return { detail: count(n, 'drawing') }; }
  if (step === 'draw') { const d = opOf(r, 'plan'); return d?.name ? { detail: plain(d.name).slice(0, 40), tiles: [plain(d.name).slice(0, 60)], text: true } : {}; }
  if (step === 'graphics') { const g = opOf(r, 'graphics')?.items; if (Array.isArray(g)) return { detail: count(g.length, 'graphic'), tiles: g.map(itemText).filter(Boolean), text: true, made: true }; }
  return {};
}

const bars = n => Array.from({ length: n }, (_, i) => `<i style="--i:${i}"></i>`).join('');
const ICON = {
  listen: `<span class="lp-wave">${bars(4)}</span>`,
  watch: '<span class="lp-eye"><i></i></span>',
  cut: '<span class="lp-scan"><i></i></span>', check: '<span class="lp-scan"><i></i></span>',
};
const icon = k => ICON[k] || `<span class="lp-blocks">${bars(3)}</span>`;

// Over the video: a small frame in the project's format where the elements of a short assemble themselves.
const scene = (p, thumb) => `<div class="mk" style="--ar:${/^\d+:\d+$/.test(p.settings.aspect) ? p.settings.aspect.replace(':', '/') : '9/16'}" aria-hidden="true">
    <div class="mk-frame">${thumb ? `<img src="${esc(thumb)}" alt="">` : ''}
      <div class="mk-wave">${bars(13)}</div><div class="mk-ray"></div>
      <div class="mk-els"><span class="mk-k"></span><span class="mk-h"></span><span class="mk-h b"></span><span class="mk-card"><i></i><i></i><i></i></span><span class="mk-cap">${bars(3)}</span></div>
      <div class="mk-txt"></div>
    </div>
    <div class="mk-tl">${[26, 14, 34, 18, 24].map((w, i) => `<i style="--i:${i};flex:${w}"></i>`).join('')}<b></b></div>
  </div>`;

export function liveProgress(p, { msgs, stage }) {
  const el = document.createElement('div'), over = $('.gen-overlay', stage), seen = new Map();
  el.className = 'msg-ai live';
  el.innerHTML = `<div class="who">${LOGO_SVG(20)} Zhorts <span class="lp-time" aria-hidden="true"></span></div><ol class="lp" role="status"></ol><div class="lp-tiles" aria-hidden="true"></div>`;
  const list = $('.lp', el), tiles = $('.lp-tiles', el), time = $('.lp-time', el), t0 = performance.now();
  over.innerHTML = `${scene(p, p.media.find(m => m.type !== 'audio' && m.thumb)?.thumb)}<div class="shimmer" id="genmsg"></div>`;
  const mk = $('.mk', over), msg = $('#genmsg', over), txt = $('.mk-txt', over);
  let now = null, words = [], shown = 0;

  const down = () => { msgs.scrollTop = msgs.scrollHeight; };
  const finish = k => { const li = seen.get(k); if (!li || li.classList.contains('done')) return; li.classList.add('done'); $('.lp-ic', li).innerHTML = I.check; $('.lp-l', li).className = 'lp-l'; $('.lp-l', li).textContent = STEPS[k][1]; };
  const step = (k, label) => {
    if (!STEPS[k]) return;
    if (now !== k) {
      if (now) finish(now);
      now = k; mk.dataset.step = k;
      let li = seen.get(k);
      if (!li) { li = document.createElement('li'); li.innerHTML = '<span class="lp-ic"></span><span class="lp-l"></span><span class="lp-d"></span>'; seen.set(k, li); }
      li.classList.remove('done'); $('.lp-ic', li).innerHTML = icon(k); $('.lp-l', li).className = 'lp-l shimmer';
      list.append(li);
    }
    $('.lp-l', seen.get(k)).textContent = msg.textContent = (label || STEPS[k][0]) + '…';
    down();
  };
  const show = ({ tiles: names, text, made }) => {
    words = text ? names : []; shown = 0; next();
    tiles.className = 'lp-tiles' + (made ? ' made' : '');
    tiles.innerHTML = names.slice(0, 8).map((t, i) => `<span style="--i:${i}">${made ? I.check : ''}${esc(t)}</span>`).join(''); down();
  };
  // the words being put on screen take turns in the little frame
  const next = () => { mk.classList.toggle('words', !!words.length); if (words.length) txt.innerHTML = `<span>${esc(words[shown++ % words.length])}</span>`; };
  const tick = setInterval(() => { const s = Math.round((performance.now() - t0) / 1000); time.textContent = s > 2 ? `${s} s` : ''; if (words.length > 1 && s % 2 === 0) next(); }, 1000);
  const off = bus.on('ai', e => {
    const k = OF[e.step]; if (!k) return;
    if (e.state === 'start') return step(k);
    const f = found(e.step, e.result), li = seen.get(k);
    if (f.detail && li) $('.lp-d', li).textContent = f.detail;
    if (f.tiles?.length) show(f);
  });
  msgs.append(el); stage.classList.add('generating'); step('read');
  return { el, step, stop() { off(); clearInterval(tick); el.remove(); stage.classList.remove('generating'); over.innerHTML = ''; } };
}
