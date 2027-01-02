// Timeline interchange (DaVinci Resolve FCPXML, Premiere Pro XML, CMX3600 EDL, OpenTimelineIO) + video render
import { themeFonts } from './captions.js';
import { drawnReady } from './drawn.js';
import { canvasSize, clipsOn, end, timelineDuration, mediaOf, mediaStore, roleTrack } from './store.js';
import { slug, download, tc, bus, PHONE, SAFARI } from './util.js';
import { note, doing, crumb, clean } from './journal.js';
import { renderMusicWav } from './music.js';
import { Placed, STILL } from './sound.js';
import { keepAwake, onWoke } from './awake.js';
import { filmVideo } from './frames.js';

const x = s => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const plain = s => String(s || '').replace(/\*/g, '');
export const MUSIC_FILE = 'Zhorts_Music.wav';

// Which clips are exportable as media, and what to call them
function sceneText(c) { return c.type === 'scene' ? [c.scene.kicker, plain(c.scene.headline), c.scene.sub].filter(Boolean).join('\n') : c.text?.content || c.name; }
function mediaName(p, c) { return c.type === 'music' ? MUSIC_FILE : mediaOf(p, c.mediaId)?.name || c.name; }
function exportable(p) {
  // linked audio of a video clip is carried by the video clip itself
  const videoLinks = new Set(p.clips.filter(c => c.type === 'video' && c.linkId).map(c => c.linkId));
  return p.clips.filter(c => !(c.type === 'audio' && c.linkId && videoLinks.has(c.linkId)) && !c.disabled && (c.type !== 'music' || p.settings.music.on));
}

// ------------------------------------------------------------------ FCPXML 1.10 (DaVinci Resolve, Final Cut Pro)
export function toFCPXML(p) {
  const fps = p.settings.fps, { w, h } = canvasSize(p);
  const T = s => `${Math.round(s * fps)}/${fps}s`;
  const total = timelineDuration(p);
  const clips = exportable(p);
  const assets = new Map(); let rid = 3;
  const assetFor = c => {
    const key = c.type === 'music' ? 'music' : c.mediaId;
    if (!assets.has(key)) {
      const m = mediaOf(p, c.mediaId);
      const name = mediaName(p, c);
      const isImg = m?.type === 'image';
      const hasV = c.type === 'music' || m?.type === 'audio' ? 0 : 1;
      const hasA = c.type === 'music' || (m && m.hasAudio) ? 1 : 0;
      const dur = c.type === 'music' ? c.duration : isImg ? 0 : m?.duration || c.duration;
      assets.set(key, { id: 'r' + rid++, xml: (id) => `    <asset id="${id}" name="${x(name)}" start="0s" duration="${T(dur)}" hasVideo="${hasV}" hasAudio="${hasA}"${hasV ? ' format="r1"' : ''}${hasA ? ' audioSources="1" audioChannels="2" audioRate="48000"' : ''}>\n      <media-rep kind="original-media" src="file:///${encodeURI(name)}"/>\n    </asset>` });
    }
    return assets.get(key).id;
  };
  let tsN = 0;
  const vTracks = p.tracks.filter(t => t.kind === 'video'), aTracks = p.tracks.filter(t => t.kind === 'audio');
  const laneOf = c => { const vi = vTracks.findIndex(t => t.id === c.trackId); return vi >= 0 ? vi : -(aTracks.findIndex(t => t.id === c.trackId) + 1); };
  const el = (c, lane, offset, startAttr) => {
    const laneA = lane ? ` lane="${lane}"` : '';
    const name = x(plain(c.name));
    if (c.type === 'video' || c.type === 'image' || c.type === 'audio' || c.type === 'music') {
      const tf = c.transform || {};
      const adj = (c.type === 'video' || c.type === 'image') && (tf.scale !== 1 || tf.rotation) ? `\n              <adjust-transform scale="${tf.scale} ${tf.scale}" rotation="${tf.rotation || 0}"/>` : '';
      const vol = c.type === 'music' ? `\n              <adjust-volume amount="${(20 * Math.log10(Math.max(0.01, p.settings.music.volume ?? 0.6))).toFixed(1)}dB"/>` : '';
      return { open: `<asset-clip ref="${assetFor(c)}"${laneA} offset="${T(offset)}" name="${name}" start="${T(c.in || 0)}" duration="${T(c.duration)}" tcFormat="NDF"${c.type === 'audio' || c.type === 'music' ? ' audioRole="' + (c.type === 'music' ? 'music' : 'dialogue') + '"' : ''}>${adj}${vol}`, close: '</asset-clip>', start: c.in || 0 };
    }
    // scenes, titles and captions → Basic Title with the on-screen text
    const id = 'ts' + ++tsN;
    const size = c.type === 'caption' ? 64 : c.type === 'scene' ? 96 : (c.text?.size || 72);
    return {
      open: `<title ref="r2"${laneA} offset="${T(offset)}" name="${name}" start="${T(startAttr ?? 3600)}" duration="${T(c.duration)}">\n              <text>\n                <text-style ref="${id}">${x(sceneText(c))}</text-style>\n              </text>\n              <text-style-def id="${id}">\n                <text-style font="Helvetica" fontSize="${size}" fontFace="Bold" fontColor="1 1 1 1" alignment="center"/>\n              </text-style-def>`,
      close: '</title>', start: startAttr ?? 3600,
    };
  };
  // Primary storyline = V1 (with gaps); everything else is connected to whichever spine item it starts over
  const main = vTracks[0];
  const spine = []; let t = 0;
  for (const c of clipsOn(p, main.id).filter(c => clips.includes(c))) {
    if (c.start > t + 1e-4) spine.push({ gap: true, offset: t, dur: c.start - t, start: 0, kids: [] });
    spine.push({ c, offset: c.start, dur: c.duration, start: c.type === 'video' || c.type === 'image' ? c.in || 0 : 3600, kids: [] });
    t = end(c);
  }
  if (total > t + 1e-4) spine.push({ gap: true, offset: t, dur: total - t, start: 0, kids: [] });
  if (!spine.length) spine.push({ gap: true, offset: 0, dur: Math.max(1, total), start: 0, kids: [] });
  for (const c of clips) {
    if (c.trackId === main.id) continue;
    const host = spine.find(s => c.start >= s.offset - 1e-4 && c.start < s.offset + s.dur - 1e-4) || spine[spine.length - 1];
    host.kids.push(el(c, laneOf(c), host.start + (c.start - host.offset), 3600));
  }
  for (const m of p.markers) {
    const host = spine.find(s => m.t >= s.offset && m.t < s.offset + s.dur); if (!host) continue;
    host.kids.push({ open: `<marker start="${T(host.start + m.t - host.offset)}" duration="1/${fps}s" value="${x(m.name || 'Marker')}"/>`, close: '', self: true });
  }
  const body = spine.map(s => {
    const head = s.gap ? { open: `<gap name="Gap" offset="${T(s.offset)}" start="0s" duration="${T(s.dur)}">`, close: '</gap>' } : el(s.c, 0, s.offset, 3600);
    const kids = s.kids.map(k => `              ${k.open}${k.self ? '' : `\n              ${k.close}`}`).join('\n');
    return `            ${head.open}${kids ? '\n' + kids : ''}\n            ${head.close}`;
  }).join('\n');
  clips.forEach(c => (c.type === 'video' || c.type === 'image' || c.type === 'audio' || c.type === 'music') && assetFor(c));
  const assetXml = [...assets.values()].map(a => a.xml(a.id)).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.10">
  <resources>
    <format id="r1" name="Zhorts ${w}x${h}p${fps}" frameDuration="1/${fps}s" width="${w}" height="${h}" colorSpace="1-1-1 (Rec. 709)"/>
    <effect id="r2" name="Basic Title" uid=".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti"/>
${assetXml}
  </resources>
  <library>
    <event name="Zhorts">
      <project name="${x(p.name)}">
        <sequence format="r1" duration="${T(Math.max(total, 1 / fps))}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">
          <spine>
${body}
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
}

// ------------------------------------------------------------------ Premiere Pro / FCP7 XML (xmeml v4)
export function toXMEML(p) {
  const fps = p.settings.fps, { w, h } = canvasSize(p);
  const F = s => Math.round(s * fps);
  const rate = `<rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>`;
  const total = timelineDuration(p);
  const clips = exportable(p);
  const files = new Map(); let n = 0;
  const fileXml = c => {
    const key = c.type === 'music' ? 'music' : c.mediaId;
    const m = mediaOf(p, c.mediaId);
    if (files.has(key)) return `<file id="${files.get(key)}"/>`;
    const id = 'file-' + (files.size + 1); files.set(key, id);
    const name = mediaName(p, c);
    const dur = c.type === 'music' ? c.duration : m?.type === 'image' ? 0 : m?.duration || c.duration;
    const vid = c.type !== 'music' && m?.type !== 'audio' ? `<video><samplecharacteristics>${rate}<width>${m?.width || w}</width><height>${m?.height || h}</height></samplecharacteristics></video>` : '';
    const aud = c.type === 'music' || m?.hasAudio ? `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>` : '';
    return `<file id="${id}"><name>${x(name)}</name><pathurl>file://localhost/${encodeURI(name)}</pathurl>${rate}<duration>${F(dur)}</duration><media>${vid}${aud}</media></file>`;
  };
  const item = (c, kind) => {
    n++;
    const s = F(c.start), e = F(end(c)), i = F(c.in || 0), o = i + (e - s);
    if (c.type === 'scene' || c.type === 'title' || c.type === 'caption' || c.type === 'solid') {
      return `<generatoritem id="generator-${n}"><name>${x(plain(c.name))}</name><enabled>TRUE</enabled><duration>${e - s}</duration>${rate}<start>${s}</start><end>${e}</end><in>0</in><out>${e - s}</out><effect><name>Text</name><effectid>Text</effectid><effectcategory>Text</effectcategory><effecttype>generator</effecttype><mediatype>video</mediatype><parameter><parameterid>str</parameterid><name>Text</name><value>${x(sceneText(c))}</value></parameter><parameter><parameterid>fontsize</parameterid><name>Size</name><valuemin>0</valuemin><valuemax>1000</valuemax><value>${c.type === 'caption' ? 48 : 72}</value></parameter></effect></generatoritem>`;
    }
    const m = mediaOf(p, c.mediaId);
    const src = kind === 'audio' ? `<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>` : '';
    return `<clipitem id="clipitem-${n}"><name>${x(c.name)}</name><enabled>TRUE</enabled><duration>${F(c.type === 'music' ? c.duration : m?.duration || c.duration)}</duration>${rate}<start>${s}</start><end>${e}</end><in>${i}</in><out>${o}</out>${fileXml(c)}${src}</clipitem>`;
  };
  const vt = p.tracks.filter(t => t.kind === 'video').map(t => `<track>${clipsOn(p, t.id).filter(c => clips.includes(c)).map(c => item(c, 'video')).join('')}<enabled>TRUE</enabled><locked>FALSE</locked></track>`).join('\n');
  // audio carried by linked video clips goes on A1
  const aTracks = p.tracks.filter(t => t.kind === 'audio');
  const at = aTracks.map((t, ti) => {
    let list = clipsOn(p, t.id).filter(c => clips.includes(c));
    if (ti === 0) list = [...list, ...p.clips.filter(c => c.type === 'video' && c.linkId && mediaOf(p, c.mediaId)?.hasAudio)].sort((a, b) => a.start - b.start);
    return `<track>${list.map(c => item(c, 'audio')).join('')}<enabled>TRUE</enabled><locked>FALSE</locked></track>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
<sequence id="sequence-1">
<name>${x(p.name)}</name>
<duration>${F(total)}</duration>
${rate}
<timecode>${rate}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>
<media>
<video>
<format><samplecharacteristics>${rate}<width>${w}</width><height>${h}</height><anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></format>
${vt}
</video>
<audio>
<numOutputChannels>2</numOutputChannels>
<format><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></format>
${at}
</audio>
</media>
</sequence>
</xmeml>
`;
}

// ------------------------------------------------------------------ CMX3600 EDL (V1 + A1)
export function toEDL(p) {
  const fps = p.settings.fps;
  const lines = [`TITLE: ${plain(p.name).toUpperCase().slice(0, 60)}`, 'FCM: NON-DROP FRAME', ''];
  let n = 0;
  const ev = (c, chan) => {
    n++;
    const reel = c.type === 'video' || c.type === 'image' || c.type === 'audio' || c.type === 'music' ? 'AX' : 'BL';
    const si = c.in || 0;
    lines.push(`${String(n).padStart(3, '0')}  ${reel.padEnd(8)} ${chan.padEnd(5)} C        ${tc(si, fps)} ${tc(si + c.duration, fps)} ${tc(c.start, fps)} ${tc(end(c), fps)}`);
    if (reel === 'AX') lines.push(`* FROM CLIP NAME: ${mediaName(p, c)}`);
    else lines.push(`* GENERATED: ${plain(sceneText(c)).replace(/\n/g, ' / ')}`);
    if (c.transition?.type && c.transition.type !== 'cut') lines.push(`* ZHORTS TRANSITION: ${c.transition.type.toUpperCase()} ${c.transition.duration}s`);
    lines.push('');
  };
  const keep = new Set(exportable(p)); // like the other formats: no disabled clips, no music that is switched off
  const v1 = p.tracks.find(t => t.kind === 'video');
  clipsOn(p, v1.id).filter(c => keep.has(c)).forEach(c => ev(c, c.type === 'video' && c.linkId ? 'AA/V' : 'V'));
  const a1 = p.tracks.find(t => t.kind === 'audio');
  if (a1) clipsOn(p, a1.id).filter(c => !c.linkId && keep.has(c)).forEach(c => ev(c, 'AA'));
  return lines.join('\n');
}

// ------------------------------------------------------------------ OpenTimelineIO (.otio)
export function toOTIO(p) {
  const fps = p.settings.fps;
  const RT = s => ({ OTIO_SCHEMA: 'RationalTime.1', rate: fps, value: Math.round(s * fps) });
  const TR = (s, d) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: RT(s), duration: RT(d) });
  const clips = exportable(p);
  const track = t => {
    const kids = []; let cur = 0;
    for (const c of clipsOn(p, t.id).filter(c => clips.includes(c))) {
      if (c.start > cur + 1e-4) kids.push({ OTIO_SCHEMA: 'Gap.1', name: '', source_range: TR(0, c.start - cur), effects: [], markers: [], metadata: {} });
      const media = c.type === 'video' || c.type === 'image' || c.type === 'audio' || c.type === 'music';
      const ref = media
        ? { OTIO_SCHEMA: 'ExternalReference.1', target_url: 'file:///' + encodeURI(mediaName(p, c)), available_range: null, metadata: {}, name: mediaName(p, c) }
        : { OTIO_SCHEMA: 'GeneratorReference.1', generator_kind: c.type === 'scene' ? 'ZhortsScene' : 'Text', parameters: { text: sceneText(c) }, available_range: TR(0, c.duration), metadata: {}, name: c.type };
      kids.push({ OTIO_SCHEMA: 'Clip.2', name: plain(c.name), source_range: TR(c.in || 0, c.duration), media_references: { DEFAULT_MEDIA: ref }, active_media_reference_key: 'DEFAULT_MEDIA', effects: [], markers: [], enabled: true, metadata: { zhorts: { type: c.type, transform: c.transform, color: c.color, transition: c.transition, scene: c.scene || null, text: c.text || null } } });
      cur = end(c);
    }
    return { OTIO_SCHEMA: 'Track.1', name: t.name, kind: t.kind === 'video' ? 'Video' : 'Audio', source_range: null, effects: [], markers: [], enabled: true, metadata: {}, children: kids };
  };
  return JSON.stringify({
    OTIO_SCHEMA: 'Timeline.1', name: p.name, global_start_time: null, metadata: { zhorts: { settings: p.settings } },
    tracks: { OTIO_SCHEMA: 'Stack.1', name: 'tracks', source_range: null, effects: [], markers: p.markers.map(m => ({ OTIO_SCHEMA: 'Marker.2', name: m.name, marked_range: TR(m.t, 0), color: 'RED', metadata: {} })), enabled: true, metadata: {}, children: p.tracks.map(track) },
  }, null, 2);
}

export const FORMATS = {
  resolve: { label: 'DaVinci Resolve', ext: 'fcpxml', fn: toFCPXML, hint: 'File → Import → Timeline… (FCPXML)' },
  premiere: { label: 'Premiere Pro', ext: 'xml', fn: toXMEML, hint: 'File → Import… (Final Cut Pro XML)' },
  edl: { label: 'EDL (CMX3600)', ext: 'edl', fn: toEDL, hint: 'Any NLE — video track 1 + audio' },
  otio: { label: 'OpenTimelineIO', ext: 'otio', fn: toOTIO, hint: 'Resolve 18.5+, Avid, Hiero, Nuke Studio' },
};

export function exportTimeline(p, kind) {
  const f = FORMATS[kind];
  download(`${slug(p.name)}.${f.ext}`, f.fn(p), 'application/xml'); bus.emit('exported', p);
}
export async function exportMusic(p) {
  const mc = p.clips.find(c => c.type === 'music');
  if (!mc) throw new Error('No music on the timeline');
  const blob = await renderMusicWav(p.settings.music, mc.duration);
  download(MUSIC_FILE, blob);
}
export function exportProjectFile(p) {
  const copy = JSON.parse(JSON.stringify(p)); copy.chat.forEach(m => delete m.version);
  download(`${slug(p.name)}.zhorts.json`, JSON.stringify(copy, null, 2), 'application/json');
}

// ------------------------------------------------------------------ render
// The video is made picture by picture (js/frames.js), so the file is right on every computer however slow it is. Where that can't be
// done (an old browser, a clip that can't be read that way), it is recorded while it plays.
// onWay('film' | 'live'): how it is made, known before the first onProgress · onAgain(why): it starts from the beginning again
// → { done: a promise of { blob, ext, late: seconds that show a wrong picture, because the computer was too slow }, cancel() }
const MARK = 'zhorts.film', WEEK = 7 * 864e5; // on a phone: an export is being made. Still there at the next one: the page ran out of memory over it
const mark = on => { if (!PHONE) return; try { if (on) localStorage.setItem(MARK, Date.now()); else localStorage.removeItem(MARK); } catch { /* no storage here */ } };
const fell = () => { try { return PHONE && Date.now() - (+localStorage.getItem(MARK) || 0) < WEEK; } catch { return false; } };
// An iPhone or iPad records: there every picture that is drawn stays in memory for seconds (1 GB and more of them), and the page would be reloaded
export const canFilm = () => !(PHONE && SAFARI) && ['VideoEncoder', 'VideoDecoder', 'AudioEncoder', 'AudioDecoder', 'OfflineAudioContext'].every(k => window[k]);
export const makes = () => (canFilm() || pickMime().includes('mp4') ? 'MP4' : 'WebM');
export function renderVideo(engine, { onWay, onAgain, ...o } = {}) {
  const not = !canFilm() ? PHONE && SAFARI ? 'an iPhone or iPad' : 'not in this browser' : fell() ? 'the page crashed over the last one' : '';
  let job = null, off = false; engine.ensureAudio(); // within the click: later a phone would not let a recording have its sound
  const live = why => { onWay?.('live'); job = recordVideo(engine, { ...o, onAgain, why }); return job.done; };
  const done = not ? live(not) : film(engine, { ...o, onAgain, started: j => { job = j; if (off) j.cancel(); } }, onWay).catch(e => { if (off || !e.live) throw e; return live(e.live); });
  return { done, cancel: () => { off = true; job?.cancel(); } };
}
async function film(engine, { scale = 1, bitrate = 12e6, onProgress, onAgain, started }, onWay) {
  const p = engine.p, size = engine.scale, at = engine.t, since = Date.now(), release = keepAwake(), over = doing('export'), fails = []; let slept = 0, woke = false;
  const offWoke = onWoke(() => { woke = true; }), gone = () => mark(false); addEventListener('pagehide', gone); mark(true);
  const told = (how, more, level) => note('export', { how, way: 'film', secs: Math.round(engine.duration()), took: Math.round((Date.now() - since) / 1000), ...more, scale, ...(slept ? { slept } : {}), ...(fails.length ? { fails } : {}) }, level || (fails.length ? 'warn' : 'info'), { p: p.id });
  const back = () => { mark(false); removeEventListener('pagehide', gone); offWoke(); release(); over(); if (engine.p === p) { engine.resize(size); engine.refresh(); engine.seek(at); } };
  engine.pause(); engine.rate = 1; engine.loop = false; engine.live.rest(); engine.resize(scale); onWay?.('film');
  for (;;) {
    woke = false; const job = filmVideo(engine, { bitrate, soft: fails.length > 0, onProgress }); started(job);
    try { const { blob } = await job.done; told('done', { mb: +(blob.size / 1e6).toFixed(1), type: blob.type }); back(); bus.emit('exported', p); return { blob, ext: 'mp4', late: 0 }; }
    catch (e) {
      if (e.message === 'cancelled') { told('cancelled'); back(); throw e; }
      if (woke && slept++ < 5) { onAgain?.('sleep'); continue; } // a sleep can take the decoders away: that is no reason to give up
      fails.push(clean(`${e.name}: ${e.message}`)); crumb(`export: ${fails.at(-1)}`);
      if (!e.never && fails.length < 2) continue; // once more, without the graphics card
      if (!e.never) told('not this way', {}, 'warn'); back(); throw Object.assign(e, { live: fails.join(' · ') });
    }
  }
}

// ------------------------------------------------------------------ … recorded while it plays (MediaRecorder)
export function pickMime() {
  const c = ['video/mp4;codecs=avc3.640028,mp4a.40.2', 'video/mp4;codecs=avc3.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return c.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || 'video/webm';
}
// Chrome labels its H.264 "avc3", which QuickTime, iPhones and Final Cut refuse to open. The header already carries
// everything the common "avc1" label needs, so relabel it (only in the header, the first few kB).
async function appleLabel(blob) {
  const n = Math.min(blob.size, 4096), b = new Uint8Array(await blob.slice(0, n).arrayBuffer()); let hit = false;
  const has = s => { for (let i = 0; i + 4 <= n; i++) if (b[i] === s.charCodeAt(0) && b[i + 1] === s.charCodeAt(1) && b[i + 2] === s.charCodeAt(2) && b[i + 3] === s.charCodeAt(3)) return true; return false; };
  if (!has('avcC')) return blob;
  for (let i = 0; i + 4 <= n; i++) if (b[i] === 97 && b[i + 1] === 118 && b[i + 2] === 99 && b[i + 3] === 51) { b[i + 3] = 49; hit = true; }
  return hit ? new Blob([b, blob.slice(n)], { type: blob.type }) : blob;
}
// Records the video while it plays, so a phone that sleeps in the middle leaves a hole in it, and so does a sound card that stops for a
// moment (a call, headphones gone): then it is recorded again from the start (onAgain, with 'sleep' or 'sound').
// The browser can also end the recording by itself, when its graphics process starts anew or the encoder fails. What there is by then is
// only the beginning of the video, so it is never handed over: once more from the start ('stopped'), and after RETRIES times it is an error.
// The clock starts a moment before the video (LEAD): by the time it begins, the sound card, the first player and the recorder are all under way.
const LEAD = 0.35, JOIN = 0.1, RETRIES = 2;
function recordVideo(engine, { scale = 1, bitrate = 12e6, onProgress, onAgain, why: not } = {}) {
  let cancel;
  const done = new Promise((resolve, reject) => {
    const p = engine.p, prevScale = engine.scale, fps = p.settings.fps;
    engine.pause(); engine.rate = 1; engine.resize(scale); engine.ensureAudio(); engine.unlock(); engine.loop = false; engine.live.rest();
    const sound = engine.placed = new Placed(engine.ac, id => mediaStore.get(id), id => engine.trackGain(id));
    sound.look(p.clips.filter(c => c.type === 'audio'), id => mediaOf(p, id)?.duration || Infinity);
    let stream; const capture = () => { stream?.getVideoTracks().forEach(t => t.stop()); stream = engine.canvas.captureStream(fps); engine.recordDest.stream.getAudioTracks().forEach(t => stream.addTrack(t)); };
    capture();
    const mimeType = pickMime();
    let rec, chunks, joined, whole = false, closed = false, run = 0, fails = 0, why, missed = 0, last = 0, wrong = 0; const stops = [], release = keepAwake(), over = doing('export'), since = Date.now();
    const told = (how, size, level = stops.length || wrong > 1 ? 'warn' : 'info') => { over(); note('export', { how, way: 'live', not, secs: Math.round(engine.duration()), took: Math.round((Date.now() - since) / 1000), ...(size ? { mb: +(size / 1e6).toFixed(1) } : {}), type: mimeType, scale, ...(run > 1 ? { starts: run } : {}), ...(wrong > 0.2 ? { late: +wrong.toFixed(1) } : {}), ...(stops.length ? { stops, why } : {}) }, level, { p: p.id }); };
    const off = engine.onTime(t => {
      if (engine.playing && cuts < 3 && (ran ? sound.still > STILL : sound.runs())) { cuts++; ran = true; return again('sound'); } // it stopped, or has only now begun
      if (engine.playing) join(engine.t); if (joined && engine.missed !== missed) wrong += Math.max(0, t - last); missed = engine.missed; last = t; // a player was not there in time: a still or an older picture is in the file
      onProgress?.(t / Math.max(0.01, engine.duration()));
    });
    const finish = error => { closed = true; off(); offWoke(); release(); engine.onEnded = engine.placed = null; engine.resize(prevScale); engine.refresh(); if (error) reject(new Error(error)); };
    const stopped = async () => { const size = chunks.reduce((n, b) => n + b.size, 0); if (!whole || !size) return lost(whole ? 'the file is empty' : 'stopped by the browser'); told('done', size); finish(); resolve({ blob: await appleLabel(new Blob(chunks, { type: mimeType.split(';')[0] })), ext: mimeType.includes('mp4') ? 'mp4' : 'webm', late: wrong }); bus.emit('exported', p); };
    const drop = () => { engine.onEnded = null; engine.pause(); if (!rec) return; rec.onstop = rec.onerror = rec.ondataavailable = null; try { rec.stop(); } catch {} };
    cancel = () => { if (closed) return; told('cancelled'); drop(); finish('cancelled'); };
    const again = reason => { drop(); if (reason === 'stopped') capture(); onAgain?.(reason); start(); }, offWoke = onWoke(() => { fails = 0; again('sleep'); }); // a sleep can stop the recorder too: that is no reason to give up
    // The recorder is gone before the video was over. e: what the browser says about it
    const lost = e => {
      why = clean(e.name ? `${e.name} ${e.message}` : e); stops.push(+Math.max(0, engine.t).toFixed(1)); crumb(`export stopped at ${stops.at(-1)} s: ${why}`);
      if (fails++ < RETRIES) return again('stopped');
      drop(); told('failed', 0, 'error'); finish('The browser stopped the export before the end. Reload the page and try again.');
    };
    // start only once the opening shot is decoded and parked on its frame, so the file never opens on black
    let t0 = 0, late = 0, cuts = 0, ran = false, faces = false, drawn = 0; themeFonts(p.settings.captions?.style).then(() => { faces = true; }); // and with the subtitle's own fonts
    const ready = () => faces && drawnReady(engine.p.clips, 0) && engine.p.clips.every(c => {
      if (c.disabled || c.start > 0.01 || (c.type !== 'video' && !(c.type === 'graphic' && c.mediaId))) return true;
      const el = engine.els[c.id]?.el; return !el || el.tagName !== 'VIDEO' || (el.readyState >= 2 && !el.seeking && opens(el, c.in || 0));
    });
    // In Safari's engine a player that was used before can say it has arrived and still hand over its last picture, until it plays. So it
    // has to report which one it shows (proof), and is moved a hair again if that is not the first of the video.
    const proof = new Map(), opens = (el, at) => {
      if (!el.requestVideoFrameCallback) return true;
      const q = proof.get(el) || { tries: 0, asked: -1e9 }; proof.set(el, q);
      if (q.shows != null && Math.abs(q.shows - at) < 0.07) return true;
      if (performance.now() - q.asked < 350) return false;
      if (q.tries++ > 3) return true;
      q.asked = performance.now(); el.requestVideoFrameCallback((_, m) => { q.shows = m.mediaTime; }); el.currentTime = at + 0.002 * (q.tries % 2); return false;
    };
    const begin = me => {
      if (closed || me !== run) return;
      const waited = performance.now() - t0, read = sound.ready(), runs = sound.runs(), there = ready(); if (!runs) engine.ensureAudio();
      engine.draw(); drawn = there ? drawn + 1 : 0; // in Safari a player that has just been moved can still give its last picture: the recorder would open on it
      if (waited < 400 || (drawn < 3 && waited < 6000) || (!read && waited < 20000) || (!runs && (ran || waited < 6000))) return setTimeout(begin, 50, me); // a sound card that has run will run again
      ran ||= runs;
      if (p.clips.every(c => c.type !== 'audio' || c.disabled || sound.has(c))) for (const [id] of engine.players('AUDIO')) engine.close(id); // not needed now, and a phone has little memory
      engine.onEnded = () => { if (rec.state === 'inactive') return lost('stopped by the browser'); whole = true; setTimeout(() => rec.state !== 'inactive' && rec.stop(), 150); };
      if (rec.state === 'inactive') { try { rec.start(250); rec.pause(); } catch (e) { return lost(e); } }
      engine.play(LEAD);
    };
    // The recorder comes in just before the video begins. If the page was held up at that very moment, the beginning would be missing: then once more.
    const join = t => {
      if (joined || t < -JOIN) return;
      if (t > -0.02 && late++ < 5) { engine.onEnded = null; engine.pause(); engine.seek(0); t0 = performance.now(); drawn = 0; proof.clear(); return begin(++run); }
      joined = true; if (rec.state === 'paused') rec.resume(); // or it is gone, and lost() is on its way
    };
    function start() {
      const parts = chunks = []; joined = whole = false; wrong = 0;
      try { rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrate, audioBitsPerSecond: 192000 }); } catch (e) { return lost(e); }
      rec.ondataavailable = e => e.data.size && parts.push(e.data); rec.onstop = stopped; rec.onerror = e => lost(e.error || 'recorder error');
      engine.ensureAudio(); engine.seek(0); t0 = performance.now(); drawn = 0; proof.clear(); begin(++run);
    }
    start();
  });
  return { done, cancel: () => cancel?.() };
}
