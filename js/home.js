// The public home under the menu: a clip that is edited while you watch, a real recording and its Short, the take with its words, how it
// works, and the two doors.
import { $, $$ } from './util.js';
import { tr } from './i18n.js';
import { IC, zMark, zLetter, zArt, span, vidHTML, closingHTML } from './site.js';
import { faqHTML } from './marketing.js';
import { TAKE, LONG, SHORT, DONE, LOUD, THREE, SCROLL, calm, soft, pen, person, gist, takeVideo, stillTake } from './take.js';
import { sampleHTML, bindSample } from './sample.js';
import { speaker } from './film.js';

const RAW = { cut: 0, caps: 0, hook: 0, draw: 0 };
// The requests beside the first video: what you say, and what Zhorts answers when it is done or undone.
const ASKED = [
  ['cut', 'Cut the pauses', 'Done. 8 seconds shorter.', 'The pauses are back.'], ['caps', 'Add captions', 'Done. Every word is on screen.', 'Captions are off.'],
  ['hook', 'Add a title', 'Done. It opens with your point.', 'The title is gone.'], ['draw', 'Draw what I say', 'Done. It follows your words.', 'The drawing is gone.'],
];
const HOW = [
  ['Describe the video', 'Type what you want, paste a YouTube link, or attach your own clips, photos and audio.'],
  ['Get a finished cut', 'Zhorts builds it with a hook, captions and graphics, in the aspect ratio you picked.'],
  ['Change anything by asking', 'Type it, point at it or draw on the picture. Every change is saved as a version, so you can always go back.'],
  ['Post it, or finish in your editor', 'Download an MP4 for Shorts, TikTok and Reels, or send the timeline to DaVinci Resolve or Premiere Pro.'],
];
const FAQ = [
  ['Do I need to know how to edit?', 'No. You describe what you want in plain words, like “shorter” or “bigger captions”, and Zhorts makes the change. If you want more control, Studio has a full timeline.'],
  ['Does it make up footage of me?', 'No. When you add your own clips, those clips are the video: Zhorts cuts them and puts captions, titles and graphics on top. Music only comes in if you ask for it. Without clips it builds the Short from text and motion graphics.'],
  ['What can I upload?', 'Video, photos and audio, in any shape. Files up to 1 GB are saved to your account. Larger ones stay on the device you added them from.'],
  ['What if I don’t like the result?', 'Say so. You can comment on a moment in the video, draw on the frame or just type. Every change is saved as a version, so you can go back to any earlier one.'],
  ['What does it cost?', 'You can start for free, with AI credits that refill every month. <a href="#/pricing">See the plans</a> if you need more.'],
  ['Can I finish the video somewhere else?', 'Yes. Download an MP4 for Shorts, TikTok and Reels, or send the timeline to DaVinci Resolve or Premiere Pro.'],
];
const long = p => `flex-grow:${p.d}`, from = p => `--of:${+(1000 / p.d).toFixed(2)}%;--at:${+(p.at / (10 - p.d) * 100).toFixed(2)}%`; // each kept piece shows its own part of one long blend, so they join up when the pauses go
const lanes = [[[2, 13, 'o'], [19, 13, 'o'], [36, 13, 'o'], [53, 13, 'o'], [70, 13, 'o']], [[0, 26, 'p'], [62, 20, 'p']], [[0, 22, 'b'], [22.6, 17, 'b'], [40.2, 24, 'b'], [64.8, 34, 'b']], [[0, 98.8, 'g']]]; // a timeline: captions, titles, the clip, music

export const publicHomeHTML = box => `<section class="z-hero z-on"><div class="z-hero-in"><div class="z-hero-l">
      <h1 class="z-mega">Vibe edit<br>your <span class="z-nb">${zLetter()}horts</span></h1>
      <p class="z-lead">Add your video and Zhorts turns it into Shorts.</p>
      ${box}
    </div><div class="z-hero-r">${zArt()}<div class="z-demo">
      <div class="z-asks"><p>Ask for a change</p>${ASKED.map(([k, t]) => `<button type="button" data-do="${k}" aria-pressed="false">${IC.check}<span>${t}</span></button>`).join('')}<p class="z-reply" role="status">${zMark(17)}<span>${calm.matches ? 'Done. Press one to undo it.' : 'This is your clip.'}</span></p></div>
      <p class="z-yours" hidden>Your words, as you type</p>${vidHTML('hvid', 'A clip of someone talking, edited step by step')}
      <div class="z-cuts" aria-hidden="true">${TAKE.map(p => `<i class="${p.k}" style="${long(p)}">${p.k === 'keep' ? `<canvas width="96" height="${Math.round(p.d * 76)}" data-frame="${p.i}"></canvas>` : ''}</i>`).join('')}<b class="z-len">0:18</b><u></u></div>
    </div></div></div>
  </section>

  ${sampleHTML()}

  <section class="z-cut"><div class="z-wrap">
    <div class="z-cut-top"><h2>You bring the take.<br>Zhorts does the edit.</h2><div><p>It listens to what you say, then adds captions and graphics. It cuts the pauses and the retakes when you ask.</p>
      <div class="z-seg" role="group" aria-label="Before and after"><button type="button" data-cut="0" aria-pressed="true">Your take <span>0:18</span></button><button type="button" data-cut="1" aria-pressed="false">The cut <span>0:10</span></button></div></div></div>
    <div class="z-cut-body"><div class="z-cut-l">
      <div class="z-tape">${TAKE.map(p => `<i class="${p.k}" style="${long(p)}${p.k === 'keep' ? ';' + from(p) : ''}"></i>`).join('')}<em>8 seconds shorter</em><b class="z-head" aria-hidden="true"></b></div>
      <p class="z-said">${TAKE.map(p => (p.k === 'out' ? `<s><span>${p.t}</span> </s>` : `<span class="k" style="${from(p)}">${p.t}</span> `)).join('')}</p>
    </div><div class="z-cut-r">${vidHTML('cutvid', 'The take, and the Short made from it', 'z-cutv')}<p class="z-note">An illustrated example.</p></div></div>
  </div></section>

  <section class="z-how" id="how"><div class="z-wrap"><div class="z-stage z-on z-plain">
    <div class="z-how-l"><h2>How Zhorts works</h2>${HOW.map(([t, p], i) => `<button type="button" class="z-step" data-step="${i}" aria-expanded="${!i}"><span class="z-st">${t}</span><span class="z-sp"><span>${p}</span></span><i></i></button>`).join('')}</div>
    <div class="z-how-r"><div class="z-how-art" data-now="0" aria-hidden="true">
      <div class="z-bub me a0"><span class="z-type"></span></div>
      <div class="z-strip a1">${[[1, .8], [3, .9], [3, 3], [5, 2.4]].map(([i, t]) => `<canvas width="196" height="348" data-strip="${i} ${t}"></canvas>`).join('')}</div>
      <div class="z-bub me a2">Make this bigger, and orange</div><div class="z-bub says a2 b">${zMark(18)}<span>Done. Bigger, and in orange.</span></div>
      <div class="z-outs a3"><span><b>MP4</b>Shorts, TikTok, Reels</span><span><b>.fcpxml</b>DaVinci Resolve</span><span><b>.xml</b>Premiere Pro</span></div>
    </div>${vidHTML('howvid', 'One Short, from idea to finished video')}</div>
  </div></div></section>

  <section class="z-which z-wrap"><h2>Which one are you?</h2><div class="z-which-g">
    <a class="z-wcard tube" href="#/youtube"><span class="z-wart" aria-hidden="true"><i class="z-wbar">${[[12, 15], [43, 14], [73, 15]].map(([x, w]) => `<b style="left:${x}%;width:${w}%;${span(x, w)}"></b>`).join('')}</i>${THREE.map((s, i) => `<span class="z-wph" style="left:${[19.5, 50, 80.5][i]}%"><canvas data-mini="${i}"></canvas></span>`).join('')}</span><strong>I have a YouTube video</strong><span>Paste a link, add your copy of the video, and get vertical Shorts with a hook, captions and graphics.</span><em>Zhorts for YouTubers ${IC.right}</em></a>
    <a class="z-wcard ed" href="#/editors"><span class="z-wart z-mtl" aria-hidden="true">${lanes.map(l => `<i>${l.map(([x, w, c]) => `<b class="${c}" style="left:${x}%;width:${w}%"></b>`).join('')}</i>`).join('')}<u></u></span><strong>I’m a video editor</strong><span>Describe the cut and get a real timeline. Finish it in Studio, or send it to DaVinci Resolve or Premiere Pro.</span><em>Zhorts for editors ${IC.right}</em></a>
  </div></section>
  ${faqHTML('Questions people ask', FAQ)}
  ${closingHTML('Make your first<br>Short free', 'No credit card needed.', 'Get started')}`;

export function bindPublicHome(root, ta) {
  const undo = [demo(root, ta), bindSample(root), cutPart(root), howPart(root, ta)];
  takeVideo($('#endvid', root), { on: DONE });
  $$('[data-mini]', root).forEach(c => takeVideo(c, { ...THREE[c.dataset.mini], fps: 24, from: 1.6 }));
  return () => undo.forEach(f => f());
}

// The first video: a raw clip that is edited while you watch. It runs by itself until someone presses a request or types.
function demo(root, ta) {
  const page = root.firstElementChild, strip = $('.z-cuts', root), mark = $('.z-cuts u', root), len = $('.z-len', root), says = $('.z-reply span', root), yours = $('.z-yours', root), hero = $('.z-hero', root);
  const film = speaker($('#hvid', root).parentNode, calm.matches || !!navigator.connection?.saveData);
  const v = takeVideo($('#hvid', root), { ...SCROLL, film, on: calm.matches ? DONE : {}, time: (it, i, t) => { mark.style.top = (t / LONG * 100).toFixed(2) + '%'; } });
  let auto = !calm.matches, timer = 0, ticker = 0, at = 0;
  const count = to => { clearInterval(ticker); let n = parseInt(len.textContent.slice(2)); ticker = setInterval(() => { n += Math.sign(to - n); len.textContent = '0:' + String(n).padStart(2, '0'); if (n === to) clearInterval(ticker); }, 55); };
  const show = () => { $$('[data-do]', root).forEach(b => b.setAttribute('aria-pressed', !!v.want[b.dataset.do])); strip.classList.toggle('done', !!v.want.cut); count(v.want.cut ? SHORT : 18); };
  const ask = (k, on) => { v.set(k, on); const a = ASKED.find(q => q[0] === k); says.textContent = on ? a[2] : a[3]; if (on && k === 'hook') v.to(1); if (on && k === 'draw') v.to(1, .9); if (on && k === 'caps' && v.it.show[v.it.where(v.it.t)[0]].quiet) v.to(3); show(); };
  const stop = () => { auto = false; clearTimeout(timer); };
  const plan = [['cut', 2600], ['caps', 2600], ['hook', 2600], ['draw', 2800], ['again', 10500]];
  const next = ms => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!auto) return; if (document.hidden || page.scrollTop > hero.offsetHeight * .6) return next(800); // nobody is looking
      const [k] = plan[at]; if (k === 'again') { v.all(RAW); v.to(0); says.textContent = 'This is your clip.'; show(); } else ask(k, 1);
      at = (at + 1) % plan.length; next(k === 'again' ? 2600 : plan[at][1]);
    }, ms);
  };
  $$('[data-do]', root).forEach(b => b.addEventListener('click', () => { stop(); ask(b.dataset.do, b.getAttribute('aria-pressed') !== 'true'); }));
  // what someone types becomes the title of this video
  const typed = () => { const own = !!gist(ta.value); if (own) stop(); yours.hidden = !own; v.words(ta.value); };
  ta.addEventListener('input', typed); typed(); show(); if (auto) next(2200);
  film.first.then(() => $$('[data-frame]', root).forEach(c => { const p = TAKE[c.dataset.frame], x = c.getContext('2d'), z = c.width / 330; if (film.draw(x, p, { x: 0, y: 0, w: c.width, h: c.height }, z, true)) return; x.translate(c.width / 2, c.height / 2); x.scale(z, z); x.translate(-270, -440); person(x, p.d * .45, p, SCROLL.two); }));
  return () => { stop(); clearInterval(ticker); };
}

function cutPart(root) {
  const part = $('.z-cut', root), head = $('.z-tape .z-head', root), all = $$('[data-cut]', root); let timer = 0;
  const v = takeVideo($('#cutvid', root), { still: [3, 1], time: (it, i, t) => { head.style.left = (t / LONG * 100).toFixed(2) + '%'; } });
  const set = n => { seen.disconnect(); clearTimeout(timer); part.classList.toggle('done', !!n); all.forEach(b => b.setAttribute('aria-pressed', +b.dataset.cut === n)); v.all(n ? DONE : RAW); v.to(n ? 1 : 0, calm.matches ? 2.4 : 0); };
  const seen = new IntersectionObserver(es => { if (!es[0].isIntersecting) return; seen.disconnect(); if (!calm.matches) timer = setTimeout(() => set(1), 2600); }, { threshold: .6 }); seen.observe($('.z-tape', root)); // it is cut by itself once someone has seen the whole of it
  all.forEach(b => b.addEventListener('click', () => set(+b.dataset.cut)));
  return () => { seen.disconnect(); clearTimeout(timer); };
}

// The four steps, told with the same clip
function howPart(root, ta) {
  let step = 0, auto = !calm.matches, started = false, timer = 0, typer = 0, since = 0;
  const art = $('.z-how-art', root), steps = $$('.z-step', root), typeEl = $('.z-type', root);
  const v = takeVideo($('#howvid', root), { over: (x, W, H, st) => { if (step !== 2) { st.look = null; return; } const s = calm.matches ? 9 : (performance.now() - since) / 1000; st.look = s > 1.9 ? LOUD : null; pen(x, W, soft((s - .5) / .8), 270, 835, 206, 58, 1 - soft((s - 2) / .4)); } });
  $$('[data-strip]', root).forEach(c => { const [i, t] = c.dataset.strip.split(' ').map(Number); stillTake(c, DONE, i, t); });
  const type = () => {
    clearInterval(typer); const g = gist(ta.value), s = tr(g ? `Make a Short: ${g}` : 'Make a Short from my clip. Keep it under 15 seconds.'); let n = 0;
    if (calm.matches) { typeEl.textContent = s; return; }
    typeEl.textContent = ''; typer = setInterval(() => { typeEl.textContent = s.slice(0, ++n); if (n >= s.length) clearInterval(typer); }, 34);
  };
  const show = i => { step = i; since = performance.now(); art.dataset.now = i; steps.forEach((b, n) => { b.setAttribute('aria-expanded', n === i); b.classList.toggle('run', auto && n === i); }); if (i === 0) type(); v.all([RAW, DONE, { ...DONE, draw: 0 }, DONE][i]); v.to(i ? 1 : 0, calm.matches ? 2.4 : 0); };
  const next = () => { clearTimeout(timer); if (auto) timer = setTimeout(() => { show((step + 1) % 4); next(); }, 5200); };
  steps.forEach((b, i) => b.addEventListener('click', () => { auto = false; clearTimeout(timer); show(i); }));
  const io = new IntersectionObserver(es => { if (es[0].isIntersecting && !started) { started = true; show(0); next(); } }, { threshold: .35 }); io.observe($('.z-stage', root));
  return () => { clearTimeout(timer); clearInterval(typer); io.disconnect(); };
}
