// Opening the sound of a clip.
// Safari, and so every browser on an iPhone, refuses to decode the sound of a QuickTime file (.mov, what the iPhone
// camera records) though it plays it, and though it decodes the very same data in a file that says it is an MP4.
const chars = async (blob, a, b) => String.fromCharCode(...new Uint8Array(await blob.slice(a, b).arrayBuffer()));

// → AudioBuffer. ctx: makes the audio context to decode with. The clip itself is never changed.
export async function openSound(blob, ctx) {
  try { return await ctx().decodeAudioData(await blob.arrayBuffer()); }
  catch (e) {
    if (await chars(blob, 4, 12) !== 'ftypqt  ') throw e;
    return ctx().decodeAudioData(await new Blob([blob.slice(0, 8), 'mp42', blob.slice(12)]).arrayBuffer());
  }
}

// Is there a sound track in the file at all? → true, false, or null when this kind of file can't be told
export async function hasSound(blob) {
  const head = new DataView(await blob.slice(0, 12).arrayBuffer()); if (head.byteLength < 12) return null;
  if (head.getUint32(0) === 0x1A45DFA3) return /A_(OPUS|VORBIS|AAC|MPEG|PCM|FLAC|AC3)/.test(new TextDecoder('latin1').decode(await blob.slice(0, 65536).arrayBuffer())); // WebM
  for (let at = 0; at + 8 <= blob.size;) {
    const d = new DataView(await blob.slice(at, at + 16).arrayBuffer()), type = await chars(blob, at + 4, at + 8);
    let size = d.getUint32(0); if (size === 1 && d.byteLength === 16) size = Number(d.getBigUint64(8)); if (!size) size = blob.size - at;
    if (size < 8 || (!at && !['ftyp', 'moov', 'wide', 'mdat', 'free', 'skip'].includes(type))) return null;
    if (type === 'moov') return /hdlr[^]{8}soun/.test(new TextDecoder('latin1').decode(await blob.slice(at, at + size).arrayBuffer()));
    at += size;
  }
  return null;
}
