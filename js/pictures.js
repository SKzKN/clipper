// Still pictures of a clip at given seconds: for its thumbnail, its colours, and for the AI that looks at it.
//
// The usual way, a hidden video that is moved to the second, cannot be trusted on a phone: it may load nothing before
// somebody taps on it, or give black pictures. There the pictures are read straight from the file instead: the few frames
// up to that second are decoded, and nothing else is opened. Each way steps in where the other one fails.
import { PHONE } from './util.js';
import { boxes, findMoov, editsOf } from './sound.js';

// clip: { url, file } (file: the Blob, or a function that fetches it) → { at(second) → { src, w, h } or null, close() }.
// A picture is good until the next one is asked for. null: there is none to be had, which is not the same as a dark one.
export function openPictures({ url, file }) {
  let video = null, dead = false, film, lit = false, first = PHONE ? 'film' : 'video';
  const ways = {
    async video(t) {
      if (dead) return null;
      if (!video) {
        const v = video = document.createElement('video'); v.muted = v.playsInline = true; v.preload = 'auto'; v.src = url;
        await new Promise(r => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 4000); }); if (!v.videoWidth) { dead = true; return null; }
      }
      const v = video; await new Promise(r => { v.onseeked = r; v.currentTime = t; setTimeout(r, 2500); });
      return v.readyState >= 2 && v.videoWidth ? { src: v, w: v.videoWidth, h: v.videoHeight } : null;
    },
    async film(t) {
      if (film === undefined) film = await openFilm(typeof file === 'function' ? await file() : file).catch(e => { console.warn('no pictures from the file', e.message); return null; });
      return film ? film.at(t).catch(e => { console.warn('no picture from the file', e.message); film = null; return null; }) : null;
    },
  };
  return {
    async at(t) {
      const a = await ways[first](t).catch(() => null); if (a && (lit || !dark(a))) { lit = true; return a; }
      const other = first === 'film' ? 'video' : 'film', b = await ways[other](t).catch(() => null);
      if (b && !dark(b)) { first = other; lit = true; return b; }
      return a && b ? a : PHONE || !a ? null : a; // black twice is a dark clip; black once may be a picture that never came
    },
    close() { if (video) { video.removeAttribute('src'); video.load(); video = null; } film?.close(); film = null; dead = true; },
  };
}

let tiny = null;
function dark({ src }) {
  tiny ||= Object.assign(document.createElement('canvas'), { width: 12, height: 12 }).getContext('2d', { willReadFrequently: true });
  tiny.clearRect(0, 0, 12, 12); tiny.drawImage(src, 0, 0, 12, 12); return tiny.getImageData(0, 0, 12, 12).data.every((v, i) => i % 4 === 3 || v < 14);
}

// ---------------------------------------------------------------- pictures from an MP4 or MOV file
const hex = n => n.toString(16).padStart(2, '0'), two = n => String(n).padStart(2, '0');
// what a file writes about its colours, in the words a decoder takes
const PRIMARIES = { 1: 'bt709', 5: 'bt470bg', 6: 'smpte170m', 9: 'bt2020', 12: 'smpte432' }, TRANSFER = { 1: 'bt709', 6: 'smpte170m', 13: 'iec61966-2-1', 16: 'pq', 18: 'hlg' }, MATRIX = { 1: 'bt709', 5: 'bt470bg', 6: 'smpte170m', 9: 'bt2020-ncl' };
// Which decoder the pictures of a file need, when each of them is decoded and shown, where it lies, and which can be opened on
// their own (keys) → or null when they can't be read one by one. Only the index is read here. edits: which second of the clip is which of the
// track (see editsOf) · media(second of the clip) → in pts · turn: quarter turns until it is upright · wide: how much wider than its points
export async function filmIndex(blob) {
  if (!blob || !globalThis.VideoDecoder) return null;
  const m = await findMoov(blob); if (!m) return null;
  const buf = await blob.slice(m.at, m.at + m.size).arrayBuffer(), d = new DataView(buf), u = new Uint8Array(buf), get = (b, ...path) => path.reduce((x, t) => x && boxes(d, x.a, x.z).find(k => k.type === t), b), top = boxes(d, 8, buf.byteLength);
  for (const trak of top.filter(b => b.type === 'trak')) {
    const h = get(trak, 'mdia', 'hdlr'); if (!h || d.getUint32(h.a + 8) !== 0x76696465) continue; // 'vide'
    const st = get(trak, 'mdia', 'minf', 'stbl'), [sd, sz, sc, tt] = ['stsd', 'stsz', 'stsc', 'stts'].map(t => get(st, t)), co = get(st, 'stco') || get(st, 'co64'), ss = get(st, 'stss'), ct = get(st, 'ctts'); if (!sd || !sz || !sc || !tt || !co) continue;
    // which codec, and what its decoder has to know
    const e = sd.a + 8, inner = boxes(d, e + 86, e + d.getUint32(e)), box = t => inner.find(b => b.type === t), hv = box('hvcC'), av = box('avcC'), v9 = box('vpcC'), a1 = box('av1C'), c = hv || av || v9 || a1; if (!c) continue;
    const x = u.subarray(c.a, c.z); let codec;
    if (av) codec = `avc1.${hex(x[1])}${hex(x[2])}${hex(x[3])}`;
    else if (v9) codec = `vp09.${two(x[4])}.${two(x[5])}.${two(x[6] >> 4)}`;
    else if (a1) codec = `av01.${x[1] >> 5}.${two(x[1] & 31)}${x[2] & 128 ? 'H' : 'M'}.${x[2] & 64 ? (x[2] & 32 ? 12 : 10) : two(8)}`;
    else {
      let flags = 0; for (let i = 0; i < 32; i++) if (d.getUint32(c.a + 2) >>> i & 1) flags |= 1 << (31 - i);
      const rest = [...x.subarray(6, 12)]; while (rest.length && !rest[rest.length - 1]) rest.pop();
      codec = `hvc1.${['', 'A', 'B', 'C'][x[1] >> 6]}${x[1] & 31}.${(flags >>> 0).toString(16)}.${x[1] & 32 ? 'H' : 'L'}${x[12]}${rest.map(b => '.' + b.toString(16)).join('')}`;
    }
    const conf = { codec, ...(hv || av ? { description: x } : {}), codedWidth: d.getUint16(e + 32), codedHeight: d.getUint16(e + 34) };
    const cl = box('colr'); if (cl && /^ncl[xc]$/.test(String.fromCharCode(...u.subarray(cl.a, cl.a + 4)))) {
      const [primaries, transfer, matrix] = [PRIMARIES, TRANSFER, MATRIX].map((t, i) => t[d.getUint16(cl.a + 4 + i * 2)]); if (primaries && transfer && matrix) conf.colorSpace = { primaries, transfer, matrix, fullRange: cl.z - cl.a > 10 && u[cl.a + 10] > 127 };
    }
    if (!(await VideoDecoder.isConfigSupported(conf).catch(() => null))?.supported) return null;
    const pa = box('pasp'), wide = pa && d.getUint32(pa.a + 4) ? d.getUint32(pa.a) / d.getUint32(pa.a + 4) || 1 : 1;
    const v1 = b => u[b.a] === 1, per = b => d.getUint32(b.a + (v1(b) ? 20 : 12)), scale = per(get(trak, 'mdia', 'mdhd')), edits = editsOf(d, get(trak, 'edts', 'elst'), per(top.find(b => b.type === 'mvhd')), scale);
    const media = t => { const e = edits.findLast(e => e.from <= t + 1e-6) || edits[0]; return (t - e.from + e.at) * scale; };
    // a phone films lying down and writes beside it how far to turn the picture
    const tk = get(trak, 'tkhd'), mx = tk.a + (v1(tk) ? 52 : 40), turn = Math.round(Math.atan2(d.getInt32(mx + 4), d.getInt32(mx)) / (Math.PI / 2));
    const n = d.getUint32(sz.a + 8), fixed = d.getUint32(sz.a + 4), size = i => fixed || d.getUint32(sz.a + 12 + i * 4), dts = new Float64Array(n), pts = new Float64Array(n), at = new Float64Array(n);
    for (let i = 0, k = 0, t = 0; k < d.getUint32(tt.a + 4) && i < n; k++) for (let j = d.getUint32(tt.a + 8 + k * 8), step = d.getUint32(tt.a + 12 + k * 8); j > 0 && i < n; j--, i++, t += step) dts[i] = pts[i] = t;
    if (ct) for (let i = 0, k = 0; k < d.getUint32(ct.a + 4) && i < n; k++) for (let j = d.getUint32(ct.a + 8 + k * 8), off = d.getInt32(ct.a + 12 + k * 8); j > 0 && i < n; j--, i++) pts[i] += off;
    for (let i = 0, k = 0, c = 0, nsc = d.getUint32(sc.a + 4), nco = d.getUint32(co.a + 4); c < nco && i < n; c++) {
      while (k + 1 < nsc && d.getUint32(sc.a + 8 + (k + 1) * 12) <= c + 1) k++;
      let o = co.type === 'co64' ? Number(d.getBigUint64(co.a + 8 + c * 8)) : d.getUint32(co.a + 8 + c * 4);
      for (let j = d.getUint32(sc.a + 12 + k * 12); j > 0 && i < n; j--, i++) { at[i] = o; o += size(i); }
    }
    const keys = ss ? Array.from({ length: d.getUint32(ss.a + 4) }, (_, i) => d.getUint32(ss.a + 8 + i * 4) - 1) : [...Array(n).keys()]; if (!keys.length) return null;
    return { conf, turn, wide, scale, edits, media, n, dts, pts, at, size, keys };
  }
  return null;
}
async function openFilm(blob) {
  const x = await filmIndex(blob); if (!x) return null;
  const { conf, turn, scale, media, n, dts, pts, at, size, keys } = x;
  const cv = document.createElement('canvas'), cx = cv.getContext('2d'); let dec = null, best = null, failed = null, want = 0;
  const close = () => { best?.close(); best = null; if (dec && dec.state !== 'closed') dec.close(); dec = null; cv.width = cv.height = 0; };
  return {
    close,
    async at(t) {
      const goal = media(t); want = goal / scale * 1e6; failed = null; best?.close(); best = null;
      const from = keys.findLast(k => pts[k] <= goal) ?? keys[0]; let to = from; while (to + 1 < n && dts[to + 1] <= goal && to - from < 300) to++;
      if (!dec || dec.state === 'closed') { dec = new VideoDecoder({ output: f => { if (!best || (f.timestamp <= want + 1000 && f.timestamp > best.timestamp)) { best?.close(); best = f; } else f.close(); }, error: e => { failed = e; } }); dec.configure(conf); }
      for (let i = from; i <= to && !failed; i++) {
        if (pts[i] < pts[from]) continue; // shown before the picture it starts from, and may lean on one that was not read
        dec.decode(new EncodedVideoChunk({ type: i === from ? 'key' : 'delta', timestamp: Math.round(pts[i] / scale * 1e6), data: await blob.slice(at[i], at[i] + size(i)).arrayBuffer() }));
        while (dec?.decodeQueueSize > 6 && !failed) await new Promise(r => setTimeout(r, 4)); // a few at a time: they are big
      }
      await Promise.race([dec.flush(), new Promise((_, no) => setTimeout(no, 8000, new Error('it took too long')))]).catch(e => { close(); throw failed || e; });
      if (!best) return null;
      // upright, and no bigger than anybody needs
      const W = best.displayWidth, H = best.displayHeight, k = Math.min(1, 1280 / Math.max(W, H)), side = turn % 2 !== 0, w = Math.round((side ? H : W) * k), h = Math.round((side ? W : H) * k);
      cv.width = w; cv.height = h; cx.translate(w / 2, h / 2); cx.rotate(turn * Math.PI / 2); cx.drawImage(best, -W * k / 2, -H * k / 2, W * k, H * k); best.close(); best = null;
      return { src: cv, w, h };
    },
  };
}
