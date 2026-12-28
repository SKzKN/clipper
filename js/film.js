// A filmed speaker for the take (js/take.js), in the first video of the front page. The film (talk.mp4) holds the clip twice, so it plays
// on without a jump either way: as it was filmed, and from CUT on only the sentences that are kept. talk.jpg holds four pictures of it
// side by side: how it opens, and one of each kept sentence. They stand in until the film is here, for someone who asked for less motion
// or less data, and on a phone that lets no video start by itself. It is stock footage that may not be passed on, so neither file is in
// this repository but in the public bucket "site"; where they are missing the speaker is drawn, as everywhere else.
import { SUPABASE_URL } from './config.js';

const AT = `${SUPABASE_URL}/storage/v1/object/public/site/hero/`, CUT = 18, W = 540, H = 960; // 25 pictures a second
const FACE = [252, 345]; // the middle of the face in a picture of 540 by 960
let photo = null, clip = null; // asked for once, also when the page is put up again
const getPhoto = () => photo ||= new Promise(done => { const im = new Image(); im.crossOrigin = 'anonymous'; im.fetchPriority = 'high'; im.onload = () => done(im); im.onerror = () => { photo = null; done(null); }; im.src = AT + 'talk.jpg'; });
const getClip = () => clip ||= fetch(AT + 'talk.mp4', { priority: 'low' }).then(r => (r.ok ? r.blob() : null)).then(b => b && URL.createObjectURL(b)).catch(() => null).then(url => url || (clip = null)); // the whole of it: then going to another place takes no time

// box: the element the canvas stands in. stills: only the pictures, no film
export function speaker(box, stills) {
  const v = document.createElement('video'), pic = document.createElement('canvas'), x = pic.getContext('2d'); pic.width = W; pic.height = H;
  let sheet = null, over = false, seen = false, asked = false;
  let live = false, base = 0, len = 0, shown = 0, stamp = 0, goal = null, held = 0, timer = 0; // goal: where it is on its way to; held: the time that stands meanwhile
  Object.assign(v, { muted: true, playsInline: true, disablePictureInPicture: true, disableRemotePlayback: true, tabIndex: -1 }); v.setAttribute('aria-hidden', 'true');

  const play = () => v.play().catch(() => {}); // refused: the pictures stay
  const go = (t, cut, total, left, hold = t) => { if (!v.src) return; base = cut ? CUT : 0; len = total; goal = t; held = hold; stamp = performance.now(); v.currentTime = base + t + .005; if (v.paused && seen) play(); }; // a phone that said no says yes to a tap on a request
  const frame = (_, m) => {
    if (over) return; v.requestVideoFrameCallback(frame); if (v.paused || !len) return;
    const t = Math.floor((m.mediaTime - base) * 25 + .2) / 25; if (goal != null && Math.abs(t - goal) > .25) return; // a last picture from where it was
    if (t >= len - .002) return go(0, base > 0, len, 0, len - .001);
    x.drawImage(v, 0, 0, W, H); shown = t; stamp = performance.now(); goal = null; live = true;
  };
  async function start() {
    if (asked || stills || !v.requestVideoFrameCallback) return; asked = true;
    await first; const url = sheet && !over && await getClip(); if (!url || over) { asked = false; return; }
    v.src = url; box.prepend(v); v.requestVideoFrameCallback(frame); // behind the canvas: a phone plays only what is on the page
    const [t, cut, total, left] = it.place(); if (!cut && t < 2.4) return go(0, cut, total); // the still is its first picture
    timer = setTimeout(() => { if (!over && !len) go(...it.place()); }, left * 1000); // it comes late: not in the middle of a sentence, but at the next cut
  }
  const back = () => { if (!document.hidden && seen && len) { stamp = performance.now(); play(); } }; document.addEventListener('visibilitychange', back);
  const first = Promise.race([getPhoto(), new Promise(r => setTimeout(r, 3000))]).then(im => { sheet = im || null; }); // later than that, the speaker is drawn

  const it = {
    first, go, place: () => [0, false, 0, 0], // place: where the video stands, whether the pauses are out, how long it is, how long until the next cut
    see: on => { seen = on; if (!v.src) { if (on) start(); } else if (on) back(); else v.pause(); },
    // The film leads and the video follows it, so captions and cuts fall on the right picture. null: it is not playing, go by the page's own clock.
    clock: () => {
      if (!live) return null;
      const since = (performance.now() - stamp) / 1000; if (since > .9) { live = false; play(); return null; }
      return goal != null ? held : shown + Math.min(.039, since);
    },
    // The speaker in the frame r, z times the size of a picture of 540 by 960, with the face a little above the middle. false: draw one instead
    draw(to, p, r, z, still) {
      if (!sheet) return false;
      const run = live && !still, img = run ? pic : sheet, cell = run ? 0 : p.k === 'keep' ? p.nth + 1 : 0, k = run ? 1 : sheet.height / H, w = Math.min(W, r.w / z), h = Math.min(H, r.h / z);
      const a = Math.min(W - w, Math.max(0, FACE[0] - w / 2)), b = Math.min(H - h, Math.max(0, FACE[1] - h * .42));
      to.drawImage(img, (cell * W + a) * k, b * k, w * k, h * k, r.x, r.y, r.w, r.h); return true;
    },
    end: () => { over = true; clearTimeout(timer); document.removeEventListener('visibilitychange', back); v.pause(); v.removeAttribute('src'); v.load(); v.remove(); },
  };
  return it;
}
