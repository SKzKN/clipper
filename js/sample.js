// A real recording and the Short Zhorts made from it, on the front page. Both pictures are in one film (sample.mp4): the Short on top
// and, under it, the recording at the same moment, so they can never drift apart. The film itself shows the Short, and the recording is
// painted from its lower part. Whose recording it is, and the numbers of their channel, stand in sample.json beside it. Those files show
// a real person, so they are not in this repository but in the public bucket "site", where they can be taken down at any time; where they
// are missing, this part of the page stays away.
import { $, esc, bus } from './util.js';
import { lang } from './i18n.js';
import { IC } from './site.js';
import { calm } from './take.js';
import { SUPABASE_URL } from './config.js';

const AT = `${SUPABASE_URL}/storage/v1/object/public/site/sample/`, WHOLE = 145.65, SHORT = 29.3, POSTER = 29.1; // the folder; seconds in the recording and in the Short; the moment on sample.jpg
// What Zhorts kept of the recording, in order: from which second, how many, and where that begins in the Short
const KEPT = [[20.34, 7.47], [33.46, 6.47], [40.26, .53], [40.98, 4.53], [45.68, 3.63], [52.28, 1.57], [54.58, 1.67], [64.04, 3.43]].map(([from, d], i, all) => ({ from, d, at: all.slice(0, i).reduce((n, p) => n + p[1], 0) }));
const pct = (a, b) => `${+(a / b * 100).toFixed(2)}%`;

// Under the pictures: whose recording it is, with the numbers of their channel. Until sample.json is here the strip keeps its place, unseen, so nothing below it jumps.
const strip = (d = { name: 'Zhorts', link: '#', day: '2026-01-01', subscribers: 1e4, views: 1e6, videos: 100, latest: 1e4 }) => {
  const say = (n, digits = 1) => esc(new Intl.NumberFormat(lang(), { notation: 'compact', maximumFractionDigits: digits, roundingMode: 'trunc' }).format(n)).replace(/\s(\D+)$/, ' <small>$1</small>'); // cut, never rounded up
  const day = new Date(d.day + 'T12:00:00').toLocaleDateString(lang(), { month: 'long', year: 'numeric' });
  return `<p class="z-from-n"><a href="${esc(d.link)}" target="_blank" rel="noopener"><b translate="no">${esc(d.name)}</b> <span>on YouTube</span></a><small translate="no">${esc(day)}</small></p>${[[say(d.subscribers), 'subscribers'], [say(d.views), 'views'], [say(d.videos), 'videos'], [say(d.latest, 0), 'views per video, latest&nbsp;30']].map(([n, t]) => `<p><strong translate="no">${n}</strong><span>${t}</span></p>`).join('')}`;
};

export const sampleHTML = () => `<section class="z-real z-on z-night"><div class="z-wrap">
    <div class="z-real-g"><div class="z-real-l">
      <h2>This recording<br>became this Short.</h2>
      <p>A real recording, edited only by asking. Zhorts found the best moment, cut the pauses, added the captions and drew the rockets.</p>
      <div class="z-raw"><canvas width="720" height="404" role="img" aria-label="The recording, as it was filmed"></canvas><p class="z-said-it">Make a 30 second Short about how they caught the rocket.</p></div>
      <div class="z-reel" aria-hidden="true">${KEPT.map(p => `<i style="left:${pct(p.from, WHOLE)};width:${pct(p.d, WHOLE)};--of:${pct(SHORT, p.d)};--at:${pct(p.at, SHORT - p.d)}"></i>`).join('')}<b></b></div>
      <p class="z-reel-t"><span>Recording <b>2:26</b></span><span class="on">In the Short <b>0:29</b></span></p>
    </div><div class="z-real-r">
      <div class="z-vid"><video muted playsinline disablepictureinpicture preload="none" aria-label="The Short Zhorts made from it"></video><button type="button" class="zb" data-play></button></div>
      <p class="z-note">Made with Zhorts Pro in under 3&nbsp;minutes.</p>
    </div></div>
    <div class="z-from wait">${strip()}</div>
  </div></section>`;

export function bindSample(root) {
  const part = $('.z-real', root), v = $('video', part), raw = $('.z-raw canvas', part), x = raw.getContext('2d'), mark = $('.z-reel b', part), btn = $('[data-play]', part), from = $('.z-from', part);
  const waits = calm.matches || !!navigator.connection?.saveData; // someone who asked for less motion or less data starts it themselves
  let now = '', seen = false, timer = 0, facts = null;
  // still: waits for a press · quiet: runs by itself, without sound · loud: with sound · held: stopped by the visitor
  const set = s => { now = s; const [icon, text] = s === 'loud' ? [IC.pause, 'Pause'] : s === 'held' ? [IC.play, 'Play'] : [IC.sound, 'Play with sound']; btn.innerHTML = `${icon}<span>${text}</span>`; btn.classList.toggle('on', s === 'loud'); };
  const run = (s, t) => {
    clearTimeout(timer); if (!v.src) v.src = AT + 'sample.mp4'; // asked for only now, so the first screen is not slower
    v.muted = s === 'quiet'; if (t != null) v.currentTime = t; set(s);
    v.play().catch(e => { if (e.name === 'NotAllowedError') set('still'); }); // a phone that saves its battery lets nothing start by itself
  };
  const press = () => { if (now === 'loud') { v.pause(); set('held'); } else run('loud', now === 'held' ? null : 0); };
  btn.addEventListener('click', press); v.addEventListener('click', press);
  v.addEventListener('ended', () => { set(waits ? 'still' : 'quiet'); if (!waits) timer = setTimeout(() => { if (seen) run('quiet', 0); }, 1600); }); // once with sound, then without it again
  v.addEventListener('error', () => { if (v.src) { v.removeAttribute('src'); v.load(); set('still'); } }); // its still comes back, and the next press tries again

  // the recording beside it, and the place in it
  const place = t => { let p = KEPT[0]; for (const q of KEPT) if (q.at <= t) p = q; mark.style.left = pct(p.from + Math.min(p.d, t - p.at), WHOLE); };
  const paint = () => { const w = v.videoWidth, top = w * 16 / 9; if (!w || v.readyState < 2) return; x.drawImage(v, 0, top, w, v.videoHeight - top, 0, 0, raw.width, raw.height); place(v.currentTime); };
  let asked = false; const next = () => { if (asked) return; asked = true; const f = () => { asked = false; paint(); if (!v.paused) next(); }; if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(f); else requestAnimationFrame(f); };
  v.addEventListener('playing', next); v.addEventListener('seeked', () => { paint(); next(); });

  const tell = () => { if (facts) { from.innerHTML = strip(facts); from.classList.remove('wait'); } };
  const off = bus.on('lang', tell);

  // the stills and the numbers come when the page gets near, the film when it is on the screen
  const near = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return; near.disconnect();
    const still = new Image(); still.fetchPriority = 'low'; still.onload = () => { v.poster = still.src; raw.parentNode.style.backgroundImage = `url("${still.src}")`; }; still.onerror = () => { part.hidden = true; }; still.src = AT + 'sample.jpg';
    fetch(AT + 'sample.json').then(r => r.json()).then(d => { facts = d; tell(); }).catch(() => { from.hidden = true; });
  }, { root: root.firstElementChild, rootMargin: '400px 0px' });
  const shows = new Map(); // how much of each picture is on the screen; on a phone the recording comes first and the Short under it
  const io = new IntersectionObserver(es => {
    for (const e of es) shows.set(e.target, e.intersectionRatio); const most = Math.max(...shows.values());
    if (!seen && most >= .35) { seen = true; if (!waits && now !== 'held') run('quiet', v.ended ? 0 : null); }
    else if (seen && most < .1) { seen = false; clearTimeout(timer); v.pause(); if (now === 'loud') set(waits ? 'still' : 'quiet'); }
  }, { threshold: [.1, .35] });
  set('still'); place(POSTER); near.observe(part); io.observe(v.parentNode); io.observe(raw.parentNode);
  return () => { clearTimeout(timer); near.disconnect(); io.disconnect(); off(); v.pause(); v.removeAttribute('src'); v.load(); }; // a film that left the page would go on talking
}
