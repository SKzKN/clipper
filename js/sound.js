// Opening the sound of a clip.
// Safari, and so every browser on an iPhone, won't decode the sound of a video straight from the camera (.mov), and
// reading a whole video into memory for it is too much for a phone. So the sound alone is copied out of the file: its
// AAC frames, each with the small ADTS header that makes them a sound file any browser opens.
const chars = async (blob, a, b) => String.fromCharCode(...new Uint8Array(await blob.slice(a, b).arrayBuffer()));

// → AudioBuffer. ctx: makes the audio context to decode with. The clip itself is never changed.
export async function openSound(blob, ctx) {
  const whole = async () => ctx().decodeAudioData(await blob.arrayBuffer());
  const alone = async () => {
    const s = await soundOnly(blob); if (!s) throw new Error('no AAC sound found');
    const b = await ctx().decodeAudioData(s.data.buffer);
    // the encoder starts with a moment of silence that the video skips; without this the words would come late
    const drop = Math.round(Math.min(s.skip, Math.max(0, b.duration - s.length)) * b.sampleRate); if (!drop) return b;
    const out = new AudioBuffer({ length: b.length - drop, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
    for (let c = 0; c < b.numberOfChannels; c++) out.copyToChannel(b.getChannelData(c).subarray(drop), c);
    return out;
  };
  const renamed = async () => ctx().decodeAudioData(await new Blob([blob.slice(0, 8), 'mp42', blob.slice(12)]).arrayBuffer());
  const camera = await chars(blob, 4, 12) === 'ftypqt  ', why = [];
  for (const [name, open] of camera ? [['alone', alone], ['whole', whole], ['renamed', renamed]] : [['whole', whole], ['alone', alone]]) {
    try { return await open(); } catch (e) { why.push(`${name}: ${e?.name || ''} ${e?.message || e}`); }
  }
  throw new Error(why.join(' · ').slice(0, 400));
}

// The boxes an MP4 or MOV is made of
export function boxes(d, a, z) {
  const out = [];
  for (let o = a; o + 8 <= z;) {
    let size = d.getUint32(o), head = 8; if (size === 1 && o + 16 <= z) { size = Number(d.getBigUint64(o + 8)); head = 16; } if (!size) size = z - o;
    if (size < head) break;
    out.push({ type: String.fromCharCode(d.getUint8(o + 4), d.getUint8(o + 5), d.getUint8(o + 6), d.getUint8(o + 7)), a: o + head, z: Math.min(z, o + size) }); o += size;
  }
  return out;
}
// where the index of the file is → { at, size } or null
export async function findMoov(blob) {
  for (let at = 0; at + 8 <= blob.size;) {
    const d = new DataView(await blob.slice(at, at + 16).arrayBuffer()), type = await chars(blob, at + 4, at + 8);
    let size = d.getUint32(0); if (size === 1 && d.byteLength === 16) size = Number(d.getBigUint64(8)); if (!size) size = blob.size - at;
    if (size < 8 || (!at && !['ftyp', 'moov', 'wide', 'mdat', 'free', 'skip'].includes(type))) return null;
    if (type === 'moov') return { at, size };
    at += size;
  }
  return null;
}
// The first AAC track of the file → { data: Uint8Array, skip, length } (seconds), or null. Only that track is read.
export async function soundOnly(blob) {
  const m = await findMoov(blob); if (!m) return null;
  const buf = await blob.slice(m.at, m.at + m.size).arrayBuffer(), d = new DataView(buf), u = new Uint8Array(buf);
  const get = (b, ...path) => path.reduce((x, t) => x && boxes(d, x.a, x.z).find(k => k.type === t), b);
  for (const trak of boxes(d, 8, buf.byteLength).filter(b => b.type === 'trak')) {
    const h = get(trak, 'mdia', 'hdlr'); if (!h || d.getUint32(h.a + 8) !== 0x736F756E) continue; // 'soun'
    const st = get(trak, 'mdia', 'minf', 'stbl'), [sd, sz, sc] = ['stsd', 'stsz', 'stsc'].map(t => get(st, t)), co = get(st, 'stco') || get(st, 'co64');
    if (!sd || !sz || !sc || !co || d.getUint32(sd.a + 12) !== 0x6D703461) continue; // 'mp4a'
    // the two bytes that say which AAC it is: in esds, descriptor 3 > 4 > 5
    let e = sd.a; while (e < sd.z && d.getUint32(e) !== 0x65736473) e++; if (e + 12 > sd.z) continue;
    e += 8; const tag = () => { const t = u[e++]; while (u[e] & 128) e++; e++; return t; };
    if (tag() !== 3) continue; e += 3; if (tag() !== 4) continue; e += 13; if (tag() !== 5) continue;
    const type = u[e] >> 3, rate = (u[e] & 7) << 1 | u[e + 1] >> 7, ch = u[e + 1] >> 3 & 15; if (type < 1 || type > 4 || rate > 12 || !ch || ch > 7) continue;
    const n = d.getUint32(sz.a + 8), fixed = d.getUint32(sz.a + 4), nsc = d.getUint32(sc.a + 4), nco = d.getUint32(co.a + 4), size = i => fixed || d.getUint32(sz.a + 12 + i * 4);
    let total = 0; for (let i = 0; i < n; i++) total += size(i) + 7;
    const data = new Uint8Array(total); let i = 0, k = 0, w = 0;
    for (let c = 0; c < nco && i < n; c++) {
      while (k + 1 < nsc && d.getUint32(sc.a + 8 + (k + 1) * 12) <= c + 1) k++;
      const o = co.type === 'co64' ? Number(d.getBigUint64(co.a + 8 + c * 8)) : d.getUint32(co.a + 8 + c * 4), to = Math.min(n, i + d.getUint32(sc.a + 12 + k * 12));
      let len = 0; for (let j = i; j < to; j++) len += size(j);
      const chunk = new Uint8Array(await blob.slice(o, o + len).arrayBuffer());
      for (let r = 0; i < to; i++) {
        const s = size(i), l = s + 7; data.set([255, 241, (type - 1) << 6 | rate << 2 | ch >> 2, (ch & 3) << 6 | l >> 11, l >> 3 & 255, (l & 7) << 5 | 31, 252], w);
        data.set(chunk.subarray(r, r + s), w + 7); r += s; w += l;
      }
    }
    if (!w) continue;
    const mh = get(trak, 'mdia', 'mdhd'), long = u[mh.a] === 1, scale = d.getUint32(mh.a + (long ? 20 : 12)), all = (long ? Number(d.getBigUint64(mh.a + 24)) : d.getUint32(mh.a + 16)) / scale;
    const el = get(trak, 'edts', 'elst'), start = el && u[el.a] === 0 && d.getUint32(el.a + 4) === 1 ? d.getInt32(el.a + 12) : 0, skip = start > 0 ? start / scale : 0;
    return { data, skip, length: all - skip };
  }
  return null;
}

// Is there a sound track in the file at all? → true, false, or null when this kind of file can't be told
export async function hasSound(blob) {
  const head = new DataView(await blob.slice(0, 12).arrayBuffer()); if (head.byteLength < 12) return null;
  if (head.getUint32(0) === 0x1A45DFA3) return /A_(OPUS|VORBIS|AAC|MPEG|PCM|FLAC|AC3)/.test(new TextDecoder('latin1').decode(await blob.slice(0, 65536).arrayBuffer())); // WebM
  const m = await findMoov(blob); if (!m) return null;
  return /hdlr[^]{8}soun/.test(new TextDecoder('latin1').decode(await blob.slice(m.at, m.at + m.size).arrayBuffer()));
}
