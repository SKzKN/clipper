// Connect YouTube: a creator signs in with Google so Zhorts can list their uploads and read the captions of their own videos.
// Everything runs in the browser with Google Identity Services (a short-lived access token, no refresh token, nothing stored
// on the Zhorts server). YouTube gives no app a way to download the video itself, so the creator still adds their file;
// with the captions in hand that file needs no transcription, and a draft can start from what was really said.
//
// Setup (once, in Google Cloud): enable "YouTube Data API v3", create an OAuth client of type "Web application" with
// the site's origins (https://zhorts.pro, http://localhost:5178), and put its client id in YOUTUBE_CLIENT_ID (js/config.js).
// Quota: captions.download costs 200 units and captions.list 50 of the default 10,000 a day (about 40 videos a day).
import { YOUTUBE_CLIENT_ID } from './config.js';

// youtube.force-ssl is the narrowest scope that allows captions.download; it also covers reading the channel's uploads.
const SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl';
const API = 'https://www.googleapis.com/youtube/v3';
const KEY = 'zhorts.youtube'; // { token, exp, channel } in sessionStorage: gone when the tab closes

export const youtubeConnectAvailable = () => !!YOUTUBE_CLIENT_ID;

let state = null;
try { state = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch {}
const save = () => { if (state) sessionStorage.setItem(KEY, JSON.stringify(state)); else sessionStorage.removeItem(KEY); };
const listeners = new Set();
const emit = () => listeners.forEach(f => { try { f(connection()); } catch {} });
export const onYouTubeChange = f => { listeners.add(f); return () => listeners.delete(f); };

// The connected channel ({ id, title, thumb }) while the token is still good, else null.
export function connection() {
  if (state && state.exp > Date.now() + 30e3) return state.channel;
  return null;
}

let gis;
function loadGIS() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return gis ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => { gis = null; rej(new Error('Couldn’t reach Google. Check your connection and try again.')); };
    document.head.appendChild(s);
  });
}

// Opens Google's consent window (call from a click). Resolves with the channel, or throws if the person cancels.
export async function connectYouTube() {
  if (!YOUTUBE_CLIENT_ID) throw new Error('Connecting YouTube isn’t set up yet.');
  await loadGIS();
  const tok = await new Promise((res, rej) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: YOUTUBE_CLIENT_ID, scope: SCOPE,
      callback: r => (r.error ? rej(new Error(r.error === 'access_denied' ? 'YouTube wasn’t connected.' : r.error_description || r.error)) : res(r)),
      error_callback: e => rej(new Error(e?.type === 'popup_closed' ? 'YouTube wasn’t connected.' : e?.message || 'Google sign-in failed.')),
    });
    client.requestAccessToken({ prompt: state?.channel ? '' : 'consent' });
  });
  if (!window.google.accounts.oauth2.hasGrantedAllScopes(tok, SCOPE)) throw new Error('Zhorts needs access to your YouTube captions to connect. Tick the box on Google’s screen and try again.');
  state = { token: tok.access_token, exp: Date.now() + (tok.expires_in || 3600) * 1000, channel: null };
  const ch = (await api('channels', { part: 'snippet,contentDetails', mine: 'true' })).items?.[0];
  if (!ch) { state = null; save(); throw new Error('This Google account has no YouTube channel.'); }
  state.channel = { id: ch.id, title: ch.snippet.title, thumb: ch.snippet.thumbnails?.default?.url || '', uploads: ch.contentDetails?.relatedPlaylists?.uploads || '' };
  save(); emit();
  return state.channel;
}

export function disconnectYouTube() {
  const t = state?.token;
  state = null; save(); captionCache.clear(); emit();
  if (t && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(t, () => {});
}

async function api(path, params = {}, { text = false } = {}) {
  if (!connection() && !(state?.token && !state.channel)) throw Object.assign(new Error('Your YouTube connection expired. Connect again.'), { code: 'expired' });
  const r = await fetch(`${API}/${path}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${state.token}` } });
  if (r.status === 401) { state = null; save(); emit(); throw Object.assign(new Error('Your YouTube connection expired. Connect again.'), { code: 'expired' }); }
  if (!r.ok) {
    let reason = '', msg = '';
    try { const j = await r.json(); reason = j.error?.errors?.[0]?.reason || ''; msg = j.error?.message || ''; } catch {}
    throw Object.assign(new Error(msg || `YouTube answered ${r.status}`), { status: r.status, reason });
  }
  return text ? r.text() : r.json();
}

// ISO 8601 duration (PT1H2M3S) -> seconds
export const isoSeconds = d => { const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(d || ''); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; };

// The channel's latest uploads, newest first, leaving out Shorts (a minute or less): [{ id, title, thumb, seconds, published }]
export async function myVideos(max = 12) {
  const ch = connection(); if (!ch?.uploads) return [];
  const list = await api('playlistItems', { part: 'contentDetails', playlistId: ch.uploads, maxResults: 30 });
  const ids = (list.items || []).map(i => i.contentDetails.videoId);
  if (!ids.length) return [];
  const v = await api('videos', { part: 'snippet,contentDetails', id: ids.join(',') });
  const byId = new Map((v.items || []).map(x => [x.id, x]));
  return ids.map(id => byId.get(id)).filter(Boolean)
    .map(x => ({ id: x.id, title: x.snippet.title, thumb: x.snippet.thumbnails?.medium?.url || `https://i.ytimg.com/vi/${x.id}/mqdefault.jpg`, seconds: isoSeconds(x.contentDetails.duration), published: x.snippet.publishedAt, lang: x.snippet.defaultAudioLanguage || x.snippet.defaultLanguage || '' }))
    .filter(x => x.seconds > 61).slice(0, max);
}

// The captions of one of the creator's videos, as transcript segments.
// Resolves { ok: true, lang, kind: 'standard'|'asr', name, seconds, segments } or { ok: false, why: 'none'|'not_owner'|'expired'|'error', message }.
const captionCache = new Map();
export function videoCaptions(videoId) {
  if (!captionCache.has(videoId)) captionCache.set(videoId, fetchCaptions(videoId).then(r => { if (!r.ok && r.why !== 'none' && r.why !== 'not_owner') captionCache.delete(videoId); return r; }));
  return captionCache.get(videoId);
}
async function fetchCaptions(videoId) {
  try {
    const v = (await api('videos', { part: 'snippet,contentDetails', id: videoId })).items?.[0];
    if (!v) return { ok: false, why: 'error', message: 'Video not found.' };
    if (v.snippet.channelId !== connection()?.id) return { ok: false, why: 'not_owner', message: 'This video is on another channel, so Zhorts will listen to your file instead.' };
    const tracks = ((await api('captions', { part: 'snippet', videoId })).items || []).filter(t => t.snippet.status !== 'failed' && !t.snippet.isDraft);
    const track = pickTrack(tracks, v.snippet.defaultAudioLanguage || v.snippet.defaultLanguage || '');
    if (!track) return { ok: false, why: 'none', message: 'This video has no captions yet, so Zhorts will listen to your file instead.' };
    const srt = await api(`captions/${encodeURIComponent(track.id)}`, { tfmt: 'srt' }, { text: true });
    const segments = parseCaptions(srt);
    if (!segments.length) return { ok: false, why: 'none', message: 'The captions on this video are empty.' };
    return { ok: true, lang: track.snippet.language, kind: track.snippet.trackKind === 'asr' ? 'asr' : 'standard', name: track.snippet.name || '', seconds: isoSeconds(v.contentDetails.duration), segments };
  } catch (e) {
    if (e.code === 'expired') return { ok: false, why: 'expired', message: e.message };
    if (e.status === 403) return { ok: false, why: 'not_owner', message: 'YouTube only shares captions with the channel that owns the video, so Zhorts will listen to your file instead.' };
    return { ok: false, why: 'error', message: e.message };
  }
}
// The track in the spoken language: the creator's own (standard) captions first, then YouTube's automatic ones.
// A standard track in another language is a translation, whose lines don't follow the speech, so it is used only when nothing says what is spoken.
export function pickTrack(tracks, audioLang) {
  const base = l => String(l || '').toLowerCase().split(/[-_]/)[0];
  const asr = tracks.find(t => t.snippet.trackKind === 'asr');
  const spoken = base(asr?.snippet.language || audioLang);
  const std = tracks.filter(t => t.snippet.trackKind !== 'asr');
  if (spoken) return std.find(t => base(t.snippet.language) === spoken) || asr || null;
  return std[0] || null;
}

// SRT or WebVTT -> [{ start, end, text }], with tags removed and the rolling repeats of automatic captions folded away.
export function parseCaptions(src) {
  const t = s => { const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/.exec(s); return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0') / 1000 : NaN; };
  const out = [];
  for (const block of String(src).replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const i = lines.findIndex(l => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const start = t(a), end = t(b);
    const text = lines.slice(i + 1).join(' ').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, '\'').replace(/&quot;/g, '"').replace(/\[[^\]]*\]|\([^)]*(?:music|applause|laughter)[^)]*\)/gi, '').replace(/\s+/g, ' ').trim();
    if (!text || !(end > start)) continue;
    const prev = out[out.length - 1];
    if (prev && text === prev.text) { prev.end = Math.max(prev.end, end); continue; }
    if (prev && text.startsWith(prev.text + ' ') && start < prev.end + 0.05) { // a rolling line: keep only what is new
      const rest = text.slice(prev.text.length + 1);
      prev.end = Math.min(prev.end, start) || prev.end;
      out.push({ start: +start.toFixed(2), end: +end.toFixed(2), text: rest });
      continue;
    }
    if (prev && prev.end > start) prev.end = +start.toFixed(2); // overlapping cues: the earlier one ends where the next begins
    out.push({ start: +start.toFixed(2), end: +end.toFixed(2), text });
  }
  return out.filter(s => s.end - s.start > 0.05);
}

// m.transcript built from a video's captions (same shape as transcribe.js makes).
export function transcriptFromCaptions(c, speechLangs) {
  const base = String(c.lang || '').toLowerCase().split(/[-_]/)[0];
  const segments = c.segments.map(s => ({ ...s }));
  return {
    status: 'done', lang: speechLangs[base] ? base : 'auto', engine: 'youtube', kind: c.kind,
    segments, text: segments.map(s => s.text).join(' '),
    seconds: +segments.reduce((n, s) => n + s.end - s.start, 0).toFixed(1), credits: 0, at: Date.now(),
    // the creator's own captions are already punctuated and spelled; automatic ones get the usual polish pass
    ...(c.kind === 'standard' ? { polished: true } : {}),
  };
}
