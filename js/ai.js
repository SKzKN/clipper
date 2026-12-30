// "Vibe editing" brain: turns prompts into timeline operations.
// Two engines: a built-in offline engine (rule based) and Claude (when an API key is set in Settings).
import { CAPTION_THEMES } from './captions.js';
import { serverAIAvailable, invokeAI, abilities, creditsNow, refreshCredits } from './cloud.js';
import { ensureSpeech, SPEECH_LANGS } from './transcribe.js';
import { learnSaid, tasteForEditor, tasteInShort, tasteInFull } from './taste.js';
import { LONG, withEnds, canSearch, howMany, shapeFaults, SHORT_MAX, KEEP_WHOLE, isTake, asksCut, forbidsCut, aboutCut, aboutPauses, isLong, wantedSeconds, wantsWhole, wantsSearch, wantsList, wantsOwnCut, wholeMoment, pickedShort, tightened, lasts, capRanges, wordTimes, fixWords, fixText, noLengths, wholeSentences, sentencesOf, wholeTake, within, merged as mergeRanges, phrasesIn, findPrompt, findRequest, readShorts } from './shorts.js';
import { EDITOR_MODELS, DEFAULT_EDITOR, routeFor, pipelineOf, STRONG, DRAW_MOST, PIPELINES } from './config.js';
import { S, canvasSize, STYLES, LOOKS, MOODS, TRANSITIONS, CAPTION_STYLES, ASPECTS, makeClip, scenes, mainTrack, roleTrack, reflowMain, setClipLength, splitClip, end, timelineDuration, clipsOn, mediaOf, mediaURL, listKits, kitById, saveKit, registerKit, adoptStyle, mediaStore, clipPicture, takeBack, redo } from './store.js';
import { openPictures } from './pictures.js';
import { LIBRARY, libraryKit, fromLibrary } from './style-library.js';
import { transformAt, closerAt } from './engine.js';
import { clamp, snapFrame, uid, bus, numberFor, chance, seedChance } from './util.js';
import { noteRun, doing } from './journal.js';
import { brandKit, brandForAI, keepBrand } from './brand.js';
import { normalizeDraw, pictureOf, ICON_NAMES } from './infographic.js';
import { GRAPHIC_KINDS, FONTS, normalizeKit, markWords, GLOW, drawGraphic, kitTheme, loadFonts, contrast } from './graphics.js';
import { sceneWords } from './scene.js';
import { isDrawn, drawnAt, drawnWords, reword } from './drawn.js';
import { goesBack, plainCaptions, plainZoom, nothingElse, onlyCaptions, captionWish, zoomAtCuts, saidAt, heardNear, whenSaid, quotes, wholeWords, offWords, swapWords, colourIn, coloursIn, colourSwap, colourSwaps, colourOf, colourName, recolour, trueLength } from './small-edits.js';
import { isEnglish, lang, script, understand } from './i18n.js';

// ---------------------------------------------------------------- helpers
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];
const hash = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

// Caption lines: break at punctuation, 2–4 words each, evenly sized, never ending on a word that belongs to the next line.
const WEAK_END = /^(a|an|the|and|or|but|of|to|in|on|at|for|with|by|from|as|that|which|who|is|are|was|were|be|it|its|it's|we|i|you|he|she|they|our|your|my|his|her|their|this|these|those|how|what|when|where|why|so|if|than|then|not|very|more|most|will|can|have|has|had|i'm|we're|that's)$/i;
function captionGroups(words, ids = []) { // ids: words with the same id ≥ 0 are one key phrase and stay on one line
  const groups = [], inside = e => e > 0 && e < words.length && ids[e] >= 0 && ids[e] === ids[e - 1];
  let a = 0;
  for (let i = 0; i <= words.length; i++) {
    if (i < words.length && !(i > a && /[.,!?;:]$/.test(words[i - 1]))) continue;
    // phrase words[a..i): split into lines of at most 4 words, as even as possible
    const n = i - a; if (!n) { a = i; continue; }
    const lines = Math.ceil(n / 4), size = Math.ceil(n / lines);
    let s = a;
    while (s < i) {
      let e = Math.min(i, s + size);
      while (e < i && e - s > 2 && WEAK_END.test(words[e - 1].replace(/[^\w']/g, ''))) e--;      // "the", "and"… start the next line
      if (inside(e)) { let b = e, f = e; while (inside(b)) b--; while (inside(f)) f++; e = b > s ? b : Math.min(i, f); }
      if (i - e === 1 && e - s < 4) e = i;                                                       // no single word left alone
      groups.push([s, e]); s = e;
    }
    a = i;
  }
  return groups;
}

export function syncCaptions(p) {
  const ct = roleTrack(p, 'captions'); if (!ct) return;
  p.clips = p.clips.filter(c => !(c.trackId === ct.id && c.type === 'caption' && c.auto));
  if (!p.settings.captions?.on) return;
  for (const s of scenes(p)) {
    const text = s.scene?.voiceover || s.caption || '';
    const words = text.replace(/\*/g, '').split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const chunks = [];
    for (let i = 0; i < words.length; i += 3) chunks.push(words.slice(i, i + 3).join(' '));
    const pad = Math.min(0.15, s.duration * 0.05), span = s.duration - pad * 2, each = span / chunks.length;
    chunks.forEach((ch, i) => {
      const c = makeClip('caption', ct.id, s.start + pad + i * each, Math.max(1 / 30, each), { name: ch, text: { content: ch }, auto: true });
      p.clips.push(c);
    });
  }
  // speech in the user's own clips (from their transcripts)
  for (const c of p.clips) {
    if (!c.mediaId || (c.type !== 'video' && c.type !== 'audio') || (c.type === 'audio' && c.linkId) || c.volume === 0) continue;
    const segs = mediaOf(p, c.mediaId)?.transcript?.segments;
    if (!segs?.length) continue;
    const sp = c.speed || 1, a = c.in || 0, b = a + c.duration * sp;
    const toT = t => c.start + (t - a) / sp;
    const runs = mediaOf(p, c.mediaId).speech, plainly = (x, y) => Math.max(0, y - x), voiced = (x, y) => (runs?.length && y > x ? runs.reduce((n, r) => n + plainly(Math.max(x, r[0]), Math.min(y, r[1])), 0) : 0) || plainly(x, y) * 0.01;
    const others = p.clips.filter(q => q !== c && q.mediaId === c.mediaId && q.type === c.type && q.volume !== 0).map(q => [q.in || 0, (q.in || 0) + q.duration * (q.speed || 1)]).filter(([x, y]) => y <= a + 0.01 || x >= b - 0.01);
    const lined = !!mediaOf(p, c.mediaId).transcript.lined; // segments are finished caption lines (an imported edit): show them as they are
    for (const seg of segs) {
      if (seg.end <= a || seg.start >= b) continue;
      if (lined) {
        const s0 = Math.max(a, seg.start), s1 = Math.min(b, seg.end), text = String(seg.text || '').trim();
        if (text && s1 - s0 >= 0.08 && s1 - s0 >= (seg.end - seg.start) * 0.5) p.clips.push(makeClip('caption', ct.id, toT(s0), Math.max(1 / 30, (s1 - s0) / sp), { name: text, text: { content: text }, auto: true }));
        continue;
      }
      const words = String(seg.text).split(/\s+/).filter(Boolean);
      if (!words.length) continue;
      // when each word is said, then a few words per caption (breaking after punctuation)
      const { at, to } = wordTimes(seg, words, mediaOf(p, c.mediaId).speech), here = k => {
        const whole = voiced(at[k], to[k]), mine = voiced(Math.max(a, at[k]), Math.min(b, to[k])); let heard = mine;
        for (const [x, y] of others) { const v = voiced(Math.max(x, at[k]), Math.min(y, to[k])); if (v > mine || (v === mine && x < a)) return false; heard += v; } // a word over a cut-out pause belongs to the piece with most of it
        return mine > 0 && heard >= whole * 0.5;
      };
      const groups = captionGroups(words, markWords(words, p.settings.keywords).ids);
      for (let [i, j] of groups) {
        while (i < j && !here(i)) i++; while (j > i && !here(j - 1)) j--; // a line across a cut: only the words that are heard here
        if (i === j) continue;
        const s0 = Math.max(a, at[i]), s1 = Math.min(b, j < words.length ? at[j] : seg.end);
        if (s1 - s0 < 0.08) continue;
        const text = words.slice(i, j).join(' ').replace(/[.,;:]+$/, '');
        p.clips.push(makeClip('caption', ct.id, toT(s0), Math.max(1 / 30, (s1 - s0) / sp), { name: text, text: { content: text }, auto: true }));
      }
    }
  }
  // a caption stays up through a short pause until the next one, instead of blinking off
  const auto = p.clips.filter(c => c.trackId === ct.id && c.type === 'caption' && c.auto).sort((x, y) => x.start - y.start);
  auto.forEach((c, k) => { const nx = auto[k + 1]; if (nx) { const gap = nx.start - (c.start + c.duration); if (gap > 0.01 && gap <= 0.8) c.duration += gap; } });
}
export function syncMusic(p) {
  const mt = roleTrack(p, 'music'); if (!mt) return;
  const dur = timelineDuration(p);
  let mc = p.clips.find(c => c.trackId === mt.id && c.type === 'music');
  if (!p.settings.music?.on || dur <= 0) { p.clips = p.clips.filter(c => c !== mc); return; }
  if (!mc) { mc = makeClip('music', mt.id, 0, dur, { name: `Zhorts Music — ${MOODS[p.settings.music.mood] || 'Bed'}` }); p.clips.push(mc); }
  mc.start = 0; mc.duration = snapFrame(dur); mc.name = `Zhorts Music — ${MOODS[p.settings.music.mood] || 'Bed'}`;
}
export function syncTransitions(p) {
  const type = p.settings.transition || 'cut';
  scenes(p).forEach((c, i) => { c.transition = { type: i === 0 ? 'cut' : type, duration: type === 'whip' ? 0.3 : 0.45 }; });
}
export function finalize(p) { reflowMain(p); placeGraphics(p); placeCutaways(p); syncTransitions(p); syncCaptions(p); syncMusic(p); clampTitles(p); }
const mainEnd = p => scenes(p).reduce((m, c) => Math.max(m, end(c)), 0);
// end cards follow the end of the edit; other graphics stay inside it and never overlap each other
const besideFace = c => ['over', 'low'].includes(c.graphic?.draw?.place); // a drawing that leaves the speaker alone
function placeGraphics(p) {
  const me = mainEnd(p);
  const gs = p.clips.filter(c => c.type === 'graphic').sort((a, b) => a.start - b.start);
  for (const c of gs) if (c.atEnd) c.start = snapFrame(me);
  p.clips = p.clips.filter(c => c.type !== 'graphic' || c.atEnd || (me > 0 && c.start < me - 0.5));
  const keep = p.clips.filter(c => c.type === 'graphic' && !c.atEnd).sort((a, b) => a.start - b.start);
  keep.forEach((c, i) => {
    // the face carries the hook: nothing over the first 2 s
    const from = isDrawn(c) ? 0 : besideFace(c) ? 1 : 2; if (c.start < from && me > 6) { const e = end(c); c.start = from; c.duration = snapFrame(Math.max(1, e - from)); }
    if (end(c) > me) c.duration = snapFrame(Math.max(0.5, me - c.start));
    const nx = keep[i + 1]; if (nx && end(c) > nx.start) c.duration = snapFrame(Math.max(0.5, nx.start - c.start));
  });
}
// Rhythm for a video with the speaker in it, once, when its graphics are made (the stage has a rhythm of its own):
// the speaker is never gone for long, the frame doesn't change back for a moment only to change again, and an end card
// in silence is as long as it takes to read.
const readTime = g => [itemWords(g), g.button, g.url].filter(Boolean).join(' ').split(/\s+/).filter(Boolean).length / 3.5 + 0.8;
function paceGraphics(p) {
  if (stageOn(p) || !scenes(p).some(c => c.type === 'video' && mediaOf(p, c.mediaId)?.transcript?.segments?.length)) return;
  placeGraphics(p);
  const all = p.clips.filter(c => c.type === 'graphic').sort((a, b) => a.start - b.start), on = all.filter(c => !c.atEnd);
  const alone = c => !c.mediaId && c.graphic.kind !== 'lower' && (c.graphic.layout || 'full') === 'full';
  for (const c of on) if (alone(c) && c.duration > 3.6) { if (!c.graphic.reveal && readTime(c.graphic) <= 3.5) c.duration = 3.5; else if (c.graphic.kind !== 'page') c.graphic.layout = 'split'; }
  on.forEach((c, i) => { const nx = on[i + 1], gap = nx ? nx.start - end(c) : 0; if (c.graphic.kind !== 'lower' && gap > 0 && gap < (alone(c) || nx.graphic.kind === 'lower' ? 0.6 : c.graphic.layout === 'split' && nx.graphic.layout === 'split' ? 3 : 2) && c.duration + gap <= 14) c.duration = snapFrame(nx.start - c.start); });
  if (!p.settings.music?.on) for (const c of all) if (c.atEnd) c.duration = Math.min(c.duration, clamp(readTime(c.graphic), 2.8, 4.5));
}
// The end card says it once: a graphic with the same headline right before it goes, and the last words stay on the face.
const saysTwice = items => { const n = x => String(x?.headline || '').replace(/\*/g, '').toLowerCase().trim(), cta = items.find(it => it.kind === 'cta' || it.at === 'end'), body = items.filter(it => it !== cta), last = body[body.length - 1]; return cta && last && body.length > 1 && n(cta) && n(last) === n(cta) ? items.filter(it => it !== last) : items; };
// full-screen footage over the speaker lives on its own track, between the main video and the titles
function brollTrack(p) {
  let t = roleTrack(p, 'broll');
  if (!t) { t = { id: 'VB', kind: 'video', name: 'Cutaways', role: 'broll' }; p.tracks.splice(p.tracks.indexOf(mainTrack(p)) + 1, 0, t); }
  return t;
}
// cutaways end with the video, never overlap, and a sliver of the speaker between two of them is closed up
function placeCutaways(p) {
  const bt = roleTrack(p, 'broll'); if (!bt) return;
  const me = mainEnd(p);
  p.clips = p.clips.filter(c => c.trackId !== bt.id || c.start < me - 0.3);
  const cs = p.clips.filter(c => c.trackId === bt.id).sort((a, b) => a.start - b.start);
  cs.forEach((c, i) => {
    const nx = cs[i + 1], m = mediaOf(p, c.mediaId), room = m?.type === 'video' ? m.duration - (c.in || 0) : Infinity;
    if (nx && nx.start - end(c) < 0.5 && c.motion !== 'slide' && nx.motion !== 'slide') c.duration = snapFrame(Math.min(room, nx.start - c.start));
    if (nx && end(c) > nx.start) c.duration = snapFrame(Math.max(0.3, nx.start - c.start));
    if (end(c) > me) c.duration = snapFrame(Math.max(0.3, me - c.start));
  });
}
// a moment in a source clip -> where it plays on the timeline (null if that moment was cut)
function srcToTimeline(p, id, src) {
  let best = null;
  for (const c of scenes(p)) {
    if (c.mediaId !== id) continue;
    const a = c.in || 0, sp = c.speed || 1, b = a + c.duration * sp;
    if (src >= a - 0.05 && src < b) return c.start + Math.max(0, src - a) / sp;
    if (src < a && a - src < 2.5 && (!best || a < best.a)) best = { a, t: c.start }; // said just before a kept part
  }
  return best ? best.t : null;
}
const G_FIELDS = ['kind', 'layout', 'kicker', 'headline', 'dek', 'points', 'stat', 'label', 'source', 'quote', 'name', 'role', 'data', 'unit', 'unitPrefix', 'meta', 'number', 'url', 'button'];
// The stage (js/board.js) for a vertical video of someone speaking: the headlines on top, each tied to a moment of the clip.
const stageOn = p => p.settings.frame !== 'full' && (ASPECTS[p.settings.aspect]?.h || 16) / (ASPECTS[p.settings.aspect]?.w || 9) >= 1.2 && !kitOf(p)?.stage && !kitOf(p)?.cutaways && p.media.some(m => m.type === 'video' && m.transcript?.segments?.length);
function setHeadlines(p, items) {
  const spoken = p.media.filter(m => m.transcript?.segments?.length), idOf = id => (mediaOf(p, id) ? id : scenes(p).find(c => c.mediaId)?.mediaId || spoken[0]?.id);
  const t = (Array.isArray(items) ? items : []).map(x => ({ ...(isFinite(+x.src) && idOf(x.id) ? { id: idOf(x.id), src: +x.src } : { at: +x.at || 0 }), l1: String(x.l1 || '').trim().slice(0, 40), l2: String(x.l2 || '').trim().slice(0, 40) })).filter(x => x.l1 || x.l2).slice(0, 8);
  return t.length ? (p.settings.board = { ...p.settings.board, titles: t }) : null;
}
function stageFor(p, o) {
  if (!stageOn(p)) return;
  if (setHeadlines(p, o.titles) || p.settings.board?.titles?.length) return;
  const it = (o.items || []).find(x => x.headline && x.kind !== 'cta') || (o.items || []).find(x => x.headline), w = String(it?.headline || p.name || '').replace(/\*/g, '').split(/\s+/).filter(Boolean).slice(0, 8), k = Math.ceil(w.length / 2);
  p.settings.board = { titles: w.length ? [{ at: 0, l1: w.slice(0, k).join(' '), l2: w.slice(k).join(' ') }] : [] };
}
function graphicOf(it) {
  const g = {};
  const draw = it.kind === 'infographic' || it.draw ? normalizeDraw(it.draw) || pictureOf(it) : null;
  for (const k of G_FIELDS) if (it[k] != null && it[k] !== '') g[k] = it[k];
  if (draw) { g.kind = 'infographic'; g.draw = draw; for (const k of ['points', 'stat', 'label', 'data']) delete g[k]; }
  else if (g.kind === 'infographic') delete g.kind;
  if (it.take && !g.headline) g.headline = it.take;
  if (it.text && !g.headline) g.headline = it.text;
  for (const k of ['statement', 'title', 'claim']) if (typeof it[k] === 'string' && !g.headline && !draw) g.headline = it[k]; // the words under another name
  if (!GRAPHIC_KINDS.includes(g.kind)) g.kind = g.data ? 'chart' : g.points ? 'points' : g.stat != null ? 'stat' : g.quote ? 'quote' : 'statement';
  if (!['full', 'split', 'overlay'].includes(g.layout)) delete g.layout;
  if (g.points && !Array.isArray(g.points)) g.points = String(g.points).split(/\n|;/).map(x => x.trim()).filter(Boolean);
  if (g.data && !Array.isArray(g.data)) delete g.data;
  return g;
}

function clampTitles(p) {
  const dur = timelineDuration(p);
  p.clips = p.clips.filter(c => c.type !== 'title' || c.start < dur);
  p.clips.forEach(c => { if (c.type === 'title' && end(c) > dur) c.duration = snapFrame(dur - c.start); });
}

function sceneClip(p, s, i) {
  const st = STYLES[p.settings.style];
  return makeClip('scene', mainTrack(p).id, 0, s.duration || 3.5, {
    name: (s.headline || 'Scene').replace(/\*/g, '').slice(0, 40),
    scene: { headline: s.headline || '', sub: s.sub || '', kicker: s.kicker || '', voiceover: s.voiceover || '', emoji: s.emoji || '', pi: s.pi ?? i, layout: s.layout || (i === 0 ? 'big' : 'center'), motion: s.motion || (i % 2 ? 'pull' : 'push'), colors: s.colors || null,
      ...Object.fromEntries(['kind', 'points', 'stat', 'label', 'data', 'unit', 'unitPrefix', 'meta', 'number', 'url', 'button', 'quote', 'name', 'role'].filter(k => s[k] != null && s[k] !== '').map(k => [k, s[k]])) },
  });
}

// ---------------------------------------------------------------- local script writer
const HOOKS = [
  t => `${cap(t)} in *60 seconds*`,
  t => `The truth about *${t}*`,
  t => `Nobody tells you this about *${t}*`,
  t => `${cap(t)}, done *right*`,
  t => `What I wish I knew about *${t}*`,
];
const POINTS = [
  ['Start with *why*', t => `Know why ${t} matters to you.`],
  ['Keep it *simple*', t => `With ${t}, less is usually more.`],
  ['Small steps, *big* results', t => `Small changes to ${t} add up fast.`],
  ['Show, don\'t *tell*', t => `Let people see ${t} for themselves.`],
  ['Learn from the *best*', t => `See how the pros approach ${t}, then make it yours.`],
  ['Measure what *matters*', t => `Track the one number that moves ${t} forward.`],
  ['Make it *yours*', t => `Nobody does ${t} quite like you.`],
  ['Avoid the *trap*', t => `The mistake almost everyone makes with ${t}.`],
];
const PROMO_POINTS = [
  ['Built for *speed*', t => `${cap(t)} gets you there faster.`],
  ['Designed to *delight*', t => `Every detail is made with care.`],
  ['Works *everywhere*', t => `On your phone, your laptop, your life.`],
  ['Loved by *thousands*', t => `Join the people already making the switch.`],
];
const EMOJI = { food: '🍜', recipe: '🍳', travel: '✈️', money: '💸', invest: '📈', fitness: '💪', sleep: '😴', coffee: '☕', ai: '🤖', code: '💻', music: '🎧', book: '📚', product: '🚀', launch: '🚀', health: '🫀', climate: '🌍', space: '🪐', history: '🏛️', car: '🏎️', game: '🎮', photo: '📸', dog: '🐶', cat: '🐱' };

export function extractTopic(text) {
  let t = text.replace(/["“”]/g, '').replace(/\([^)]*\)/g, ' ').trim();
  // "from my clips", "using this footage"… describe the media, not the topic
  t = t.replace(/\b(?:from|of|with|using|out of)\s+(?:my|this|these|the|those|our)\s+(?:clips?|footage|videos?|photos?|pictures?|images?|media|recordings?|files?)\b/gi, ' ').trim();
  const m = t.match(/\b(?:about|on|for|explaining|showing|of|called)\s+(.+?)(?:[,.;!?]|\s+(?:in|with|using|that|style|vertical|horizontal|for|from|and make|as)\b|$)/i);
  if (m) t = m[1];
  t = t.replace(new RegExp(`\\(?\\b(${LIBRARY.map(k => k.name.toLowerCase()).join('|')}) (style|template|look)\\b\\)?`, 'gi'), '');
  t = t.replace(/^(please\s+)?(make|create|generate|build|produce|do|edit|cut)\s+(me\s+)?(an?\s+)?/i, '')
    .replace(/\b(\d+\s*(s|sec|secs|second|seconds|min|minute)s?)\b/gi, '')
    .replace(/\b(short|video|reel|tiktok|clip|youtube|vertical|horizontal|square|explainer|edit|teaser|promo|ad|trailer)s?\b/gi, '')
    .replace(/\b(cinematic|energetic|minimal|neon|retro|documentary|dreamy|style)\b/gi, '')
    .replace(/\s+/g, ' ').trim();
  t = t.replace(/^(a|an|the)\s+/i, '').replace(/[\s(,;:–—-]+$/, '').trim();
  return t.slice(0, 60) || 'your idea';
}

const SCRIPT = { // the words around the topic; js/lang/<code>.js can bring its own
  isPromo: /\b(product|launch|promo|ad|app|brand|startup|teaser|sale|store)\b/, isHowto: /\b(how to|steps|recipe|guide|tutorial)\b/, points: POINTS, promo: PROMO_POINTS,
  hook: (t, kind, seed, secs) => kind === 'promo' ? `Meet *${cap(t)}*` : kind === 'howto' ? `How to *${t.replace(/^how to\s+/i, '')}*` : pick(HOOKS, seed)(t).replace('60 seconds', `${Math.round(secs)} seconds`),
  upgrade: 'The upgrade you didn\'t know you needed.', fresh: 'New', know: 'Here\'s what you need to know.', step: 'Step', buy: ['Try it *today*', 'Link in bio.', 'Try it today. Link in bio.'], more: t => ['Follow for *more*', `More on ${t} every week.`, `Follow for more on ${t}.`],
};
function writeScript(text, topic, n, secs, W = SCRIPT) {
  const lower = text.toLowerCase();
  const seed = hash(topic);
  const yours = topic.replace(/^(my|our)\b/i, 'your'); // body lines speak to the viewer: "my coffee routine" → "your coffee routine"
  const promo = W.isPromo.test(lower), howto = W.isHowto.test(lower);
  const emoji = Object.entries(EMOJI).find(([k]) => lower.includes(k))?.[1] || '';
  // explicit bullet points in the prompt become scenes
  const bullets = text.split(/\n|;|•/).map(s => s.replace(/^\s*[-*\d.)]+\s*/, '').trim()).filter(s => s && s.length < 90);
  const quoted = [...text.matchAll(/["“]([^"”]{2,80})["”]/g)].map(m => m[1]);
  const custom = quoted.length >= 2 ? quoted : bullets.length >= 3 ? bullets.slice(1) : null;
  const out = [];
  const hook = W.hook(topic, promo ? 'promo' : howto ? 'howto' : '', seed, secs);
  out.push({ headline: hook, sub: promo ? W.upgrade : '', kicker: promo ? W.fresh : '', emoji: /\bemojis?\b/.test(lower) ? emoji : '', voiceover: `${hook.replace(/\*/g, '')}. ${promo ? W.upgrade : W.know}` });
  const body = custom || [];
  const bank = promo ? W.promo : W.points;
  const count = custom ? custom.length : n - 2;
  for (let i = 0; i < count; i++) {
    if (custom) { out.push({ headline: custom[i], kicker: String(i + 1).padStart(2, '0'), sub: '', voiceover: custom[i] }); continue; }
    const [h, s] = bank[(Math.abs(seed) + i) % bank.length];
    const kicker = howto ? `${W.step} ${i + 1}` : String(i + 1).padStart(2, '0');
    out.push({ headline: h, sub: s(yours), kicker, voiceover: `${h.replace(/\*/g, '')}. ${s(yours)}` });
  }
  const [bye, under, said] = promo ? W.buy : W.more(yours);
  out.push({ headline: bye, sub: under, kicker: '', voiceover: said, layout: 'big' });
  const per = secs / out.length;
  out.forEach((s, i) => { s.duration = clamp(i === 0 ? per * 0.9 : per, 1.5, 8); s.pi = i; });
  return out;
}

// ---------------------------------------------------------------- local intent parser
// the old built-in looks are no longer offered: their words now point at the closest library template
const STYLE_WORDS = { cinematic: 'lib_maison', film: 'lib_maison', movie: 'lib_maison', energetic: 'lib_keynote', hype: 'lib_keynote', bold: 'lib_keynote', fun: 'lib_playroom', minimal: 'lib_clean_slate', clean: 'lib_clean_slate', simple: 'lib_clean_slate', neon: 'lib_arcade', cyber: 'lib_arcade', retro: 'lib_zine', vintage: 'lib_zine', '90s': 'lib_arcade', documentary: 'lib_broadsheet', doc: 'lib_broadsheet', archive: 'lib_broadsheet', dreamy: 'lib_atelier', soft: 'lib_atelier', pastel: 'lib_atelier' };
// a library template named outright ("keynote style", "style: field notes")
const styleNamed = lower => LIBRARY.find(k => { const n = k.name.toLowerCase().replace(/[^a-z0-9 ]/g, ''); return new RegExp(`\\b${n} (style|template|look)\\b|\\b(style|template)[: ]+${n}\\b`).test(lower); })?.id;
const LOOK_WORDS = [[/teal.*orange|orange.*teal|blockbuster/, 'teal_orange'], [/black and white|b&w|\bbw\b|monochrome|grayscale|greyscale/, 'bw'], [/\bwarm|golden|sunset/, 'warm'], [/\bcool|cold|blue tone/, 'cool'], [/film look|filmic|kodak|film grade/, 'film'], [/vivid|punchy|saturated|pop more/, 'vivid'], [/faded|matte|washed/, 'faded'], [/moody|darker|dark grade/, 'moody'], [/no grade|remove (the )?grade|ungraded|natural/, 'none']];
const COLORS = { red: ['#2a0508', '#a3121f', '#ff4d5a'], blue: ['#050b2a', '#1b3fa3', '#4d8cff'], green: ['#03200f', '#0f7a3d', '#3dff8a'], purple: ['#14052a', '#5b1fa3', '#b04dff'], pink: ['#2a0518', '#a31f6b', '#ff5fb0'], orange: ['#2a1205', '#c2561a', '#ffb04d'], yellow: ['#2a2405', '#b39a12', '#ffe14d'], black: ['#000000', '#141414', '#3a3a3a'], white: ['#ffffff', '#eeeeee', '#d0d0d0'], gold: ['#1a1205', '#6b4a12', '#e0b15c'], teal: ['#03201f', '#0f7a75', '#3dfff0'] };

function sceneRef(lower, p, ctx) {
  const n = scenes(p).length;
  const m = lower.match(/\b(?:scene|slide|shot|clip)\s*(\d+)/) || lower.match(/\b(\d+)(?:st|nd|rd|th)\s+(?:scene|slide|shot|clip)/);
  if (m) return clamp(+m[1], 1, n);
  if (/\b(first|opening|intro|hook)\b/.test(lower)) return 1;
  if (/\b(last|final|ending|outro|cta)\b/.test(lower)) return n;
  if (/\bsecond\b/.test(noLengths(lower))) return 2; if (/\bthird\b/.test(lower)) return 3; if (/\bfourth\b/.test(lower)) return 4;
  if (ctx.selected != null) return ctx.selected + 1;
  return null;
}

export function localPlan(p, text, ctx = {}) {
  const typed = text, W = isEnglish(text) ? null : script(); text = understand(text); // it knows English words only; what it writes is in the language of the request
  const lower = text.toLowerCase();
  const ops = [];
  const n = scenes(p).length;
  // a drawing on the preview: what the user circled is what "this"/"here" means
  const mk = ctx.markup, tgt = mk?.targets?.[0]?.kind || null, mIdx = mk ? mk.scene + 1 : null;
  const bare = lower.replace(/["“][^"”]*["”]/g, ' ');
  let note = null; // a direct answer when there's nothing to change
  const durM = lower.match(/(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds)\b/) || lower.match(/(\d+)\s*(min|minute)/);
  const secs = durM ? (+durM[1]) * (/min/.test(durM[2]) ? 60 : 1) : null;
  const wantsNew = /\b(make|create|generate|build|produce|turn|start over|new)\b.*\b(short|video|reel|tiktok|clip|explainer|ad|promo|teaser|trailer|story|edit|montage|recap|intro)\b/.test(lower) || (n === 0 && !ctx.attachments?.length);
  const style = styleNamed(lower) || Object.entries(STYLE_WORDS).find(([k]) => new RegExp(`\\b${k}\\b`).test(lower))?.[1];
  let aspect = null;
  if (/9:16|vertical|portrait|tiktok|reels?\b|shorts\b/.test(lower)) aspect = '9:16';
  else if (/16:9|horizontal|landscape|widescreen|youtube video/.test(lower)) aspect = '16:9';
  else if (/1:1|square/.test(lower)) aspect = '1:1';
  else if (/4:5/.test(lower)) aspect = '4:5';

  if (ctx.attachments?.length && (/\b(my|these|this|the)\s+(clips?|footage|videos?|photos?|images?|media)\b/.test(lower) || !wantsNew || n === 0)) {
    ops.push({ op: 'use_media', ids: ctx.attachments, seconds: secs, topic: W ? W.topic(typed) : extractTopic(text) });
  } else if (wantsNew) {
    const topic = W ? W.topic(typed) : extractTopic(text);
    const total = secs || (aspect === '16:9' ? 30 : 20);
    const count = clamp(Math.round(total / 3.6), 3, 12);
    ops.push({ op: 'generate', topic, style: style || null, aspect, scenes: W ? writeScript(typed, topic, count, total, W) : writeScript(text, topic, count, total) });
    if (/\bno music\b/.test(lower)) ops.push({ op: 'music', on: false });
    if (/\bno captions?\b/.test(lower)) ops.push({ op: 'captions', on: false });
    const look = LOOK_WORDS.find(([re]) => re.test(lower));
    if (look) ops.push({ op: 'look', look: look[1] });
    return { ops };
  }

  if (style && !wantsNew && /\b(style|look|vibe|feel|make it|more)\b/.test(lower)) ops.push({ op: 'set_style', style });
  if (aspect && !wantsNew) ops.push({ op: 'set_aspect', aspect });

  // pacing / length ("shorter" / "longer" with a scene number are handled per scene below)
  const sceneNamed = /\b(?:scene|slide|shot|clip)\s*\d|\b\d+(?:st|nd|rd|th)\s+(?:scene|slide|shot|clip)|\b(first|second|third|fourth|last|final|opening|intro|hook|ending|outro)\b/.test(noLengths(lower));
  const scoped = sceneNamed || ctx.selected != null;
  const exciting = /\b(more )?(exciting|excited|intense|dynamic|hype|hyped)\b/.test(lower);
  if (/\b(faster|snappier|quicker|speed (it )?up|more energy|tighter|punchier|punchy)\b/.test(lower) || (/\bshorter\b/.test(lower) && !secs && !scoped) || (exciting && !scoped)) ops.push({ op: 'pacing', factor: 0.75 });
  else if (/\b(slower|calmer|slow (it )?down|more breathing room|let it breathe)\b/.test(lower) || (/\blonger\b/.test(lower) && !secs && !scoped)) ops.push({ op: 'pacing', factor: 1.3 });
  if (secs && !wantsNew && !sceneNamed && /\b(make it|total|long|length|duration|trim|cut (it )?(to|down))\b/.test(lower)) ops.push({ op: 'set_duration', seconds: secs });

  // captions
  if (/\b(captions?|subtitles?|subs)\b/.test(lower)) {
    const off = /\b(remove|no|off|without|hide|disable|delete)\b/.test(lower);
    const says = t => new RegExp(`\\b${t.toLowerCase()}\\b`).test(lower), cs = Object.keys(CAPTION_STYLES).find(k => says(CAPTION_STYLES[k])) || Object.keys(CAPTION_STYLES).find(k => k !== 'template' && says(k)) || (/\bhighlight/.test(lower) ? 'bold' : null);
    ops.push({ op: 'captions', on: !off, style: cs, ...(off ? {} : captionWish(text)) });
  }
  // music
  if (/\b(music|beat|soundtrack|song|track|audio bed)\b/.test(lower)) {
    const off = /\b(remove|no|off|without|mute|kill|delete)\b/.test(lower);
    const mood = Object.keys(MOODS).find(k => lower.includes(k)) || (/\bhype|energetic|happy\b/.test(lower) ? 'upbeat' : /\bcalm|relax/.test(lower) ? 'chill' : /\bcinematic|dramatic|big\b/.test(lower) ? 'epic' : null);
    const louder = /\blouder|turn (it )?up\b/.test(lower), quieter = /\bquieter|softer|lower|turn (it )?down\b/.test(lower);
    ops.push({ op: 'music', on: !off, mood, volume: louder ? 0.85 : quieter ? 0.3 : null });
  }
  // grade
  const look = LOOK_WORDS.find(([re]) => re.test(lower));
  if (look && /\b(grade|look|colou?rs?|tones?|feel|make it|lut|film|black|warm\w*|cool\w*|teal|vivid|faded|moody)\b/.test(lower)) ops.push({ op: 'look', look: look[1] });
  // transitions
  if (/\b(transitions?|dissolves?|crossfade|whip|dip to black|hard cuts?|jump cuts?|zoom transition)\b/.test(lower)) {
    const t = /whip|swipe/.test(lower) ? 'whip' : /dip|black/.test(lower) ? 'dip' : /zoom/.test(lower) ? 'zoom' : /hard cut|jump cut|no transition|remove transition|just cuts/.test(lower) ? 'cut' : 'cross';
    ops.push({ op: 'transitions', type: t });
  }

  const idx = sceneRef(lower, p, ctx);
  const quoted = text.match(/["“]([^"”]+)["”]/)?.[1];
  // remove / duplicate / move
  const removing = /\b(remove|delete|drop|cut out|get rid of|hide)\b/.test(lower);
  if (removing && /\b(scene|slide|shot|clip)\b/.test(lower) && idx) ops.push({ op: 'remove_scene', index: idx });
  else if (removing && mk && tgt && !/["“]/.test(text)) {
    if (tgt === 'emoji') ops.push({ op: 'update_scene', index: mIdx, emoji: '' });
    else if (tgt === 'kicker') ops.push({ op: 'update_scene', index: mIdx, kicker: '' });
    else if (tgt === 'sub') ops.push({ op: 'update_scene', index: mIdx, sub: '' });
    else if (tgt === 'title') ops.push({ op: 'remove_titles' });
    else if (tgt === 'caption') ops.push({ op: 'captions', on: false });
  }
  else if (/\b(duplicate|repeat|copy)\b/.test(lower) && idx) ops.push({ op: 'duplicate_scene', index: idx });
  const mv = lower.match(/move (?:scene|slide)\s*(\d+)\s*(?:to|before|after)\s*(?:position|scene|slide)?\s*(\d+)/);
  if (mv) ops.push({ op: 'move_scene', from: +mv[1], to: +mv[2] });
  // add scene
  const addM = text.match(/add (?:a |an |another |one more )?(?:new )?(?:scene|slide)(?: (?:about|saying|with|that says))?\s*(.*)$/i);
  if (addM) {
    const h = quoted || addM[1].replace(/^["“]|["”]$/g, '').trim() || 'New scene';
    ops.push({ op: 'add_scene', after: idx || n, headline: cap(h), sub: '', voiceover: cap(h) });
  }
  // call to action at the end
  if (!addM && /\b(call to action|cta)\b/.test(lower) && /\b(add|put|end|finish|include|need)\b/.test(lower)) {
    const h = quoted || 'Follow for *more*';
    const last = scenes(p)[n - 1];
    if (!quoted && last && /follow for|link in bio|try it|subscribe/i.test(last.scene?.headline || '')) note = `Your last scene is already a call to action (“${last.scene.headline.replace(/\*/g, '')}”). To change the wording, try: last scene headline "Subscribe for part 2".`;
    else ops.push({ op: 'add_scene', after: n, headline: h, sub: quoted ? '' : 'New videos every week.', voiceover: h.replace(/\*/g, '') + '.', layout: 'big' });
  }
  // text edits
  if (quoted && !addM && /\b(change|set|make|replace|rewrite|update|say|says|headline|text|title|subtitle|sub)\b/.test(lower) && !/\badd (a )?(title|text)\b/.test(lower)) {
    const field = /\b(subtitle|sub ?text|sub|subheading|small text)\b/.test(lower) ? 'sub' : /\b(label|kicker|tag)\b/.test(lower) ? 'kicker' : /\b(voice ?over|narration|caption)\b/.test(lower) ? 'voiceover'
      : ({ sub: 'sub', kicker: 'kicker', caption: 'voiceover', emoji: 'emoji' })[tgt] || 'headline';
    ops.push({ op: 'update_scene', index: idx || 1, [field]: quoted, ...(field === 'headline' ? { voiceover: quoted } : {}) });
  }
  // overlay title
  const titleM = text.match(/add (?:a |an )?(?:title|text|lower third|overlay)(?: (?:that says|saying|with))?\s*["“]([^"”]+)["”]/i);
  if (titleM) ops.push({ op: 'add_title', text: titleM[1], position: /lower third/i.test(text) ? 'lower' : /bottom/.test(lower) ? 'bottom' : /center|middle/.test(lower) ? 'center' : 'top', index: idx });
  if (/\b(remove|delete|clear)\b.*\b(titles|overlays|text overlays)\b/.test(lower)) ops.push({ op: 'remove_titles' });
  // background colour of a scene
  const colM = lower.match(/\b(background|bg|colou?rs?)\b.*\b(red|blue|green|purple|pink|orange|yellow|black|white|gold|teal)\b/) || lower.match(/\b(red|blue|green|purple|pink|orange|yellow|black|white|gold|teal)\b.*\b(background|bg)\b/);
  if (colM) { const cname = colM.find(x => COLORS[x]); ops.push({ op: 'update_scene', index: idx || 'all', colors: COLORS[cname] }); }
  else if (mk && (tgt === 'background' || tgt === 'media')) { const cname = Object.keys(COLORS).find(k => new RegExp(`\\b${k}\\b`).test(lower)); if (cname) ops.push({ op: 'update_scene', index: mIdx, colors: COLORS[cname] }); }
  // emoji
  const em = text.match(/(\p{Extended_Pictographic})/u);
  if (em && /\b(emoji|icon|add)\b/.test(lower)) ops.push({ op: 'update_scene', index: idx || 1, emoji: em[1] });
  else if (/\b(emojis?|icons?)\b/.test(lower) && /\b(remove|no|delete|drop|hide|without|get rid of|lose)\b/.test(lower)) ops.push({ op: 'update_scene', index: scoped ? idx : 'all', emoji: '' });
  // layout / motion
  const textMarked = mk && ['headline', 'sub', 'kicker', 'emoji'].includes(tgt);
  if (/\b(text|headline)\b.*\b(bottom|lower)\b/.test(lower) || (textMarked && /\b(down|lower|bottom)\b/.test(bare))) ops.push({ op: 'update_scene', index: idx || 'all', layout: 'bottom' });
  else if (/\b(text|headline)\b.*\b(top|higher)\b/.test(lower) || (textMarked && /\b(up|higher|top)\b/.test(bare))) ops.push({ op: 'update_scene', index: idx || 'all', layout: 'top' });
  else if (/\b(bigger|huge|larger) (text|headline|title|font|words)/.test(lower) || /\b(text|headlines?|titles?|font|words)\b.*\b(bigger|larger|huge)\b/.test(lower) || (textMarked && /\b(bigger|huge|larger|bolder|stand out)\b/.test(bare))) ops.push({ op: 'update_scene', index: scoped || textMarked ? idx : 'all', layout: 'big' });
  else if (/\b(smaller|less big) (text|headline|title|font|words)/.test(lower) || /\b(text|headlines?|titles?|font|words)\b.*\b(smaller|less big)\b/.test(lower) || (textMarked && /\b(smaller|less big|tone (it )?down)\b/.test(bare))) ops.push({ op: 'update_scene', index: scoped || textMarked ? idx : 'all', layout: 'center' });
  // fonts come with the style, so "different font" picks the next library template (never another client's kit)
  if (/\b(different|another|new|change( the)?|other) (font|typeface)s?\b|\bfonts?\b.*\b(different|change)\b/.test(lower) && !style) {
    const keys = LIBRARY.map(k => k.id), cur = keys.indexOf(p.settings.style);
    ops.push({ op: 'set_style', style: keys[(cur + 1) % keys.length] });
  }
  if (/\b(longer|extend|hold)\b/.test(lower) && idx && scoped && !secs) ops.push({ op: 'update_scene', index: idx, durationDelta: 1.5 });
  if (/\b(shorter)\b/.test(lower) && idx && scoped && !secs) ops.push({ op: 'update_scene', index: idx, durationDelta: -1 });
  if (exciting && idx && scoped) ops.push({ op: 'update_scene', index: idx, durationDelta: -0.6, motion: 'push', layout: 'big' });
  if (secs && idx && /\b(scene|slide)\b/.test(lower) && !/\b(make it|total)\b/.test(lower)) ops.push({ op: 'update_scene', index: idx, duration: secs });
  // rename
  const nm = text.match(/\b(?:call it|name it|rename (?:it |the project )?to|title the project)\s+["“]?([^"”]+)["”]?/i);
  if (nm) ops.push({ op: 'rename', name: nm[1].trim() });
  // colour correction on clips
  if (/\b(brighter|brighten)\b/.test(lower)) ops.push({ op: 'color', index: idx || 'all', exposure: 0.12 });
  if (/\b(darker|darken)\b/.test(lower) && !look) ops.push({ op: 'color', index: idx || 'all', exposure: -0.12 });
  if (/\bmore contrast\b/.test(lower)) ops.push({ op: 'color', index: idx || 'all', contrast: 1.2 });

  if (!ops.length && mk) {
    const t = mk.targets?.[0];
    const what = t ? `the ${({ headline: 'headline', sub: 'subtitle', kicker: 'label', emoji: 'emoji', caption: 'caption', title: 'title overlay', media: 'clip', background: 'background' })[t.kind]}${t.text ? ` “${t.text.slice(0, 40)}”` : ''}` : 'that area';
    return { ops, reply: `I can see you marked ${what} in scene ${mk.scene + 1}. Tell me what to do with it, for example: change this to "…", make this bigger, move this up, remove this${t?.kind === 'background' ? ', or make this blue' : ''}. For anything more open-ended, connect Claude in Settings.` };
  }
  return note && !ops.length ? { ops, reply: note } : { ops };
}

function shiftScene(p, c, dt) {
  c.start += dt;
  if (c.linkId) p.clips.forEach(x => { if (x !== c && x.linkId === c.linkId) x.start += dt; });
}

// ---------------------------------------------------------------- moments: changes to a stretch of the timeline
const mmss = s => `${Math.floor(s / 60)}:${(Math.floor(s * 10) / 10 % 60).toFixed(1).padStart(4, '0')}`;
// the parts of the picture between two timeline seconds, as [seconds into the clip]
function momentsOf(p, from, to) {
  if (!(to > from)) return [];
  const ids = [mainTrack(p).id, roleTrack(p, 'broll')?.id];
  return p.clips.filter(c => ids.includes(c.trackId) && c.start < to - 0.03 && end(c) > from + 0.03).map(c => ({ id: c.id, main: c.trackId === ids[0], a: Math.max(0, from - c.start), b: Math.min(c.duration, to - c.start) }));
}
// Punches in on one part of a clip: quick in, hold, quick out. x, y = the point to go to, as fractions of the frame.
function zoomClip(p, m, scale, x, y) {
  const c = p.clips.find(k => k.id === m.id); if (!c || m.b - m.a < 0.1) return false;
  const a = m.a, b = Math.min(m.b, c.duration), d = b - a, ramp = Math.min(0.35, d / 3);
  const was = transformAt(c, a), then = transformAt(c, b), room = (scale - 1) / 2; // room: how far it can move without showing an edge
  const go = v => clamp((0.5 - clamp(v ?? 0.5, 0, 1)) * scale, -room, room);
  const to = { scale: c.transform.scale * scale, x: c.transform.x + go(x == null ? null : +x), y: c.transform.y + go(y == null ? null : +y) };
  for (const k of ['scale', 'x', 'y']) {
    const rest = (c.keyframes[k] || []).filter(f => f.t < a - 1e-3 || f.t > b + 1e-3);
    // it continues from the clip before, or into the next one: no ramp at that end
    const inn = a > 0.05 ? [{ t: a, v: was[k] }, { t: a + ramp, v: to[k] }] : [{ t: 0, v: to[k] }];
    const out = b < c.duration - 0.05 ? [{ t: b - ramp, v: to[k] }, { t: b, v: then[k] }] : [{ t: c.duration, v: to[k] }];
    c.keyframes[k] = [...rest, ...inn, ...out].sort((f, g) => f.t - g.t);
  }
  return true;
}
// Takes stretches out of the video and closes the gap on every track. Returns the seconds removed.
function cutMoments(p, list) {
  reflowMain(p);
  const spans = list.filter(m => m.main).map(m => { const c = p.clips.find(k => k.id === m.id); return c && [c.start + m.a, c.start + Math.min(m.b, c.duration)]; }).filter(Boolean).sort((q, r) => q[0] - r[0]);
  const parts = [];
  for (const [s, e] of spans) { const l = parts[parts.length - 1]; if (l && s <= l[1] + 0.02) l[1] = Math.max(l[1], e); else parts.push([s, e]); }
  const total = parts.reduce((n, [s, e]) => n + e - s, 0);
  if (total < 0.05 || mainEnd(p) - total < 0.5) return 0; // never the whole video
  const back = (t, s, e) => (t <= s ? t : Math.max(s, t - (e - s)));
  for (const [s, e] of parts.reverse()) {
    for (const c of [...p.clips]) {
      if (c.type === 'music' || c.auto || end(c) <= s + 1e-3 || c.start >= e - 1e-3) continue;
      if (c.type === 'video' || c.type === 'audio') { const r = splitClip(p, c, s) || c; splitClip(p, r, e); } // footage loses exactly those seconds
      else { const from = c.start, to = end(c); c.start = back(from, s, e); c.duration = back(to, s, e) - c.start; } // titles, graphics and pages just get shorter
    }
    p.clips = p.clips.filter(c => {
      if (c.type === 'music' || c.auto) return true;
      if ((c.type === 'video' || c.type === 'audio') && c.start >= s - 0.03 && end(c) <= e + 0.03) return false;
      if (c.start >= e - 0.03) c.start -= e - s;
      return c.duration > 0.1;
    });
    p.markers?.forEach(k => { k.t = back(k.t, s, e); });
    const m = p.settings.music; if (m?.quiet) m.quiet = m.quiet.map(([f, t, v]) => [back(f, s, e), t > 9e3 ? t : back(t, s, e), v]).filter(q => q[1] - q[0] > 0.1);
  }
  return total;
}

// ---------------------------------------------------------------- comments on the video, without an AI model
// What a comment asks for when it points at a moment. null = nothing special about the moment, so read it like any request.
function momentOps(p, c) {
  const s = c.text.toLowerCase(), to = c.to ?? null, clip = scenes(p)[c.scene];
  const about = /\b(captions?|subtitles?|text|titles?|headline|graphics?|logo|emoji|music|sound|colou?r|word)\b/.test(s);
  if (/\b(music|beat|soundtrack|song)\b/.test(s) && /\b(fade|quiet(er)?|mute|lower|softer|off|no|stop|remove|cut|duck|down|out)\b/.test(s)) return [{ op: 'music_range', from: c.from, to, volume: /\b(quiet(er)?|lower|softer|duck|down)\b/.test(s) ? 0.3 : 0 }];
  if (/\bzoom(ed|ing)? out\b|\b(no|remove|without|stop) (the )?zoom/.test(s)) return [{ op: 'zoom', from: c.from, to: to ?? (clip ? end(clip) : c.from + 2.5), scale: 1 }];
  if (/\b(zoom|punch)(ed|ing)?[ -]?in\b|\bzoom\b|\bcloser\b|\bclose[ -]?up\b/.test(s)) return [{ op: 'zoom', from: c.from, to: to ?? Math.min(c.from + 2.5, clip ? end(clip) : 1e9), scale: /\b(slight|little|bit|subtle)/.test(s) ? 1.18 : 1.4, x: c.point?.x, y: c.point?.y }];
  if (to != null && !about && /\b(cut|remove|delete|trim|drop|skip|take out|get rid of|lose)\b/.test(s)) return [{ op: 'cut_range', from: c.from, to }];
  return null;
}
function commentsPlan(p, comments, text) {
  const ops = [], lost = [];
  for (const c of comments) {
    const r = momentOps(p, c) || localPlan(p, c.text, { selected: c.scene, ...(c.point ? { markup: { scene: c.scene, targets: c.targets || [] } } : {}) }).ops.filter(o => o.op !== 'generate' && o.op !== 'undo');
    if (r.length) ops.push(...r); else lost.push(c);
  }
  if (text) ops.push(...localPlan(p, text, {}).ops.filter(o => o.op !== 'generate' && o.op !== 'undo'));
  return { ops, reply: lost.length ? `${ops.length ? 'I made the other changes, but I' : 'I'} couldn’t turn ${lost.map(c => `“${c.text.slice(0, 60)}”`).join(' and ')} into an edit. Try naming the change, for example: zoom in here, cut this part, fade the music out, make this bigger.` : '' };
}

// ---------------------------------------------------------------- apply operations
// A style of the video's own says itself where the speaker goes, so the steady frame (js/board.js) steps aside for it.
// Any other style chosen after it ends that, and switches the button off.
// The rest of a story (js/story.js) once its scenes are placed: the opening words, and a step closer at every other cut, so
// the cuts read as meant. face: where it is in the frame, in percent; leave: stretches that are left as they were filmed.
function tellIt(p, o) {
  const tt = roleTrack(p, 'titles'), first = p.clips.filter(c => c.type === 'graphic').reduce((m, c) => Math.min(m, c.start), 1e9);
  p.clips = p.clips.filter(c => !(c.type === 'title' && c.hook));
  if (o.title && tt && first > 1.4) p.clips.push(makeClip('title', tt.id, 0, snapFrame(Math.min(3.2, first)), { name: o.title.content.replace(/\n/g, ' ').slice(0, 30), text: o.title, hook: true }));
  if (o.zoom) stepZoom(p, o.face, o.leave);
}
// every other shot of the speaker a little closer, round their face
function stepZoom(p, face, leave) {
  const f = face || [22, 18, 56, 36], fx = (f[0] + f[2] / 2) / 100 - 0.5, fy = (f[1] + f[3] / 2) / 100 - 0.5; let near = false;
  for (const c of scenes(p).filter(c => c.type === 'video')) {
    const calm = (leave || []).some(([a, b]) => Math.min(b, end(c)) - Math.max(a, c.start) > 0.3), z = near && !calm ? 1.12 : 1; near = !near;
    if (c.transform && (c.transform.scale === 1 || c.step) && !Object.values(c.keyframes || {}).some(k => k?.length)) { c.transform = { ...c.transform, scale: z, x: fx * (1 - z), y: fy * (1 - z) }; c.step = true; }
  }
}
// A later cut: every scene goes where its words went, and one whose words are gone goes with them.
const isScene = c => c.type === 'graphic' && c.graphic?.draw?.type === 'scene', isTold = c => isScene(c) || isDrawn(c);
const mainShape = p => scenes(p).filter(c => c.mediaId).map(({ mediaId, start, duration, speed = 1, in: a = 0, step }) => ({ mediaId, start, duration, speed, a, step }));
const sameShape = (is, was) => is.length === was.length && is.every((c, i) => ['mediaId', 'start', 'duration', 'speed', 'a'].every(k => c[k] === was[i][k]));
// → a function: a second of the old cut → the second of the new cut where the same footage is, or null when it is gone
const movedTo = (was, is) => t => {
  const c = was.find(x => t >= x.start - 1e-3 && t < x.start + x.duration + 1e-3); if (!c) return null; const src = c.a + (t - c.start) * c.speed; let best = null, off = 0.5;
  for (const n of is) if (n.mediaId === c.mediaId) { const b = n.a + n.duration * n.speed, d = Math.max(0, n.a - src, src - b); if (d < off) { off = d; best = n.start + (Math.min(b, Math.max(n.a, src)) - n.a) / n.speed; } } return best;
};
function followCut(p, { shape: was, told: before }) {
  reflowMain(p); const is = mainShape(p), me = mainEnd(p); if (sameShape(is, was)) return;
  followDrawn(p, was, is, before.filter(isDrawn)); if (!p.clips.some(isScene)) return;
  { const ids = new Set(p.clips.filter(isScene).map(c => c.id)); p.clips = [...p.clips.filter(c => !isScene(c)), ...before.filter(c => isScene(c) && ids.has(c.id))]; } // as they were before the edit
  const now = movedTo(was, is);
  const drop = new Set(), told = p.clips.filter(isScene).sort((a, b) => a.start - b.start), dress = (c, start, dur, one) => {
    const q = c.graphic.draw, when = v => { const t = now(c.start + v); return t == null ? null : clamp(t - start, 0, Math.max(0, dur - 0.3)); };
    const actors = q.actors.map(a => { const at = when(a.at); if (at == null && one) return null; const from = at ?? Math.min(a.at, dur * 0.4); return { ...a, at: from, does: a.does.map(e => ({ ...e, at: Math.max(from, when(e.at) ?? from + 0.4) })) }; }).filter(Boolean);
    c.graphic = { ...c.graphic, draw: { ...q, actors } }; c.start = snapFrame(start); c.duration = snapFrame(dur); if (!actors.length) drop.add(c);
  };
  for (const c of told) {
    if (c.graphic.draw.place === 'low') { const at = Math.min(now(c.start) ?? 1.2, Math.max(0, me - 3)); dress(c, at, me - at, true); continue; }
    const m = Array.from({ length: 9 }, (_, i) => now(c.start + c.duration * i / 8 * 0.995)).filter(t => t != null), a = Math.min(...m), b = Math.max(...m);
    if (m.length < 5 || b - a > c.duration + 0.4 || b - a < 0.9) drop.add(c); else dress(c, a, b - a, false);
  }
  p.clips = p.clips.filter(c => !drop.has(c)); const left = p.clips.filter(isScene).sort((a, b) => a.start - b.start);
  left.forEach((c, i) => { const nx = left[i + 1]; if (nx && end(c) > nx.start) c.duration = Math.max(0.5, nx.start - c.start); });
  const t = p.clips.find(c => c.type === 'title' && c.hook); if (t && left[0]) { t.duration = Math.min(t.duration, left[0].start); if (t.duration < 1.2) p.clips = p.clips.filter(c => c !== t); }
  if (was.some(c => c.step) && !scenes(p).some(c => c.step)) stepZoom(p, told[0]?.graphic.draw.face);
}
// the project as it will be with these operations
function withOps(p, ops) { const { media, chat, ...rest } = p, q = JSON.parse(JSON.stringify(rest)); q.media = media.map(m => ({ ...m })); q.chat = chat; // only read
  applyOps(q, JSON.parse(JSON.stringify(ops)), {}); return q; }
// Would this cut leave too few of the scenes? Then they are made anew. (Drawings stay, whatever the cut: see keepDrawing.)
const losesScenes = (p, cut) => !p.clips.some(isDrawn) && withOps(p, [cut]).clips.filter(isScene).length < Math.min(2, p.clips.filter(isScene).length);
// Drawings (js/drawn.js) after a later cut: every stretch of footage takes its part of the drawing along, so a drawing may be
// divided, and jumps where the footage jumps. Where a pause or a few words come back in the middle of one, it stands still for
// so long (HOLD seconds) instead of leaving and coming back. One of which little is left goes.
const HOLD = 6.5;
// Which ends of a placed drawing are not on the plain footage because of the cut (as `soft` in js/drawn.js): the drawing was cut
// there, or it was the first or last of the video and is not any more.
function cutSoft(p, c) { const q = c.graphic.draw, a = drawnAt(q, c.in || 0), b = drawnAt(q, (c.in || 0) + c.duration); return (a > 0.25 || q.part === 1 && c.start > 0.1 ? 1 : 0) | (b < q.secs - 0.25 || q.part === q.of && end(c) < mainEnd(p) - 0.1 ? 2 : 0); }
function followDrawn(p, was, is, before) {
  const now = new Map(p.clips.filter(isDrawn).map(c => [c.id, c])), all = before.filter(c => now.has(c.id) && !c.atEnd), title = small(all) ? all.find(c => c.start < 0.15 && c.duration <= 5) : null, old = all.filter(c => c !== title); if (!all.length) return; const bits = [];
  for (const n of is) {
    let done = n.a; const till = n.a + n.duration * n.speed;
    for (const w of was.filter(w => w.mediaId === n.mediaId).sort((a, b) => a.a - b.a)) {
      const x0 = Math.max(done, w.a), x1 = Math.min(till, w.a + w.duration * w.speed); if (x1 - x0 < 0.03) continue; done = x1; const then = x => w.start + (x - w.a) / w.speed, src = t => w.a + (t - w.start) * w.speed, t0 = then(x0), t1 = then(x1);
      for (const c of old) {
        const a = Math.max(t0, c.start), b = Math.min(t1, end(c)); if (b - a < 0.02) continue; const q = c.graphic.draw, from = c.in || 0, marks = [a, ...(q.warp || []).map(x => c.start + x[0] - from).filter(t => t > a + 0.02 && t < b - 0.02), b];
        for (let i = 0; i + 1 < marks.length; i++) { const u = marks[i], v = marks[i + 1], at = n.start + (src(u) - n.a) / n.speed, to = n.start + (src(v) - n.a) / n.speed, d0 = drawnAt(q, u - c.start + from + 1e-4), d1 = drawnAt(q, v - c.start + from - 1e-4); if (to - at > 0.01) bits.push({ c, at, to, d: d0, rate: (d1 - d0) / (to - at) }); }
      }
    }
  }
  bits.sort((a, b) => a.at - b.at); const runs = []; for (const b of bits) { const r = runs[runs.length - 1], z = r?.[r.length - 1]; const gap = z ? b.at - z.to : 0, upTo = z ? z.d + (z.to - z.at) * z.rate : 0;
    if (z && z.c === b.c && (gap < 0.12 || gap < HOLD && b.d - upTo > -0.05 && b.d - upTo < 0.6)) { if (gap >= 0.12) r.push({ c: b.c, at: z.to, to: b.at, d: upTo, rate: Math.max(0, b.d - upTo) / gap, held: true }); r.push(b); } else if (z && z.c === b.c && gap < 0.4) r.push(b); else runs.push([b]); }
  const kept = c => bits.filter(b => b.c === c).reduce((n, b) => n + b.to - b.at, 0), used = new Set(), out = [], me = mainEnd(p);
  for (const r of runs) {
    const { c } = r[0], start = snapFrame(r[0].at), stop = snapFrame(r[r.length - 1].to); if (stop - start < 0.8 || kept(c) < c.duration * 0.35) continue;
    const { warp: _, soft: __, ...q } = now.get(c.id).graphic.draw, warp = []; for (const b of r) { const w = warp[warp.length - 1], t = b.at - start; if (!w || Math.abs(w[1] + (t - w[0]) * w[2] - b.d) > 0.05 || Math.abs(w[2] - b.rate) > 0.02) warp.push([+Math.max(0, t).toFixed(3), +b.d.toFixed(3), +b.rate.toFixed(3)]); }
    const whole = warp.length === 1 && Math.abs(warp[0][1] - warp[0][0]) < 0.05 && Math.abs(warp[0][2] - 1) < 0.02, last = r[r.length - 1], soft = (r[0].d > 0.25 || q.part === 1 && start > 0.1 ? 1 : (__ || 0) & 1) | (last.d + (last.to - last.at) * last.rate < q.secs - 0.25 || q.part === q.of && stop < me - 0.1 ? 2 : (__ || 0) & 2); // the first and the last part do not touch the plain footage there
    out.push({ ...JSON.parse(JSON.stringify(c)), ...(used.has(c.id) ? { id: uid('c') } : {}), start, duration: snapFrame(stop - start), in: 0, graphic: { ...now.get(c.id).graphic, draw: { ...q, ...(whole ? {} : { warp }), ...(soft ? { soft } : {}) } } }); used.add(c.id);
  }
  // a short pause that came back between two parts: the first one waits for the next, instead of a flash of plain footage
  out.sort((a, b) => a.start - b.start).forEach((c, i) => { const nx = out[i + 1], gap = nx ? nx.start - end(c) : 0; if (gap > 0.01 && gap < 1.5) { const q = c.graphic.draw; q.warp = [...(q.warp || [[0, 0, 1]]), [+c.duration.toFixed(3), +drawnAt(q, c.duration - 0.001).toFixed(3), 0]]; c.duration = snapFrame(nx.start - c.start); } });
  // The title that opens the video belongs to its beginning, not to the words under it; the end card stands after the footage.
  if (title) { const least = Math.min(2.4, title.duration), nx = out.reduce((m, c) => Math.min(m, c.start), me), room = Math.min(me, Math.max(nx, least)); for (const c of out) if (c.start < room) { c.duration = snapFrame(end(c) - room); c.start = snapFrame(room); } out.unshift({ ...JSON.parse(JSON.stringify(title)), graphic: now.get(title.id).graphic, start: 0, duration: snapFrame(Math.min(title.duration, room)) }); }
  p.clips = [...p.clips.filter(c => !isDrawn(c) || c.atEnd), ...out.filter(c => c.duration >= 0.8)];
}
// Single stickers of a few seconds, not a picture that runs through the whole video
const small = list => { const on = list.filter(c => isDrawn(c) && !c.atEnd); return on.length > 0 && on.reduce((n, c) => n + c.duration, 0) / on.length < 6; };
// ---------------------------------------------------------------- one picture, its words, its colours
const flatWords = s => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const mapWords = (v, fn) => (typeof v === 'string' ? fn(v) : Array.isArray(v) ? v.map(x => mapWords(x, fn)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, NO_WORDS.test(k) || k === 'place' && v.type !== 'calendar' ? x : mapWords(x, fn)])) : v);
const isPicture = c => c.type === 'graphic' || c.type === 'title';
// The words on a drawing, a graphic or a title, line by line
function wordsOn(c) { if (isDrawn(c)) return drawnWords(c.graphic.draw).map(x => x[1]); if (c.type === 'title') return String(c.text?.content || '').split('\n'); const out = []; mapWords(c.graphic, s => { out.push(s.replace(/\*/g, '')); return s; }); return out; }
const inShort = (s, n = 44) => { s = String(s).replace(/\s+/g, ' ').trim(); return s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…'; }, calledIt = c => inShort(wordsOn(c).join(' ').trim() || c.graphic?.draw?.idea || c.name || '');
// The picture that is meant: the one with these words on it, or the one on screen at that second. → all its pieces (a cut may have divided it)
function pictureAt(p, o) {
  const all = p.clips.filter(isPicture).sort((a, b) => a.start - b.start), at = o.at != null && isFinite(+o.at) ? +o.at : null, off = c => (at == null ? 0 : at < c.start ? c.start - at : Math.max(0, at - end(c)));
  const q = flatWords(o.words), nearest = list => [...list].sort((a, b) => off(a) - off(b) || (at == null ? 0 : b.start - a.start))[0]; const says = c => flatWords(wordsOn(c).join(' ')); let hit = q ? nearest(all.filter(c => says(c) === q)) || (o.exact ? null : nearest(all.filter(c => ` ${says(c)} `.includes(` ${q} `)))) : null;
  if (!hit && at != null) { hit = nearest(all); if (hit && off(hit) > 2.5) hit = null; } if (!hit) return [];
  return isDrawn(hit) ? all.filter(c => isDrawn(c) && c.graphic.draw.code === hit.graphic.draw.code && JSON.stringify(c.graphic.draw.say || 0) === JSON.stringify(hit.graphic.draw.say || 0)) : [hit];
}
// Other words on the pictures. o: { lines: [[words now, words instead], …], at? } → { set: clip → its new content, missed: the pairs that are nowhere or do not fit }
const pairsOf = o => (Array.isArray(o.lines) ? o.lines : [[o.from, o.to]]).map(x => (Array.isArray(x) ? x : [x?.from, x?.to])).map(x => x.map(v => String(v ?? '').trim())).filter(x => x[0]);
function newWords(p, o) {
  const set = new Map(), missed = [], near = o.at != null ? pictureAt(p, { at: o.at }) : [], all = [...near, ...p.clips.filter(c => isPicture(c) && !near.includes(c)).sort((a, b) => a.start - b.start)], now = c => set.get(c) ?? (c.type === 'title' ? c.text?.content || '' : c.graphic);
  const other = (c, from, to) => {
    const is = now(c), key = flatWords(from);
    if (isDrawn(c)) { const draw = swapWords(is.draw, from, to); return draw && draw !== is.draw ? { ...is, draw } : null; }
    if (c.type === 'title') { if (flatWords(is) === key) { const lines = is.split('\n'), q = swapWords({ texts: lines.map(l => [l, 0]) }, from, to); return q ? lines.map(l => q.say?.[l] ?? l).filter(Boolean).join('\n') : to; } const v = fixText(is, from, to); return v === is ? null : v; }
    let hit = false; const v = mapWords(is, s => { const n = flatWords(s) === key ? to : fixText(s, from, to); if (n !== s) hit = true; return n; }); return hit ? v : null;
  };
  for (const [from, to] of pairsOf(o)) {
    const key = flatWords(from), own = near.length ? [] : all.filter(c => flatWords(wordsOn(c).join(' ')) === key); let done = null; if (to) for (const c of [...own, ...all.filter(c => !own.includes(c))]) { if (done && !(isDrawn(c) && isDrawn(done.c) && c.graphic.draw.code === done.c.graphic.draw.code && JSON.stringify(c.graphic.draw.say || 0) === done.say)) continue; const v = other(c, from, to); if (v != null) { done ||= { c, say: JSON.stringify(c.graphic?.draw?.say || 0) }; set.set(c, v); } }
    if (!done) missed.push([from, to]);
  }
  return { set, missed };
}
// One picture of an earlier version comes back: in the place of what it became, or where its words are now. → what is on it, or null
function bringOne(p, old, o) {
  const tt = roleTrack(p, 'titles'), fam = pictureAt(old, o), first = fam[0]; if (!first || !tt) return null; const copy = v => JSON.parse(JSON.stringify(v)), heir = p.clips.find(c => isPicture(c) && c.id === first.id) || (first.atEnd ? p.clips.find(c => c.atEnd && isPicture(c)) : null);
  if (heir) { // the timing of the cut there is now stays
    const all = isDrawn(heir) ? p.clips.filter(c => isDrawn(c) && c.graphic.draw.code === heir.graphic.draw.code) : [heir];
    for (const c of all) { const { warp: _, soft: __, ...draw } = first.graphic?.draw || {}, w = c.graphic?.draw; Object.assign(c, { type: first.type, name: first.name }, first.type === 'title' ? { text: copy(first.text), graphic: undefined } : { graphic: { ...copy(first.graphic), ...(isDrawn(first) ? { draw: { ...copy(draw), ...(w?.warp ? { warp: w.warp } : {}), ...(w?.soft ? { soft: w.soft } : {}) } } : {}) } }); }
    return calledIt(first);
  }
  const go = movedTo(mainShape(old), mainShape(p)); let t = first.atEnd ? mainEnd(p) : first.start < 0.15 ? 0 : null;
  for (let d = 0.05; t == null && d < first.duration; d += 0.4) t = go(first.start + d); for (let d = 0.4; t == null && d < first.start; d += 0.4) t = go(first.start - d); t ??= 0;
  const others = p.clips.filter(c => isPicture(c) && !c.atEnd).sort((a, b) => a.start - b.start), me = mainEnd(p); let secs = first.duration;
  if (!first.atEnd) { // beside the other pictures, not in the place of one
    const free = []; let at = 0; for (const c of [...others, { start: me, duration: 0 }]) { if (c.start - at >= 1.4) free.push([at, c.start]); at = Math.max(at, end(c)); } const spot = free.map(([a, b]) => { const s = clamp(t, a, b - 1.4); return [s, Math.min(b - s, secs)]; }).sort((a, b) => Math.abs(a[0] - t) - Math.abs(b[0] - t))[0];
    if (spot && Math.abs(spot[0] - t) <= 3) [t, secs] = spot; else { t = Math.min(t, Math.max(0, me - 1.4)); secs = Math.min(secs, me - t); p.clips = p.clips.filter(c => !others.includes(c) || Math.min(end(c), t + secs) - Math.max(c.start, t) < Math.min(c.duration, secs) * 0.5); }
  }
  p.clips.push({ ...copy(first), id: uid('c'), trackId: tt.id, start: snapFrame(t), duration: snapFrame(secs) }); return calledIt(first);
}
// A picture that stays longer stands still a while in its middle, for its end may be its way out
function stretch(c, secs) {
  const q = c.graphic?.draw, more = secs - c.duration; if (Math.abs(more) < 0.05) return; if (isDrawn(c) && more > 0) { const m = (c.in || 0) + c.duration * 0.6, w = q.warp?.length ? q.warp : [[0, 0, 1]], a = w.filter(x => x[0] < m), at = +drawnAt(q, m).toFixed(3); q.warp = [...a, [+m.toFixed(3), at, 0], [+(m + more).toFixed(3), at, a[a.length - 1]?.[2] ?? 1], ...w.filter(x => x[0] >= m).map(([t, d, r]) => [+(t + more).toFixed(3), d, r])]; }
  c.duration = snapFrame(secs);
}
// The versions of this video, numbered as in the chat: [{ n, asked, at: the project as it was }], oldest first.
const oldOnes = new WeakMap(); // message → its project, read once
function versionsOf(p, first = false) { // first: with the video as it was before anything was asked, version 0
  let n = 0; const out = [];
  for (const m of p.chat || []) if (m.version && (first || !m.original)) { if (!m.original) n++; let at = oldOnes.get(m); if (!at) { try { at = JSON.parse(m.version); } catch { continue; } oldOnes.set(m, at); } out.push({ n: m.original ? 0 : n, asked: String(m.vlabel || '').slice(0, 80), at }); }
  return out;
}
const lengthOf = at => { try { return mainEnd(at); } catch { return 0; } };
const picturesIn = at => { const g = (at.clips || []).filter(c => c.type === 'graphic'), d = g.filter(isDrawn); return d.length ? `drawn from scratch, “${at.kit?.name || 'its own look'}”` : g.length ? `ready-made: ${[...new Set(g.map(c => (isScene(c) ? 'scene' : c.graphic?.kind)))].join(', ')}` : 'none'; };
// The pictures of an earlier version over the video as it is cut now: each goes where the footage went that it was made for.
function bringBack(p, old) {
  const tt = roleTrack(p, 'titles'); if (!tt) return 0; const was = mainShape(old), mine = JSON.parse(JSON.stringify(old.clips.filter(c => c.type === 'graphic' || c.type === 'title'))).map(c => ({ ...c, trackId: tt.id }));
  for (const k of ['style', 'frame', 'board', 'template', 'brandColor', 'transition']) if (old.settings?.[k] === undefined) delete p.settings[k]; else p.settings[k] = JSON.parse(JSON.stringify(old.settings[k]));
  if (old.kit) { p.kit = old.kit; registerKit(old.kit); } else delete p.kit; if (old.own) p.own = { ...old.own }; else if (p.own) p.own = { on: !!p.own.on, ...(p.own.ways ? { ways: p.own.ways } : {}) };
  p.clips = [...p.clips.filter(c => c.type !== 'graphic' && c.type !== 'title'), ...mine]; reflowMain(p); const is = mainShape(p);
  if (!sameShape(is, was)) { const now = movedTo(was, is), gone = new Set(); for (const c of mine) if (!isTold(c) && !c.atEnd && !c.hook) { const t = now(c.start); if (t == null) gone.add(c); else c.start = snapFrame(t); } p.clips = p.clips.filter(c => !gone.has(c)); }
  followCut(p, { shape: was, told: mine.filter(isTold).map(c => JSON.parse(JSON.stringify(c))) }); return p.clips.filter(c => c.type === 'graphic').length;
}
function ownFrame(p, made) {
  const ways = [kitOf(p)?.way, ...(p.own?.ways || [])].filter((w, i, all) => made && w && all.indexOf(w) === i).slice(0, 8), had = ways.length ? { ways } : p.own?.ways ? { ways: p.own.ways } : {}; // how it was told so far: next time another way
  if (made) { p.own = { on: true, made, ...had }; p.settings.frame = 'full'; }
  else if (p.own?.made) { if (p.settings.frame === 'full') delete p.settings.frame; p.own = { on: false, ...had }; }
  else if (p.own?.on) p.own = { ...p.own, on: false }; // a ready-made look was put on before any was made
}
// The size and the height of the subtitles, whatever their style: size = times their own size, up = how far above their own place
// (part of the frame), y = a place of their own. What is asked for adds to what there is. → what to say about it
function sizeCaptions(C, o) {
  const said = [], size = +o.size, up = +o.up, y = o.y == null ? NaN : +o.y;
  if (size > 0 && Math.abs(size - 1) > 0.01) { const was = C.size || 1, now = +clamp(was * size, 0.5, 2.4).toFixed(3); if (Math.abs(now - 1) < 0.02) delete C.size; else C.size = now; if (now !== was) said.push(now > was ? `Made the captions ${Math.round((now / was - 1) * 100)}% bigger` : `Made the captions ${Math.round((1 - now / was) * 100)}% smaller`); }
  if (isFinite(y)) { C.y = clamp(y, 0.06, 0.94); delete C.up; said.push('Moved the captions'); }
  else if (isFinite(up) && Math.abs(up) > 0.001) { const now = +clamp((C.up || 0) + up, -0.4, 0.75).toFixed(3); if (Math.abs(now) < 0.005) delete C.up; else C.up = now; said.push(up > 0 ? 'Moved the captions up' : 'Moved the captions down'); }
  if (o.reset) { for (const k of ['size', 'up', 'y']) delete C[k]; said.length = 0; said.push('Gave the captions their own size and place back'); }
  return said;
}
const NO_WORDS = /^(kind|layout|type|icon|is|do|dir|hand|back|come|align|wordsAt|tone|colou?rs?|id|\w+Id|\w+_id)$/; // settings of a graphic, not its words
// Said when words they want corrected are not in the captions: the editor has written by then that it corrected them.
export function notFound(words, nothing) {
  const q = [...new Set(words || [])].slice(0, 3).map(w => `“${w}”`).join(' and '); if (!q) return '';
  return `I couldn’t find ${q} in the captions, so ${nothing ? 'nothing has changed' : 'I didn’t correct that'}. Write the words exactly as they are on the screen and I’ll correct them.`;
}
const wordRe = w => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\p{L}\\p{N}])`, 'giu');
export function applyOps(p, ops, ctx = {}) {
  const log = [];
  const list = () => scenes(p);
  const at = i => list()[clamp((i | 0) - 1, 0, list().length - 1)];
  const targets = i => (i === 'all' || i == null ? list() : [at(i)].filter(Boolean));
  // a client style chosen in this reply wins over a generic set_style in the same reply
  const styled = ops.some(o => o.op === 'design_style' || o.op === 'use_style');
  // Times in zoom and cut_range are the ones the user saw, so they are tied to their clips before anything moves.
  const moments = new Map(ops.filter(o => o.op === 'zoom' || o.op === 'cut_range').map(o => [o, momentsOf(p, +o.from, +o.to)]));
  let back = null, drawings = null; const ones = [], cuts = [], unheard = new Map(), was = p.clips.some(isTold) && !ops.some(o => o.op === 'graphics') ? { shape: mainShape(p), told: JSON.parse(JSON.stringify(p.clips.filter(isTold))) } : null;
  for (const o of ops) {
    if (styled && o.op === 'set_style') continue;
    if (styled && o.op === 'generate') delete o.style;
    try {
      switch (o.op) {
        case 'generate': {
          if (o.style && STYLES[o.style]) p.settings.style = o.style;
          if (!p.kit || STYLES[p.settings.style]?.kit) adoptStyle(p);
          if (o.aspect && ASPECTS[o.aspect]) p.settings.aspect = o.aspect;
          const st = STYLES[p.settings.style];
          p.settings.transition = st.transition; p.settings.music.mood = st.mood; p.settings.captions.style = st.caption;
          if (st.noMusic) p.settings.music.on = false;
          const main = mainTrack(p).id;
          p.clips = p.clips.filter(c => !(c.trackId === main && c.type === 'scene') && c.type !== 'title');
          const keep = list();
          const sc = (o.scenes || []).map((s, i) => sceneClip(p, s, i));
          sc.forEach((c, i) => { c.start = 1000 + i; }); // placed after any kept media, then reflowed
          p.clips.push(...sc);
          if (o.topic && (!p.name || /^untitled/i.test(p.name))) p.name = cap(o.topic).slice(0, 48);
          log.push(`Wrote a ${sc.length}-scene script about “${o.topic || 'your idea'}”`);
          log.push(`Applied the ${st.name} style · ${ASPECTS[p.settings.aspect].label}`);
          if (keep.length) log.push(`Kept ${keep.length} of your clips at the start`);
          log.push(`Added ${TRANSITIONS[p.settings.transition]} transitions, ${CAPTION_STYLES[p.settings.captions.style]} captions${p.settings.music.on ? ` and a ${MOODS[p.settings.music.mood]} music bed` : ''}`);
          break;
        }
        case 'use_media': {
          const main = mainTrack(p), a1 = roleTrack(p, 'audio');
          const media = (o.ids || []).map(id => mediaOf(p, id)).filter(Boolean);
          const vis = media.filter(m => m.type !== 'audio');
          const per = o.seconds && vis.length ? o.seconds / vis.length : null;
          let t = list().reduce((m, c) => Math.max(m, end(c)), 0);
          for (const m of vis) {
            const d = m.type === 'image' ? (per || 3) : Math.min(m.duration, per || Math.min(m.duration, 6));
            const link = uid('lk');
            const c = makeClip(m.type, main.id, t, d, { name: m.name, mediaId: m.id, linkId: m.hasAudio && m.type === 'video' ? link : undefined, motion: m.type === 'image' ? 'push' : 'none' });
            p.clips.push(c);
            if (m.type === 'video' && m.hasAudio && a1) p.clips.push(makeClip('audio', a1.id, t, d, { name: m.name, mediaId: m.id, linkId: link }));
            t += d;
          }
          for (const m of media.filter(m => m.type === 'audio')) {
            if (a1) p.clips.push(makeClip('audio', a1.id, 0, Math.min(m.duration, Math.max(t, 5)), { name: m.name, mediaId: m.id }));
            const bed = p.settings.music.on; p.settings.music.on = false;
            log.push(`Used “${m.name}” as the soundtrack${bed ? ' (music bed turned off)' : ''}`);
          }
          if (vis.length) {
            const trimmed = per && vis.some(m => m.type === 'image' || m.duration > per + 0.05);
            log.push(`Placed ${vis.length} clip${vis.length > 1 ? 's' : ''} on the timeline${trimmed ? (vis.length > 1 ? `, about ${per.toFixed(1)}s each` : `, trimmed to ${per.toFixed(1)}s`) : ''}`);
            if (!p.clips.some(c => c.type === 'title') && o.topic && o.topic !== 'your idea') {
              const tt = roleTrack(p, 'titles');
              p.clips.push(makeClip('title', tt.id, 0, Math.min(3, t), { name: 'Title', text: { content: cap(o.topic), size: 84, y: 0.18, anim: 'pop', bg: 'pill' } }));
              log.push(`Added an opening title “${cap(o.topic)}”`);
            }
            if (o.topic && o.topic !== 'your idea' && (!p.name || /^untitled/i.test(p.name))) p.name = cap(o.topic).slice(0, 48);
          }
          break;
        }
        case 'new_short': { // another short from the same clip: nothing made for the previous one stays
          const bt = roleTrack(p, 'broll'), tt = roleTrack(p, 'titles');
          p.clips = p.clips.filter(c => c.type !== 'graphic' && c.type !== 'title' && c.type !== 'scene' && c.trackId !== bt?.id && c.trackId !== tt?.id);
          if (p.settings.board) p.settings.board = { ...p.settings.board, titles: [] };
          delete p.settings.music.quiet; break;
        }
        case 'clip_ranges': {
          const main = mainTrack(p), a1 = roleTrack(p, 'audio');
          let ranges = (o.ranges || []).map(r => ({ m: mediaOf(p, r.id), start: +r.start, end: +r.end })).filter(r => r.m && r.m.type !== 'audio' && r.end > r.start)
            .reduce((all, r) => { const l = all[all.length - 1]; if (l && l.m === r.m && Math.abs(r.start - l.end) < 0.02) l.end = r.end; else all.push(r); return all; }, []); // a hook and the point right after it are one stretch
          if (!ranges.length) break;
          const asked = ranges.length;
          // tighten: drop the silences inside each range (pauses over ~0.45 s), keeping a short breath around the words
          if (o.tighten !== false) ranges = ranges.flatMap(r => tightened(r, r.m.speech));
          const ids = new Set(ranges.map(r => r.m.id)), zoom = !!kitOf(p)?.cutaways; // a cutaway style keeps the speaker gently moving
          const old = p.clips.filter(c => c.mediaId && ids.has(c.mediaId) && (c.trackId === main.id || (c.linkId && p.clips.some(v => v.linkId === c.linkId && v.trackId === main.id))));
          const onMain = old.filter(c => c.trackId === main.id);
          // the user's footage replaces any generated slides; the cut starts the timeline
          const gen = p.clips.filter(c => c.trackId === main.id && c.type === 'scene');
          p.clips = p.clips.filter(c => !gen.includes(c) && (c.type !== 'title' || c.hook));
          if (gen.length) reflowMain(p);
          let at = onMain.length && !gen.length ? Math.min(...onMain.map(c => c.start)) : onMain.length ? 0 : list().reduce((m, c) => Math.max(m, end(c)), 0);
          p.clips = p.clips.filter(c => !old.includes(c));
          // the piece of the old cut that a new one comes from, or stands nearest to: its framing, colours, speed and volume stay
          const from = (list, id, s0, s1) => { const of = list.filter(c => c.mediaId === id), a = c => c.in || 0, b = c => a(c) + c.duration * (c.speed || 1), both = c => Math.min(s1, b(c)) - Math.max(s0, a(c)); return of.sort((x, y) => both(y) - both(x))[0]; };
          const keep = (c, w) => { if (!w) return c; const { step, transform: f, keyframes: k } = w, same = Math.abs((w.in || 0) - c.in) < 0.05 && Math.abs(w.duration - c.duration) < 0.1; if (f && !step) c.transform = { ...f }; if (same && k) c.keyframes = JSON.parse(JSON.stringify(k)); for (const x of ['color', 'crop']) if (w[x]) c[x] = { ...w[x] }; if (w.volume != null) c.volume = w.volume; return c; };
          let total = 0;
          ranges.forEach((r, i) => {
            const s0 = clamp(r.start, 0, r.m.duration), s1 = clamp(r.end, s0 + 0.2, r.m.duration), like = from(onMain, r.m.id, s0, s1), sp = like?.speed || 1, d = (s1 - s0) / sp;
            const link = r.m.hasAudio && r.m.type === 'video' ? uid('lk') : undefined;
            const c = makeClip(r.m.type, main.id, 0, d, { name: r.m.name, mediaId: r.m.id, in: s0, linkId: link, motion: r.m.type === 'image' ? 'push' : zoom ? (i % 2 ? 'pull' : 'push') : 'none' });
            c.start = at + i * 1e-4; if (sp !== 1) c.speed = sp; keep(c, like); // keeps the order; reflow packs them
            p.clips.push(c);
            if (link && a1) { const ac = makeClip('audio', a1.id, 0, d, { name: r.m.name, mediaId: r.m.id, in: s0, linkId: link }); ac.start = c.start; if (sp !== 1) ac.speed = sp; keep(ac, from(old.filter(x => x.type === 'audio'), r.m.id, s0, s1)); p.clips.push(ac); }
            total += d;
          });
          log.push(`Cut ${asked} part${asked > 1 ? 's' : ''} from your clip${ids.size > 1 ? 's' : ''} (${total.toFixed(1)}s in total)${ranges.length > asked ? `, with ${ranges.length - asked} pause${ranges.length - asked > 1 ? 's' : ''} removed` : ''}`);
          if (o.topic && (!p.name || /^untitled/i.test(p.name))) p.name = cap(o.topic).slice(0, 48);
          break;
        }
        case 'set_style': if (STYLES[o.style]) { ownFrame(p, null); p.settings.style = o.style; adoptStyle(p); const st = STYLES[o.style]; p.settings.transition = st.transition; p.settings.captions.style = st.caption; p.settings.music.mood = st.mood; if (st.noMusic) p.settings.music.on = false; log.push(p.brand && p.kit?.brand ? `Switched to the ${st.name} style, kept in your ${p.brand.name} look` : `Restyled everything as ${st.name} (fonts, palette, transitions, captions)`); } break;
        case 'set_aspect': if (ASPECTS[o.aspect]) { p.settings.aspect = o.aspect; log.push(`Reframed to ${ASPECTS[o.aspect].label}`); } break;
        case 'pacing': {
          // only generated scenes and photos have a free length; footage keeps its cut
          const free = list().filter(c => c.type === 'scene' || c.type === 'image');
          free.forEach(c => { c.duration = snapFrame(clamp(c.duration * o.factor, 1, 12)); });
          if (free.length) log.push(o.factor < 1 ? 'Tightened the pacing — every scene is shorter' : 'Slowed the pacing so each scene can breathe');
          break;
        }
        case 'set_duration': {
          const cur = list().reduce((s, c) => s + c.duration, 0) || 1; const f = o.seconds / cur;
          list().forEach(c => setClipLength(p, c, clamp(c.duration * f, 0.8, 20)));
          const got = list().reduce((s, c) => s + c.duration, 0);
          log.push(got < o.seconds - 0.5 ? `Retimed the edit to ${got.toFixed(1)}s, as long as your footage allows` : `Retimed the edit to ~${o.seconds}s`); break;
        }
        case 'captions': {
          const C = p.settings.captions, had = C.on, style = C.style; C.on = o.on !== false; if (o.style && CAPTION_STYLES[o.style]) C.style = o.style;
          const said = C.on ? sizeCaptions(C, o) : []; if (!C.on) log.push('Removed captions'); else if (!had || C.style !== style || !said.length) log.push(`Captions on · ${CAPTION_STYLES[C.style]} style`); log.push(...said); break;
        }
        case 'music': {
          const m = p.settings.music; if (!m.on && o.on !== false && o.volume == null && speaks(p)) m.volume = Math.min(m.volume ?? 0.3, 0.18); // under a voice
          m.on = o.on !== false; if (o.mood && MOODS[o.mood]) m.mood = o.mood; if (o.volume != null) m.volume = clamp(o.volume, 0, 1); if (o.bpm) m.bpm = clamp(o.bpm, 60, 180); else if (o.mood) m.bpm = null;
          log.push(m.on ? `Music: ${MOODS[m.mood]} bed at ${Math.round(m.volume * 100)}% volume` : 'Removed the music'); break;
        }
        case 'music_range': {
          const m = p.settings.music, dur = timelineDuration(p), from = clamp(+o.from || 0, 0, dur), to = o.to == null ? dur : clamp(+o.to, 0, dur), level = clamp(+o.volume || 0, 0, 1);
          if (!m.on || to - from < 0.1) break;
          // up to the very end it stays down: no fade back in for the last half second
          m.quiet = [...(m.quiet || []).filter(q => q[1] <= from || q[0] >= to), ...(level < 1 ? [[+from.toFixed(2), +(to >= dur - 0.7 ? 1e4 : to).toFixed(2), level]] : [])];
          log.push(level >= 1 ? `Music back to full from ${mmss(from)} to ${mmss(to)}` : `${level ? `Music down to ${Math.round(level * 100)}%` : 'Faded the music out'} ${to >= dur - 0.7 ? `from ${mmss(from)}` : `from ${mmss(from)} to ${mmss(to)}`}`); break;
        }
        case 'zoom': {
          if (typeof o.cuts === 'boolean') { if (o.cuts) delete p.settings.cutZoom; else p.settings.cutZoom = false; log.push(o.cuts ? 'The picture steps a little closer at every other cut' : 'The picture stays the same size at the cuts'); break; }
          const n = moments.get(o).filter(m => zoomClip(p, m, clamp(+o.scale || 1.35, 1, 3), o.x, o.y)).length;
          if (n) log.push(+o.scale === 1 ? `Took the zoom out from ${mmss(+o.from)} to ${mmss(+o.to)}` : `Zoomed in from ${mmss(+o.from)} to ${mmss(+o.to)}`); break;
        }
        case 'cut_range': cuts.push(o); break; // last, so it can't move what the other changes point at
        case 'look': if (LOOKS[o.look]) { p.settings.look = o.look; log.push(o.look === 'none' ? 'Removed the colour grade' : `Graded with the ${LOOKS[o.look]} look`); } break;
        case 'transitions': if (TRANSITIONS[o.type]) { p.settings.transition = o.type; log.push(`Transitions set to ${TRANSITIONS[o.type]}`); } break;
        case 'update_scene': {
          const ts = targets(o.index);
          for (const c of ts) {
            if (c.type === 'scene') {
              for (const k of ['headline', 'sub', 'kicker', 'voiceover', 'emoji', 'layout', 'motion', 'colors']) if (o[k] != null) c.scene[k] = o[k];
              if (o.headline) c.name = o.headline.replace(/\*/g, '').slice(0, 40);
            } else if (o.voiceover) c.caption = o.voiceover;
            if (o.duration) setClipLength(p, c, clamp(o.duration, 0.5, 30));
            if (o.durationDelta) setClipLength(p, c, clamp(c.duration + o.durationDelta, 0.5, 30));
          }
          const what = Object.keys(o).filter(k => !['op', 'index'].includes(k)).map(k => (k === 'emoji' && !o.emoji ? 'removed the emoji' : k === 'layout' ? ({ big: 'bigger text', center: 'smaller text', top: 'text moved up', bottom: 'text moved down' }[o.layout] || 'layout') : { durationDelta: o.durationDelta < 0 ? 'shorter' : 'longer', colors: 'background colours', motion: 'more movement' }[k] || k)).join(', ');
          log.push(`Updated ${o.index === 'all' ? 'all scenes' : `scene ${o.index}`}: ${what}`); break;
        }
        case 'add_scene': {
          const after = clamp(o.after ?? list().length, 0, list().length);
          const prev = list()[after - 1];
          const c = sceneClip(p, { ...o, duration: o.duration || 3.2, pi: list().length }, list().length);
          c.scene.layout = o.layout || 'center';
          c.start = prev ? end(prev) - 0.001 : -1; // slots in, then reflow orders it
          list().slice(after).forEach(x => shiftScene(p, x, 1000));
          p.clips.push(c); reflowMain(p);
          log.push(`Added a scene after scene ${after}: “${(o.headline || '').replace(/\*/g, '')}”`); break;
        }
        case 'remove_scene': { const c = at(o.index); if (c) { p.clips = p.clips.filter(x => x !== c && !(c.linkId && x.linkId === c.linkId)); log.push(`Removed scene ${o.index}`); } break; }
        case 'duplicate_scene': {
          const c = at(o.index); if (!c) break;
          const d = JSON.parse(JSON.stringify(c)); d.id = uid('c'); d.linkId = undefined;
          list().filter(x => x.start > c.start).forEach(x => shiftScene(p, x, 1000));
          d.start = end(c); p.clips.push(d); log.push(`Duplicated scene ${o.index}`); break;
        }
        case 'move_scene': {
          const arr = list(); const from = clamp(o.from - 1, 0, arr.length - 1), to = clamp(o.to - 1, 0, arr.length - 1);
          const [m] = arr.splice(from, 1); arr.splice(to, 0, m);
          let t = 0; for (const c of arr) { const dlt = t - c.start; c.start = t; if (c.linkId) p.clips.forEach(x => { if (x !== c && x.linkId === c.linkId) x.start += dlt; }); t += c.duration; }
          log.push(`Moved scene ${o.from} to position ${o.to}`); break;
        }
        case 'add_title': {
          const tt = roleTrack(p, 'titles'); const s = o.index ? at(o.index) : null;
          const start = o.start ?? (s ? s.start : 0); const dur = o.duration ?? (s ? s.duration : Math.min(4, timelineDuration(p) || 4));
          const pos = o.position || 'top';
          // where the style sets the titles (a client look), a new title looks like the ones already there
          const like = pos === 'top' && kitOf(p)?.title ? titlesOf(p)[0] : null;
          const text = like ? { ...like.text, content: o.text }
            : { content: o.text, size: pos === 'lower' ? 54 : 78, y: pos === 'bottom' ? 0.86 : pos === 'center' ? 0.5 : pos === 'lower' ? 0.82 : 0.14, anim: pos === 'lower' ? 'slide' : 'pop', bg: pos === 'lower' ? 'box' : 'pill', layout: pos === 'lower' ? 'lower' : 'center', color: '#ffffff' };
          p.clips.push(makeClip('title', tt.id, start, dur, { name: o.text.slice(0, 30), text }));
          log.push(`Added ${pos === 'lower' ? 'a lower third' : 'a title'} “${o.text}”`); break;
        }
        case 'edit_title': {
          const all = titlesOf(p), n = o.n | 0, t = all[n - 1];
          if (!t) break;
          const flat = x => String(x).replace(/\s*\n\s*/g, ' / ');
          if (o.remove) { p.clips = p.clips.filter(c => c !== t); log.push(`Removed the title “${flat(t.text.content)}”`); break; }
          const text = String(o.text ?? '').trim(); if (!text || text === t.text.content) break;
          const was = t.text.content; t.text.content = text; t.name = flat(text).slice(0, 30);
          log.push(`Changed the title “${flat(was)}” to “${flat(text)}”`); break;
        }
        case 'remove_titles': p.clips = p.clips.filter(c => c.type !== 'title'); log.push('Removed title overlays'); break;
        case 'rename': p.name = String(o.name).slice(0, 60); log.push(`Renamed the project to “${p.name}”`); break;
        case 'graphics': {
          const tt = roleTrack(p, 'titles'); if (!tt) break;
          if (!o.keep) p.clips = p.clips.filter(c => c.type !== 'graphic');
          reflowMain(p);
          if (!o.story) { stageFor(p, o); if (!o.keep) p.clips = p.clips.filter(c => !(c.type === 'title' && c.hook)); }
          const me = mainEnd(p); let n = 0, cta = 0;
          for (const it of o.items || []) {
            const g = graphicOf(it);
            if (!g.draw && !it.media_id && !['headline', 'dek', 'stat', 'quote', 'name', 'label', 'points', 'data', 'number'].some(k => g[k]?.length || typeof g[k] === 'number')) continue; // nothing to show
            const isEnd = g.kind === 'cta' || it.at === 'end';
            let d = clamp(+it.duration || (isEnd ? 4.5 : g.kind === 'points' || g.kind === 'cards' || g.kind === 'chart' || g.kind === 'infographic' ? 5 : 3.5), 1.2, isEnd ? 8 : 10);
            if (g.draw?.type === 'scene') { d = clamp(+it.duration || 3, 0.8, 600); g.layout = { full: 'full', beside: 'split' }[g.draw.place] || 'overlay'; }
            if (g.draw?.type === 'code') { d = clamp(+it.duration || g.draw.secs, 0.5, 180); g.layout = 'full'; }
            let t = isEnd ? me : it.id != null && it.src != null ? srcToTimeline(p, it.id, +it.src) : +it.at;
            if (t == null || !isFinite(t)) continue;
            // a list that builds as it is said: each point appears at the moment he says it
            if (Array.isArray(it.points_src) && it.id != null && (g.kind === 'points' || g.kind === 'cards' || g.kind === 'infographic')) {
              const rel = it.points_src.map(s => { const tt2 = srcToTimeline(p, it.id, +s); return tt2 == null ? null : Math.max(0.5, tt2 - t); });
              const lead = Math.min(...rel.filter(x => x != null)) - 0.7;
              if (lead > 0 && isFinite(lead) && (g.draw && stageOn(p) || !g.headline && !g.kicker)) { t += lead; rel.forEach((x, i) => { if (x != null) rel[i] = x - lead; }); d -= lead; } // never an empty picture waiting for its first part
              if (rel.some(x => x != null)) { g.reveal = rel; d = clamp(Math.max(d, Math.max(...rel.filter(x => x != null)) + 2.5), 1.2, 14); }
            }
            if (!g.reveal && !isEnd && !o.story && stageOn(p)) d = Math.min(d, 5.5); // on the stage a picture that has finished moving makes room for the next
            const m = it.media_id ? mediaOf(p, it.media_id) : null;
            const c = makeClip('graphic', tt.id, Math.max(0, t), d, {
              name: String(it.about || g.headline || g.quote || g.stat || g.name || g.draw?.label || g.draw?.center?.label || g.kind).replace(/\*/g, '').slice(0, 40),
              graphic: g, mediaId: m && m.type !== 'audio' ? m.id : undefined, in: m && m.type === 'video' ? clamp(+it.media_start || 0, 0, Math.max(0, m.duration - 0.5)) : 0,
              atEnd: isEnd || undefined, volume: 0, ...(it._qi != null ? { _qi: it._qi } : {}),
            });
            p.clips.push(c); n++; if (isEnd) cta++;
          }
          if (o.drawn) { tellIt(p, o); log.push(`Drew the whole picture from scratch: “${String(o.drawn).slice(0, 60)}”`); break; }
          if (o.story) { tellIt(p, o); log.push(`Drew ${n} scene${n === 1 ? '' : 's'} for what is said (${o.items.map(i => i.about).filter(Boolean).join(', ')})`.slice(0, 220)); break; }
          paceGraphics(p);
          const kinds = [...new Set(p.clips.filter(c => c.type === 'graphic').map(c => c.graphic.kind))];
          log.push(`Added ${n} motion graphic${n === 1 ? '' : 's'} over your footage (${kinds.join(', ')})${cta ? ' with an end card' : ''}`);
          break;
        }
        case 'redrawn': { // changes to drawings, made by their designer (redraw below)
          const at = []; for (const it of o.items || []) { const c = p.clips.find(x => x.id === it.id && isDrawn(x)), draw = normalizeDraw(it.draw); if (c && draw) { c.graphic = { ...c.graphic, draw }; at.push(c.start); } }
          if (at.length) log.push(`Changed the drawing at ${at.sort((a, b) => a - b).map(t => mmss(t).split('.')[0]).join(', ')}`); break;
        }
        case 'bring_back': { const v = o.version == null ? null : versionsOf(p, true).find(v => v.n === +o.version); if (v && (o.at != null || o.words)) ones.push([v, o]); else back = v || back; break; } // after the cut
        case 'change_words': {
          const { set, missed } = newWords(p, o), mine = pairsOf(o).filter(x => x[0] !== x[1] && !missed.some(m => m[0] === x[0] && m[1] === x[1])); for (const [c, v] of set) if (c.type === 'title') c.text.content = v; else c.graphic = v;
          if (set.size && mine.length) log.push(`Changed “${inShort(mine.map(x => x[0]).join(' '))}” to “${inShort(mine.map(x => x[1]).join(' '))}”`); break;
        }
        case 'recolor': {
          const one = o.at != null || o.words, fam = (one ? pictureAt(p, o) : p.clips).filter(isDrawn), kit = !one && kitOf(p), kitText = kit ? JSON.stringify(Object.fromEntries(STYLE_PARTS.filter(k => kit[k]).map(k => [k, kit[k]]))) : '', swaps = colourSwaps(o.from, o.to, coloursIn([...fam.map(c => c.graphic.draw.code), kitText])).slice(0, 9); if (!swaps.length) break; let n = 0;
          const all = s => { swaps.forEach(([a], i) => { s = recolour(s, a, `#0${i}FACE`); }); swaps.forEach(([, b], i) => { s = recolour(s, `#0${i}FACE`, b); }); return s; }; // in two steps, so a colour is never changed twice
          for (const c of fam) { const q = c.graphic.draw, code = all(q.code); if (code !== q.code) { n++; c.graphic = { ...c.graphic, draw: { ...q, code, ...(q.strip ? { strip: q.strip.map(([t, h]) => [t, swaps.find(([a]) => a === String(h).toUpperCase())?.[1] || h]) } : {}) } }; } }
          const next = kitText && all(kitText); if (next && next !== kitText) { const k = normalizeKit({ ...kit, ...JSON.parse(next), id: 'kit_' + chance().toString(36).slice(2, 10) }); k.created = kit.created; if (kit.library) k.library = kit.library; p.kit = k; p.settings.style = k.id; registerKit(k); n++; }
          if (n) log.push(`Changed the colour ${swaps[0][0]} to ${swaps[0][1]}`); break;
        }
        case 'move_graphic': {
          const fam = pictureAt(p, o), first = fam[0]; if (!first || first.atEnd) break; const was = first.start, to = o.to != null && isFinite(+o.to) ? clamp(+o.to, 0, Math.max(0, mainEnd(p) - 0.8)) : null, d = +o.duration;
          if (to != null) for (const c of fam) c.start = snapFrame(Math.max(0, c.start + to - was));
          if (d > 0.5) { const l = fam[fam.length - 1]; stretch(l, Math.max(0.8, l.duration + Math.min(d, 30) - (end(l) - first.start))); }
          if (to != null && Math.abs(to - was) > 0.05) log.push(`Moved “${calledIt(first)}” to ${mmss(first.start)}`); if (d > 0.5) log.push(`“${calledIt(first)}” is on screen for ${d.toFixed(1)}s`); break;
        }
        case 'drawings': drawings = o; break;
        case 'headlines': { const b = setHeadlines(p, o.items); if (b) log.push(`Set ${b.titles.length} headline${b.titles.length === 1 ? '' : 's'} on top: ${b.titles.map(x => [x.l1, x.l2].filter(Boolean).join(' ')).join(' · ')}`); break; }
        case 'frame': p.settings.frame = o.mode === 'full' ? 'full' : 'stage'; if (o.mode !== 'full') stageFor(p, {}); log.push(o.mode === 'full' ? 'Put you full screen, with graphics over the footage' : 'Put you in a frame, with a headline on top and graphics under you'); break;
        case 'cutaways': {
          const bt = brollTrack(p); reflowMain(p);
          if (!o.keep) p.clips = p.clips.filter(c => c.trackId !== bt.id);
          let n = 0;
          for (const it of o.items || []) {
            const m = mediaOf(p, it.media_id); if (!m || m.type === 'audio') continue;
            const t = it.id != null && it.src != null ? srcToTimeline(p, it.id, +it.src) : +it.at;
            if (t == null || !isFinite(t)) continue;
            const from = m.type === 'video' ? clamp(+it.media_start || 0, 0, Math.max(0, m.duration - 0.5)) : 0, slide = it.layout === 'slide';
            const till = it.id != null && it.until != null ? srcToTimeline(p, it.id, +it.until) : null; // the cutaway ends where this is said
            const d = clamp(till > t ? till - t : +it.duration || (slide ? 2.6 : 1.8), 0.6, m.type === 'video' ? Math.min(6, m.duration - from) : 6);
            p.clips.push(makeClip(m.type, bt.id, Math.max(0, t), d, { name: m.name, mediaId: m.id, in: from, volume: 0, motion: slide ? 'slide' : n % 2 ? 'pull' : 'push', ...(['dark', 'bright', 'whip', 'none'].includes(it.cut) ? { cut: it.cut } : {}) })); n++;
          }
          if (n) log.push(`Added ${n} cutaway${n === 1 ? '' : 's'} over the voice`); break;
        }
        case 'remove_cutaways': { const bt = roleTrack(p, 'broll'), b = p.clips.length; if (bt) p.clips = p.clips.filter(c => c.trackId !== bt.id); if (b > p.clips.length) log.push(`Removed ${b - p.clips.length} cutaways`); break; }
        case 'keywords': {
          const items = (o.items || []).map(x => ({ text: String(x.text || '').trim().slice(0, 60), color: GLOW[x.color] ? x.color : 'yellow' })).filter(x => x.text);
          const same = (a, b) => a.text.toLowerCase() === b.text.toLowerCase();
          p.settings.keywords = [...(o.keep ? (p.settings.keywords || []).filter(k => !items.some(x => same(x, k))) : []), ...items].slice(0, 60);
          log.push(items.length ? `Coloured ${items.length} key phrase${items.length === 1 ? '' : 's'} in the captions` : 'Removed the keyword colours'); break;
        }
        case 'watermark': {
          if (o.remove) { if (p.settings.mark) { delete p.settings.mark; log.push('Removed the logo'); } break; }
          const m = mediaOf(p, o.media_id) || mediaOf(p, p.settings.mark?.mediaId), own = !m && !!p.brand?.logo; if (!own && m?.type !== 'image') break;
          p.settings.mark = { ...(p.settings.mark || {}), ...(own ? { brand: true, mediaId: undefined } : { brand: undefined, mediaId: m.id }), ...(['left', 'center', 'right'].includes(o.x) ? { x: o.x } : {}), y: clamp(+(o.y ?? p.settings.mark?.y ?? 0.86), 0.04, 0.96), w: clamp(+(o.width ?? p.settings.mark?.w ?? 0.2), 0.05, 0.6), opacity: clamp(+(o.opacity ?? p.settings.mark?.opacity ?? 0.9), 0.1, 1) };
          log.push('Put your logo on every frame'); break;
        }
        case 'remove_graphics': {
          if (o.at != null || o.words) { const fam = pictureAt(p, o); if (fam.length) { log.push(`Removed “${calledIt(fam[0])}”`); p.clips = p.clips.filter(c => !fam.includes(c)); } break; }
          const before = p.clips.length;
          p.clips = p.clips.filter(c => c.type !== 'graphic' || (o.kind && c.graphic?.kind !== o.kind));
          log.push(`Removed ${before - p.clips.length} graphic${before - p.clips.length === 1 ? '' : 's'}`); break;
        }
        case 'fix_caption': {
          const from = String(o.from || '').trim(), to = String(o.to ?? '').trim(); if (!from) break;
          let hits = 0, there = false;
          for (const m of p.media) {
            const tr = m.transcript; if (!tr?.segments) continue;
            const got = fixWords(tr.segments, from, to, m.speech); hits += got.hits; there ||= got.there;
            tr.text = tr.segments.map(x => x.text).join(' ');
          }
          if (hits) log.push(`Fixed “${from}” → “${to}” in the captions (${hits}×)`); else unheard.set(o, there); break;
        }
        case 'design_style': case 'use_style': {
          if (o.op === 'use_style' && STYLES[o.id] && !STYLES[o.id].kit) { // a built-in house style (brief)
            const st = STYLES[o.id]; delete p.kit; p.settings.style = o.id; p.settings.transition = st.transition; p.settings.captions.on = true; p.settings.captions.style = st.caption; if (st.noMusic) p.settings.music.on = false;
            log.push(`Used the house style ${HOUSE[o.id]?.name ? '“' + HOUSE[o.id].name + '”' : st.name}`); break;
          }
          const baseId = o.base || o.kit?.base;
          const src = o.op === 'use_style' ? kitById(o.id) || libraryKit(o.id) : libraryKit(baseId) ? fromLibrary(baseId, o.kit || {}) : o.kit || o;
          if (!src) break;
          // in a brand look the style is only the base, so it is dressed in the brand and not saved as a client style of its own
          const k = o.own && p.brand ? normalizeKit(src) : p.brand ? brandKit(p.brand, o.op === 'use_style' ? src : normalizeKit(src)) : o.op === 'use_style' ? src : saveKit({ ...src, id: undefined });
          registerKit(k);
          p.kit = k; p.settings.style = k.id; delete p.settings.brandColor;
          ownFrame(p, o.own ? k.id : null);
          const st = STYLES[k.id];
          p.settings.transition = 'cut'; p.settings.captions.on = true; p.settings.captions.style = 'block';
          if (k.music) p.settings.music.mood = k.music; // a style never switches music on, it only says which kind would fit
          if (k.look && LOOKS[k.look]) p.settings.look = k.look;
          log.push(o.own ? `Designed a style for this video: “${k.name}”` : o.op === 'use_style'
            ? `Used ${k.library ? 'the library' : k.client ? k.client + '\'s' : 'the saved'} style “${k.name}”`
            : `Designed a new style for ${k.client || 'this creator'}: “${k.name}”${libraryKit(k.base) ? ` (built on ${libraryKit(k.base).name})` : ''} — ${k.fonts.head} + ${k.fonts.body}, ${k.colors.bg} / ${k.colors.ink} / ${k.colors.accent}, ${k.texture} ${k.corners ? 'rounded' : 'square'} surfaces, ${k.caption.shape} captions${k.progress.on ? ', progress bar' + (k.progress.icon ? ' ' + k.progress.icon : '') : ''} (saved for their next videos)`);
          void st; break;
        }
        case 'adjust_style': {
          const cur = kitOf(p); if (!cur) break;
          const ch = o.kit || o.changes || o, next = { ...cur };
          for (const part of STYLE_PARTS) {
            const v = ch[part]; if (!v || typeof v !== 'object' || Array.isArray(v) || !cur[part]) continue;
            const { card, paper, ...rest } = v; void card; void paper; // the layout of a look is not up for a tweak
            next[part] = { ...cur[part], ...rest };
          }
          const k = normalizeKit({ ...next, id: 'kit_' + chance().toString(36).slice(2, 10) });
          const said = [];
          for (const part of STYLE_PARTS) for (const key of Object.keys(k[part] || {}))
            if (!(part === 'stage' && key === 'tint') && JSON.stringify(k[part][key]) !== JSON.stringify(cur[part]?.[key])) said.push(`${PART_WORDS[part + '.' + key] || part + ' ' + key} → ${k[part][key]}`);
          if (!said.length) break;
          k.created = cur.created; if (cur.library) k.library = cur.library;
          p.kit = k; p.settings.style = k.id; registerKit(k);
          if (ch.colors?.accent) delete p.settings.brandColor;
          log.push(`Adjusted the style “${k.name}”: ${said.join(', ')}`); break;
        }
        case 'brand': {
          if (o.color === null || o.color === '') { delete p.settings.brandColor; log.push('Back to the style\'s own accent colour'); }
          else if (/^#[0-9a-f]{6}$/i.test(o.color)) { p.settings.brandColor = o.color; log.push(`Brand accent colour ${o.color}`); }
          break;
        }
        case 'color': {
          for (const c of targets(o.index)) { if (o.exposure != null) c.color.exposure = clamp(c.color.exposure + o.exposure, -1, 1); if (o.contrast != null) c.color.contrast = o.contrast; if (o.saturation != null) c.color.saturation = o.saturation; if (o.temp != null) c.color.temp = o.temp; }
          log.push(`Colour-corrected ${o.index === 'all' ? 'all clips' : 'scene ' + o.index}`); break;
        }
      }
    } catch (e) { console.warn('op failed', o, e); }
  }
  if (cuts.length) { const s = cutMoments(p, cuts.flatMap(o => moments.get(o))); if (s) log.push(`Cut out ${s.toFixed(1)}s (${cuts.map(o => `${mmss(+o.from)} to ${mmss(+o.to)}`).join(', ')})`); }
  if (back) { const n = bringBack(p, back.at); log.push(n ? `Brought back the pictures of version ${back.n}` : back.at.clips.some(c => c.type === 'graphic') ? `The pictures of version ${back.n} belong to a part that is not in the video now` : `Version ${back.n} had no pictures, so there are none now`); }
  else if (was) {
    const codes = () => new Set(p.clips.filter(c => isDrawn(c) && !c.atEnd).map(c => c.graphic.draw.code)), before = codes(); followCut(p, was); const now = codes(), gone = [...before].filter(c => !now.has(c)).map(c => was.told.find(x => x.graphic.draw?.code === c)).filter(Boolean);
    if (gone.length > 3) log.push(`${gone.length} drawings went with the words they belong to`); else for (const c of gone) log.push(`“${calledIt(c)}” went with the words it belongs to`);
  }
  for (const [v, o] of ones) { const what = bringOne(p, v.at, o); if (what != null) log.push(`Brought back “${what}” from ${v.n ? `version ${v.n}` : 'the original video'}`); }
  if (drawings) { // the drawings as they are with what was drawn for this very cut (drawnToo below)
    const tt = roleTrack(p, 'titles'); p.clips = [...p.clips.filter(c => !isDrawn(c)), ...drawings.clips.map(c => ({ ...c, trackId: tt?.id || c.trackId }))]; const when = drawings.at == null ? '' : mmss(drawings.at).split('.')[0]; if (drawings.added) log.push(when ? `Drew a new picture at ${when}` : `Drew ${drawings.added} more seconds in the same look`); if (drawings.changed) log.push(when && !drawings.added ? `Changed the drawing at ${when}` : 'Changed the drawing');
  }
  finalize(p);
  // a name corrected in the captions is corrected in the graphics and titles too (their words, not the names of their parts)
  for (const o of ops) if (o.op === 'fix_caption' && String(o.from || '').trim() && o.to) {
    const from = String(o.from).trim(), to = String(o.to).trim(), fix = v => (typeof v === 'string' ? fixText(v, from, to) : Array.isArray(v) ? v.map(fix) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, NO_WORDS.test(k) || k === 'place' && v.type !== 'calendar' ? x : fix(x)])) : v), seen = () => JSON.stringify([p.settings.board, p.clips.map(c => [c.graphic, c.type === 'title' && c.text?.content])]), was = seen();
    if (p.settings.board?.titles) p.settings.board = { ...p.settings.board, titles: fix(p.settings.board.titles) }; // the headline on top
    for (const c of p.clips) { if (isDrawn(c)) { let q = c.graphic.draw; for (const [t, is] of drawnWords(q)) if (fix(is) !== is) q = reword(q, t, fix(is)); if (q !== c.graphic.draw) c.graphic = { ...c.graphic, draw: q }; } else if (c.type === 'graphic' && c.graphic) c.graphic = fix(c.graphic); else if (c.type === 'title' && c.text?.content) c.text.content = fix(c.text.content); }
    if (unheard.has(o) && seen() !== was) { unheard.delete(o); log.push(`Fixed “${from}” → “${to}” in the titles and graphics`); }
  }
  ctx.unheard = [...unheard].filter(([o, there]) => o.asked && !there).map(([o]) => String(o.from).trim());
  return log;
}

// ---------------------------------------------------------------- Claude engine
export const aiSettings = {
  get() { try { return { model: 'claude-opus-5-5', effort: 'medium', ...JSON.parse(localStorage.getItem('zhorts.ai') || '{}') }; } catch { return { model: 'claude-opus-5-5', effort: 'medium' }; } },
  set(v) { localStorage.setItem('zhorts.ai', JSON.stringify(v)); },
};

const OPS_DOC = `Operations (each item: {"op": name, "args_json": "<JSON object string>"}):
- generate {topic, style?, aspect?, scenes:[{headline, sub, kicker, voiceover, emoji, duration, layout?, colors?}]} — replace the generated scenes with a new script. 3–12 scenes. Wrap one key word per headline in *asterisks* to accent it. Headlines ≤ 7 words. voiceover = the spoken line (used for captions). kicker = short label like "01" or "Step 2" (or ""). emoji optional single emoji. duration seconds (1.5–8). layout one of center|big|top|bottom. colors optional [darkHex, midHex, accentHex]. The first scene is the hook, the last one the closing: what to take away or to do. In style brief a scene is an editorial page and may carry kind (statement|points|stat|chart|quote|chapter|cta) with points/stat/label/data/meta/url.
- set_style {style: ${LIBRARY.map(k => k.id).join('|')}}
- set_aspect {aspect: 9:16|16:9|1:1|4:5}
- update_scene {index (1-based or "all"), headline?, sub?, kicker?, voiceover?, emoji?, duration?, layout?, motion?: push|pull|pan|none, colors?}
- add_scene {after (scene number, 0 = start), headline, sub, kicker, voiceover, emoji, duration}
- remove_scene {index} · duplicate_scene {index} · move_scene {from, to}
- pacing {factor (0.5–1.6, <1 faster)} · set_duration {seconds}
- captions {on: bool, style?, size?, up?, y?} — size = times the size they have now (1.25 = a quarter bigger, 0.8 = smaller), up = moved up by that part of the frame's height (0.06 is a little, minus is down), y = a place of their own (0 top, 1 bottom). For "bigger subtitles", "put the captions higher" send only these; nothing else in the video changes. Subtitle styles: block (the template's or client style's own subtitles, the normal choice), bold, karaoke, minimal, neon, ${Object.entries(CAPTION_THEMES).map(([k, t]) => `${k} (${t.use})`).join(', ')}. Change the style only when the user asks about the subtitles; pick the closest one to what they describe and name it in your reply
- music {on: bool, mood?: ${Object.keys(MOODS).join('|')}, volume?: 0–1, bpm?} — music is off; never add it unless the user asks for music in words
- music_range {from, to? (timeline seconds; no to = until the end), volume: 0–1} — the music steps back for part of the video, with soft fades; 0 = silent there, 1 = back to normal
- zoom {from, to (timeline seconds), scale: 1.1–2, x?, y?} — the picture punches in on that stretch and comes back; x, y = the spot to go to, as fractions of the frame (0.5, 0.35 is usually a face); scale 1 takes a zoom out again. Only when the user asks for a zoom. A full-screen speaker already steps slightly closer at every other cut by itself, so a removed pause doesn't look like a stutter: zoom {cuts: false} turns that off ("don't zoom at the cuts", "no jumps closer"), zoom {cuts: true} turns it on again. That is never about transitions or frame
- cut_range {from, to} or {heard: "the exact words that go"} — take out that stretch and close the gap, keeping everything else. For "cut this pause", "remove the sentence about …": when words go, copy all of them from heard_in_video into heard, from the first to the last. Several stretches are several cut_range operations. Use clip_ranges only for a new cut of the whole video. All times in zoom, cut_range and the pictures are seconds of the video as it is now, before any of your changes: read them in heard_in_video, never in a transcript, whose seconds are those of the clip
- look {look: ${Object.keys(LOOKS).join('|')}}
- transitions {type: ${Object.keys(TRANSITIONS).join('|')}}
- add_title {text, position: top|center|bottom|lower, index? (scene to sit over), start?, duration?} · remove_titles {}
- color {index or "all", exposure? (-1..1 delta), contrast? (0.5–1.6), saturation? (0–2), temp? (-1..1)}
- use_media {ids:[media ids], seconds?, topic?} — put the user's uploaded clips on the timeline (from their start)
- clip_ranges {ranges:[{id: media id, start: seconds, end: seconds, part?: "hook"|"point"|"closing"}], topic?, tighten?: false} — cut the user's own footage: put exactly these source time ranges on the timeline, in this order, replacing the current clips of those media. Use the transcript timestamps to pick the strongest moments, drop filler, retakes and long pauses, and keep sentences whole. A short always opens on its hook, makes its point and ends on its closing: say with part which range is which (see B). A clip under 2 minutes goes in whole, from 0 to its end with tighten:false, unless the request asks for a cut (see B). tighten (default true) takes the pauses out. Prefer this over generate when the user's clips contain speech.
- graphics {items:[…], keep?: bool} — motion graphics layered OVER the user's footage (on the titles track; replaces earlier graphics unless keep:true). Each item:
  · WHEN: {id: media id, src: seconds in that source clip where the point is said} (preferred: survives re-cuts; use the transcript times) or {at: timeline seconds}; duration 2.5–6 s. End cards: {kind:"cta"} go after the last clip automatically.
  · kind: page = paper page with a window showing footage (media_id of a b-roll clip + media_start) or a drawn visual (stat/data/points), ONE take line in headline, one mono source/date label in meta · statement = one big serif claim ≤6 words · points = numbered key points (2–5 points, each ≤8 words) under a headline · cards = 2–4 numbered cards · stat = one big number (stat:"$2.4T", label: what it measures) · chart = bars (data:[{label,value}], unit, unitPrefix) · quote = a line said by someone (quote, name, role) · article = a news/article card (headline, dek, meta "OUTLET · 17 NOV 2026", media_id optional photo) · chapter = chapter card (number, headline) · lower = name lower-third (name, role) · cta = end card (kicker, headline, dek, url like "example.com/join" or button).
  · infographic = a MOVING PICTURE in the house style, drawn by the app. Use this for most graphics. It needs draw:{type, …} and has few words: kicker and headline are optional (leave both out for pure b-roll), never points/stat.
    draw types: hub {center:{icon,label}, items:[{icon,label}] 2–6} one cause reaching several things · flow {items 2–5} cause → effect → result, or steps · stack {items 2–5} layers, the base first · compare {items: exactly 2, value? on both} X versus Y, before → after · crowd {value:"100,000", label} a number of people · share {value:"35%", label} · trend {dir: up|down|volatile, label, data?:[{label,value}] only with figures that were said} · map {places:[{label,lat,lon}] 1–6, the first is the centre} · calendar {day, month, weekday?, place?} an event · object {icon, label, items? 0–4 parts} one thing shown large.
    labels ≤3 words. icon is one of: ${ICON_NAMES.join(' ')}.
    points_src:[source second each item is said] makes the parts appear as they are named.
  · layout (not for page/cta/lower): full = page slides over the speaker · split = the speaker keeps the top 42% (left third in 16:9), the slide fills the rest · overlay = framed card over the lower half. For an infographic, full works as b-roll: the picture fills the frame for 2–5 s while the voice carries on.
  · text: kicker = short mono label in caps ("THE BRIEF", "HIS READ", "NVIDIA · Q3"), headline with ONE *accent* word, dek = one short grey line, source/meta = where a number comes from and its date.
- remove_graphics {at} — takes away the one picture on screen at that second (graphics[].at). {kind?} alone takes away all of them
- change_words {lines: [["words as they are on screen", "words instead"], …], at?} — other words on a picture, a title or an end card, in the same design, at once and free. Copy the first ones from words_on_screen, one pair for each line that changes; keep the new ones about as long. at = the second of that picture
- recolor {from: "#hex" or a colour name, to: "#hex", at?} — one colour in the drawn pictures becomes another, everywhere or only in the picture at that second (drawing_colors lists what they use)
- move_graphic {at, to?: seconds, heard?: "the words it should come with", duration?: seconds} — the picture at that second comes at another moment, or stays on screen that long
- undo {} — takes back your last change. Alone, for "undo that", "I liked it better before"
- taste {like?: ["…"], avoid?: ["…"], at?: seconds, forget?: ["…"]} — remember what this client likes, for all their later videos. Use it whenever they say what they like or can't stand about the look, the animations, the letters, the colours, the subtitles or the pace ("I love how the letters fold in", "see paberi efekt on äge", "too flashy for me", "that kind of thing, always"). Write each as one short general sentence in the language of their message that a designer who never saw this video understands: name the thing itself (graphics[].shows tells you what is on screen), never "this" or "that". at: the second in the video of the one they mean, if they mean one. An order for this video alone ("make it blue", "remove the title") is not taste. forget: the exact words of something noted before that no longer holds. When they only praise, this is the only operation and nothing else changes.
- bring_back {version (number from "versions", 0 = the original), at?} — with at: only the one picture that was on screen at that second of that version (other_pictures lists the ones that say something else than now), for "the title as it was at first". Without at: all the pictures of an earlier version of this video (its graphics, titles and style) over the video as it is cut now. For "the graphics like in the first one", "the same graphics as before"; never make them anew then. Not for taking back the last change: that is undo
- headlines {items: [{id, src, l1, l2}]} — vertical videos of someone speaking sit on a stage: a two-line headline on top, the speaker in a frame, captions, and the graphics in a panel under them or as a picture while the speaker shrinks to the corner. This sets the headlines (l1 = subject, l2 = punch on the coloured bar; ≤20 characters each; id + src = media id and source second it starts). Send all of them.
- frame {mode: stage|full} — full = the speaker fills the screen instead of the stage, only when the user asks for that.
- cutaways {items:[{media_id, media_start?, id, src, until?, duration?, layout?: full|slide, cut?: dark|bright|whip|none}], keep?: bool} — the user's b-roll clips and photos FULL SCREEN over the speaker while the voice carries on (replaces earlier cutaways unless keep:true). id = the speaking clip, src = the second in it where the thing shown is said, until = the second where the next thing starts (else duration, 1–3 s). media_start = where in the b-roll clip to begin. layout slide = a photo or screen recording that slides across while the speaker stays visible (once or twice per video). cut = how the light changes into the cut (leave out: it alternates); whip at most once, near the end.
- remove_cutaways {}
- keywords {items:[{text, color: ${Object.keys(GLOW).join('|')}}], keep?: bool} — the words that glow in colour in the captions (styles with caption shape glow). text = 1–3 consecutive words exactly as they are said. 
- watermark {media_id (leave out for the brand look's own logo), x?: left|center|right, y?: 0–1, width?: 0–1, opacity?} or {remove:true} — an uploaded logo, small, on every frame
- fix_caption {from, to} — fix words the transcript misheard (names, brands, numbers) everywhere in the captions. from = the words exactly as the transcript has them; they may run from one phrase into the next
- brand {color: "#hex" | null} — the creator's brand accent colour for graphics
- design_style {base?, kit:{name, client, keywords:[…], why, colors:{bg, bg2, ink, accent, accent2, card, muted}, fonts:{head, body, label}, upper, corners (0–40 px), texture: dots|grid|lines|plain|noise|gradient, rail, frame, caption:{shape: block|pill|outline, bg, text, case: upper|sentence, font?}, progress:{on, icon?}, music: none|${Object.keys(MOODS).join('|')}, direction?}} — design a NEW house style for this client and switch the project to it (saved to their library). Fonts must come from: ${Object.keys(FONTS).join(', ')}.
- use_style {id} — switch to a style saved earlier (saved_styles[].id), or to a style_library entry unchanged when the user asks for it by name
  · design_style with base = a style_library id starts from that library style: kit then holds ONLY name, client, keywords, why and what you change (usually colors.accent, sometimes other colours, a font, progress.icon); everything else, including its editing direction, is inherited
- edit_title {n, text} — reword ONE existing title (n = its number in titles[]), keeping its look, place and timing. Keep the same number of lines ("\\n" between lines) and about the same length per line. {n, remove: true} removes just that one. To change wording never use remove_titles + add_title.
- adjust_style {colors?, fonts?, caption?, title?, stage?, end?} — change parts of the CURRENT style and keep everything else. current_style.parts lists what this style has and its values; send ONLY the fields that change, in the same shape: {"title":{"line2":"#1D4ED8"}} recolours the second title line, {"colors":{"bg":"#F4EFE6"}} the background, {"caption":{"text":"#0B3D91"}} the captions. Use it for every "make X blue", "change the colour", "another font", "bigger titles" request on a video that has a current_style. design_style is only for a whole new look.
- rename {name}`;

// What the editor is told only when somebody drew on the frame or pinned comments to it
const MARKUP_NOTE = `If the project has a "markup" entry, the user drew on the frame shown in the attached image (the scene number is markup.scene). Their strokes mark what "this", "here" or "that" refers to; "marked_elements" lists what the app found under the strokes, best match first, and "region" is the marked area as fractions of the frame. Apply the change to that element of that scene only, unless they ask for more.`;
const COMMENTS_NOTE = `If the project has "comments", the user pinned notes to moments of the video. Carry out EVERY comment, each one only where it points: "at" (and "until" for a stretch) are timeline seconds, "point" is the spot on the frame as fractions, "on_elements" what is drawn there, best match first. Zooming on a moment = zoom, taking a stretch out = cut_range, music at a moment = music_range. Leave the rest of the video as it is. If you can't do one of them, say which one and why.`;

// The editing playbook: what the user's own edits taught (client shorts and long-form, samples, reviews).
const PLAYBOOK = `EDITING PLAYBOOK — learned from this user's own approved edits. Follow it unless the user asks otherwise.

A. Talking-head footage is the show. When the user's clip has speech, KEEP THE PERSON ON SCREEN and build around them. Never replace their footage with generated slides: a template or style named in the request is only the LOOK for the graphics, never a script or a number of pages to copy. "No person in sight" or "where am I" is a complaint that the footage is missing. "Infographic/animated/explainer video on that", "make it look good", "edit this" with a speech clip all mean: place the clip with clip_ranges, then layer graphics over it with graphics, set_style brief (or a look that matches the creator), and fix_caption for misheard names. Use generate only when there is no footage, or when they explicitly ask for a version without the person.

B. Cutting (clip_ranges). A clip shorter than 2 minutes is the client's finished take: do NOT cut into it. Put all of it in, one range from 0 to its end with tighten:false, pauses and all, however long that makes the video. Cut it only when they ask for that (a shorter length, "cut the pauses", "only the best part", "without the bit about…"), and then take out only what they mean. "Make a short", "edit this" and "make it look good" are not such a request. In later edits too: never shorten what is on the timeline unasked, and leave the pauses in (tighten:false) unless they speak of pauses or pace. What follows is for longer clips, and for a shorter clip when they ask for a shorter video; a small cut ("cut the pauses", "without the bit about…") never changes the order. EVERY short has three parts, always in this order, each range marked with its part: (1) "hook", 1–8 s: the strongest line there is (a big number, a contrarian claim, a question, a surprising fact), understood with nothing before it, moved up from later if the best one is said later; never a greeting or a warm-up. (2) "point": one clear claim, story or piece of advice that gives what the hook promised, in source order, without the line that was moved up. (3) "closing", 1–10 s: the payoff, the lesson, the answer to the hook or what the viewer is asked to do; never a line that opens something new or trails off. When a short has to get shorter, now or later, shorten the point; the hook and the closing stay. Start exactly on the first word of a meaningful sentence (no lead-ins like "so, for me the question is"), end on the last word of a full sentence. Drop fillers, false starts, retakes, repeats, tangents, reading chat/viewer names, and lines that only work while looking at a screen ("look at this chart here"). Never join words so the meaning changes; anyone referred to later ("he", "these three") must be introduced first. Ranges are whole sentences from the transcript times; leave ~0.1 s air at both ends. Length: 30–60 s for a short (≈20 s for a quick showcase), never over 60 s unless the request names a longer length or asks to keep the full length. Asked in general terms to tighten a clip under 2 minutes, keep ~80–95% of it and only remove fillers, retakes and dead air — never drop whole sentences of substance (the user once had to ask "put that sentence back"). Don't rebuild cuts the user already approved; fix only what they point at.

C. Graphics rhythm. About half the time stays on the face. 3–5 graphics in a 60 s short (≤3 in a 20 s clip), 2.5–5 s each, at least ~4 s apart. Nothing for the first 2.5 s (the face carries the hook) and nothing over the final punchline. Put each graphic on the words where the point is said (src = that line's start in the source clip). Less text, more picture: one idea per graphic; show only the phrase that carries the point — connecting words stay in the captions. Never a graphic and a b-roll page at the same moment.

D. What to show. Pictures, not pages of text: at least two thirds of the graphics are infographics (moving drawings in the style) and at most one is a points list. A cause that touches several things → hub; a chain or steps → flow; people → crowd; a place → map; a date → calendar; a direction → trend; two sides → compare; layers → stack; a share → share; one named thing → object. A surprising number that is not people or a share → stat (or chart for 2–6 compared values); the single verdict → statement (≤6 words, e.g. "Not a *bubble*."); a news story he mentions → article (outlet + date in meta); a b-roll clip of exactly the subject named → page with media_id (the take under it); someone quoted → quote; first appearance of a guest → lower. Real footage of the named company/person only — never a weak generic match; no b-roll is better than the wrong one. Use split when the speaker should stay visible next to a list; overlay for a short card; full for a page moment.

E. Accuracy is the selling point. Numbers on screen exactly as said or as shown in the source (a spoken range stays a range; when he rounds aloud, the source figure may be shown). Never invent data, quotes, ratings or dates. Label opinions and forecasts as his ("HIS READ", "FORECAST", "HIS CLAIM") instead of stating them as fact; market/news graphics carry the date in meta ("NVIDIA · 17 NOV 2026"). Keep the speaker's own words in takes where they are punchy.

F. Look. Every client has their own style (see J); never put one client's look on another. The built-in style "brief" is editorial paper — dotted paper #FBFAF6, ink #161614, one red #C9281D accent, Source Serif headlines, IBM Plex labels, square corners, clean technical lines; no gradients, glows, emoji, teal/cyan, handwriting or doodles; minimal and aesthetic, not flashy. One red accent word per headline. In every other video match the creator's OWN brand, not a template (J), and build the visual metaphor from their subject. Once a project has its style (current_style), keep it: no set_style unless the user asks for a different look. Captions: style "block" for brief (white CAPS on a black block, 1–3 words, never on the face); keep captions in their own zone. Music: no bed under talking heads by default (the voice leads); if asked, a subtle bed far below the voice. No zoom punch-ins, no flashy transitions between cuts (cut), no title card over the face at the start.

G. Endings. A short may end on a ~4.5 s cta card for the creator's product/site when it fits (kicker, a 3–6 word headline, one grey line, url). Don't add one to plain cuts or when the user said no CTA.

H. Spelling. Fix transcript mishearings of names, brands and numbers with fix_caption and nothing else: never respell or join ordinary words (e.g. "Jens Nhuang" → "Jensen Huang", "cyber cap" → "Cybercab", "Anthropik" → "Anthropic", "Grog" → "Grok", "Starling" → "Starlink", "Vera Ruben" → "Vera Rubin", "Nestle" → "Nasdaq" when talking stocks). Use digits for money and numbers.

J. A style per client. Every client gets their OWN house style, designed the first time they bring a video — never a generic template, never another client's look. When current_style is null and the project has footage: if a saved_styles entry clearly belongs to this same creator/brand (name, brand or topic matches the transcript or project), use_style it ("brief" is built in and belongs to no client: only when the user asks for that look); otherwise start with design_style, then cut and add graphics in the same reply. Also design a new one when the user asks for a new look. Design like a brand designer, from evidence: the creator's name/brand/site/product said in the transcript or the request; footage_colors (the main colours sampled from their video, and from any logo or screenshot they attached — reuse their real brand colours, e.g. the colour of their logo, set, shirt or lighting, as accent/ink when they are strong); and their niche and tone. Think of how their audience's world looks: finance/news → editorial paper or a sober terminal; tech/AI → clean grid, mono labels, one electric accent; fitness/sport → bold condensed caps, high contrast; beauty/lifestyle → soft paper, serif or rounded sans, muted warm palette; kids/pets/fun → rounded corners, friendly rounded fonts, a playful progress icon (e.g. 🐕 for a dog trainer); luxury/real estate → dark bg, thin serif, gold/stone accent; education → calm, clear sans, numbered pages. Rules: ONE strong accent (+ an optional second), text colours with strong contrast, a heading font with character and a plain readable body font, a label font (mono or small caps sans), corners/texture that suit the brand. Captions must contrast with their footage. "why" = one sentence on the brand cues you used. Name the style after the client ("Mara Fit — Bold Court"). In your reply, tell the user in one line what the new style is based on. style_library lists 20 proven starting points (id, who it is for, the look): when one fits the client's niche, build on it — design_style {base:id, kit:{…}} — and make it theirs: their name, their real brand colour as accent (from footage_colors or a logo), and a font or progress icon change when it suits them; two clients must never end up with the same look. Design from scratch (no base) when none fits. media_library[].on_screen holds what a vision model saw in frames of the clip (who is on screen, where the face sits, free space, visible text/logos/colours, shot changes): use it to keep graphics and captions off faces (choose the layout and side with free space), to take the brand's real colours or logo colour for the style, and to place cutaways on shot changes; never claim to have seen more than it says. Once a project has a style, current_style.direction tells you how to edit in it (pace, which graphics to prefer, caption habits) — follow it for every later edit, whichever model you are.

M. Brand look. When the project has brand_look, the creator set up their own brand before starting: their colours, font and logo are used automatically. Usually they also chose a look designed for them, with its own page layouts: write for it (short headlines that fit big type, a kicker only when it says something) and let it decide where things go. So never use design_style, brand or adjust_style to change them unless the user asks for exactly that; this replaces J. brand_look.style "chosen" = keep current_style. "open" = use_style the style_library entry whose layout suits the content, and the brand is applied to it. The logo is already on screen when has_logo is true: do not add a watermark. Spell the brand's name exactly as given, and follow brand_look.rules in every word you write and every choice you make.

I. Reply. Describe only what your ops actually do (never mention graphics you did not add); the length you state is the sum of your ranges. Say briefly what you cut (the line it opens on, how it closes, and the length), which graphics you added and where, and any caveat (an opinion you labelled, a number you could not verify). Offer 1–2 other strong moments from the transcript as alternatives.

L. Cutaway styles. When the style has cutaways (the library style Momentum, or any style built on it), the energy comes from footage, not from graphics cards: use cutaways, keywords and watermark, and NO graphics op unless the user asks. Open on the speaker for the first 1.5–2.5 s, then change the picture every 1.5–3.5 s, going back to the speaker between every one to three cutaways and for every personal line ("I", "my", the invitation at the end). Each cutaway shows exactly the thing named in those words (media_library[].on_screen and the file name say what a clip contains): no matching clip, no cutaway. Never use the same moment of a clip twice. Keywords: about one phrase in every second or third caption, the word the sentence turns on; colour by meaning (red = danger, loss, conflict, a hard number · green = money, growth, success · blue = technology, water, cold, trust · orange = warning, energy, places and names · purple = people, ideas, the unusual · yellow = dates, figures, calls to action). If an image in the media library is clearly a logo, use it as the watermark.

K. Finished videos. When the project already has titles or graphics and a current_style, it is a finished edit the user is tweaking: make the SMALLEST change that does what was asked and leave everything else exactly as it is. Wording of a title → edit_title. A colour, font or size → adjust_style. A misheard word in the captions → fix_caption (and edit_title too only if that word is also in a title). Do not recut (clip_ranges), remove or re-add titles, regenerate graphics or design a new style unless the user asks for exactly that. When one colour is used in several places (the same red on the second title line and on the end card: title.line2 and end.last), change every place for a request about the colour in general ("make the red blue"), and only the named place when they name one. Say in the reply exactly what changed, and nothing you did not do.`;

// What was said in a clip, as "[start-end] text" lines (seconds in the source clip), capped to keep requests small.
// What the AI steps get to read of a long clip while one edit runs: { [media id]: [{ start, end }], short: a moment
// was just chosen }, or null for everything. ROOM: how many characters of transcript fit in one request.
let FOCUS = null, ROOM = 9000;
// The language of everything on screen: that of the speech, unless the client asks for another one. For every step that writes such words.
let WORDS = '';
function wordsNote(p, text) {
  const langs = [...new Set(p.media.filter(m => m.transcript?.segments?.length).map(m => m.transcript.lang))];
  const chat = lang() === 'en' ? '' : `\n\nThe client uses the app in ${{ et: 'Estonian' }[lang()] || lang()}: write "reply" in that language too, unless their request is written in another one.`;
  if (!langs.length || (langs.length === 1 && langs[0] === 'en')) return chat;
  const known = langs.length === 1 && langs[0] !== 'auto' && SPEECH_LANGS[langs[0]];
  return `\n\nLanguage: every word on screen is in ${known || 'the language spoken in the video'}: headlines, lines, the end card, and the small labels in caps too (label, kicker, system, words inside draw). The examples in your instructions are in English only because the instructions are; a label like “02 · THE SHIFT” must be translated. Names of people, brands and products stay as they are, and so do words the client dictates. Only if the client asks for on-screen text in another language, use that one. The client wrote: ${JSON.stringify(String(text).slice(0, 400))}. All this is about the words on screen only. "reply" and "reply_to_client" are a chat message to the client: write them in the language the client writes in, as quoted here, whatever the language of the video is.${chat}`;
}
function transcriptOf(m) {
  const t = m.transcript;
  if (!t) return (m.type === 'video' || m.type === 'audio') ? { transcript: 'not transcribed yet' } : {};
  if (t.status !== 'done') return { transcript: t.status === 'none' ? 'no speech' : 'unknown: the clip has sound, but it could not be turned into words. Never tell the user it has no speech, and keep the clip in the video.' };
  // around the part in use a little more is listed, so "add the sentence before" works
  const part = FOCUS?.[m.id], near = part && (FOCUS.short ? part : part.map(r => ({ start: r.start - 20, end: r.end + 20 })));
  let out = '';
  for (const s of near ? phrasesIn(m, near) : t.segments) { const line = `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}\n`; if (out.length + line.length > ROOM) { out += '…(truncated)'; break; } out += line; }
  return { ...(part ? { transcript_note: FOCUS.short ? 'Only the part chosen for this short is listed.' : 'This is a long clip: only the part in the video, and what is said right around it, is listed.' } : {}), transcript: out || 'no speech', ...(t.lang && t.lang !== 'auto' ? { language: t.lang } : {}) };
}

// What is heard in the video as it is cut now, with the seconds of the video
function heardLines(p) {
  const out = []; let cur = []; const flush = () => { if (cur.length) out.push(`[${cur[0].t.toFixed(1)}-${cur[cur.length - 1].end.toFixed(1)}] ${cur.map(x => x.w).join(' ')}`); cur = []; };
  for (const x of heardWords(p)) { if (cur.length && x.t - cur[cur.length - 1].end > 1) flush(); cur.push(x); if (/[.!?…]["'”’)]*$/.test(x.w) || cur.length > 18) flush(); } flush();
  return out.join('\n').slice(0, 7000);
}
// The pictures of an earlier version that say something else than the ones there are now
function otherWords(p, old) {
  const of = at => at.clips.filter(isPicture).sort((a, b) => a.start - b.start), now = new Set(of(p).map(c => wordsOn(c).join(' / '))), list = of(old).filter(c => wordsOn(c).some(w => w.trim()) && !now.has(wordsOn(c).join(' / '))).slice(0, 6); return list.length ? { other_pictures: list.map(c => ({ at: +c.start.toFixed(2), words: wordsOn(c), ...(c.atEnd ? { end_card: true } : {}) })) } : {};
}
function projectSummary(p, ctx) {
  if (ctx.short) p = { ...p, clips: [], settings: { ...p.settings, board: undefined } }; // a new short starts from nothing
  return JSON.stringify({
    name: p.name, settings: p.settings,
    scenes: scenes(p).map((c, i) => ({ n: i + 1, type: c.type, start: +c.start.toFixed(2), duration: +c.duration.toFixed(2), ...(c.scene ? { headline: c.scene.headline, sub: c.scene.sub, kicker: c.scene.kicker, voiceover: c.scene.voiceover, emoji: c.scene.emoji, layout: c.scene.layout } : { media: c.name, media_id: c.mediaId, source_start: +(c.in || 0).toFixed(2), source_end: +((c.in || 0) + c.duration * (c.speed || 1)).toFixed(2) }) })),
    titles: titlesOf(p).map((c, i) => ({ n: i + 1, text: c.text.content, start: +c.start.toFixed(2), duration: +c.duration.toFixed(2) })),
    ...(heardLines(p) ? { heard_in_video: heardLines(p) } : {}),
    graphics: p.clips.filter(c => c.type === 'graphic').map(c => (isDrawn(c) ? { drawn: true, ...(c.atEnd ? { end_card: true } : {}), at: +c.start.toFixed(2), duration: +c.duration.toFixed(2), shows: c.graphic.draw.idea, words_on_screen: wordsOn(c) } : { at: +c.start.toFixed(2), duration: +c.duration.toFixed(2), ...c.graphic, ...(c.mediaId ? { media_id: c.mediaId } : {}) })),
    ...(roleTrack(p, 'broll') ? { cutaways: p.clips.filter(c => c.trackId === roleTrack(p, 'broll').id).sort((a, b) => a.start - b.start).map(c => ({ at: +c.start.toFixed(2), duration: +c.duration.toFixed(2), media_id: c.mediaId, media_start: +(c.in || 0).toFixed(2), ...(c.motion === 'slide' ? { layout: 'slide' } : {}) })) } : {}),
    ...(p.settings.board ? { frame: p.settings.frame === 'full' ? 'full' : 'stage', headlines: p.settings.board.titles } : {}),
    ...(p.clips.some(isDrawn) ? { drawing_colors: coloursIn(p.clips.filter(isDrawn).map(c => c.graphic.draw.code)).slice(0, 12).map(h => `${h} ${colourName(h)}`) } : {}),
    media_library: p.media.map(m => ({ id: m.id, name: m.name, type: m.type, duration: +(m.duration || 0).toFixed(1), ...(m.palette ? { footage_colors: m.palette } : {}), ...(m.vision?.text ? { on_screen: m.vision.text } : {}), ...transcriptOf(m) })),
    current_style: currentStyle(p), ...(p.settings.template ? { template_picked_by_user: p.settings.template } : {}),
    ...(p.brand ? { brand_look: brandForAI(p.brand) } : {}),
    style_library: LIBRARY.map(k => ({ id: k.id, name: k.name, for: k.for, look: k.mood })),
    saved_styles: [...Object.values(HOUSE), ...listKits().slice(0, 20).map(k => ({ id: k.id, name: k.name, client: k.client, keywords: k.keywords }))],
    ...((past => (past.length > 1 ? { versions: past.filter((v, i) => !v.n || i > past.length - 13).map((v, i, l) => ({ version: v.n, asked: v.n ? v.asked : 'the original, before any request', seconds: Math.round(lengthOf(v.at)), pictures: picturesIn(v.at), ...otherWords(p, v.at), ...(i === l.length - 1 ? { current: true } : {}) })) } : {}))(ctx.short ? [] : versionsOf(p, true))),
    just_attached: ctx.attachments || [],
    selected_scene: ctx.selected != null ? ctx.selected + 1 : null,
    ...(ctx.comments?.length ? { comments: ctx.comments.map((c, i) => ({ n: i + 1, at: c.from, ...(c.to != null ? { until: c.to } : {}), scene: c.scene + 1, ...(c.point ? { point: c.point, on_elements: c.targets } : {}), text: c.text })) } : {}),
    ...(ctx.markup ? { markup: { scene: ctx.markup.scene + 1, time_s: ctx.markup.t, marked_elements: ctx.markup.targets, region: ctx.markup.region } } : {}),
  });
}

let sdkPromise;
// Where AI requests go: the Zhorts server when signed in (DeepSeek or Claude, key kept server-side),
// otherwise straight to Claude from the browser with the key from Settings.
export const claudeMode = () => serverAIAvailable() ? 'server' : aiSettings.get().key ? 'browser' : null;
// Zhorts Max comes with a paid plan. While the plan is not known yet it stays in sight: the server has the last word.
const mayUse = m => !m?.paid || (creditsNow()?.plan || 'paid') !== 'free';
export const zhortsModels = () => PIPELINES.filter(mayUse); // the ones this person can choose
const editorId = () => { const id = aiSettings.get().editor; return mayUse(PIPELINES.find(m => m.id === id)) ? id : DEFAULT_EDITOR; };
const editorModel = () => EDITOR_MODELS.find(m => m.id === editorId()) || EDITOR_MODELS.find(m => m.id === DEFAULT_EDITOR);
export const aiName = () => claudeMode() === 'server' ? editorModel().name : 'Claude';
export const zhortsModel = () => pipelineOf(editorId()); // Zhorts Lite, Pro or Max
export function setModel(id) { aiSettings.set({ ...aiSettings.get(), editor: id }); bus.emit('model', id); }
let under = null; // why another model did what the chosen one should have done: 'off' (the server doesn't have it), 'credits' or 'failed'
// the models a step goes to, in order (first choice, then fallbacks); settings may override one step for a comparison
const route = step => { if (step.startsWith('qa')) return routeFor(editorId(), 'qa'); const s = aiSettings.get(), over = step === 'director' ? s.director : step === 'graphics' ? s.designer : step === 'vision' ? s.visionModel : null; return over && over !== 'off' ? [over === 'server' ? '' : over] : routeFor(editorId(), step); };

// House styles that come with the app (offered to the AI alongside the saved kits). They are in every user's request and in
// a public file, so no client is named here: a client's name and match words belong in a saved style in the account.
const HOUSE = {
  brief: { id: 'brief', name: 'Brief', look: 'Editorial paper: off-white with fine dots, black serif headlines, one red accent, square corners', keywords: ['brief style', 'editorial paper', 'dotted paper'] },
};
const kitOf = p => STYLES[p.settings.style]?.kit || p.kit || null; // the style the video is drawn with
const titlesOf = p => p.clips.filter(c => c.type === 'title').sort((a, b) => a.start - b.start);
// The parts of a client style a small request may change (adjust_style), and what to call them in the log.
const STYLE_PARTS = ['colors', 'fonts', 'caption', 'title', 'stage', 'end'];
const PART_WORDS = { 'colors.bg': 'background', 'colors.bg2': 'second background', 'colors.ink': 'text colour', 'colors.accent': 'accent colour', 'colors.accent2': 'second accent', 'colors.card': 'card colour', 'colors.muted': 'grey text',
  'fonts.head': 'heading font', 'fonts.body': 'body font', 'fonts.label': 'label font', 'caption.shape': 'caption shape', 'caption.text': 'caption colour', 'caption.bg': 'caption background', 'caption.upper': 'caption capitals', 'caption.font': 'caption font',
  'title.color': 'title colour', 'title.line2': 'second title line', 'title.size': 'title size', 'title.outline': 'title outline', 'stage.tint': 'paper colour', 'stage.grid': 'grid lines', 'stage.borderColor': 'photo border', 'stage.tape': 'tape', 'stage.radius': 'photo corners',
  'end.last': 'end card highlight', 'end.chip': 'end card button' };
const styleParts = k => ({ colors: k.colors, fonts: k.fonts, caption: { shape: k.caption.shape, text: k.caption.text, bg: k.caption.bg, upper: k.caption.upper, font: k.caption.font },
  ...(k.title ? { title: { color: k.title.color, line2: k.title.line2, size: k.title.size } } : {}),
  ...(k.stage ? { stage: { grid: k.stage.grid, borderColor: k.stage.borderColor, tape: k.stage.tape, radius: k.stage.radius } } : {}),
  ...(k.end ? { end: { last: k.end.last, chip: k.end.chip } } : {}) });
const currentStyle = p => { const k = kitOf(p); return k ? { id: k.id, name: k.name, client: k.client, ...(k.direction ? { direction: k.direction } : {}), parts: styleParts(k) } : HOUSE[p.settings.style] || null; };

// The main colours of a clip or image (a few frames), so the AI can design a style from the client's real look.
// A few frames of a clip (or the image itself) as small JPEGs, with the time of each.
async function framesOf(m, count = 6, width = 512, part = null) {
  const url = mediaURL[m.id]; if (!url) return [];
  const cv = document.createElement('canvas'), cx = cv.getContext('2d'), out = [];
  const grab = (el, w, h, t) => { if (!w || !h) return; cv.width = width; cv.height = Math.round(width * h / w); cx.drawImage(el, 0, 0, cv.width, cv.height); out.push({ t, data: cv.toDataURL('image/jpeg', 0.72).split(',')[1] }); };
  if (m.type === 'image') {
    const img = new Image(); img.src = url; await img.decode().catch(() => {}); grab(img, img.naturalWidth, img.naturalHeight, 0);
  } else if (m.type === 'video') {
    const film = openPictures({ url, file: () => mediaStore.get(m.id) }), n = m.duration > 20 ? count : Math.max(3, Math.ceil(count / 2));
    for (let i = 0; i < n && m.duration; i++) {
      let t = m.duration * (i + 0.5) / n;
      if (part) { t = (i + 0.5) / n * part.reduce((a, r) => a + r.end - r.start, 0); for (const r of part) { if (t <= r.end - r.start) { t += r.start; break; } t -= r.end - r.start; } }
      const q = await film.at(t); if (q) grab(q.src, q.w, q.h, +t.toFixed(1)); else if (!out.length && i) break;
    }
    film.close();
  }
  return out;
}

// Vision step: an open vision model looks at the frames once per clip; its notes go to the editor as media_library[].on_screen.
const VISION_SYSTEM = `You look at frames from a client's video on behalf of a video editor who cannot see it. The frames are in time order; each is labelled with its time in seconds. Reply in plain text, under 140 words, no markdown:
1. Who or what is on screen and the setting.
2. Framing: where the main subject's face or body sits (left/centre/right, top/middle/bottom) and which part of the frame is free for graphics and captions.
3. Any text, logo or brand colours visible (quote the text exactly).
4. What changes between frames (new shot, b-roll, screen recording, product close-up), with times.
5. Lighting and mood in a few words.
Describe only what you can see. If the frames are too dark or blurred to tell, say so.`;
const visionTried = new Set();
// ---------------------------------------------------------------- run log
// Every AI creation is recorded step by step (which model, how long, what it cost, what came back), so runs can be
// compared and rated on runs.html. Kept in this browser: localStorage "zhorts.runs".
let RUN = null;
const RUNS_KEY = 'zhorts.runs';
export const listRuns = () => { try { return JSON.parse(localStorage.getItem(RUNS_KEY) || '[]'); } catch { return []; } };
function saveRun(run) {
  try { const all = listRuns().filter(r => r.id !== run.id); all.unshift(run); localStorage.setItem(RUNS_KEY, JSON.stringify(all.slice(0, 150))); } catch (e) { console.warn('run log not saved', e.message); }
}
// The same question in the same piece of work has the same number (pictures don't count: they never come out quite the same).
// So when the work is taken up again later, the server hands over the answers it has already made, and nothing is paid twice.
async function requestNumber(body) {
  if (!RUN?.job) return undefined;
  const key = JSON.stringify(body, (k, v) => (typeof v === 'string' && v.length > 2000 && !/\s/.test(v) ? '' : v)), n = RUN.asked.get(key) || 0; RUN.asked.set(key, n + 1);
  return numberFor(`${RUN.job} ${n} ${key}`);
}
async function aiStep(step, body, note) {
  const t0 = performance.now(), rec = { step, asked: body.model || 'server default' };
  if (RUN?.gone) throw RUN.gone;
  try {
    const r = await invokeAI(body, rec.req = await requestNumber(body) || crypto.randomUUID?.(), RUN?.projectId);
    Object.assign(rec, { ok: true, model: r.model, provider: r.provider, secs: +((performance.now() - t0) / 1000).toFixed(1), credits: r.credits?.charged || 0, out: note ? note(r) : undefined });
    RUN?.steps.push(rec); return r;
  } catch (e) {
    Object.assign(rec, { ok: false, secs: +((performance.now() - t0) / 1000).toFixed(1), credits: e.credits?.charged || 0, error: e.message });
    if (RUN?.job && e.gaveUp) RUN.gone = e; // no connection: the steps that can be done without must not be left out for that
    RUN?.steps.push(rec); throw e;
  }
}
// Run a step, and tell the page when it starts and what came back (js/progress.js shows it).
async function routed(step, ...args) {
  let result = null; bus.emit('ai', { step, state: 'start' });
  try { return result = await viaRoute(step, ...args); } finally { bus.emit('ai', { step, state: 'done', result }); }
}
// The server turns down instructions of more than 30,000 characters (supabase/functions/ai). What is over goes along at the start of the first message.
const MOST_SYSTEM = 29500;
function fitting(body) {
  const { system, messages } = body; if (!(system?.length > MOST_SYSTEM) || !messages?.length) return { ...body };
  const at = Math.max(system.lastIndexOf('\n\n', MOST_SYSTEM), 0) || MOST_SYSTEM, rest = `Further instructions, as binding as the ones before:\n${system.slice(at).trim()}\n\n`, [first, ...more] = messages; console.warn('instructions too long:', system.length);
  return { ...body, system: system.slice(0, at), messages: [{ ...first, content: typeof first.content === 'string' ? rest + first.content : [{ type: 'text', text: rest }, ...first.content] }, ...more] };
}
// Down its route: try each model in turn until one answers and passes `good`.
async function viaRoute(step, body, note, good, models = route(step)) {
  let last = null, err = null;
  if (models.some(m => STRONG.includes(m))) { const can = (await abilities()).draw || [], left = models.filter(m => !STRONG.includes(m) || can.includes(m)); if (left[0] !== models[0]) { under ||= 'off'; stepNote(step, 'the server does not have ' + models[0]); } models = left; }
  for (let i = 0; i < models.length; i++) {
    const b = fitting(body); delete b.model; if (models[i]) b.model = models[i];
    try { last = await aiStep(step, b, note); last.asked = models[i]; if (err && STRONG.includes(models[0])) under ||= 'failed'; err = null; if (!good || good(last)) return last; stepNote(step, 'nothing usable' + (i < models.length - 1 ? ', trying the next model' : '')); }
    catch (e) {
      err = e; const cheaper = e.code === 'no_credits' && STRONG.includes(models[i]) ? models.findIndex((m, k) => k > i && !STRONG.includes(m)) : -1;
      if (cheaper > 0) { under = 'credits'; i = cheaper - 1; } else if (e.gaveUp || /credit|sign in|limit/i.test(e.message)) throw e;
    }
  }
  if (!last && err) throw err;
  return last;
}
// The user's own Claude key, straight from the browser.
async function askClaude(cfg, { system, messages, schema }) {
  sdkPromise ||= import('https://esm.sh/@anthropic-ai/sdk@1.21.0').catch(e => { sdkPromise = null; throw new Error("Couldn't load the Claude library. Check your connection, or turn off a blocker for esm.sh."); });
  const { default: Anthropic } = await sdkPromise;
  const client = new Anthropic({ apiKey: cfg.key, dangerouslyAllowBrowser: true });
  const res = await client.beta.messages.create({
    model: cfg.model || 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: cfg.effort || 'medium', format: { type: 'json_schema', schema } },
    system, messages,
  });
  if (res.stop_reason === 'refusal') throw new Error('Claude declined this request.');
  return res;
}
// One request to the look designer (js/look-ai.js) → { reply, ops, charged }. content: text and picture blocks.
export async function askDesigner(system, content, good, step = 'looks', note = x => (x.ops || []).map(o => o.op)) {
  const mode = claudeMode(), messages = [{ role: 'user', content }];
  if (mode === 'server') { const r = await routed(step, { system, messages, effort: 'medium' }, note, good); return { reply: r?.reply || '', ops: r?.ops || [], charged: r?.credits?.charged || 0 }; }
  if (!mode) throw new Error('Log in to have Zhorts design looks for you.');
  const cfg = aiSettings.get(), schema = { type: 'object', additionalProperties: false, required: ['reply', 'ops'], properties: { reply: { type: 'string' }, ops: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['op', 'args_json'], properties: { op: { type: 'string' }, args_json: { type: 'string' } } } } } };
  const res = await askClaude(cfg, { system: system + '\n\nEach op carries its fields as JSON text in args_json.', messages, schema });
  const parsed = JSON.parse(res.content.filter(b => b.type === 'text').map(b => b.text).join(''));
  return { reply: parsed.reply, ops: parsed.ops.map(o => { let a = {}; try { a = JSON.parse(o.args_json || '{}'); } catch {} return { ...a, op: o.op }; }), charged: 0 };
}
const spentOn = step => (RUN?.steps || []).filter(x => x.step === step).reduce((a, x) => a + (x.credits || 0), 0);
const stepNote = (step, out) => { const s = RUN?.steps.filter(x => x.step === step).pop(); if (s) s.out = out; };

// Transcript polish: each phrase is transcribed on its own, so it comes back as its own "sentence".
// One cheap pass restores real sentence punctuation and casing and fixes misheard names; the words and timings stay.
const POLISH = `You fix the punctuation of a speech transcript. It was transcribed phrase by phrase, so every phrase wrongly starts with a capital letter and ends with a full stop, even in the middle of a sentence. You get the phrases as a numbered list. Return the SAME phrases, same count and order, same words, changing only: capital letters and punctuation so the phrases read as normal continuous sentences when joined (a phrase that continues a sentence starts lower-case and the phrase before it does not end with a full stop); numbers as digits ("a hundred thousand" → "100,000"); and obvious mishearings of names and brands (use the context). Do not add, drop, merge or reorder phrases or words.
Answer with "reply": "" and "ops": [{"op": "segments", "args": {"texts": ["phrase 1", "phrase 2", …]}}].`;
async function polishTranscript(m) {
  // of a long clip only the part in the video is worth correcting (ok: this phrase has had its turn)
  const t = m.transcript, part = FOCUS?.[m.id], segs = (part ? phrasesIn(m, part) : t?.segments || []).filter(s => !s.ok);
  if (!segs.length || t.polished || segs.length > 400 || (part && !FOCUS.short && segs.length < 3)) return 0;
  if (part) segs.forEach(s => { s.ok = 1; }); else t.polished = 'tried';
  const r = await routed('polish', { system: POLISH, messages: [{ role: 'user', content: segs.map((s, i) => `${i + 1}. ${s.text}`).join('\n') }], effort: 'low' });
  const texts = (r.ops || []).find(o => o.op === 'segments')?.texts;
  const wc = s => String(s).trim().split(/\s+/).length;
  if (Array.isArray(texts) && texts.length === segs.length && texts.every((x, i) => typeof x === 'string' && x.trim() && Math.abs(wc(x) - wc(segs[i].text)) <= 3)) {
    segs.forEach((s, i) => { s.raw ??= s.text; s.text = texts[i].replace(/^\d+\.\s*/, '').trim(); });
    t.text = t.segments.map(s => s.text).join(' '); if (!part) t.polished = true; stepNote('polish', 'applied');
    if (qaOn()) await qaTranscript(m, segs);
  } else stepNote('polish', `rejected: got ${Array.isArray(texts) ? texts.length : 'no'} phrases for ${segs.length}`);
  return r.credits?.charged || 0;
}

// Graphics director: a second pass that only decides what the viewer sees besides the face.
const GRAPHICS_DOC = () => OPS_DOC.slice(OPS_DOC.indexOf('- graphics {items'), OPS_DOC.indexOf('- remove_graphics'));
// How a vertical talking-head video is composed (js/board.js). Added to the director's and the designer's instructions.
const STAGE = `

THE STAGE (this video is vertical, so this replaces what is said above about placement, layout and how many). The app keeps one steady composition for the whole video: a two-line headline on top, the speaker in a frame under it, the captions on their own line, and a panel below. The speaker never leaves the screen, so nothing here is a slide. Two places show things:
- the PANEL under the speaker, for text kinds that build on his words: points (2–4 check lines, each lands when he says it), stat (the figure counts up, then is underlined), chart (bars grow), statement (3–6 words in stacked sizes, the *accent* word largest), article (a dated fact, its date and place in meta becomes a tag). Keep them very short: a line is at most 4 words, a label at most 5.
- the PICTURE, for infographic (and a photo or clip from the media library via media_id): it takes the frame while the speaker shrinks into the corner and keeps talking.
An enumeration is ONE picture that grows, never several small ones: "good sleep helps your memory … your mood … your skin … and even how you eat" is one hub with four parts and four points_src, up from the first part to the last. Join sentences that continue the same list even when other words stand between them. A hub, flow or stack has at least 3 parts; with fewer choose object, compare or a statement.
A map needs real named cities, countries or regions that he says ("Lisbon", "Canada and Japan"); never a word like "Countries". A date is a calendar. A count of people is a crowd or a stat.
Rules: something new lands every 3–6 seconds: a new graphic, or the next part of a build. A 40–60 s video has 6–10 graphics, 2.5–6 s each (a build may run 14 s); the first may land at 1.5 s. Cover the whole length: go through the kept speech to its very end, and after a number show who or where it is ("4,000 runners in Canada and Japan" → crowd, then a map with both places; "nurses, teachers, night drivers" → points). Nothing concrete he says goes unshown, and no stretch over 6 s stays without something new. Alternate panel and picture, never three of one sort in a row; at least a third are pictures, at most two are points. Each graphic appears on the exact word it belongs to: src = the second that word is said. Ignore layout, the app places everything. Only the closing cta covers the frame.
Headlines: 2–5 "titles", each {"id", "src", "l1", "l2"}: l1 sets the subject (2–4 words), l2 is the punch on the coloured bar (1–4 words, up to 20 characters). The first is the hook of the whole video and is up from the first frame; a new one starts each chapter of the argument. Keep the same l1 when only the punch changes. A headline makes a claim a stranger would stop for and is complete on its own ("SLEEP IS FREE" / "MOST WASTE IT", not "SLEEP" / "IT HELPS", not "THE SOLUTION"), never repeats the graphic under it, and uses only what he says.`;
const stageNote = (p, where) => stageOn(p) ? STAGE + (where === 'director' ? '\nAnswer with at most 11 beats (placement "panel" or "picture") and put the headlines in args as "titles": [{"id": "…", "src": 0.0, "l1": "…", "l2": "…"}].' : '\nPut the headlines in the args of the graphics op next to items: {"op": "graphics", "args": {"titles": [{"id": "m_abc", "src": 0.0, "l1": "Train less", "l2": "Grow more"}], "items": […]}}. If the direction gives titles, use them.') : '';
// Creative director: decides WHAT the graphics should make the viewer understand and feel, beat by beat.
// The graphics designer (below) then builds exactly that. Splitting the two lets the thinking go to the strongest
// model and the building to a cheaper one.
const DIRECTION = `You are the creative director of a studio that makes premium short-form video: the standard is a Vox explainer or a Bloomberg Originals short, not a template with captions and never a slideshow of text pages. A cutting editor has chosen which parts of a talking-head clip stay. You cannot see the video; you get the kept ranges, the transcript with times, notes on what is on screen, and the house style. You do NOT build graphics. You write the direction a motion designer will follow to the letter. Weak direction ("add a list here") produces weak graphics, so be exact and opinionated.

Think in this order:
1. The one idea. In one sentence: what should a viewer who watches with the sound off still walk away knowing? Every graphic serves that sentence or it is cut.
2. The spine. Find the argument's structure in the transcript (claim → evidence → consequence → invitation, or problem → cause → fix, or a list being enumerated). The graphics should make that structure visible: the viewer should feel where they are in the argument.
3. The beats. Go through the kept transcript sentence by sentence. A beat is a moment where showing something makes the point land harder than hearing it alone: a number, a list he enumerates (usually spread over several sentences), a named event/date/place, a named person, company or product, a contrast, a consequence, the invitation. For each beat decide:
   · said: the exact words, quoted from the transcript, and the source second they start (src) and end (until).
   · insight: what the viewer must understand at this moment, in your words. Not a repeat of the sentence: the point of it.
   · form: the PICTURE that shows it, one of the app's moving drawings, and why this one: hub (one cause reaching several things), flow (cause → effect → result, steps), stack (layers on a base), compare (two sides, before → after), crowd (a number of people), share (a percentage), trend (up, down, volatile), map (places), calendar (a date), object (one thing he names, drawn large: a viewer with the sound off must see from the drawing alone what he is talking about; never a sun, star, heart or bulb for an idea or a feeling, choose another form or no beat). Say what moves and what it turns into. Text forms (a list, a number, a statement, an article) are the exception: at most a third of the beats, at most one list. A list that is enumerated over time must BUILD line by line in sync with his voice. A number needs its unit and what it measures. An event needs date and place. A contrast needs two sides. Prefer one strong form over three weak ones.
   · on_screen: the exact words and figures to show: a short label in caps, a headline of at most 6 words with the ONE word to stress marked *like this*, and the lines or values. Tighten his wording, keep his facts. Never invent a fact, figure, date, name or quote that is not in the transcript.
   · sync: for a build, the source second each line is said.
   · weight: "hero" for the single most important beat of the video (exactly one), "support" for the rest.
   · placement: keep the speaker visible beside it ("split"), a card over the lower part ("overlay"), or take the whole frame like b-roll while the voice carries on ("full", 2–5 s, for two or three pictures). Alternate them so the frame keeps changing. Use the on-screen notes: never cover his face, and avoid the area where an object sits.
4. Rhythm. Nothing in the first 2 seconds: let him land the hook. After a long build, leave a few seconds of clean footage so the next graphic hits. A 60 s video normally has 5–8 beats and something on screen roughly half the time. Cut any beat that only repeats what the captions already show.
5. Continuity. Use the style as the world the pictures live in: if a template or style is named in the request, it sets the look only, not the content or the number of pages. Give the video one system: a recurring label style so the graphics read as chapters of one piece (numbers, "01 · THE SHIFT", only when the talk really is a list), and an ending that pays off the opening and tells the viewer what to do, in other words than the last beat.
6. Be brief in writing, exact in content: at most 7 beats; insight at most 20 words, form at most 25 words, note only when needed. The answer must be complete JSON.
7. Check. Read your beats in order with the sound off. Do they tell the story through pictures, or is it a slideshow of words? Turn word pages into drawings. Is the hero really the strongest moment? Is any fact not in the transcript? Fix before answering.

Answer with "reply" = two sentences to the client: the one idea, and how the graphics carry it. And "ops" = exactly ONE operation:
{"op": "direction", "args": {"idea": "…", "spine": "…", "system": "the label/numbering system", "beats": [{"src": 0.0, "until": 0.0, "said": "…", "insight": "…", "form": "…", "on_screen": {"label": "…", "headline": "…", "lines": ["…"], "value": "…", "detail": "…"}, "sync": [0.0], "weight": "hero|support", "placement": "split|overlay|full", "note": "anything the designer must not get wrong"}], "ending": {"label": "…", "headline": "…", "detail": "…", "action": "…"}, "avoid": ["what not to do in this video"]}}`;

const DIRECTOR = () => `You are the motion designer for a short video. A cutting editor has already chosen which parts of the footage stay (the clip_ranges below). You cannot see the video; you get its transcript with times, notes on what is on screen (on_screen), and the house style's editing direction. Your ONLY job is to build the graphics as one graphics op.\n\nIf the brief has a "direction", it comes from the creative director and it is binding: build every beat in it, in order, with the words under on_screen exactly as written, at the beat's src, in its placement, building in sync where it gives sync times (points_src), and end on its ending as a cta. The beat marked hero gets the most room (longest hold, or full frame if it says so). Do not add beats of your own and do not drop one unless it cannot be built without overlapping another (then shorten, do not drop). The form names a picture: build it as kind infographic with that draw type, and vary the types. At least two thirds of the items (the ending aside) are infographics, at most one is points or cards; a video of text pages reads as a slideshow and is rejected. Only a number that is not people or a share → stat; the one verdict → statement; the ending → cta. The steps below are how to build well, and they are the whole method when there is no direction.

Work through these steps in your head, then answer:
1. Read the kept transcript sentence by sentence. For each sentence, name the concrete thing in it, if any: a number; a list being enumerated (often spread over several sentences: "it changes X… it changes Y… and Z"); an event with a date or place; a named person, company, product or publication; a comparison or before/after; a process or sequence; a claim or verdict. Sentences with nothing concrete stay on the face.
2. Give EVERY concrete thing a visual, chosen by what it is:
   · things named one after another → ONE infographic (hub when one cause touches them all, flow when they follow from each other, stack when they rest on each other) in split layout that stays up for the whole enumeration, with points_src:[the source second each item is said], so each part appears exactly when he says it. Its src is where the enumeration starts. Give every item the icon that shows it.
   · a number of people → infographic crowd; a percentage → share; another number → stat with a label saying what it measures. If he then says who or where they are, follow it with a hub of those groups or a map of those places (real coordinates).
   · an event or date → infographic calendar with the place; a city or country → infographic map; and end the video on a cta that repeats it.
   · 2–6 comparable values → chart. X versus Y, before/after → infographic compare. A process → flow. Going up, down or swinging → trend, without figures unless he says them. One named thing → object, full frame, as b-roll. A verdict → statement. A person on first appearance → lower with name and role.
3. Coverage: a 60 s talking head normally carries 5–8 graphics and has something on screen 40–60% of the time. If you end with fewer than 4 for a 45 s+ video, go back to step 1: you skipped something concrete.
4. Layout and length: split keeps the speaker visible, so a split graphic may stay up to 12 s; overlay (card over the lower half) 2.5–4 s; full 2–5 s, two or three times, as b-roll. Read on_screen: never cover the face; if something sits bottom-centre (a microphone, a product), prefer split over overlay.
5. Words: headline ≤6 words with ONE *accent* word; each point ≤5 words; a kicker label in caps on every graphic; numbers and names exactly as he says them (use digits). You may group, order and label what he said; never invent facts, figures, dates or quotes.
6. Timing: use {id, src} with the source second where the point is SAID (from the transcript, inside a kept range). Nothing in the first 2 s. Graphics must not overlap: a graphic's src + duration must end before the next one's src.

${GRAPHICS_DOC()}
points_src:[seconds…] — one source time per item or point (same media id as the graphic), so the parts appear as they are said.

Answer with "reply" = one sentence naming what you chose to show and why, and "ops" = exactly ONE operation, named "graphics", holding all items. No other operation is allowed here (not update_scene, not clip_ranges). Shape, with made-up content from a different video:
{"reply": "Built his three training rules as a list that appears as he says them, then the 12-week result as a number.", "ops": [{"op": "graphics", "args": {"items": [
  {"kind": "infographic", "id": "m_abc", "src": 6.2, "duration": 10, "layout": "split", "kicker": "HIS THREE RULES", "headline": "Train *less*, not more", "draw": {"type": "hub", "center": {"icon": "person", "label": "Your body"}, "items": [{"icon": "clock", "label": "Sleep 8 hours"}, {"icon": "dumbbell", "label": "Lift 3 days"}, {"icon": "sun", "label": "Walk daily"}]}, "points_src": [6.2, 9.8, 13.1]},
  {"kind": "infographic", "id": "m_abc", "src": 17.0, "duration": 3, "layout": "full", "draw": {"type": "trend", "dir": "down", "label": "Body weight"}},
  {"kind": "stat", "id": "m_abc", "src": 21.4, "duration": 3.5, "layout": "overlay", "kicker": "AFTER 12 WEEKS", "stat": "-9 kg", "label": "average client result"},
  {"kind": "cta", "kicker": "FREE PLAN", "headline": "Start *Monday*", "dek": "The 12-week plan", "url": "example.com/plan"}
]}}]}`;

// Only the speech that survives the cut: a beat written for a removed sentence can never be placed.
function keptTranscript(m, ranges) {
  const rs = (ranges || []).filter(r => r.id == null || r.id === m.id);
  const segs = (m.transcript?.segments || []).filter(s => rs.some(r => Math.min(s.end, +r.end) - Math.max(s.start, +r.start) >= 0.3));
  return { transcript_note: 'Only the speech still in the video is listed. Everything else was cut: never direct or build a graphic for it.', transcript: segs.map(s => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`).join('\n').slice(0, ROOM) || 'no speech kept' };
}

// Text pages in a row make a slideshow: lists become drawn pictures until at most one is left, and most graphics are pictures.
function morePictures(items, stage) { // on the stage a list is a small panel under the speaker, so two may stay
  const out = items.map(it => {
    it = { ...it }; const parts = String(it.headline || '').replace(/\*/g, '').split(/\s*[·•|]\s*/).filter(Boolean); // a list written as one sentence with dots is a list
    if (parts.length > 2 && !it.points?.length && !it.draw && it.kind !== 'cta') Object.assign(it, { kind: 'points', headline: '', points: parts.slice(0, 4), points_src: undefined });
    return it;
  }), isText = it => it.kind !== 'cta' && it.at !== 'end' && it.kind !== 'lower' && !normalizeDraw(it.draw) && !it.media_id;
  const lists = out.filter(it => isText(it) && (it.kind === 'points' || it.kind === 'cards') && pictureOf(it)), body = out.filter(it => it.kind !== 'cta' && it.at !== 'end').length;
  while (lists.length && (lists.length > (stage ? 2 : 1) || out.filter(isText).length > body * (stage ? 0.66 : 0.34))) { const it = lists.shift(); it.draw = pictureOf(it); it.kind = 'infographic'; delete it.points; }
  return out;
}
// The user's own footage of someone speaking is the video; a script of pages replaces it only when they ask for that.
const speaks = p => p.media.some(m => m.type === 'video' && m.transcript?.segments?.length);
const asksForPages = text => /\b(without|leave out|remove|hide) (using )?(the |my |any )?(footage|clips?|video|speaker|person on screen)\b(?! in sight)|\btext[- ]only\b|\b(only|just) (text|slides|graphics|animations?)\b/i.test(text);
// The user's footage would stay out of the video: nothing of it on the timeline, and this edit adds things to show
// (captions, graphics, titles…) without placing it. They would land on an empty screen. → the clips left out
const SHOWS = ['captions', 'graphics', 'add_title', 'headlines', 'frame', 'keywords', 'watermark', 'zoom', 'cutaways', 'look', 'cut_range', 'set_duration', 'fix_caption'];
export function leftOut(p, ops, text) {
  if (asksForPages(text) || scenes(p).length || ops.some(o => ['clip_ranges', 'use_media', 'generate', 'add_scene'].includes(o.op)) || !ops.some(o => SHOWS.includes(o.op) && o.on !== false)) return [];
  return p.media.filter(m => m.type === 'video' && m.duration > 0);
}
// the whole of each clip, in order, before everything else (graphics are placed on the cut)
export const placeWhole = (clips, ops) => [{ op: 'clip_ranges', ranges: clips.map(m => ({ id: m.id, start: 0, end: m.duration })), tighten: false }, ...ops];
const directionOf = r => { const d = (r?.ops || []).find(o => o.op === 'direction'); return d && Array.isArray(d.beats) && d.beats.length ? d : null; };
async function directGraphics(p, ops, cfg) {
  const cut = ops.find(o => o.op === 'clip_ranges'), draft = ops.find(o => o.op === 'graphics');
  const media = p.media.filter(m => m.transcript?.segments?.length);
  if (!media.length || !(cut || draft)) return null;
  const k = p.kit || STYLES[p.settings.style]?.kit;
  const styleOp = ops.find(o => o.op === 'design_style' || o.op === 'use_style');
  const direction = styleOp?.kit?.direction || libraryKit(styleOp?.base || styleOp?.kit?.base || styleOp?.id)?.direction || k?.direction || null;
  const base = {
    aspect: p.settings.aspect,
    clip_ranges: cut ? cut.ranges : scenes(p).filter(c => c.mediaId).map(c => ({ id: c.mediaId, start: +(c.in || 0).toFixed(1), end: +((c.in || 0) + c.duration * (c.speed || 1)).toFixed(1) })),
    media: media.map(m => ({ id: m.id, name: m.name, duration: +(m.duration || 0).toFixed(1), ...(m.vision?.text ? { on_screen: m.vision.text } : {}), ...(cut ? keptTranscript(m, cut.ranges) : transcriptOf(m)) })),
    ...(direction ? { style_direction: direction } : {}),
  };
  const secs = base.clip_ranges.reduce((n, r) => n + (+r.end - +r.start || 0), 0), need = stageOn(p) && secs > 12 ? ` The edit is ${Math.round(secs)} s long, so it needs at least ${Math.max(2, Math.round(secs / 7))} graphics besides the ending, spread over its whole length.` : '';
  // 1. the creative director writes the direction
  let direction_ = null, before0 = spentOn('director');
  try {
    const dr = await routed('director', { system: DIRECTION + stageNote(p, 'director'), messages: [{ role: 'user', content: `The edit:\n${JSON.stringify(base)}\n\nWrite the direction for the graphics.${need}${WORDS}` }], effort: 'medium', think: true }, null, directionOf);
    const d = directionOf(dr);
    if (d) { const { op: _o, ...rest } = d; direction_ = rest; if (RUN) RUN.direction = { ...rest, by: dr.model, note: dr.reply || '' }; }
    if (d && qaOn()) { direction_ = await qaDirection(direction_, base); if (RUN) RUN.direction = { ...RUN.direction, ...direction_ }; }
    stepNote('director', d ? `${d.beats.length} beats (hero: ${String(d.beats.find(b => b.weight === 'hero')?.on_screen?.headline || d.beats.find(b => b.weight === 'hero')?.insight || 'none').slice(0, 60)}). Idea: ${String(d.idea || '').slice(0, 140)}` : 'no usable direction; the designer works from the transcript');
  } catch (e) { console.warn('creative director failed', e.message); }
  const directorSpent = spentOn('director') - before0;
  // 2. the designer builds it
  const brief = JSON.stringify({ ...base, ...(direction_ ? { direction: direction_ } : {}), ...(draft && !direction_ ? { cutters_draft_graphics: draft.items } : {}) });
  const usable = r => (r?.ops || []).find(o => o.op === 'graphics' && Array.isArray(o.items) && o.items.length);
  const before = spentOn('graphics');
  const r = await routed('graphics', { system: DIRECTOR() + stageNote(p, 'designer'), messages: [{ role: 'user', content: `Edit so far:\n${brief}\n\nBuild the graphics.${need}${WORDS}` }], effort: direction_ ? 'medium' : 'high', think: !direction_ }, null, usable);
  const g = usable(r);
  if (g) { g.items = saysTwice(morePictures(g.items, stageOn(p))); if (!g.titles?.length && direction_?.titles?.length) g.titles = direction_.titles; }
  stepNote('graphics', g ? `${g.items.length} graphics: ${g.items.map(i => i.draw?.type || i.kind).join(', ')}` : `no usable graphics op (ops: ${(r.ops || []).map(o => o.op).join(', ') || 'none'})`);
  return { op: g || null, note: g ? (RUN?.direction?.note || r.reply || '') : '', charged: (RUN ? spentOn('graphics') - before : r.credits?.charged || 0) + directorSpent };
}

// ---------------------------------------------------------------- "Own style": the video told in a way of its own (js/story.js)
// What is heard in the cut video, word by word, in seconds of the video.
export function heardWords(p) {
  const out = [];
  for (const c of scenes(p)) {
    const m = c.type === 'video' && c.volume !== 0 ? mediaOf(p, c.mediaId) : null, a = c.in || 0, sp = c.speed || 1, b = a + c.duration * sp; if (!m?.transcript?.segments) continue;
    for (const g of m.transcript.segments) {
      if (g.end <= a || g.start >= b) continue; const ws = String(g.text).split(/\s+/).filter(Boolean), { at, to } = wordTimes(g, ws, m.speech);
      ws.forEach((w, i) => { const mid = (at[i] + Math.min(to[i], at[i] + 0.4)) / 2; if (mid >= a && mid < b) out.push({ w, t: +(c.start + (Math.max(a, at[i]) - a) / sp).toFixed(2), end: +(c.start + (Math.min(b, to[i]) - a) / sp).toFixed(2) }); });
    }
  }
  return out.sort((x, y) => x.t - y.t);
}
// Pictures of the cut video at given seconds, each w × h → [{ t, canvas }]
async function shotsOf(p, times, w, h) {
  const films = {}, out = [];
  for (const t of times) {
    const c = scenes(p).find(x => t >= x.start && t < end(x)) || scenes(p).pop(), url = c?.mediaId && mediaURL[c.mediaId], cv = document.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d'); cx.fillStyle = '#26262b'; cx.fillRect(0, 0, w, h); const shot = { t, canvas: cv }; out.push(shot); if (c?.type !== 'video') continue; if (!url) { shot.blank = true; continue; }
    const q = await (films[c.mediaId] ||= openPictures({ url, file: () => mediaStore.get(c.mediaId) })).at((c.in || 0) + (t - c.start) * (c.speed || 1)); if (!q) { shot.blank = true; continue; }
    const z = Math.max(w / q.w, h / q.h), vw = q.w * z, vh = q.h * z, Z = closerAt(p, c, w, h); cx.save();
    if (Z) { cx.translate(Z.x * w, Z.y * h); cx.scale(Z.by, Z.by); cx.translate(-Z.x * w, -Z.y * h); } // as it will be seen, a step closer at every other cut
    const f = transformAt(c, t - c.start); cx.translate(w / 2 + (f.x || 0) * w, h / 2 + (f.y || 0) * h); cx.rotate((f.rotation || 0) * Math.PI / 180); cx.scale(f.scale || 1, f.scale || 1); cx.translate(-w / 2, -h / 2); // and moved or zoomed as the clip is: a wide recording shows the side where the person stands
    cx.drawImage(q.src, (w - vw) / 2, (h - vh) * 0.42, vw, vh); cx.restore();
  }
  for (const f of Object.values(films)) f.close();
  return out;
}
// Pictures side by side on one sheet, each with its label → a data URL. cells: [{ canvas, label }]
function sheetOf(cells, w, cols) {
  if (!cells.length) return null; const h = Math.round(w * cells[0].canvas.height / cells[0].canvas.width), top = 26, g = 6, rows = Math.ceil(cells.length / cols), cv = document.createElement('canvas'); cv.width = cols * (w + g); cv.height = rows * (h + top + g); const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.font = '600 18px sans-serif'; cx.fillStyle = '#111';
  cells.forEach((c, i) => { const x = i % cols * (w + g), y = Math.floor(i / cols) * (h + top + g); cx.fillText(c.label, x + 4, y + 19); cx.drawImage(c.canvas, x, y + top, w, h); }); return cv.toDataURL('image/jpeg', 0.8);
}
const usedWays = p => [kitOf(p)?.way, ...(p.own?.ways || []), ...listKits().map(k => k.way)].filter(Boolean);
// the project as it will be cut, with nothing drawn on it yet
function cutCopy(p, ops) {
  const cut = ops.find(o => o.op === 'clip_ranges'), { media, ...rest } = p, q = JSON.parse(JSON.stringify(rest)); q.media = media.map(m => ({ ...m }));
  if (cut) applyOps(q, [JSON.parse(JSON.stringify(cut))], {}); q.clips = q.clips.filter(c => c.type !== 'graphic'); reflowMain(q); return q;
}
const spokenLang = p => { const langs = [...new Set(p.media.filter(m => m.transcript?.segments?.length).map(m => m.transcript.lang))]; return langs.length === 1 && langs[0] !== 'auto' ? SPEECH_LANGS[langs[0]] : ''; };

// Drawn from scratch: a strong model writes the whole picture as code (js/designer.js). Returns what tellStory returns, or null
// when that cannot be done now: an older server, not enough credits (ctx.own.poor says so), a long video. keep: draw a video
// that was drawn before once more, for another cut, in the same look.
const DREW = 'zhorts.drew'; // in this browser: what was drawn lately, so the next video looks like nothing before
const drewLately = () => { try { const d = JSON.parse(localStorage.getItem(DREW)) || {}; return d.job && d.job === RUN?.job ? { had: d.before } : d; } catch { return {}; } }; // not what this same work drew before it was cut off
const drawSpent = () => spentOn('draw') + spentOn('draw_look');
// The model that looks at footage, asked about a sheet of finished pictures. '' when it is switched off.
const lookAt = async (system, url) => { const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(url || ''); if (!m || aiSettings.get().vision === false) return ''; const r = await routed('draw_look', { task: 'describe', system, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } }] }] }, r => (r.text || '').slice(0, 160), r => !!(r.text || '').trim(), route('vision')); return r?.text || ''; };
const askToDraw = async (system, content, good, step, models) => {
  const r = await routed(step, { system, messages: [{ role: 'user', content }], effort: 'medium', task: 'draw' }, x => (x.ops || []).map(o => o.op).join(', ') || 'nothing', good, models);
  return { reply: r?.reply || '', ops: r?.ops || [], model: r?.model, asked: r?.asked };
};
// The designers of the chosen Zhorts model that the server has, and what so many parts of a drawing take at most, as a rule.
// once: a change to a drawing, which is not looked at a second time.
async function whoDraws() {
  const can = (await abilities()).draw || [], m = zhortsModel(); if (can.length && !can.includes(m.draws[0].id)) under ||= 'failed';
  return { designers: m.draws.filter(d => can.includes(d.id)).map(d => ({ ...d, looks: m.looks })), needs: (parts, once) => Math.ceil((parts * (once ? m.per10 / (1 + m.looks) : m.per10) * 1.25 + 10) / 5) * 5 };
}
// The credits there are. Work that is taken up again has already paid for a part, so what there was when it began counts.
const purse = async () => { const now = (creditsNow() || await refreshCredits())?.total; return now == null ? now : Math.max(now, RUN?.had || 0); };
async function drawStory(p, ops, text, ctx, keep = null) {
  if (claudeMode() !== 'server' || aiSettings.get().draw === false) return null;
  const { designers, needs } = await whoDraws(); if (!designers.length) return null;
  const q = cutCopy(p, ops), words = heardWords(q), secs = mainEnd(q); if (secs > DRAW_MOST && ctx.own) ctx.own.long = Math.round(secs); if (words.length < 6 || secs < 6 || secs > DRAW_MOST) return null;
  const D = await import('./designer.js'), need = needs(D.partsOf(words, secs).length), have = await purse();
  if (have != null && have < need) { if (ctx.own) ctx.own.poor = { need, have: Math.floor(have) }; return null; }
  const { brandText } = (await import('./look-ai.js')).PROMPTS, before = p.clips.filter(isDrawn).sort((a, b) => a.start - b.start)[0]?.graphic.draw, lately = drewLately(), size = canvasSize(q);
  const r = await D.drawVideo({
    words, secs, w: size.w, h: size.h, designers, request: [ctx.short?.request, ctx.short ? `a short called “${ctx.short.title}”` : text].filter(Boolean).join(' / '), language: spokenLang(p),
    seen: p.media.map(m => m.vision?.text).filter(Boolean).join(' ').slice(0, 600), palette: [...new Set(p.media.flatMap(m => m.palette || []))].slice(0, 6), brand: p.brand || null, brandText: p.brand ? brandText(p.brand) : '', taste: tasteInShort(p, ctx.job?.time), liked: keep ? '' : tasteInFull(p, ctx.job?.time),
    had: keep ? [] : lately.had || [], keep: keep && before ? { name: kitOf(p)?.name || '', code: before.code } : null, ask: askToDraw, look: lookAt, shotsOf: (times, w, h) => shotsOf(q, times, w, h), sheetOf, note: stepNote,
  });
  if (p.brand && !keep) r.kit.brand = p.brand.id;
  if (!keep) try { localStorage.setItem(DREW, JSON.stringify({ had: [`${r.plan.name}: ${r.plan.about}`.slice(0, 160), ...(lately.had || [])].slice(0, 5), ...(RUN?.job ? { job: RUN.job, before: lately.had || [] } : {}) })); } catch {}
  if (RUN) RUN.direction = { idea: r.plan.about, way: 'drawn', beats: (r.plan.parts || []).map(x => ({ insight: x?.picture })), by: [...new Set(r.items.map(x => designers.find(d => d.id === x.draw.by)?.name))].join(', ') };
  if (r.items.some(x => x.draw.by !== designers[0].id)) under ||= 'failed';
  return { op: { op: 'graphics', story: true, drawn: r.plan.name || 'Drawn from scratch', items: r.items, face: r.face }, kit: r.kit, say: r.say, missing: r.missing };
}
// ---- A video that is drawn from scratch stays drawn from scratch, whatever is asked later. Before 26 Dec 2026 a cut that left the
// drawing on less than half of the video threw it away, and ready-made pages took its place.
// → { code, kit, face, n }: its look, from the drawing on it now or (n) from the last version that had one. null: not such a video.
function drawnLook(p) {
  const of = (at, n) => { const c = at.clips.filter(isDrawn).sort((a, b) => a.start - b.start)[0]; return c ? { code: c.graphic.draw.code, face: c.graphic.draw.face || null, kit: at.kit || kitOf(p), n } : null; };
  return of(p, 0) || (kitOf(p)?.way === 'drawn' && p.own?.made ? versionsOf(p).reverse().map(v => of(v.at, v.n)).find(Boolean) || null : null);
}
const OLD_ONE = /\b(first|1st|before|earlier|previous(ly)?|original(ly)?|old|same|back|again)\b|(^|\s)(esime\w*|enne|eelmi\w*|varase\w*|vana\w*|algse\w*|algne|sama\w*|tagasi|uuesti)(?=$|[\s.,!?])/i; // the pictures of an earlier version
const SAVED_STYLE = /\b(styles?|templates?|themes?|presets?)\b|(^|\s)(stiil|mall|kujundusmall|šabloon)\w*/i;
const READY = ['graphics', 'add_title', 'headlines', 'adjust_style'], CUTS = ['clip_ranges', 'cut_range', 'use_media'];
const PICTURES = /\b(graphics?|draw(n|ings?)?|pictures?|animat\w*|visuals?|design|illustrat\w*|colou?rs?|text)\b|(^|\s)(graafi\w*|joonist\w*|pil[dt]\w*|anima\w*|kujundus\w*|visuaal\w*|värv\w*|tekst\w*)/i; // the request is (also) about what is drawn
// Ready-made pieces would lie across the drawing or take its place, so what the editor wanted with them is done by its designer.
function keepDrawing(p, ops, text, look) {
  const low = text.toLowerCase(), called = k => [k?.name, k?.client].filter(Boolean).flatMap(x => x.split(/[—(,]/)).map(x => x.trim().toLowerCase()).some(x => x.length > 2 && low.includes(x));
  const named = o => !p.own?.on && SAVED_STYLE.test(text) || [kitById(o.id), libraryKit(o.id), HOUSE[o.id], STYLES[o.style]].some(called);
  const other = ops.find(o => isStyleOp(o) && named(o)); if (other || ops.some(o => o.op === 'generate')) return { ops, other: true }; // they asked for another style by name, or for another video
  const onlyText = o => o.op === 'adjust_style' && !STYLE_PARTS.some(k => k !== 'caption' && (o.kit || o.changes || o)[k]); // the look of the subtitles: the drawings have nothing to do with it
  const over = ops.filter(o => (READY.includes(o.op) || isStyleOp(o)) && !onlyText(o)), has = k => ops.some(o => o.op === k), now = p.clips.some(isDrawn), ready = p.clips.some(c => c.type === 'graphic' && !isDrawn(c)); let left = ops.filter(o => !over.includes(o));
  const again = list => ({ ops: [...list.filter(o => o.op !== 'remove_graphics' && o.op !== 'bring_back'), { op: 'bring_back', version: list.find(o => o.op === 'bring_back')?.version ?? look.n }] });
  if (allBack(ops) || !now && (has('redraw') || ready && has('draw_more'))) return again(left); // a drawing that is not on the video now has to come back before it can be changed
  if (!over.length) return { ops: left };
  if (now) return { ops: [...left.filter(o => o.op !== 'remove_graphics' || o.at != null || o.words), ...(has('redraw') || has('draw_more') || left.some(o => CUTS.includes(o.op)) && !PICTURES.test(text) ? [] : [{ op: 'redraw', ask: text }])] }; // asked for another cut only: the drawing follows it by itself
  if (has('graphics') && OLD_ONE.test(text)) return again(left);
  if (has('graphics') && !ready) return again(left); // there are none now: the ones it had, which cost nothing
  return { ops, other: true }; // ready-made pages took its place before, and it is those that are to be changed
}
// The stretches of at least LEAST seconds that have no drawing, [[from, to]]
const LEAST = 6.5, UNASKED = 100, priceOf = (secs, m = zhortsModel()) => Math.max(5, Math.round(secs / 10 * m.per10 / 5) * 5); // UNASKED: the most credits a longer cut may cost by itself
function plainIn(p, least = LEAST) {
  const out = [], me = mainEnd(p); let t = 0; for (const c of p.clips.filter(c => isDrawn(c) && !c.atEnd).sort((a, b) => a.start - b.start)) { if (c.start - t >= least) out.push([t, c.start]); t = Math.max(t, end(c)); } if (me - t >= least) out.push([t, me]); return out;
}
// How much of a stretch is footage that was not in the video before (0 to 1)
function newIn(q, [a, b], was) {
  let all = 0, had = 0; for (const c of mainShape(q)) { const x = Math.max(a, c.start), y = Math.min(b, c.start + c.duration); if (y <= x) continue; const s0 = c.a + (x - c.start) * c.speed, s1 = c.a + (y - c.start) * c.speed; all += s1 - s0; for (const w of was) if (w.mediaId === c.mediaId) had += Math.max(0, Math.min(s1, w.a + w.duration * w.speed) - Math.max(s0, w.a)); } return all ? 1 - Math.min(1, had / all) : 0;
}
// What is added to a drawing that is on screen comes with the words and stays to be read: at least 2.6 s where the drawing is that long
const staysIn = (c, from, to) => { const z = end(c) - 0.05, a = Math.max(c.start, Math.min(from, z - 1)), b = Math.min(z, Math.max(to > from ? to : 0, a + 3)); return { from: +Math.max(c.start, Math.min(a, Math.max(a - 0.8, b - 2.6))).toFixed(2), to: +b.toFixed(2) }; };
// Draws what has no drawing yet, in the look the video has: what was asked for (op draw_more), and the footage a longer cut added.
// Also changes a drawing that is brought back in the same request. → { ops, charged, warn, say }: an op `drawings` when anything was made.
async function drawnToo(p, ops, text, look) {
  const asks = ops.filter(o => o.op === 'draw_more'), back = allBack(ops), wishes = back ? ops.filter(o => o.op === 'redraw') : []; ops = ops.filter(o => !asks.includes(o) && !wishes.includes(o));
  const cut = ops.some(o => CUTS.includes(o.op)); if (!asks.length && !wishes.length && !cut && !back) return { ops, charged: 0 };
  const q = withOps(p, ops), was = mainShape(p), before = drawSpent(), brief = small(q.clips); let changed = false, say = '', added = 0; const warn = [];
  // a moment that was asked for gets its few seconds where there is room; where a drawing stands already, that one is changed
  const spot = o => { const a = +o.from, z = o.to != null && +o.to > a ? +o.to : a + (brief ? 3 : 5), room = plainIn(q, 1.5).map(([x, y]) => [Math.max(x, a - 0.8), Math.min(y, Math.max(z, a + 2.6) + 0.8), x, y]).filter(([s, e]) => e - s >= 1.5).sort((u, v) => Math.abs(u[0] - a) - Math.abs(v[0] - a))[0]; if (!room) return null; const s = Math.max(room[2], a - 1.1, Math.min(Math.max(room[0], a - 0.15), room[3] - 2.6)); return room[3] - s < 1.5 ? [Math.max(room[2], room[3] - 1.5), room[3]] : [s, Math.min(room[3], Math.max(z, s + 2.6))]; }; const at = [];
  const few = asks.filter(o => o.from != null && isFinite(+o.from) && (brief || !plainIn(q).some(([x, y]) => (+o.to > +o.from ? +o.to : +o.from + 5) > x && +o.from < y))), spots = few.map(o => [o, spot(o)]);
  for (const [o, s] of spots) if (!s) { const on = q.clips.filter(c => isDrawn(c) && !c.atEnd && c.start < +o.from + 1 && end(c) > +o.from - 0.5).sort((x, y) => Math.abs((x.start + end(x)) / 2 - o.from) - Math.abs((y.start + end(y)) / 2 - o.from))[0]; if (on) wishes.push({ op: 'redraw', ask: `Add this to the picture that is there, and keep what it shows. The new thing comes in at the first of the seconds given here and stays on screen until the last one, so that it can be read: ${o.ask || text}`, ...staysIn(on, +o.from, +o.to) }); asks.splice(asks.indexOf(o), 1); } const swapped = few.length > 0 && !asks.length;
  if (wishes.length) { const d = await redraw(q, wishes, text), it = d.ops.find(o => o.op === 'redrawn'); if (it) { applyOps(q, [it], {}); changed = true; say = d.say; at.push(...it.items.map(x => q.clips.find(c => c.id === x.id)?.start).filter(x => x != null)); } else warn.push(d.poor ? poorNote(d.poor) : FAILED); }
  const plain = plainIn(q), long = plain.reduce((n, [a, b]) => n + b - a, 0), gone = ops.some(o => o.op === 'remove_graphics'); let want = [];
  for (const o of asks) { const a = +o.from, b = +o.to; if (o.from == null || !isFinite(a)) { want = plain; break; } const own = spots.find(x => x[0] === o)?.[1]; if (own) { want.push(own); continue; } const z = o.to != null && b > a ? b : a + 5; for (const [x, y] of plain) if (z > x && a < y) { let s = Math.max(x, a - 0.5), e = Math.min(y, Math.max(z + 0.5, s + LEAST + 1)); s = Math.max(x, Math.min(s, e - LEAST - 1)); if (s - x < LEAST / 2) s = x; if (y - e < LEAST / 2) e = y; want.push([s, e]); } }
  const none = back && !q.clips.some(isDrawn); // nothing of the old pictures fits this cut
  if (!asks.length && !swapped && !gone && !small(p.clips) && (none || cut && !back && p.clips.some(isDrawn))) { want = none ? plain : plain.filter(s => newIn(q, s, was) > 0.5); const more = want.reduce((n, [a, b]) => n + b - a, 0); if (more > DRAW_MOST || priceOf(more) > UNASKED) { want = []; warn.push(restNote(more)); } } // a longer cut was asked for, not a bill: a lot of new drawing waits for their word
  else if (asks.length && cut && !PICTURES.test(text) && priceOf(want.reduce((n, [a, b]) => n + b - a, 0)) > UNASKED) { warn.push(restNote(want.reduce((n, [a, b]) => n + b - a, 0))); want = []; asks.length = 0; }
  want = want.sort((a, b) => a[0] - b[0]).filter((s, i, all) => !i || s[0] >= all[i - 1][1] - 0.01);
  if (want.length) {
    const D = await import('./designer.js'), all = heardWords(q), secs = mainEnd(q); let parts = want.flatMap(([a, b]) => D.partsOf(all.filter(x => x.t >= a - 0.01 && x.t < b).map(x => ({ ...x, t: x.t - a, end: x.end - a })), b - a).map(s => ({ t: +(s.t + a).toFixed(3), end: +(s.end + a).toFixed(3), words: s.words.map(x => ({ ...x, t: x.t + a, end: x.end + a })) }))).filter(s => s.words.length > (spots.length ? 0 : 2));
    let sum = 0; const fit = parts.filter(s => (sum += s.end - s.t) <= DRAW_MOST), left = parts.slice(fit.length).reduce((n, s) => n + s.end - s.t, 0); parts = fit;
    const { designers, needs } = await whoDraws(), need = needs(parts.length), have = await purse();
    if (!parts.length) { if (asks.length) warn.push('Nothing is said there, so there is nothing to draw.'); }
    else if (!designers.length || aiSettings.get().draw === false) warn.push(FAILED_NEW);
    else if (have != null && have < need) warn.push(`Drawing the new part takes about ${need} credits and you have ${Math.floor(have)}, so your footage is shown plain there.`);
    else try {
      const { brandText } = (await import('./look-ai.js')).PROMPTS, size = canvasSize(q), kit = look.kit || kitOf(p), here = spots.find(x => x[1])?.[1][0] ?? 0, model = brief && q.clips.filter(c => isDrawn(c) && !c.atEnd && c.start > 0.15).sort((a, b) => Math.abs(a.start - here) - Math.abs(b.start - here))[0], asked = asks.map(o => String(o.ask || '').slice(0, 400)).filter(Boolean);
      const r = await D.drawVideo({
        words: all, secs, w: size.w, h: size.h, designers, request: [text, ...asked.filter(a => a !== text)].join(' / '), language: spokenLang(p), seen: p.media.map(m => m.vision?.text).filter(Boolean).join(' ').slice(0, 600), palette: [], brand: p.brand || null, brandText: p.brand ? brandText(p.brand) : '',
        on: { parts, code: model ? model.graphic.draw.code : look.code, ...(model ? { sticker: true } : {}), name: kit?.name || '', about: kit?.mood || '', world: kit?.direction || '', kit, face: look.face, shown: q.clips.filter(isDrawn).map(c => String(c.graphic.draw.idea || '').slice(0, 160)).filter((x, i, l) => x && l.indexOf(x) === i).slice(0, 8) },
        ask: askToDraw, look: lookAt, shotsOf: (times, w, h) => shotsOf(q, times, w, h), sheetOf, note: stepNote,
      });
      const tt = roleTrack(q, 'titles'); for (const it of r.items) { const draw = normalizeDraw(it.draw); if (draw) { q.clips.push(makeClip('graphic', tt.id, it.at, it.duration, { name: String(it.about).slice(0, 40), graphic: { kind: 'infographic', layout: 'full', draw }, volume: 0 })); added += it.duration; at.push(it.at); } }
      if (r.items.some(x => x.draw.by !== designers[0].id)) under ||= 'failed'; if (r.missing) warn.push(r.missing === 1 ? 'One part of the drawing did not work out, so your footage is shown plain there.' : 'Some parts of the drawing did not work out, so your footage is shown plain there.');
      if (left > LEAST) warn.push(restNote(left));
    } catch (e) { console.warn('drawing the new part failed', e.message); stepNote('draw', `failed: ${e.message}`); if (e.code === 'no_credits' && !added) warn.push(FAILED_NEW); else if (e.gaveUp) throw e; else warn.push(FAILED_NEW); }
  } else if (asks.length) warn.push('Every part of this video has its drawing already.');
  else if (back && !gone && !brief && long >= LEAST && q.clips.some(isDrawn)) warn.push(restNote(long));
  if (added || changed) ops = [...ops, { op: 'drawings', clips: q.clips.filter(isDrawn).sort((a, b) => a.start - b.start), ...(added ? { added: Math.round(added) } : {}), ...(changed ? { changed } : {}), ...(few.length && at.length ? { at: Math.min(...at) } : {}) }];
  return { ops, charged: drawSpent() - before, warn: warn.join('\n'), say };
}
const restNote = secs => `${Math.round(secs)} seconds of this video have no drawing yet, so your footage is shown plain there. Write “draw the rest too” and I will draw them in the same look, for about ${priceOf(secs)} credits.`;
const poorNote = d => `Changing the drawing takes about ${d.need} credits and you have ${d.have}, so I left it as it is.`, FAILED = 'I tried to change the drawing, but it did not work out this time, so I left it as it is.', FAILED_NEW = 'The new part could not be drawn this time, so your footage is shown plain there. Write “draw the rest too” to try again.';
// The drawings that wishes are about → drawing: what is asked of it. One that a cut has divided is changed once, and the change goes to all its pieces.
function wishesOf(p, asked, text) {
  const all = p.clips.filter(isDrawn).sort((a, b) => a.start - b.start), same = c => all.filter(x => x.graphic.draw.code === c.graphic.draw.code), long = c => same(c).reduce((m, x) => (x.duration > m.duration ? x : m)), inIt = (c, t) => drawnAt(c.graphic.draw, (c.in || 0) + Math.max(0, t - c.start)).toFixed(1), wishes = new Map();
  for (const o of asked) { const a = +o.from, b = +o.to, near = o.from != null && isFinite(a) ? all.filter(c => c.start < (o.to != null && b > a ? b : a + 0.1) && end(c) > a) : all; for (const c of near) wishes.set(long(c), [...new Set([...(wishes.get(long(c)) || []), String(o.ask || text).slice(0, 600) + (near.length < all.length && o.from != null ? ` (at ${inIt(c, a)}${o.to != null && b > a ? ` to ${inIt(c, Math.min(b, end(c)))}` : ''} s of this part)` : '')])]); }
  return wishes;
}
// What the client wants changed in a drawing goes to the designer of the chosen model: op redraw { ask, from, to } → op redrawn.
async function redraw(p, ops, text) {
  const asked = ops.filter(o => o.op === 'redraw'), rest = ops.filter(o => o.op !== 'redraw'), all = p.clips.filter(isDrawn).sort((a, b) => a.start - b.start); if (!asked.length || !all.length) return { ops: rest };
  const same = c => all.filter(x => x.graphic.draw.code === c.graphic.draw.code), wishes = wishesOf(p, asked, text);
  const { designers, needs } = await whoDraws(), able = designers.map(d => d.id), need = needs(wishes.size, true), have = await purse();
  if (!able.length || !wishes.size) return { ops: rest, failed: true }; if (have != null && have < need) return { ops: rest, failed: true, poor: { need, have: Math.floor(have) } };
  const D = await import('./designer.js'), before = drawSpent(), theme = kitTheme(kitOf(p) || normalizeKit(BARE)), done = await Promise.all([...wishes].map(([c, w]) => D.changeDrawing([c], [...new Set([...w, `In the client's own words: ${text}`])].join('\n'), { ask: askToDraw, look: lookAt, theme, language: spokenLang(p), shotsOf: (times, a, b) => shotsOf(p, times, a, b), sheetOf, models: able }).catch(e => { console.warn('changing a drawing failed', e.message); return { changed: [], say: '' }; })));
  const items = done.flatMap(d => d.changed).flatMap(([id, draw]) => same(all.find(c => c.id === id)).map(c => {
    const { soft, ...own } = c.graphic.draw, now = (draw.soft || 0) | cutSoft(p, c); return { id: c.id, draw: { ...own, code: draw.code, strip: draw.strip, texts: draw.texts, ...(now ? { soft: now } : {}) } };
  }));
  return { ops: items.length ? [...rest, { op: 'redrawn', items }] : rest, say: done.find(d => d.say)?.say || '', failed: !items.length, charged: drawSpent() - before };
}
// → { op, kit, say, note, charged }, or null when there is nothing to tell. keep: the video has its look and its way already.
export async function tellStory(p, ops, text, ctx, keep = null) {
  const q = cutCopy(p, ops), words = heardWords(q), secs = mainEnd(q); if (words.length < 6 || secs < 6) return null;
  const S = await import('./story.js'), { brandText } = (await import('./look-ai.js')).PROMPTS, ar = ASPECTS[p.settings.aspect] || { w: 9, h: 16 }, before = ['story', 'scenes', 'look_over'].reduce((n, k) => n + spentOn(k), 0), spent = () => ['story', 'scenes', 'look_over'].reduce((n, k) => n + spentOn(k), 0) - before;
  const language = spokenLang(p), n = Math.min(12, Math.max(6, Math.round(secs / 3))), fw = ar.w > ar.h ? 300 : 190, shots = await shotsOf(q, Array.from({ length: n }, (_, i) => (i + 0.5) / n * secs), fw, Math.round(fw * ar.h / ar.w));
  const story = await S.findIdea({ words, secs, sheet: sheetOf(shots.map(s => ({ canvas: s.canvas, label: `${s.t.toFixed(1)} s` })), fw, Math.ceil(n / (ar.w > ar.h ? 3 : 2))), request: [[ctx.short?.request, ctx.short ? `a short called “${ctx.short.title}”` : text].filter(Boolean).join(' / '), tasteInShort(p, ctx.job?.time)].filter(Boolean).join('\n'), language,
    seen: p.media.map(m => m.vision?.text).filter(Boolean).join(' ').slice(0, 600), palette: [...new Set(p.media.flatMap(m => m.palette || []))].slice(0, 6), brand: p.brand || null, brandText: p.brand ? brandText(p.brand) : '', shape: ar.w / ar.h, used: usedWays(p), had: keep ? [] : [kitOf(p), ...listKits()].filter(k => k?.way).slice(0, 5).map(k => `${k.name} (ground ${k.colors.bg}, accent ${k.colors.accent})`), keep });
  const { faceBox } = await import('./face.js'); story.face = faceBox(shots.map(s => s.canvas), story.face); // measured, not guessed
  story.flip = chance() < 0.5; if (p.brand && !keep) story.kit.brand = p.brand.id; stepNote('story', `${S.WAYS[story.way].name}: ${story.moments.length} moments. ${story.about}`.slice(0, 200));
  const ms = S.timeMoments(story, words, secs); if (!ms.length) throw new Error('No moment could be placed.');
  // while the scenes are being written: pictures of each moment, to find the face in it and to see the scene on
  const W = 540, H = Math.round(W * ar.h / ar.w), looks = ms.map(m => { const len = m.end - m.t; return [0.1, Math.min(len, 60) * 0.5, len * 0.75, len - 0.45].map(t => m.t + Math.max(0, t)); });
  const [{ raw }, seen] = await Promise.all([S.stage(story, ms, { language }), shotsOf(q, looks.flat(), W, H).catch(() => [])]); const lookOf = (i, k) => seen[i * 4 + k]?.canvas;
  if (story.way !== 'thread') ms.forEach((m, i) => { const fr = [0, 1, 2, 3].map(k => lookOf(i, k)).filter(Boolean); if (fr.length) m.face = faceBox(fr, story.face); });
  let list = S.scenesOf(raw, story, ms, words); if (!list.some(Boolean)) throw new Error('Nothing usable was staged.');
  // it looks at what it made, on the footage, and repairs what is wrong
  try {
    if (claudeMode() === 'server') {
      const T = kitTheme(normalizeKit(story.kit)), at = ms.flatMap((m, i) => (list[i] && lookOf(i, 3) ? [[i, Math.min(m.end - m.t, 60) * 0.5, 'begun', lookOf(i, 1)], [i, m.end - m.t - 0.45, 'at its end', lookOf(i, 3)]] : [])).slice(0, 18); await loadFonts([story.kit.fonts.head, story.kit.fonts.body]);
      const cells = at.map(([i, t, what, under]) => { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d'); cx.drawImage(under, 0, 0); drawGraphic(cx, W, H, { kind: 'infographic', draw: list[i] }, t, ms[i].end - ms[i].t + 1, T, { under, capsOn: true, after: true }); return { canvas: cv, label: `${i + 1} · ${what}` }; });
      const cols = Math.min(cells.length, ar.w > ar.h ? 4 : 8), r = await S.lookAgain(story, ms, raw, list, sheetOf(cells, ar.w > ar.h ? 320 : 220, cols)), done = S.mend(story, ms, words, raw, list, r.fixed); list = done.scenes;
      stepNote('look_over', `${r.faults.length} faults found, ${done.mended} scenes repaired. ${r.note || ''}`.slice(0, 200));
    }
  } catch (e) { console.warn('looking the scenes over failed', e.message); if (e.code === 'no_credits') throw e; }
  const items = ms.map((m, i) => list[i] && { kind: 'infographic', at: m.t, duration: +(m.end - m.t).toFixed(2), draw: list[i], about: m.words.replace(/\*/g, '') || m.said.split(/\s+/).slice(0, 4).join(' ') }).filter(Boolean), way = S.WAYS[story.way], tall = ar.h > ar.w;
  if (RUN) RUN.direction = { idea: story.about, way: story.way, beats: ms.map(m => ({ said: m.said, insight: m.picture })), by: 'story' };
  return { op: { op: 'graphics', story: true, items, ...(tall && story.hook ? { title: S.hookTitle(story, words) } : {}), ...(way.zoom ? { zoom: true } : {}), face: story.face, leave: story.leave }, kit: story.kit, say: story.say, charged: spent() };
}

// ---------------------------------------------------------------- QA
// Quality control runs after the designer: the edit is applied to a throwaway copy of the project, so QA judges
// what would really end up on the timeline (a graphic the designer wrote can still be dropped or squeezed there).
// 1. automatic checks, 2. free repairs for the mechanical faults, 3. a reviewer model for what is left and for the words.
const itemWords = it => [sceneWords(it.draw), ...(it.draw?.items || []).map(x => x?.label), it.draw?.label, it.headline, it.dek, it.stat, it.label, it.quote, ...(Array.isArray(it.points) ? it.points.map(x => typeof x === 'string' ? x : x?.title || x?.text || '') : [])].filter(Boolean).join(' ').replace(/\*/g, '');
const itemName = it => String(it.headline || it.stat || it.quote || it.name || it.draw?.label || it.draw?.center?.label || it.kind || 'graphic').replace(/\*/g, '').slice(0, 50);
const SEV = { dropped: 3, squeezed: 2, repeat: 1, wordy: 1, gap: 1, no_ending: 1 };
export function qaTrial(p, ops) {
  const cut = ops.find(o => o.op === 'clip_ranges'), gfx = ops.find(o => o.op === 'graphics');
  if (!gfx?.items?.length) return null;
  const { media, ...rest } = p;
  const q = JSON.parse(JSON.stringify(rest)); q.media = media.map(m => ({ ...m }));
  applyOps(q, [...(cut ? [JSON.parse(JSON.stringify(cut))] : []), { op: 'graphics', items: gfx.items.map((it, i) => ({ ...it, _qi: i })) }], {});
  const me = mainEnd(q), kept = scenes(q).filter(c => c.mediaId).map(c => ({ id: c.mediaId, a: c.in || 0, b: (c.in || 0) + c.duration * (c.speed || 1) }));
  const placed = new Map(q.clips.filter(c => c.type === 'graphic' && c._qi != null).map(c => [c._qi, c]));
  const issues = [], rows = gfx.items.map((it, i) => {
    const c = placed.get(i), name = itemName(it), isEnd = it.kind === 'cta' || it.at === 'end';
    const row = { item: i, kind: it.kind, text: name, placed: !!c, ...(c ? { at: +c.start.toFixed(1), shown: +c.duration.toFixed(1) } : {}) };
    if (!c) {
      const src = +it.src, d = +it.duration || 5, over = isFinite(src) ? kept.filter(k => (it.id == null || k.id === it.id) && Math.min(k.b, src + d) - Math.max(k.a, src) > 0.5) : [];
      row.why = !isFinite(src) && !isFinite(+it.at) ? 'it has no time' : over.length ? 'it starts in a part that was cut' : isFinite(src) ? 'everything it refers to was cut' : 'it starts after the video ends';
      issues.push({ code: 'dropped', item: i, problem: `"${name}" (${it.kind}) is not in the video: ${row.why}.`, ...(over.length ? { move_to: +(over[0].a + 0.05).toFixed(2), until: +Math.min(over[over.length - 1].b, src + d).toFixed(2) } : {}) });
    } else if (!isEnd) {
      const need = Math.max(1.5, Math.min(6, itemWords(it).split(/\s+/).filter(Boolean).length / 3.5 + 0.8));
      if (c.duration < need - 0.25) issues.push({ code: 'squeezed', item: i, problem: `"${name}" is on screen ${c.duration.toFixed(1)} s but takes about ${need.toFixed(1)} s to read.` });
    }
    const h = String(it.headline || '').replace(/\*/g, '').split(/\s+/).filter(Boolean).length, pts = Array.isArray(it.points) ? it.points : [];
    if (h > 8) issues.push({ code: 'wordy', item: i, problem: `"${name}": the headline is ${h} words (6 at most).` });
    if (pts.length > 6) issues.push({ code: 'wordy', item: i, problem: `"${name}" has ${pts.length} lines (6 at most).` });
    return row;
  });
  const seen = new Map();
  gfx.items.forEach((it, i) => { if (it.kind === 'cta' || !it.headline) return; const k = String(it.headline).replace(/\*/g, '').toLowerCase().trim(); if (seen.has(k)) issues.push({ code: 'repeat', item: i, problem: `"${itemName(it)}" repeats the headline of graphic ${seen.get(k)}.` }); else seen.set(k, i); });
  const on = [...placed.values()].filter(c => !c.atEnd).sort((a, b) => a.start - b.start);
  let t = 2; for (const c of [...on, { start: me, duration: 0 }]) { if (c.start - t > (stageOn(p) ? 9 : 15)) issues.push({ code: 'gap', problem: `Nothing but the speaker from ${t.toFixed(0)} s to ${c.start.toFixed(0)} s (${(c.start - t).toFixed(0)} s).` }); t = Math.max(t, c.start + c.duration); }
  if (!gfx.items.some(it => it.kind === 'cta' || it.at === 'end')) issues.push({ code: 'no_ending', problem: 'There is no end card.' });
  return { rows, issues, length: +me.toFixed(1), score: issues.reduce((n, x) => n + (SEV[x.code] || 1), 0) };
}
// Free repairs: a graphic that starts in a removed part moves to where its content resumes; one whose content is gone is dropped.
export function qaRepair(items, trial) {
  const out = items.map(it => ({ ...it })), fixed = [], drop = new Set();
  for (const x of trial.issues) {
    if (x.code !== 'dropped') continue;
    const it = out[x.item], name = itemName(it);
    if (x.move_to != null) {
      it.src = x.move_to; it.duration = +Math.max(2.5, x.until - x.move_to).toFixed(1);
      if (Array.isArray(it.points_src)) it.points_src = it.points_src.map(s => Math.max(+s, x.move_to));
      fixed.push(`Moved "${name}" to ${x.move_to.toFixed(1)} s of the clip, where its part of the speech resumes after a cut.`);
    } else if (/cut|after the video/.test(trial.rows[x.item].why)) { drop.add(x.item); fixed.push(`Removed "${name}": the part of the speech it belongs to was cut.`); }
  }
  return { items: out.filter((_, i) => !drop.has(i)), fixed };
}
const QA = `You are quality control for a short video, the last check before the client sees it. You cannot see the video. You get: the speech that is still in the video (kept_transcript, with source times), the creative director's direction if there was one, the graphics as they will appear (graphics: index "item", the fields, and "result": whether it was placed, when on the timeline and for how long), "findings" from automatic checks, the name of the style that was applied, and the message that will be shown to the client (reply).

Check, in this order:
1. Truth. Every number, name, date and place on screen, the labels and values inside "draw" included, must be in kept_transcript exactly (digits allowed for spoken numbers). Anything not said in the kept speech is a fault: fix the words, or drop the graphic if nothing true is left.
2. The findings. Fix each one you can: a squeezed graphic gets fewer words or an earlier src; a repeat gets a different headline or is dropped; a long stretch with only the speaker is acceptable when nothing concrete is said there (say so), never fill it with invented content.
3. Words. Headline at most 6 words with ONE *accent* word, each point at most 5 words, a caps kicker on every text graphic (an infographic may go without words: that is b-roll, leave it), no spelling or casing errors, the same label system throughout.
4. The reply. It must describe what was actually made: the style named in "style", the real number and kinds of graphics, the real length. Rewrite it in one or two friendly sentences if it says anything else (for example a different style). Keep any true caveat it contains.

Change as little as possible. Good work passes untouched. Never restyle, never turn an infographic into text, never add a graphic, never change timing that has no finding.

Answer with "reply" = one sentence saying what you checked and changed, and "ops" = exactly ONE operation named "qa":
{"op": "qa", "args": {"verdict": "pass | fixed | problems", "issues": [{"item": 0, "problem": "what is wrong, in plain words", "fixed": true}], "fixes": [{"item": 0, "set": {"headline": "…"}}, {"item": 3, "drop": true}], "reply_to_client": "the corrected message, or empty string when the original is right"}}
"set" may hold only these fields of a graphic: kind, draw (the whole object), layout, kicker, headline, dek, points, points_src, stat, label, meta, quote, name, role, url, button, src, duration. "verdict" is "pass" when you changed nothing and found nothing, "fixed" when your fixes solve everything, "problems" when something is wrong that you could not fix (list it with fixed:false).`;
const QA_SET = ['kind', 'draw', 'layout', 'kicker', 'headline', 'dek', 'points', 'points_src', 'stat', 'label', 'meta', 'quote', 'name', 'role', 'url', 'button', 'src', 'duration'];
const qaOf = r => { const d = (r?.ops || []).find(o => o.op === 'qa'); return d && typeof d.verdict === 'string' ? d : null; };
const qaOn = () => aiSettings.get().qa !== 'off';
const spentQA = () => (RUN?.steps || []).filter(x => x.step.startsWith('qa')).reduce((a, x) => a + (x.credits || 0), 0);
const qaLog = rec => { if (RUN) (RUN.qa ||= []).push(rec); return rec; };
const QA_ANSWER = `Change as little as possible: good work passes untouched. Answer with "reply" = one sentence saying what you checked and changed, and "ops" = exactly ONE operation named "qa":
{"op": "qa", "args": {"verdict": "pass | fixed | problems", "issues": [{"item": 0, "problem": "what is wrong, in plain words", "fixed": true}], "fixes": FIXES}}
"verdict" is "pass" when you found nothing, "fixed" when your fixes solve everything, "problems" when something is wrong that you could not fix (list it with fixed:false).`;
// One paid reviewer call for one stage of the pipeline. The reviewer is a different model from the one that did the work.
async function qaStage(stage, step, system, brief, rec) {
  Object.assign(rec, { stage, found: rec.found || [], fixed: [], left: [] });
  let d = null;
  try {
    const r = await routed(step, { system, messages: [{ role: 'user', content: `${JSON.stringify(brief)}\n\nCheck it.${stage === 'direction' && WORDS ? WORDS + ' A word or label under on_screen in the wrong language is a fault: translate it.' : ''}` }], effort: 'low' }, null, qaOf);
    d = qaOf(r);
    if (d) { rec.by = r.model; rec.verdict = d.verdict; rec.reviewer = (d.issues || []).map(x => ({ problem: String(x.problem || ''), fixed: !!x.fixed })); }
    else rec.verdict = 'not checked';
  } catch (e) { console.warn(`QA (${stage}) failed`, e.message); rec.verdict = 'not checked'; rec.note = e.message; }
  return d;
}
const qaDone = (step, rec) => { rec.left = (rec.reviewer || []).filter(x => !x.fixed).map(x => x.problem); stepNote(step, `${rec.verdict}: ${(rec.reviewer || []).length} issue${(rec.reviewer || []).length === 1 ? '' : 's'}, ${rec.fixed.length} fixed${rec.rejected?.length ? ', ' + rec.rejected.length + ' change(s) rejected' : ''}`); qaLog(rec); };

const QA_TRANSCRIPT = `You are quality control for a speech transcript that a video will be cut and captioned from. You get numbered phrases: "raw" is what the speech recogniser heard, "text" is the corrected version that will be used. Check "text":
1. Names, brands, places and products are plausible and spelled the same way every time; an obvious mishearing still left in is a fault.
2. Numbers are digits and match what was said.
3. Joined together the phrases read as normal sentences: no capital letter or full stop in the middle of a sentence, a capital after a real sentence end.
4. No word was added, dropped or replaced compared with "raw", except corrections of mishearings.
Fix only real faults, by giving the whole corrected phrase. Keep the same words and the same number of phrases.

${QA_ANSWER.replace('FIXES', '[{"item": 3, "text": "the corrected phrase 3"}]')}`;
export async function qaTranscript(m, segs = m.transcript.segments) {
  const rec = {}, wc = x => String(x).trim().split(/\s+/).length;
  const d = await qaStage('transcript', 'qa_transcript', QA_TRANSCRIPT, { phrases: segs.map((x, i) => ({ item: i + 1, raw: x.raw ?? x.text, text: x.text })) }, rec);
  for (const f of d?.fixes || []) {
    const sg = segs[(f.item | 0) - 1]; if (!sg || typeof f.text !== 'string' || !f.text.trim() || f.text.trim() === sg.text) continue;
    if (Math.abs(wc(f.text) - wc(sg.raw ?? sg.text)) > 3) { (rec.rejected ||= []).push(`Phrase ${f.item}: the change added or dropped words.`); continue; }
    rec.fixed.push(`Phrase ${f.item}: "${sg.text}" → "${f.text.trim()}"`); sg.text = f.text.trim();
  }
  if (rec.fixed.length) m.transcript.text = m.transcript.segments.map(x => x.text).join(' ');
  qaDone('qa_transcript', rec);
  return rec;
}

const QA_CUT = `You are quality control for the cut of a short talking-head video, checking it before graphics are made for it. You get the client's request, the full transcript of each clip with source times, and "ranges": the parts the cutting editor kept, in playing order, each with its "part" of the short: "hook", "point" or "closing". "findings" are from an automatic check. Check:
1. The three parts. Every short has them, in this order, each range marked. Hook, 1–8 s: the strongest line there is, understood with nothing before it, not a greeting, a warm-up or a half sentence; a better one from later is moved to the front, and is then left out where it was. Point: gives what the hook promised. Closing, 1–10 s: the payoff, the lesson, the answer to the hook or what the viewer is asked to do, not a line that opens something new or trails off. Fix every finding; a stretch that holds two parts becomes two ranges that touch.
2. Clean edges. Every kept part starts at the start of a sentence or clause and ends at the end of one. No part starts or ends mid-phrase, and nothing kept leans on something that was cut ("as I said", "the second one", "that is why" with the reason gone).
3. Nothing essential is lost. The point of the video, its key facts (a date, a place, a number, an offer) and its call to action are kept.
4. No waste. No repeats, false starts, filler or asides are kept.
5. The order makes sense and the length suits a short (normally 20–60 s unless the request says otherwise; never over max_seconds).
If the cut has a real fault, return ALL the ranges again, corrected, in playing order, with times taken from the transcript's phrase boundaries. If it is sound, return no fixes.

${QA_ANSWER.replace('FIXES', '{"ranges": [{"id": "m_abc", "start": 31.4, "end": 35.0, "part": "hook"}, {"id": "m_abc", "start": 4.0, "end": 29.2, "part": "point"}, {"id": "m_abc", "start": 40.1, "end": 44.6, "part": "closing"}]} or {} when nothing needs changing')}`;
async function qaCut(p, ops, text, max, ctx = {}) {
  const ci = ops.findIndex(o => o.op === 'clip_ranges'); if (ci < 0) return ops;
  const cut = ops[ci], kept = rs => rs.reduce((n, x) => n + (x.end - x.start), 0), takes = cut.ranges.every(r => isTake(mediaOf(p, r.id))), rec = { found: takes || scenes(p).length && !ctx.short ? [] : shapeFaults(cut.ranges) };
  const media = p.media.filter(m => m.transcript?.segments?.length); if (!media.length) return ops;
  const d = await qaStage('cut', 'qa_cut', QA_CUT, { request: text, media: media.map(m => ({ id: m.id, duration: +(m.duration || 0).toFixed(1), ...transcriptOf(m) })), ranges: cut.ranges, kept_seconds: +kept(cut.ranges).toFixed(1), ...(max ? { max_seconds: max } : {}), ...(rec.found.length ? { findings: rec.found } : {}), ...(takes ? { note: 'The clip is shorter than 2 minutes: the client wants all of it except what the request takes out. Never cut more than was asked, whatever rules 1, 4 and 5 say.' } : scenes(p).length && !ctx.short ? { note: 'This video was cut before and the client has seen it: keep its opening, its order and its closing, whatever rule 1 says, unless the request is about them.' } : {}) }, rec);
  const nr = d?.fixes?.ranges; let out = ops;
  if (Array.isArray(nr) && nr.length) {
    const clean = nr.map(x => ({ ...x, id: x.id ?? cut.ranges[0].id, start: +x.start, end: +x.end }));
    const ok = clean.every(x => isFinite(x.start) && isFinite(x.end) && x.end - x.start >= 0.5 && x.start >= 0 && p.media.some(m => m.id === x.id && x.end <= (m.duration || 1e9) + 0.5));
    const k0 = kept(cut.ranges), k1 = ok ? kept(clean) : 0;
    if (ok && k1 >= k0 * 0.6 && k1 <= k0 * 1.5 && JSON.stringify(clean.map(x => [x.start, x.end, x.part])) !== JSON.stringify(cut.ranges.map(x => [+x.start, +x.end, x.part]))) {
      out = ops.map((o, i) => i === ci ? { ...o, ranges: clean } : o);
      rec.fixed.push(`Changed the cut from ${cut.ranges.length} parts (${k0.toFixed(1)} s) to ${clean.length} parts (${k1.toFixed(1)} s).`);
    } else if (ok && k1) (rec.rejected ||= []).push(`A new cut of ${k1.toFixed(1)} s was too far from the editor's ${k0.toFixed(1)} s.`); else if (!ok) (rec.rejected ||= []).push('The corrected ranges were not valid.');
  }
  qaDone('qa_cut', rec);
  return out;
}

const QA_DIRECTION = `You are quality control for a creative director's brief for the graphics of a short video, checking it before a designer builds it. You get the speech still in the video (kept_transcript, source times), the kept ranges, the "direction" with its numbered beats, and "findings" from automatic checks. Check:
1. Truth. Every number, name, date and place under on_screen is said in kept_transcript. Anything else is a fault: correct the words, or drop the beat if nothing true is left.
2. Timing. Each beat's src is the moment its content is said, inside a kept range, and beats do not overlap (a beat's until is before the next beat's src). Fix every finding.
3. Shape. Exactly one beat is the hero. The forms are pictures and vary (at most one list, or two when placements say "panel"). At most 7 beats (11 with "panel" and "picture" placements). One list he enumerates is one beat that builds: when several beats show single items of the same list, keep the first, give it all the items in on_screen.lines with their sync times and the last one's until, and drop the others. A map shows only real places he names. One consistent label system.
4. Words. Headline at most 6 words with ONE *accent* word, each line at most 5 words, correct spelling.

${QA_ANSWER.replace('FIXES', '[{"item": 1, "set": {"src": 25.0, "on_screen": {"headline": "…"}}}, {"item": 4, "drop": true}]')}
"set" may hold only: src, until, sync, weight, placement, form, on_screen (only the on_screen fields you change).`;
async function qaDirection(dir, base) {
  const rs = base.clip_ranges || [], inKept = t => rs.some(r => +t >= +r.start - 0.3 && +t < +r.end), rec = { found: [] };
  dir.beats.forEach((b, i) => { if (b.src != null && !inKept(b.src)) rec.found.push(`Beat ${i}: its moment (${b.src} s) is in a part that was cut.`); });
  const heroes = dir.beats.filter(b => b.weight === 'hero').length; if (heroes !== 1) rec.found.push(`There ${heroes === 0 ? 'is no hero beat' : 'are ' + heroes + ' hero beats'} (exactly one is needed).`);
  if (dir.beats.length > 7) rec.found.push(`${dir.beats.length} beats (7 at most).`);
  const d = await qaStage('direction', 'qa_direction', QA_DIRECTION, { kept_transcript: base.media.map(m => ({ id: m.id, transcript: m.transcript })), clip_ranges: rs, direction: { ...dir, beats: dir.beats.map((b, i) => ({ item: i, ...b })) }, findings: rec.found }, rec);
  const allow = ['src', 'until', 'sync', 'weight', 'placement', 'form', 'on_screen'], drop = new Set(), beats = dir.beats.map(b => ({ ...b, on_screen: { ...(b.on_screen || {}) } }));
  const nameOf = b => String(b.on_screen?.headline || b.on_screen?.value || b.insight || 'beat').replace(/\*/g, '').slice(0, 40);
  for (const f of d?.fixes || []) {
    const b = beats[f.item]; if (!b) continue;
    if (f.drop) { drop.add(f.item); rec.fixed.push(`Removed beat "${nameOf(b)}".`); continue; }
    const ch = Object.keys(f.set || {}).filter(k => allow.includes(k));
    if (ch.includes('src') && !inKept(f.set.src)) { (rec.rejected ||= []).push(`Beat "${nameOf(b)}": the new time ${f.set.src} s is also in a cut part.`); continue; }
    for (const k of ch) { if (k === 'on_screen' && f.set.on_screen && typeof f.set.on_screen === 'object') Object.assign(b.on_screen, f.set.on_screen); else if (k !== 'on_screen') b[k] = f.set[k]; }
    if (ch.length) rec.fixed.push(`Beat "${nameOf(dir.beats[f.item])}": changed ${ch.join(', ')}.`);
  }
  const out = beats.filter((_, i) => !drop.has(i));
  qaDone('qa_direction', rec);
  return out.length ? { ...dir, beats: out } : dir;
}

async function qualityCheck(p, ops, reply, cfg) {
  const gi = ops.findIndex(o => o.op === 'graphics'); if (gi < 0) return null;
  const withItems = items => ops.map((o, i) => i === gi ? { ...o, items } : o);
  let trial; try { trial = qaTrial(p, ops); } catch (e) { console.warn('QA trial failed', e.message); return null; }
  if (!trial) return null;
  const rec = { found: trial.issues.map(x => x.problem), fixed: [], left: [], before: trial.score };
  let items = ops[gi].items;
  // free repairs first
  const rp = qaRepair(items, trial);
  if (rp.fixed.length) { const t2 = qaTrial(p, withItems(rp.items)); if (t2 && t2.score < trial.score) { items = rp.items; trial = t2; rec.fixed.push(...rp.fixed); } }
  // then the reviewer
  const cut = ops.find(o => o.op === 'clip_ranges'), styleOp = ops.find(o => o.op === 'design_style' || o.op === 'use_style');
  const style = styleOp ? (libraryKit(styleOp.id)?.name || STYLES[styleOp.id]?.name || styleOp.kit?.name || styleOp.id || '') : (p.kit?.name || STYLES[p.settings.style]?.name || '');
  const media = p.media.filter(m => m.transcript?.segments?.length);
  const brief = { style, video_length: trial.length, kept_transcript: media.map(m => ({ id: m.id, ...(cut ? keptTranscript(m, cut.ranges) : transcriptOf(m)) })), ...(RUN?.direction ? { direction: { idea: RUN.direction.idea, system: RUN.direction.system, beats: (RUN.direction.beats || []).map(b => ({ src: b.src, weight: b.weight, on_screen: b.on_screen })) } } : {}), graphics: items.map((it, i) => ({ item: i, ...it, result: trial.rows[i] })), findings: trial.issues.map(x => ({ item: x.item, problem: x.problem })), already_repaired: rec.fixed, reply };
  let newReply = '', spent = 0;
  {
    try {
      const r = await routed('qa', { system: QA, messages: [{ role: 'user', content: `The video:\n${JSON.stringify(brief)}\n\nCheck it.${WORDS && WORDS + ' A word or label on screen in the wrong language is a fault: translate it.'}` }], effort: 'medium' }, null, qaOf);
      const d = qaOf(r);
      if (d) {
        rec.by = r.model; rec.verdict = d.verdict; rec.reviewer = (d.issues || []).map(x => ({ problem: String(x.problem || ''), fixed: !!x.fixed }));
        const next = items.map(it => ({ ...it })), drop = new Set(), said = [];
        for (const f of d.fixes || []) {
          const it = next[f.item]; if (!it) continue;
          if (f.drop) { drop.add(f.item); said.push(`Removed "${itemName(it)}".`); continue; }
          const ch = Object.keys(f.set || {}).filter(k => QA_SET.includes(k) && JSON.stringify(f.set[k]) !== JSON.stringify(it[k]));
          for (const k of ch) it[k] = f.set[k];
          if (ch.length) said.push(`Changed ${ch.join(', ')} of "${itemName(items[f.item])}".`);
        }
        if (said.length) {
          const cand = next.filter((_, i) => !drop.has(i)), t3 = qaTrial(p, withItems(cand));
          // the reviewer's changes are kept only if the result checks out no worse than before
          if (t3 && t3.score <= trial.score && cand.length) { items = cand; trial = t3; rec.fixed.push(...said); } else rec.rejected = said;
        }
        if (typeof d.reply_to_client === 'string' && d.reply_to_client.trim().length > 20) newReply = d.reply_to_client.trim();
      }
      stepNote('qa', d ? `${d.verdict}: ${rec.found.length} found by checks, ${rec.fixed.length} fixed${rec.rejected ? ', reviewer changes rejected' : ''}${newReply ? ', reply corrected' : ''}` : 'no usable verdict; automatic checks only');
    } catch (e) { console.warn('QA reviewer failed', e.message); if (/credit|sign in|limit/i.test(e.message)) rec.note = e.message; }
  }
  rec.left = trial.issues.map(x => x.problem); rec.after = trial.score; rec.placed = trial.rows.filter(x => x.placed).length; rec.verdict ||= rec.left.length ? 'problems' : rec.fixed.length ? 'fixed' : 'pass';
  if (rec.verdict === 'pass' && rec.left.length) rec.verdict = 'problems';
  rec.stage = 'final'; qaLog(rec);
  return { ops: withItems(items), reply: newReply, charged: spent, qa: rec };
}

export async function describeMedia(m) {
  // of a long clip only the chosen moment is looked at
  const part = FOCUS?.short ? FOCUS[m.id] : null, key = part ? `${m.id}@${part[0].start}` : m.id;
  if ((m.vision?.text && (!part || m.vision.of === key)) || visionTried.has(key) || aiSettings.get().vision === false) return 0;
  visionTried.add(key);
  const frames = await framesOf(m, part ? 4 : 6, 512, part);
  if (!frames.length) return 0;
  const content = [];
  for (const f of frames) content.push({ type: 'text', text: m.type === 'image' ? 'Image:' : `Frame at ${f.t}s:` }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.data } });
  content.push({ type: 'text', text: `File: ${m.name}${m.duration ? `, ${m.duration.toFixed(1)}s long` : ''}.` });
  const before = spentOn('vision');
  const r = await routed('vision', { task: 'describe', system: VISION_SYSTEM, messages: [{ role: 'user', content }] }, r => (r.text || '').slice(0, 160), r => !!(r.text || '').trim());
  if (r?.text) m.vision = { text: r.text, model: r.model, frames: frames.map(f => f.t), ...(part ? { of: key } : {}) };
  return RUN ? spentOn('vision') - before : r?.credits?.charged || 0;
}

async function paletteOf(m) {
  const url = mediaURL[m.id]; if (!url) return null;
  const cv = document.createElement('canvas'); cv.width = 48; cv.height = 48; const cx = cv.getContext('2d', { willReadFrequently: true });
  const px = [];
  const grab = el => { cx.drawImage(el, 0, 0, 48, 48); const d = cx.getImageData(0, 0, 48, 48).data; for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]); };
  if (m.type === 'image') {
    const img = new Image(); img.src = url; await img.decode().catch(() => {}); if (img.naturalWidth) grab(img);
  } else if (m.type === 'video') {
    const film = openPictures({ url, file: () => mediaStore.get(m.id) });
    for (const f of [0.15, 0.5, 0.85]) { const q = m.duration ? await film.at(m.duration * f) : null; if (!q) break; grab(q.src); }
    film.close();
  }
  if (!px.length) return null;
  // bucket into a coarse colour cube and keep the most common distinct colours
  const B = new Map();
  for (const [r, g, b] of px) { const k = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5); const e = B.get(k) || { n: 0, r: 0, g: 0, b: 0 }; e.n++; e.r += r; e.g += g; e.b += b; B.set(k, e); }
  const toHex = e => '#' + [e.r, e.g, e.b].map(v => Math.round(v / e.n).toString(16).padStart(2, '0')).join('').toUpperCase();
  const sat = e => { const r = e.r / e.n, g = e.g / e.n, b = e.b / e.n, mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };
  const all = [...B.values()].sort((a, b) => b.n - a.n);
  const main = all.slice(0, 5).map(e => ({ hex: toHex(e), share: Math.round(e.n / px.length * 100) }));
  const vivid = all.filter(e => sat(e) > 0.45 && e.n / px.length > 0.004).slice(0, 3).map(e => ({ hex: toHex(e), share: Math.round(e.n / px.length * 1000) / 10 }));
  return { main, vivid };
}

// ---------------------------------------------------------------- shorts from long clips (js/shorts.js)
const mediaIn = p => id => mediaOf(p, id);
const LENGTH = /(?:(?<![\p{L}])(?:only|just|ainult|vaid)\s+)?\d+(?:[.,]\d+)?[\s-]*(?:s|secs?|seconds?|mins?|minutes?|sekundi\p{L}*|minuti\p{L}*)(?![\p{L}])/giu, OTHER_ONE = 'Your clip is longer than 2 minutes, so I made a short from its strongest moment. There is one more good one: write “show the shorts” to see it.';
// Before an edit that starts from a long clip: which short is it about? Sets ctx.short (a moment was chosen),
// ctx.whole (they want all of it) or ctx.focus (a follow-up on the part in the video), and returns null; or returns
// an answer that offers the moments to choose from. The search is paid for once; the list stays with the clip.
async function chooseShort(p, text, ctx) {
  const long = p.media.filter(canSearch), placed = m => scenes(p).some(c => c.mediaId === m.id);
  if (!long.length) return null;
  if (ctx.pick) { const m = mediaOf(p, ctx.pick.media), s = m?.shorts?.list.find(x => x.n === ctx.pick.n); if (s) { ctx.short = { ...s, media: m.id, request: m.shorts.request }; return null; } }
  if (ctx.comments?.length || ctx.markup || asksForPages(text)) return null;
  const m = long.find(x => ctx.attachments?.includes(x.id)) || long.find(x => x.shorts && !placed(x)) || long.find(x => !placed(x)) || long[0], brief = !isLong(m), many = howMany(m);
  const saved = m.shorts && m.shorts.tx === m.transcript.at ? m.shorts : null;
  const picked = saved && pickedShort(text, saved.list, placed(m));
  if (picked) { ctx.short = { ...picked, media: m.id, request: saved.request }; return null; }
  if (wantsWhole(text)) { if (!brief) ctx.whole = m.id; return null; }
  if (!wantsList(text) && (placed(m) || (scenes(p).length && !ctx.attachments?.includes(m.id)))) return null; // an ordinary change
  // of a clip of two or three minutes the best moment is made at once; only captions, or a cut they describe themselves, needs no search
  const at_once = brief && !wantsList(text); if (at_once && (scenes(p).length || !MAKES.test(text) || wantsOwnCut(text.replace(LENGTH, ' ')) || p.media.some(x => x !== m && x.type === 'video'))) return null;
  const max = Math.min(wantedSeconds(text) || SHORT_MAX, 180);
  const offer = (found, charged, again) => ({
    ops: [], charged, shorts: { media: m.id, list: found.list.map(({ n, title, why, hook, at, secs }) => ({ n, title, why, ...(hook ? { hook } : {}), at, secs })) },
    reply: `${again ? 'These are the' : `I went through all ${Math.round(m.duration / 60)} minutes and found`} ${found.list.length === 1 ? 'one moment that works' : `${found.list.length} moments that work`} as a short of up to ${max === 60 ? '1 minute' : max + ' seconds'}. Choose one and I’ll edit it; you can come back for the others. If you’d rather have the whole video, write “keep the full length”.`,
  });
  const best = (found, charged) => { ctx.short = { ...found.list[0], media: m.id, request: text }; ctx.best = { others: found.list.length - 1, charged }; return null; };
  if (saved && saved.max === max && !wantsSearch(text) && (wantsList(text) || text === saved.request)) return at_once ? best(saved, 0) : offer(saved, 0, true);
  await ensureSpeech(m).catch(e => console.warn('speech scan failed', m.name, e.message));
  let r;
  try { r = await askDesigner(findPrompt(max, many), findRequest(m, text), x => readShorts(x.ops, m, max, many).length > 0, 'find', x => `${readShorts(x.ops, m, max, many).length} shorts`); }
  catch (e) {
    if (e.code === 'no_credits' && !at_once) return { ops: [], charged: RUN ? spentOn('find') : 0, reply: `There aren’t enough credits left to look through this ${Math.round(m.duration / 60)}-minute clip. ${e.message}` };
    r = null; console.warn('search for shorts failed', e.message);
  }
  const list = readShorts(r?.ops, m, max, many), charged = RUN ? spentOn('find') : r?.charged || 0;
  if (at_once && !list.length) { ctx.best = { others: 0, charged }; return null; } // the editor looks for it by itself
  if (!list.length) return { ops: [], charged, reply: `I couldn’t find a good short in “${m.name}” this time. Send your request again, or tell me what the short should be about.` };
  m.shorts = { list, max, request: text, tx: m.transcript.at };
  return at_once ? best(m.shorts, charged) : offer(m.shorts, charged, false);
}
// The transcript was corrected before the edit, so a "correction" that respells an ordinary word is more likely to break it
// ("raha uskumuste" → "rahaustkumuste"). Names, numbers, other words and words that are only joined or split go through.
export function badRespelling(from, to) {
  from = String(from || '').trim(); to = String(to || '').trim();
  const flat = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), a = flat(from), b = flat(to);
  if (!a || !b || a === b || /\d/.test(from + to)) return false;
  if (/\p{Lu}/u.test(to) && !/^\p{Lu}/u.test(from)) return false; // it becomes a name
  if (/\p{Lu}/u.test(to.slice(1))) return false;
  if (/^\p{Lu}/u.test(from) && /^\p{Lu}/u.test(to)) return false; // a name spelled wrong, or the start of a sentence
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length] <= Math.max(1, Math.max(a.length, b.length) * 0.35);
}
const SPELLING = /\b(spell\w*|misspel\w*|typos?|misheard|mishear\w*|wrong words?|correct\w* (the )?(words?|captions?|subtitles?|transcript)|fix\w* (a |the )?(captions?|subtitles?|words?|transcript)|kirjavi\w*|õigekir\w*|valesti)/i;
function safeFixes(ops, text, ctx) {
  const said = [text, ...(ctx.comments || []).map(c => c.text || '')].join(' '), all = SPELLING.test(said), named = w => !!String(w ?? '').trim() && wordRe(String(w).trim()).test(said);
  return ops.filter(o => all || o.op !== 'fix_caption' || !badRespelling(o.from, o.to) || said.toLowerCase().includes(String(o.to).trim().toLowerCase()))
    .map(o => (o.op === 'fix_caption' && (all || named(o.from) || named(o.to)) ? { ...o, asked: true } : o)); // asked: when it can't be done, they are told
}
// ---- What a request says in plain words is done just so, whatever the editor made of it: it is a promise, not a guess. Each of
// these went wrong in a test with real requests (30 Dec 2026): bigger subtitles had every sticker drawn anew, and so on.
const PINS = ['redraw', 'draw_more', 'graphics', 'headlines', 'add_title', 'edit_title', 'remove_graphics', 'remove_titles', 'bring_back', 'change_words', 'recolor', 'move_graphic'];
const TITLE = /(?<![\p{L}])(?:titles?|headlines?|pealkir\p{L}*)(?![\p{L}])/iu, END_CARD = /(?<![\p{L}])(?:end ?-?(?:card|screen|slide)s?|outro|last (?:card|screen)|lõpu\s?(?:kaar[dt]|kaadr|ekraan|slaid|pil[dt])\p{L}*)/iu;
const AS_BEFORE = /(?<![\p{L}])(?:back|restore|original(?:ly)?|(?:as|like|how|what) it was|used to be|tagasi|taasta|algse\p{L}*|algne|alguses|esialg\p{L}*|(?:enne|varem) oli)(?![\p{L}])/iu, AT_FIRST = /(?<![\p{L}])(?:original(?:ly)?|(?:at|in) the (?:start|beginning)|at first|first (?:one|version)|algse\p{L}*|algne|alguses|esialg\p{L}*|kõige esimene)(?![\p{L}])/iu;
const ONE_PICTURE = /(?<![\p{L}])(?:sticker|graphic|drawing|picture|image|badge|label|icon|title|headline|card|kleebis|kleebise|kleebist|joonis|joonise|joonist|pilt|pildi|silt|sildi|silti|ikoon|ikooni|pealkiri|pealkirja|kaart|kaardi)(?![\p{L}])/iu, ALL_OF_THEM = /(?<![\p{L}])(?:all|every|each|any|both|stickers|graphics|drawings|pictures|images|badges|labels|icons|titles|headlines|kõik|kõiki|iga|kleebised|kleebiseid|joonised|jooniseid|pildid|pilte|sildid|silte|pealkirjad|pealkirju)(?![\p{L}])/iu;
const TAKE_OUT = /(?<![\p{L}])(?:remove|delete|cut|take (?:out|away)|drop|lose|skip|leave out|get rid of|trim|eemalda\p{L}*|kustuta\p{L}*|lõika\p{L}*|lõigake|võta\p{L}*|jäta\p{L}*|viska\p{L}*)(?![\p{L}])/iu;
const PUT_BACK = /(?<![\p{L}])(?:add|back|longer|whole|full|entire|complete|include|put in|bring|restore|uncut|lisa\p{L}*|tagasi|pikem\p{L}*|terve\p{L}*|kogu|kaasa|täispik\p{L}*)(?![\p{L}])/iu;
const secondIn = text => { const m = /(?<![\d:.,])(\d{1,2}):(\d{2}(?:[.,]\d)?)(?![\d:])/.exec(text); if (m) return +m[1] * 60 + parseFloat(m[2].replace(',', '.')); const s = /(?<![\p{L}])(?:at|around|near|kell|kohal|umbes)\s+(?:the\s+)?(\d+(?:[.,]\d+)?)\s*(?:s|secs?|seconds?|sekund\p{L}*)?(?![\p{L}\d:%])/iu.exec(text) || /(\d+(?:[.,]\d+)?)\.?\s*(?:sekundil|sekundi (?:peal|juures))(?![\p{L}])/iu.exec(text); return s ? parseFloat(s[1].replace(',', '.')) : null; };
function asTheySay(p, ops, text, ctx) {
  if (ctx.own || ctx.short || ctx.comments?.length || ctx.markup || !scenes(p).length || ops.some(o => o.op === 'generate' || o.op === 'new_short')) return ops;
  const has = k => ops.some(o => o.op === k), cuts = ops.some(o => CUTS.includes(o.op)), drawings = p.clips.filter(isDrawn), said = quotes(text);
  // the size and the place of the subtitles are the subtitles' own, not the style's: they hold for every style
  ops = ops.flatMap(o => {
    const ch = o.op === 'adjust_style' && (o.kit || o.changes || o), cap = ch?.caption; if (!cap || cap.size == null && cap.y == null) return [o];
    const { size, y, ...rest } = cap, now = kitOf(p)?.caption?.size || 6.1, left = { ...ch, caption: rest }; delete left.op; if (!Object.keys(rest).length) delete left.caption;
    return [...(STYLE_PARTS.some(k => left[k]) ? [{ op: 'adjust_style', ...left }] : []), { op: 'captions', on: true, ...(+size > 0 ? { size: clamp(+size / now, 0.5, 2.2) } : {}), ...(y != null && isFinite(+y) ? { y: +y } : {}) }];
  });
  if (onlyCaptions(text) && !cuts) {
    ops = ops.filter(o => !PINS.includes(o.op)); ctx.which = ops.length ? null : 'captions'; const wish = captionWish(text), one = ops.find(o => o.op === 'captions'), own = one || { op: 'captions', on: true };
    if (own.on !== false && Object.keys(wish).length) {
      const agree = wish.size && +own.size > 0 && (own.size > 1) === (wish.size > 1) && Math.abs(own.size - 1) >= 0.08 && !/%|percent|protsen/i.test(text), { size, up, y, ...rest } = own;
      const now = { ...rest, ...(wish.size ? { size: agree ? size : wish.size } : {}), ...(wish.y != null ? { y: wish.y } : wish.up ? { up: up && up > 0 === wish.up > 0 ? clamp(Math.abs(up), 0.02, 0.3) * Math.sign(up) : wish.up } : {}) }; ops = one ? ops.map(o => (o === one ? now : o)) : [...ops, now];
    }
    if (own.on !== false && !ops.some(o => ['adjust_style', 'keywords', 'fix_caption'].includes(o.op) || o.style) && colourIn(text) && kitOf(p)) { const k = kitOf(p), to = colourIn(text), bg = k.caption?.bg; ops = [...ops, { op: 'adjust_style', caption: { text: to, ...(/^#[0-9a-f]{6}$/i.test(bg || '') && contrast(to, bg) < 3 ? { bg: [k.colors.ink, k.colors.bg, '#141414', '#FFFFFF'].find(c => contrast(to, c) >= 4) || bg } : {}) } }]; }
    return ops;
  }
  const zoom = zoomAtCuts(text);
  if (zoom != null) ops = [...ops.filter(o => !(o.op === 'zoom' && (typeof o.cuts === 'boolean' || !(+o.to > +o.from))) && !(o.op === 'transitions' && !/transition|ülemine/i.test(text)) && o.op !== 'frame' && !(PINS.includes(o.op) && !PICTURES.test(text) && !ONE_PICTURE.test(text) && !ALL_OF_THEM.test(text)) && !(o.op === 'clip_ranges' && !asksCut(text.replace(/\bcuts?\b/gi, ' ')))), { op: 'zoom', cuts: zoom }];
  if (drawings.length) {
    const swap = colourSwap(text, coloursIn(drawings.map(c => c.graphic.draw.code))); if (swap) return [...ops.filter(o => !PINS.includes(o.op) && !['adjust_style', 'brand', 'color', 'look'].includes(o.op)), { op: 'recolor', ...swap }];
  }
  // “the title as it was at first”: the one of that version, without a new drawing
  const part = END_CARD.test(text) ? 'end' : TITLE.test(text) ? 'title' : null, of = at => at.clips.filter(isPicture).sort((a, b) => a.start - b.start), its = at => (part === 'end' ? of(at).find(c => c.atEnd) : of(at).find(c => !c.atEnd && c.start < 1.5)), is = c => (c ? JSON.stringify([wordsOn(c), c.graphic?.draw?.code || c.graphic || c.text]) : '');
  if (part && AS_BEFORE.test(text) && !said.length && !cuts && !has('undo')) {
    const now = is(its(p)), all = versionsOf(p, true).filter(v => { const c = its(v.at); return c && is(c) !== now; }), v = AT_FIRST.test(text) ? all[0] : all[all.length - 1]; if (v) return [...ops.filter(o => !PINS.includes(o.op)), { op: 'bring_back', version: v.n, at: +its(v.at).start.toFixed(2) }];
  }
  if (said.length === 1 && !cuts && PUT_BACK.test(text) && AS_BEFORE.test(text) && !pictureAt(p, { words: said[0], exact: true }).length) { const all = versionsOf(p, true).reverse(), v = all.find(v => pictureAt(v.at, { words: said[0], exact: true }).length) || (pictureAt(p, { words: said[0] }).length ? null : all.find(v => pictureAt(v.at, { words: said[0] }).length)); if (v) return [...ops.filter(o => !PINS.includes(o.op)), { op: 'bring_back', version: v.n, words: said[0] }]; }
  // one picture is to go, not all of them
  if (has('remove_graphics')) ops = ops.map(o => {
    if (o.op !== 'remove_graphics' || o.at != null || o.words || ALL_OF_THEM.test(text)) return o; const q = said.find(s => pictureAt(p, { words: s }).length), t = secondIn(text), c = !q && t == null && part ? its(p) : null;
    return q ? { op: o.op, words: q, ...(t != null ? { at: t } : {}) } : t != null ? { op: o.op, at: t } : c ? { op: o.op, at: +(c.start + 0.1).toFixed(2) } : ONE_PICTURE.test(text) && of(p).length > 1 ? (ctx.which = 'one', null) : o;
  }).filter(Boolean);
  if (drawings.length && !has('remove_graphics') && !cuts && TAKE_OUT.test(text) && ONE_PICTURE.test(text) && !ALL_OF_THEM.test(text) && said.length === 1 && pictureAt(p, { words: said[0] }).length && !/(?<![\p{L}])(?:from|with|and|but|in|kleebiselt|jooniselt|pildilt|pealkirjast|ja|aga)(?![\p{L}])[^"“”„«»]*["“”„«»]/iu.test(text)) ops = [...ops.filter(o => !PINS.includes(o.op)), { op: 'remove_graphics', words: said[0] }];
  // “change "A" to "B"”, both in quotes
  if (said.length === 2 && !has('change_words') && !has('fix_caption') && /["“”„»]\s*(?:to|with|into|by|for|[-=]?>|→|asemel|vastu|asemele|:)?\s*(?:["“„«]|(?:the words?|text|sõnad?|tekst)\s*["“„«])/iu.test(text) && /(?<![\p{L}])(?:change|replace|swap|reword|make|muuda|asenda|vaheta|kirjuta|pane)(?![\p{L}])/iu.test(text)) {
    const pair = /asemel(?!e)/iu.test(text) || !pictureAt(p, { words: said[0] }).length && pictureAt(p, { words: said[1] }).length ? [said[1], said[0]] : said; if (!newWords(p, { lines: [pair] }).missed.length) ops = [...ops.filter(o => !PINS.includes(o.op)), { op: 'change_words', lines: [pair] }];
  }
  return ops;
}
// A request that is about one plain thing and nothing else needs no editor: it is done at once and costs nothing. → { ops } or null
const SWAPS = /(?<![\p{L}])(?:change|replace|swap|reword|with|into|by|instead|says?|text|words?|line|sentence|titles?|headlines?|stickers?|graphics?|drawings?|labels?|end|card|screen|muuda\p{L}*|asenda\p{L}*|vaheta\p{L}*|kirjuta\p{L}*|asemel\p{L}*|vastu|tekst\p{L}*|sõna\p{L}*|pealkir\p{L}*|kleeb\p{L}*|joonis\p{L}*|sil[dt]\p{L}*|lõpu\p{L}*|kaar[dt]\p{L}*)(?![\p{L}])/giu;
const GOES = /(?<![\p{L}])(?:remove|delete|take|out|away|drop|get rid|rid|says?|sticker|graphic|drawing|picture|badge|label|title|words?|text|where|which|eemalda\p{L}*|kustuta\p{L}*|võta\p{L}*|välja|ära|maha|kleebis\p{L}*|joonis\p{L}*|pil[dt]\p{L}*|sil[dt]\p{L}*|pealkir\p{L}*|kus|mis|kirjas|tekst\p{L}*|kirjaga|tekstiga)(?![\p{L}])/giu;
const COMES = /(?<![\p{L}])(?:stickers?|graphics?|drawings?|pictures?|badge|label|kleebis\p{L}*|joonis\p{L}*|pil[dt]\p{L}*|sil[dt]\p{L}*|back|bring|restore|return|original(?:ly)?|as|how|what|was|were|used|before|beginning|start|first|version|one|titles?|headlines?|end|card|screen|outro|tagasi|too|taasta\p{L}*|nii|nagu|algse\p{L}*|algne|alguses|esialg\p{L}*|enne|varem|oli|esime\p{L}*|versioon\p{L}*|pealkir\p{L}*|lõpu\p{L}*|kaar[dt]\p{L}*)(?![\p{L}])/giu;
export function plainEdit(p, text) {
  if (!scenes(p).length || !text) return null; const ops = asTheySay(p, [], text, {}), o = ops[0]; if (ops.length !== 1) return null;
  const only = { captions: () => plainCaptions(text) && p.settings.captions?.on, zoom: () => plainZoom(text), recolor: () => true, change_words: () => nothingElse(text, SWAPS), remove_graphics: () => nothingElse(text, GOES), bring_back: () => nothingElse(text, COMES) }[o.op];
  return only?.() ? { ops, reply: '', engine: 'app' } : null;
}
// ---- The very words: times come from what is heard, not from the editor's arithmetic. An op may name them (heard: "…", in
// move_graphic for the place it goes to); what the client puts in quotes, or says with "when he says …", counts for more.
function exactly(p, ops, text, ctx) {
  const words = heardWords(p), me = mainEnd(p), free = !ctx.comments?.length && !ctx.short && !ctx.own; if (!words.length) return ops.map(({ heard: _, ...o }) => o);
  ops = ops.map(({ heard, ...o }) => {
    const a = o.from == null ? NaN : +o.from, at = heard ? (o.op === 'cut_range' ? saidAt : heardNear)(words, heard, isFinite(a) ? a : o.op === 'move_graphic' && o.to != null ? +o.to : null) : null, lost = heard && !at && !isFinite(a) && o.op !== 'move_graphic' ? { lost: true } : {};
    if (o.op === 'cut_range') return at ? { ...o, ...wholeWords(words, at.i, at.j, me) } : free && +o.to > a ? { ...o, ...offWords(words, a, +o.to) } : { ...o, ...lost };
    if (!at) return { ...o, ...lost }; if (o.op === 'move_graphic') return { ...o, to: at.from };
    return ['zoom', 'redraw', 'draw_more', 'add_title'].includes(o.op) ? { ...o, from: at.from, to: Math.max(at.to, at.from + (+o.to > a ? Math.min(+o.to - a, 8) : 0)) } : o;
  });
  const found = list => { const left = list.filter(o => !o.lost); if (left.length < list.length) ctx.which = 'heard'; return left; }; if (!free || !scenes(p).length) return found(ops);
  const q = quotes(text), shown = q.some(s => pictureAt(p, { words: s }).length) && !/sentence|says?|said|speak|voice|laus|ütle|räägi|kõne/i.test(text), before = text.slice(0, Math.max(0, text.search(/["“”„«»]/)));
  if (q.length && !shown && TAKE_OUT.test(text) && ops.some(o => o.op === 'cut_range' || o.op === 'clip_ranges') && !wantedSeconds(text) && !/(?<![\p{L}])(?:after|before|until|till|from|keep|except|only|starting|between|pärast|peale|enne|kuni|alates|ainult|vahel|välja arvatud)(?![\p{L}])/iu.test(before.slice(-60))) {
    const spots = q.map(s => saidAt(words, s)); if (spots.every(Boolean)) return [...ops.filter(o => o.op !== 'cut_range' && o.op !== 'clip_ranges' && o.op !== 'use_media'), ...spots.map(s => ({ op: 'cut_range', ...wholeWords(words, s.i, s.j, me) }))];
  }
  const at = whenSaid(text, words), timed = ops.filter(o => ['redraw', 'draw_more', 'zoom', 'add_title', 'move_graphic'].includes(o.op) && o.cuts == null), cuts = ops.filter(o => o.op === 'cut_range');
  if (at && timed.length === 1 && !ops.some(o => CUTS.includes(o.op))) {
    const o = timed[0], key = o.op === 'move_graphic' ? 'to' : o.op === 'add_title' ? 'start' : 'from', now = o[key] == null ? NaN : +o[key], long = +o.to > +o.from ? clamp(o.to - o.from, 1.5, 8) : 3;
    if (!(now > at.from - 1.2 && now < at.to + 0.3)) ops = ops.map(x => (x === o ? { ...o, lost: undefined, [key]: at.from, ...(key === 'from' ? { to: Math.min(me, at.from + long) } : {}) } : x));
  } else if (at && cuts.length === 1 && !ops.some(o => o.op === 'clip_ranges') && !(cuts[0].from < at.to && cuts[0].to > at.from)) ops = ops.map(o => (o === cuts[0] ? { ...o, lost: undefined, ...wholeWords(words, at.i, at.j, me) } : o));
  return found(ops);
}
// ---- A new cut of a video that is there already: what was taken out of it (pauses, retakes, a sentence) stays out, unless they
// ask for it back. ranges are divided where the video is divided now.
function asItIs(p, ops, text, ctx) {
  const i = ops.findIndex(o => o.op === 'clip_ranges' && Array.isArray(o.ranges)), of = mediaIn(p); if (i < 0 || ctx.short || ctx.own?.story || PUT_BACK.test(text)) return ops; const less = asksCut(text) || !!wantedSeconds(text);
  const pieces = id => scenes(p).filter(c => c.mediaId === id).map(c => [c.in || 0, (c.in || 0) + c.duration * (c.speed || 1)]).sort((a, b) => a[0] - b[0]), out = [];
  for (const r0 of ops[i].ranges) {
    const r = { ...r0, start: +r0.start, end: +r0.end }, on = pieces(r.id).filter(([a, b]) => b > r.start + 0.05 && a < r.end - 0.05); if (!on.length) { out.push(r); continue; }
    let t = r.start; const fresh = (a, b) => { if (b - a > (less ? Infinity : 2.5)) out.push(...tightened({ ...r, start: a, end: b }, of(r.id)?.speech)); };
    for (const [a, b] of on) { fresh(t, a); if (b > t + 0.05) { out.push({ ...r, start: Math.max(t, a), end: Math.min(b, r.end) }); t = b; } } fresh(t, r.end);
  }
  const ranges = out.filter(r => r.end - r.start > 0.12); return ranges.length ? ops.map((o, k) => (k === i ? { ...o, ranges } : o)) : ops;
}
// ---- "A 30 second version" is that long from the first picture to the end of the end card. Whole sentences leave the middle for it,
// those with a number in them last.
const saidIn = m => {
  const { words, list } = sentencesOf(m), out = []; // without full stops a pause before a capital letter is one
  for (const s of list) { let from = s.from; for (let i = s.from + 1; i <= s.to; i++) if (i === s.to || s.end - s.start > 9 && words[i].start - words[i - 1].end > 0.35 && /^["“„]?\p{Lu}/u.test(words[i].w) && !/^I(?:['’]|$)/.test(words[i].w)) { out.push({ start: words[from].start, end: words[i - 1].end, from, to: i }); from = i; } }
  return out;
};
const minus = (rs, id, a, b) => rs.flatMap(r => (r.id !== id || r.end <= a || r.start >= b ? [r] : [{ ...r, end: a }, { ...r, start: b }].filter(x => x.end - x.start > 0.4)));
const cardOf = p => p.clips.filter(c => c.atEnd && isPicture(c)).reduce((n, c) => Math.max(n, c.duration), 0);
// They named a length for a video that is there: the times are worked out here, and no second AI cuts it again (it cut off the last
// sentence and opened on a stray word).
const givenLength = (p, text, ctx) => !!wantedSeconds(text) && !ctx.short && !ctx.own && scenes(p).length > 0 && asksCut(text);
function toLength(p, ops, text, ctx) {
  const want = wantedSeconds(text), i = ops.findIndex(o => o.op === 'clip_ranges'), of = mediaIn(p); if (i < 0 || !givenLength(p, text, ctx)) return ops;
  const tight = ops[i].tighten !== false, card = cardOf(withOps(p, ops.filter(o => ['remove_graphics', 'bring_back'].includes(o.op)))), long = rs => lasts(rs, of, tight) + card;
  const shorter = rs => { for (let turn = 0; turn < 3 && long(rs) > want * 1.05; turn++) {
    const all = []; for (const id of new Set(rs.map(r => r.id))) if (spoken(of(id))) { const list = saidIn(of(id)), { words } = sentencesOf(of(id)); list.forEach((s, k) => { const till = list[k + 1]?.start ?? s.end, on = rs.findIndex(r => r.id === id && Math.min(r.end, s.end) - Math.max(r.start, s.start) > Math.min(0.4, (s.end - s.start) * 0.4)); if (on >= 0) all.push({ id, a: s.start, b: till, on, part: rs[on].part, number: words.slice(s.from, s.to).some(w => /\d/.test(w.w)) }); }); }
    all.sort((x, y) => x.on - y.on || x.a - y.a); const mid = all.slice(1, -1).filter(s => s.part !== 'hook' && s.part !== 'closing'); let best = null;
    for (let x = 0; x < mid.length; x++) for (let y = x, cut = rs; y < Math.min(mid.length, x + 8); y++) { cut = minus(cut, mid[y].id, mid[y].a, mid[y].b); const n = long(cut); if (n < want * 0.86) break; const off = Math.abs(n - want) + (y - x) * 0.05, cost = off + mid.slice(x, y + 1).filter(s => s.number).length * 1.5; if (!best || cost < best.cost) best = { off, cost, cut }; }
    if (!best || best.off >= long(rs) - want - 0.3) break; rs = best.cut;
  } return rs; };
  const asked = withLeadIn(ops[i].ranges.map(r => ({ ...r, start: +r.start, end: +r.end })), of), full = mended(p, asked, of, want * 0.25, text, ctx); let rs = shorter(full);
  if (full !== asked && long(rs) > want * 1.15) rs = shorter(asked); // no room for it after all
  rs = cleanEdges(p, rs, of, list => long(list) <= want * 1.05, text, ctx);
  return ops.map((o, k) => (k === i ? { ...o, ranges: rs } : o));
}
// No piece opens on the last word or two of a sentence or stops on the first ones of the next, or on "but". The sentence it opens
// in comes back whole when the video has it and there is room (fits).
const JOINS = /^(?:and|but|or|so|because|to|the|an?|of|which|who|if|ja|ning|aga|kuid|või|sest|et)$/i;
// What was lost inside a sentence that is kept comes back: up to three words between two pieces of it, its end when at least half
// of it is there and the end takes 4 seconds at most, and the end of the last sentence of the video when it takes no more than `room` seconds. Only what is in the video now.
function mended(p, rs, of, room, text, ctx) {
  const out = rs.map(r => ({ ...r })), mid = w => (w.start + w.end) / 2; let done = false;
  out.forEach((r, n) => {
    const inside = w => out.some(y => y.id === r.id && mid(w) >= y.start && mid(w) < y.end);
    if (!spoken(of(r.id))) return; const { words } = sentencesOf(of(r.id)), k = words.findLastIndex(w => mid(w) < r.end), s = saidIn(of(r.id)).find(x => k >= x.from && k < x.to - 1); if (!s) return;
    const first = y => (y.id === r.id ? words.findIndex(w => mid(w) >= y.start && mid(w) < y.end) : -1), later = out.filter(y => y !== r && first(y) > k && first(y) < s.to), next = out[n + 1], to = later.length ? first(next || {}) : s.to, lost = words.slice(k + 1, Math.max(0, to));
    if (!lost.length || later.length && (!later.includes(next) || lost.length > 3 || later.some(y => first(y) < to)) || lost.every(w => FILLER.test(w.w.replace(/[^\p{L}]+/gu, '')))) return;
    const from = Math.max(r.start, words[k].end), had = scenes(p).filter(c => c.mediaId === r.id).map(c => [Math.max(from, c.in || 0), Math.min(later.length ? next.start : lost.at(-1).end + 0.08, (c.in || 0) + c.duration * (c.speed || 1))]).filter(([a, b]) => b - a > 0.05);
    if (!lost.every(w => had.some(([a, b]) => mid(w) >= a && mid(w) <= b)) || had.reduce((t, [a, b]) => t + b - a, 0) > (n === out.length - 1 ? room : words.slice(s.from, s.to).filter(w => inside(w)).length >= lost.length ? 4 : 0)) return;
    r.end = later.length ? next.start : lost.at(-1).end + 0.08; done = true;
  });
  return done ? asItIs(p, [{ op: 'clip_ranges', ranges: out }], text, ctx)[0].ranges : rs;
}
function cleanEdges(p, rs, of, fits, text, ctx) {
  let out = rs; const mid = w => (w.start + w.end) / 2, inside = (list, id, w) => list.some(r => r.id === id && r.start <= mid(w) && r.end > mid(w));
  for (let r of rs) {
    if (!spoken(of(r.id))) continue; const { words } = sentencesOf(of(r.id)), list = saidIn(of(r.id)), has = i => inside(out, r.id, words[i]), put = (...now) => { out = out.flatMap(x => (x === r ? now : [x])); r = now.at(-1); };
    const i = words.findIndex(w => mid(w) >= r.start), s = list.find(x => i > x.from && i < x.to); if (i < 0 || mid(words[i]) >= r.end) continue;
    if (s && !has(i - 1)) {
      let j = i; while (j < s.to && has(j)) j++;
      if (j === s.to && j - i <= 2) {
        const back = i - s.from <= 10 ? asItIs(p, [{ op: 'clip_ranges', ranges: [{ ...r, start: Math.max(0, words[s.from].start - 0.05) }] }], text, ctx)[0].ranges : [];
        if (back.length && words.slice(s.from, i).every(w => inside(back, r.id, w)) && fits(out.flatMap(x => (x === r ? back : [x])))) put(...back);
        else if (words[j]?.start < r.end - 0.3) put({ ...r, start: Math.max(r.start, words[j].start - 0.05) }); else { put(); continue; }
      }
    }
    const k = words.findLastIndex(w => mid(w) < r.end), t = list.find(x => k >= x.from && k < x.to - 1); if (!t || has(k + 1)) continue;
    let a = k, e = k; while (a > t.from && has(a - 1)) a--; if (a === t.from && k - a < 2) e = a - 1; else while (e > a && JOINS.test(words[e].w.replace(/[^\p{L}]+/gu, ''))) e--;
    if (e < k) { if (e >= 0 && words[e].end > r.start + 0.3) put({ ...r, end: Math.min(r.end, words[e].end + 0.08) }); else put(); }
  }
  return out.length ? out : rs;
}
// The editor wrote its reply for the cut it chose. When a good part of that cut went out afterwards, the reply would name things
// that are not in the video: then it says what is there now.
function saysTheCut(p, ops, chosen, reply) {
  const now = ops.find(o => o.op === 'clip_ranges')?.ranges, on = (list, id, t) => list.some(r => r.id === id && +r.start <= t && +r.end > t), of = mediaIn(p); if (!chosen || !now) return reply;
  const had = scenes(p).map(c => ({ id: c.mediaId, start: c.in || 0, end: (c.in || 0) + c.duration * (c.speed || 1) })), went = [...new Set(chosen.map(r => r.id))].filter(id => spoken(of(id))).reduce((n, id) => n + sentencesOf(of(id)).words.filter(w => { const t = (w.start + w.end) / 2; return on(chosen, id, t) && on(had, id, t) && !on(now, id, t); }).length, 0); if (went < 8) return reply;
  const q = withOps(p, ops), ws = heardWords(q).map(x => x.w), bare = x => x.join(' ').replace(/[.,;:!?…]+$/, ''); if (ws.length < 14) return reply;
  return `The video is now about ${Math.round(wholeLength(q))} seconds long. It opens with “${bare(ws.slice(0, 7))} …” and ends with “… ${bare(ws.slice(-7))}”.`;
}
// "increased the force …" gets its "So we've" back: a piece that lost the first words of its sentence (not just a "so" or "and")
const FILLER = /^(?:so|and|but|well|now|okay|ok|um|uh|er|yeah|yes|no|like|then|also|ja|aga|no|nii|noh|siis|ehk|et|ee|okei|nüüd|jah|või)$/i;
function withLeadIn(rs, of) {
  return rs.map(r => {
    if (!spoken(of(r.id))) return r; const { words } = sentencesOf(of(r.id)), s = saidIn(of(r.id)).find(x => x.start < r.start - 0.05 && x.end > r.start + 0.3); if (!s) return r;
    const lost = words.slice(s.from, s.to).filter(w => (w.start + w.end) / 2 < r.start); if (!lost.length || lost.length > 3 || lost.at(-1).end - s.start > 1.6 || r.start - lost.at(-1).end > 1.2 || lost.every(w => FILLER.test(w.w.replace(/[^\p{L}]+/gu, '')))) return r;
    return rs.some(x => x !== r && x.id === r.id && x.start < r.start && x.end > s.start + 0.1) ? r : { ...r, start: Math.max(0, s.start - 0.05) };
  });
}
// how long the video is with its end card
const wholeLength = p => mainEnd(p) + cardOf(p);
// Which part of the long clips this edit is about.
function focusOf(p, ctx) {
  if (ctx.short) return { [ctx.short.media]: ctx.short.ranges, short: true };
  const f = {};
  for (const m of p.media) if (isLong(m) && ctx.whole !== m.id) {
    const used = mergeRanges(scenes(p).filter(c => c.mediaId === m.id).map(c => ({ start: c.in || 0, end: (c.in || 0) + c.duration * (c.speed || 1) })), 1);
    if (used.length && used.reduce((n, r) => n + r.end - r.start, 0) < m.duration * 0.8) f[m.id] = used;
  }
  return Object.keys(f).length ? f : null;
}
const shortOps = (p, s) => [...(p.clips.length ? [{ op: 'new_short' }] : []), { op: 'clip_ranges', topic: s.title, ranges: s.ranges }];
// The cut that really goes in: inside the chosen moment, and never longer than a short unless they asked for that.
function fitCut(p, ops, text, ctx) {
  const of = mediaIn(p), s = ctx.short;
  if (s) {
    ops = ops.filter(o => o.op !== 'generate' && o.op !== 'new_short' && !(o.op === 'use_media' && (o.ids || []).includes(s.media)) && o.op !== 'set_duration');
    const i = ops.findIndex(o => o.op === 'clip_ranges'), asked = wantsOwnCut(text, s.title), size = asked && !wantsOwnCut(text.replace(s.title, ' ').replace(LENGTH, ' ')), own = i < 0 ? [] : within((ops[i].ranges || []).map(r => ({ ...r, id: r.id ?? s.media, start: +r.start, end: +r.end })).filter(r => r.id === s.media), s.ranges);
    // a cut that kept next to nothing is no cut
    const next = lasts(own, of) >= Math.min(10, lasts(s.ranges, of) * 0.4) ? { ...ops[i], topic: s.title, ranges: size && lasts(s.ranges, of) > maxOf(p, text, ctx) + 0.5 ? withEnds(s.ranges, own) : asked && !size ? own : wholeMoment(s.ranges, own), tighten: true } : null;
    ops = [...shortOps(p, s).slice(0, next ? -1 : undefined), ...(next ? [next] : []), ...ops.filter(o => o.op !== 'clip_ranges')];
  }
  const max = maxOf(p, text, ctx);
  // a clip of a minute or three that was placed whole on purpose (only captions were asked for) stays whole
  const all = o => !s && o.tighten === false && o.ranges.reduce((n, r) => n + (r.end - r.start), 0) >= 0.9 * [...new Set(o.ranges.map(r => r.id))].reduce((n, id) => n + (of(id)?.duration || 0), 0);
  return max ? ops.map(o => (o.op === 'clip_ranges' && Array.isArray(o.ranges) && !all(o) ? { ...o, ranges: capRanges(o.ranges.map(r => ({ ...r, start: +r.start, end: +r.end })), max, of, o.tighten !== false) } : o)) : ops;
}
// A first cut never starts or stops in mid-sentence, and a short clip is not thinned out, unless they asked for a cut of their own.
function soundCut(p, ops, text, ctx) {
  const i = ops.findIndex(o => o.op === 'clip_ranges'), of = mediaIn(p); if (i < 0 || ctx.short || scenes(p).length || ops[i].tighten === false) return ops;
  const was = (ops[i].ranges || []).map(r => ({ ...r, start: +r.start, end: +r.end })); if (!was.length || !was.every(r => spoken(of(r.id)) && r.end > r.start)) return ops;
  const wanted = wantedSeconds(text), max = wanted ? wanted * 1.2 : maxOf(p, text, ctx), talk = p.media.filter(m => m.type === 'video' && spoken(m)); let ranges = wholeSentences(was, of, max);
  if (!max && talk.length === 1 && !wantsOwnCut(text)) ranges = wholeTake(ranges, talk[0], of);
  const n = lasts(ranges, of), n0 = lasts(was, of); if (Math.abs(n - n0) < 0.3) return ops;
  stepNote('edit', `whole sentences: ${n0.toFixed(1)} s → ${n.toFixed(1)} s`);
  return ops.map((o, k) => (k === i ? { ...o, ranges } : o));
}
const spoken = m => m?.transcript?.status === 'done' && m.transcript.segments?.length > 0;
// ---- A clip under two minutes is the user's own take. It goes in whole, pauses too, until they ask for a cut; and what is
// on the timeline of it is never made shorter unasked. Whatever the editor answered: this is a promise, not advice.
// 'cut', 'whole' or '' (they said nothing). Before anything is on the timeline, what they wrote earlier still counts.
function saysOnCut(p, text, ctx, secs) {
  const now = [text, ...(ctx.comments || []).map(c => c.text)].join('\n'), before = scenes(p).length ? [] : (p.chat || []).filter(m => m.role === 'user' && m.text !== text).map(m => m.text || '').reverse();
  for (const t of [now, ...before]) { if (asksCut(t, secs)) return 'cut'; if (forbidsCut(t, secs)) return 'whole'; }
  return '';
}
const KEPT_WHOLE = 'I keep clips shorter than 2 minutes whole. If you want this video shorter, tell me how long it should be or what to leave out.';
// → { ops, whole: nothing is left to cut or to check, held: the editor had cut into a clip that stays whole }
function keepTakes(p, ops, text, ctx) {
  const as = { ops, whole: false, held: false }, of = mediaIn(p), sum = rs => rs.reduce((n, r) => n + (r.end - r.start), 0); if (ctx.short || ops.some(o => o.op === 'generate')) return as;
  const lone = p.media.filter(m => m.type === 'video' && m.duration > 0).length === 1, take = m => isTake(m) && (spoken(m) || lone), now = id => scenes(p).filter(c => c.mediaId === id).map(c => ({ id, start: c.in || 0, end: (c.in || 0) + c.duration * (c.speed || 1) }));
  const i = ops.findIndex(o => o.op === 'clip_ranges' && Array.isArray(o.ranges)), cut = ops[i], rs = (cut?.ranges || []).map(r => ({ ...r, start: +r.start, end: +r.end })).filter(r => of(r.id) && r.end > r.start), tight = cut?.tighten !== false;
  const placed = [...new Set(ops.filter(o => o.op === 'use_media').flatMap(o => o.ids || []))].filter(id => take(of(id)) && !now(id).length && !rs.some(r => r.id === id)), ids = [...new Set([...rs.map(r => r.id), ...placed])], takes = ids.filter(id => take(of(id))); if (!takes.length) return as;
  const total = ids.reduce((n, id) => n + (of(id).duration || 0), 0), says = saysOnCut(p, text, ctx, total), all = id => [{ id, start: 0, end: of(id).duration }], keep = new Map(); let held = false;
  for (const id of takes) {
    const has = now(id), own = rs.filter(r => r.id === id), next = lasts(own, of, tight);
    if (says === 'whole' || !has.length && says !== 'cut') { keep.set(id, all(id)); held ||= says !== 'whole' && own.length > 0 && sum(own) < of(id).duration * 0.9; }
    else if (has.length && next < sum(has) - 0.5 && !aboutCut([text, ...(ctx.comments || []).map(c => c.text)].join('\n'), total)) { keep.set(id, has); held ||= sum(own) < sum(has) * 0.9; }
  }
  // the pauses that are in the video now stay in a cut they ask for, unless it is about them
  const slow = id => { const has = now(id); return has.length > 0 && isTake(of(id)) && lasts(has, of) < sum(has) - 0.8 && !aboutPauses(text); };
  if (!keep.size) return tight && takes.some(slow) ? { ...as, ops: ops.map((o, k) => (k === i ? { ...o, ranges: rs.flatMap(r => (slow(r.id) ? [r] : tightened(r, of(r.id).speech))), tighten: false } : o)) } : as;
  const untouched = !placed.length && ids.every(id => keep.has(id) && now(id).length && says !== 'whole'); held &&= takes.some(id => keep.has(id) && !now(id).length); // only said when a clip has just come in
  if (untouched && !ctx.own?.story && versionsOf(p).length) return { ops: ops.filter((o, k) => k !== i && o.op !== 'set_duration'), whole: true, held }; // nothing changes in the cut
  // longer clips beside it are cut as always; the takes stand where the editor first used them
  const free = rs.filter(r => !keep.has(r.id) && spoken(of(r.id)) && !takes.includes(r.id)), max = free.length && says !== 'whole' ? Math.max(SHORT_MAX, wantedSeconds(text) || 0) : 0, cutFree = !free.length ? [] : (max ? capRanges(wholeSentences(free, of, max), max, of, tight) : free);
  const out = [], done = new Set(), add = list => out.push(...list), loose = r => (tight && !slow(r.id) ? tightened(r, of(r.id).speech) : [r]);
  for (const r of [...rs, ...placed.map(id => ({ id }))]) {
    if (keep.has(r.id)) { if (!done.has(r.id)) { done.add(r.id); add(keep.get(r.id)); } }
    else if (free.includes(r)) { if (!done.has('free')) { done.add('free'); add(cutFree.flatMap(loose)); } }
    else if (r.end) add(loose(r));
  }
  const op = { ...(cut || { op: 'clip_ranges', topic: ops.find(o => o.op === 'use_media')?.topic }), ranges: out, tighten: false }, first = i >= 0 ? i : ops.findIndex(o => o.op === 'use_media');
  const left = ops.map((o, k) => (k === first && i >= 0 ? op : o.op === 'use_media' ? { ...o, ids: (o.ids || []).filter(id => !placed.includes(id)) } : o)).flatMap((o, k) => [...(k === first && i < 0 ? [op] : []), ...(o.op === 'use_media' && !o.ids.length ? [] : [o])]);
  return { ops: left.filter(o => o.op !== 'set_duration' && !(o.op === 'cut_range' && !ctx.comments?.length && says !== 'cut' && takes.every(id => !now(id).length))), whole: true, held };
}
// what the editor is told about it beforehand, so its words fit what happens
function takeNote(p, text, ctx) {
  if (ctx.short) return ''; const vids = p.media.filter(m => m.type === 'video' && m.duration > 0), takes = vids.filter(m => isTake(m) && (spoken(m) || vids.length === 1)); if (!takes.length) return '';
  const says = saysOnCut(p, text, ctx, takes.reduce((n, m) => n + m.duration, 0)), on = takes.some(m => scenes(p).some(c => c.mediaId === m.id)); if (says === 'cut') return '';
  return on && says !== 'whole' ? '' : `\n\n${takes.length > 1 ? 'These clips are' : 'This clip is'} shorter than 2 minutes and nobody asked for a cut, so each one you use goes in whole, from 0 to its end with tighten:false: ${takes.slice(0, 8).map(m => `${m.id} (${m.duration.toFixed(1)} s)`).join(', ')}. In your reply never say that you cut or shortened anything.`;
}
// The most seconds a cut may last, or 0 for no limit.
function maxOf(p, text, ctx) {
  if (ctx.short) return wantedSeconds(text.replace(ctx.short.title, ' ')) || Math.max(SHORT_MAX, mediaOf(p, ctx.short.media)?.shorts?.max || 0);
  if (ctx.whole || wantsWhole(text)) return 0;
  const talk = p.media.filter(m => m.type === 'video' && m.transcript?.segments?.length), total = talk.reduce((n, m) => n + m.duration, 0);
  if (total < KEEP_WHOLE) return 0; // a clip that short is the user's own take
  return Math.max(SHORT_MAX, wantedSeconds(text) || 0, scenes(p).reduce((n, c) => n + c.duration, 0)); // never cut down what they already have
}
// ---------------------------------------------------------------- a style of its own for this video (js/look-ai.js)
// Every video gets one, there is no button for it. p.own = { on, made }: `on` is false when a ready-made look was chosen for this
// video; `made` is the style it got, and later edits keep it until a new one is asked for.
const NEW_STYLE = /\b(new|another|different|other|fresh)\s+(\w+\s+)?(style|template|design|look|version|variant|approach|idea|take|way)\b|\bre-?design\b|\b(from scratch|start over|differently)\b|(^|\s)(uus|uue|uut|teine|teise|teist|teistsugu\w*)\s+(\w+\s+)?(stiil|kujundus|mall|disain|versioon|variant|idee|lähenemi|lahendus)\w*|(^|\s)(teistmoodi|nullist)(?=$|[\s.,!?])/i;
// "Undo that" → the step, or null. With nothing to redo, "redo that" asks for another try.
export const stepIn = text => { const s = goesBack(text); return s?.op === 'redo' && !S.redo.length ? null : s; };
// Undo and redo asked for in the chat → { log, reply }. No model is asked, so it costs nothing and it is exact.
export function takeStep(o) {
  const named = l => (/^AI: /.test(l) ? `“${l.slice(4)}${l.length >= 44 ? '…' : ''}”` : l); // a request goes by its own words
  if (o.op === 'redo') { const l = redo(); return l ? { log: [`Redone: ${named(l)}`], reply: 'Done.' } : { log: [], reply: 'Nothing to redo.' }; }
  const t = takeBack(o.times || 1); if (!t) return { log: [], reply: 'Nothing to undo.' }; if (t.labels) return { log: t.labels.map(l => `Reverted: ${named(l)}`), reply: 'Undone.' };
  return { log: [`Reverted: ${t.undone ? `“${t.undone}”` : 'changes made by hand'}`], reply: t.version.original ? 'Back to the original video.' : `Restored the version from “${t.version.vlabel}”.` };
}
const FROM_SCRATCH = /\b(new|another|different|other|fresh|own|unique)\s+(\w+\s+)?(style|template|design|look)\b|\bre-?design\b|\bfrom scratch\b|(^|\s)(uus|uue|uut|teine|teise|teist|teistsugu\w*|oma)\s+(\w+\s+)?(stiil|kujundus|mall|disain)\w*|(^|\s)nullist(?=$|[\s.,!?])/i; // where a ready-made look was chosen it takes plainer words
const TALK = /^\s*(hi|hello|hey|thanks|thank you|tere|tsau|aitäh|tänan)(?![\p{L}])|\?\s*$/iu;
const MAKES = /\b(make|create|turn|build|design|edit|produce)\b.*\b(video|short|reel|promo|ad|advert|trailer|teaser|tiktok|story)\b|(^|\s)(tee|loo|koosta|kujunda|valmista|monteeri|meisterda)(?=\s).*(video|reklaam|klip|reel|promo|short)/i; // footage without words: only for a request for a video, not for “add music”
const noLook = p => !p.clips.some(c => ['graphic', 'title', 'scene'].includes(c.type)); // nothing was designed for it yet
export const chosenLook = p => (p.own ? !p.own.on : !!(aiSettings.get().template || p.settings.template || p.brand?.style || p.settings.style !== 'lib_clean_slate'));
// "in the Arcade style": they named one that is there already
const namesLook = text => { const low = String(text).toLowerCase(); return !!styleNamed(low) || SAVED_STYLE.test(low) && [...LIBRARY, ...listKits()].some(k => String(k.name || '').length > 3 && wordRe(k.name.toLowerCase()).test(low)); };
// The first edit that gives a video a look has one made for it.
export const wantsOwnStyle = (p, text) => !namesLook(text) && ((chosenLook(p) ? FROM_SCRATCH : NEW_STYLE).test(text)
  || !chosenLook(p) && !p.own?.made && noLook(p) && claudeMode() === 'server' && (speaks(p) || (p.media.some(m => m.type !== 'audio') ? !scenes(p).length && MAKES.test(text) : !TALK.test(text))));
const isStyleOp = o => ['use_style', 'design_style', 'set_style'].includes(o.op);
// what is said in the part this edit is about; of a long talk phrases from all over it, so it fits
function talkOf(p, ctx) {
  const focus = focusOf(p, ctx), room = 7000, all = p.media.flatMap(m => (focus ? (focus[m.id] ? phrasesIn(m, focus[m.id]) : []) : m.transcript?.segments || []).map(s => s.text)), size = all.reduce((n, s) => n + s.length + 1, 0);
  const every = Math.ceil(size / room); return (every > 1 ? all.filter((_, i) => Math.floor(i / 6) % every === 0) : all).join(' ').slice(0, room);
}
// Before a new Short is started: how long it will be, about, and what each Zhorts model takes for it → { secs, models: [{ m, cost, most, enough }] }
// (most: when every part is drawn a second time, because faults were found in it; Max always does that, so its price has it already),
// or null for a request that draws nothing new. Asked before the clip has been heard, so a clip that is still being listened to counts as talk.
export function newShort(p, text, { pick, attachments = [] } = {}) {
  if (claudeMode() !== 'server' || aiSettings.get().draw === false || goesBack(text) || asksForPages(text)) return null;
  const videos = p.media.filter(m => m.type === 'video'), unheard = videos.some(m => !m.transcript?.segments?.length && !['done', 'error'].includes(m.transcript?.status));
  if (!wantsOwnStyle(p, text) && !(unheard && !namesLook(text) && !chosenLook(p) && !p.own?.made && noLook(p)) || !unheard && !speaks(p)) return null;
  const here = videos.filter(m => attachments.includes(m.id)), of = here.length ? here : videos, long = of.find(m => m.duration > LONG), placed = scenes(p).reduce((n, c) => n + c.duration, 0);
  let secs = placed || of.reduce((n, m) => n + (m.duration || 0), 0), chosen = pick && mediaOf(p, pick.media)?.shorts?.list.find(x => x.n === pick.n);
  if (!chosen && long && !placed && !wantsWhole(text)) { chosen = long.shorts && pickedShort(text, long.shorts.list, false); if (!chosen) return null; } // first it offers the moments to choose from, which costs little
  const wanted = wantedSeconds(chosen ? text.replace(chosen.title, ' ') : text);
  if (chosen) secs = Math.min(wanted || chosen.secs, chosen.secs); else if (wanted) secs = Math.min(wanted, secs); else if (!placed && secs >= KEEP_WHOLE && !wantsWhole(text)) secs = Math.min(secs, SHORT_MAX);
  if (!(secs >= 6) || secs > DRAW_MOST) return null; // a longer one is put together from ready-made pieces
  const have = creditsNow()?.total;
  return { secs: Math.round(secs), models: zhortsModels().map(m => ({ m, cost: priceOf(secs, m), most: priceOf(secs, m) * (m.looks ? 1 : 2), enough: have == null || have >= Math.ceil((secs / 10 * m.per10 * 1.25 + 10) / 5) * 5 })) }; // enough: as whoDraws counts it
}
async function ownStyle(p, text, ctx) {
  if (!wantsOwnStyle(p, text) || goesBack(text)) return null;
  const before = spentOn('looks');
  try {
    for (const m of p.media) if (!m.palette && (m.type === 'video' || m.type === 'image')) { try { m.palette = await paletteOf(m); } catch {} }
    const heard = p.media.filter(m => m.transcript?.segments?.length), langs = [...new Set(heard.map(m => m.transcript.lang))];
    const { designFromTalk } = await import('./look-ai.js');
    const talk = talkOf(p, ctx), request = [ctx.short?.request, ctx.short ? `a short called “${ctx.short.title}”` : text].filter(Boolean).join(' / ');
    const d = await designFromTalk({
      talk: talk || `Nothing is said yet. The video will be about: ${request}`, request, taste: [tasteInShort(p, ctx.job?.time), tasteInFull(p, ctx.job?.time)].filter(Boolean).join('\n'), brand: p.brand || null,
      language: langs.length === 1 && langs[0] !== 'auto' ? SPEECH_LANGS[langs[0]] : '',
      seen: p.media.map(m => m.vision?.text).filter(Boolean).join(' ').slice(0, 600), palette: [...new Set(p.media.flatMap(m => m.palette || []))].slice(0, 6),
      had: [kitOf(p), ...listKits()].filter(k => k?.design).slice(0, 6).map(k => `${k.name}${k.mood ? ` (${k.mood})` : ''}`),
    });
    d.kit.id = 'own_' + chance().toString(36).slice(2, 9); if (p.brand) d.kit.brand = p.brand.id;
    registerKit(d.kit);
    return { ...d, charged: RUN ? spentOn('looks') - before : d.charged };
  } catch (e) { console.warn('designing a style failed', e.message); return { failed: e.message, code: e.code, kept: !!p.own?.made, charged: RUN ? spentOn('looks') - before : 0 }; }
}
// the project as it will look, for the steps that write for the style
const tells = (p, text) => speaks(p) && !asksForPages(text) && !goesBack(text);
const BARE = { id: 'own_story', name: 'Own style', colors: { bg: '#2A2024', ink: '#FFF4E4', accent: '#F5C26B' }, fonts: { head: 'DM Sans', body: 'DM Sans', label: 'DM Sans' }, caption: { shape: 'block', y: 0.78 }, frame: false, texture: 'plain', design: { footage: { x: 0, y: 0, w: 100, h: 100, r: 0, border: 0 }, layers: [], pages: {} } }; // until the story brings its own
const dressed = (p, kit) => { const { template, board, ...settings } = p.settings; return { ...p, kit, settings: { ...settings, style: kit.id, frame: 'full' } }; };
function wear(r, own) {
  if (!own) return r;
  r.charged = (r.charged || 0) + (own.charged || 0);
  if (own.asked) return r;
  if (own.blind) r.warning = [r.warning, 'Your footage was not loaded yet, so I put the video together from ready-made pieces this time. When you can see it in the player, ask for “a new style” and I will draw it from scratch.'].filter(Boolean).join('\n');
  if (own.poor) r.warning = [r.warning, `Drawing this video from scratch takes about ${own.poor.need} credits and you have ${own.poor.have}, so I put it together from ready-made pieces this time.`].filter(Boolean).join('\n');
  if (own.long) r.warning = [r.warning, `I draw a video from scratch when it is at most ${DRAW_MOST} seconds long. This one is ${own.long}, so I put it together from ready-made pieces.`].filter(Boolean).join('\n');
  if (own.failed || !own.kit) { r.warning = [r.warning, `I couldn’t design a style this time${own.code === 'no_credits' ? ` (${own.failed})` : ''}, so ${own.kept ? 'I kept the one you have. Ask for “a new style” to try again.' : 'this edit uses an ordinary one. Ask for “a new style” to try again.'}`].filter(Boolean).join('\n'); return r; }
  r.ops = [{ op: 'design_style', own: true, kit: own.kit }, ...(r.ops || []).filter(o => !isStyleOp(o) && o.op !== 'frame')];
  r.reply = [own.say, r.reply].filter(Boolean).join('\n\n');
  return r;
}
const MUSIC_WORDS = /mus[ií]|muz|muus|mús|муз|音|음악|موسيق|संगीत|\b(beat|song|sound ?track|tune|track|melod|jingle|laul|lugu|taust)/i;

export async function claudePlan(p, text, ctx = {}) {
  FOCUS = focusOf(p, ctx); ROOM = ctx.whole ? 40000 : 9000; WORDS = wordsNote(p, [ctx.short?.request, ctx.short ? text.replace(ctx.short.title, '…') : text].filter(Boolean).join(' / ')); // without the short's title: it is in the video's language
  try { return await planEdit(p, text, ctx); } finally { FOCUS = null; ROOM = 9000; WORDS = ''; }
}
// what is asked back when a request can't be placed
const WHICH = { one: 'Which one do you mean? Tell me the words on it, or the second it is on screen.', captions: 'What should I change in the captions? I can make them bigger or smaller, move them up or down, and change their colour or style.', heard: 'I couldn’t find those words in the video. Which second do you mean, for example 0:12?' };
const allBack = ops => ops.some(o => o.op === 'bring_back' && o.at == null && !o.words); // all the pictures of an earlier version, not one of them
async function planEdit(p, text, ctx) {
  const asked = ctx.own?.bare || p; // as it was before it was dressed in a style
  const cfg = aiSettings.get();
  for (const m of p.media) if (m.type === 'video' && mediaURL[m.id] && (!m.thumb || m.palette === null)) m.thumb = await clipPicture(mediaURL[m.id], () => mediaStore.get(m.id), m.duration) || m.thumb; // no pictures could be had of it when it came in
  for (const m of p.media) if (!m.palette && (m.type === 'video' || m.type === 'image')) { try { m.palette = await paletteOf(m); } catch {} }
  const mode = claudeMode();
  if (!mode) throw new Error('No API key');
  let extra = 0; // credits spent on looking at the footage
  for (const m of p.media) { try { await ensureSpeech(m); } catch (e) { console.warn('speech scan failed', m.name, e.message); } }
  if (mode === 'server') for (const m of p.media) { try { extra += await polishTranscript(m); } catch (e) { console.warn('transcript polish failed', m.name, e.message); } }
  if (mode === 'server') for (const m of p.media) if (m.type === 'video' || m.type === 'image') { try { extra += await describeMedia(m); } catch (e) { console.warn('vision step failed', m.name, e.message); } }
  const history = (p.chat || []).slice(-8).filter(m => m.text).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
  while (history.length && history[0].role !== 'user') history.shift();
  const merged = [];
  for (const m of history) { if (merged.length && merged[merged.length - 1].role === m.role) merged[merged.length - 1].content += '\n' + m.content; else merged.push({ ...m }); }
  const shortNote = ctx.short ? `${ctx.short.request && ctx.short.request !== text ? `\n\nWhat they first asked for with this clip (it still counts for the look, captions and graphics): ${ctx.short.request}` : ''}\n\nThe user chose this moment of a long clip for a new short: “${ctx.short.title}”. Make a complete edit of it: clip_ranges with ${wantsOwnCut(text, ctx.short.title) ? 'only parts inside' : 'the whole of'} ${JSON.stringify(ctx.short.ranges)}${wantsOwnCut(text, ctx.short.title) ? ', each marked with its part. When it only has to be shorter, shorten the point: the hook and the closing stay' : ', in this order, each with its part. The hook is heard first, even when it is said later in the clip; the closing is heard last. They were chosen, so keep both, and the beginning of the point: what comes later leans on it. Leave out only a repeat, a false start or an aside inside the point, a few seconds at most (the app removes the pauses itself)'}, at most ${maxOf(p, text, ctx)} seconds in total, then captions, a style and graphics.`
    : ctx.whole ? '\n\nThey want the full length: do not cut the clip down. Use clip_ranges with the whole clip and tighten:false, and add what they asked for.' : '';
  const ownNote = ctx.own?.story ? '\n\nThe look, the pictures, the drawings and the title of this video are made in a later step from the cut you choose, so leave them out: never use graphics, add_title, use_style, design_style, set_style, adjust_style, frame or zoom. Your job is what is seen of the footage (clip_ranges: a clip under 2 minutes whole; of longer ones a hook, a point and a closing, as in B), captions and what else they ask for. Keep a moment where the footage itself shows something. In your reply say nothing about the look. One exception: when they ask for one or two plain things only (subtitles, a cut, music, zooms, another format, a colour grade) and for nothing that would be designed or drawn, do just that and add the op plain {}: then nothing is drawn. A request for a video, a short or an edit is never plain.' : ctx.own?.kit ? `\n\nA style was just designed for this video from what is said in it, and it is already on (current_style): “${ctx.own.name}”. ${ctx.own.idea} It has its own page layouts, so write for it: short headlines that fit big type, a kicker only when it says something. It replaces J: never use use_style, design_style, set_style, adjust_style or frame. The client is told about the style separately, so leave it out of your reply.` : '';
  const look = !ctx.own && !ctx.short ? drawnLook(p) : null, drawnNow = p.clips.some(isDrawn);
  const drawnNote = look ? `\n\nThe pictures of this video are drawn from scratch by a designer ${drawnNow ? '(graphics with "drawn": true). They stay on the video whatever the cut: they follow it by themselves, and footage that a longer cut adds gets its drawing in the same look. So for a change to the cut only the cut is needed' : `, but they are not on it now: version ${look.n} has them. When the client wants the pictures of before, the first ones, or the same ones again, use bring_back with the version they mean`}. Choose the smallest operation that does what they ask; the first ones are done at once and cost nothing: other words → change_words · another colour → recolor · one picture away → remove_graphics with its at · another moment, or longer on screen → move_graphic · one picture as it was in an earlier version → bring_back with version and at. Only for what these cannot do (another size, place, shape or idea in a picture) use redraw {"ask": "what to change, in one or two plain sentences", "from": seconds, "to": seconds}: a designer draws it anew, which costs credits, so give the from and to of that one picture; leave them out only when they want every picture drawn anew. For a new picture at a moment ("add a sticker when he says …") use draw_more {"ask": "what they want there", "heard": "the words that are said there"}, or without heard for everything that is still plain. The subtitles are not part of the pictures: their size and place → captions, their colour and font → adjust_style {"caption": …}; never redraw for them. Never use graphics, add_title, headlines, design_style or use_style here, unless they ask for a saved style by its name; remove_graphics without at only when they want no pictures at all. A photo or clip of theirs goes in with cutaways. In your reply tell only what your operations do; never describe the pictures.` : '';
  const userMsg = `Current project:\n${projectSummary(p, ctx)}${merged.length ? '\n\nThis is how the video is right now. A change the chat speaks of that is not in it was undone by the client since, so never answer that it is there already: when they ask for it again, make it again.' : ''}\n\nRequest: ${text}${shortNote}${takeNote(p, text, ctx)}${ownNote}${drawnNote}${tasteForEditor(p, ctx.job?.time)}${ctx.markup ? '\n\n' + MARKUP_NOTE : ''}${ctx.comments?.length ? '\n\n' + COMMENTS_NOTE : ''}${WORDS}`;
  if (merged.length && merged[merged.length - 1].role === 'user') merged[merged.length - 1].content += '\n\n' + userMsg; else merged.push({ role: 'user', content: userMsg });
  if (ctx.markup?.img) {
    const last = merged[merged.length - 1];
    last.content = [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: ctx.markup.img.split(',')[1] } },
      { type: 'text', text: last.content },
    ];
  }

  const shots = (ctx.comments || []).map((c, i) => ({ n: i + 1, img: c.img })).filter(c => c.img).slice(0, 6);
  if (shots.length && mode === 'browser') { // the server's editor reads text only
    const last = merged[merged.length - 1];
    last.content = [...shots.flatMap(c => [{ type: 'text', text: `The frame of comment ${c.n}, with its pin:` }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: c.img.split(',')[1] } }]), ...[].concat(last.content).map(b => (typeof b === 'string' ? { type: 'text', text: b } : b))];
  }

  const system = `You are the editor inside Zhorts, a "vibe editing" video app. The user describes what they want and you change their video by returning operations. Short-form video craft matters: strong 1–2s hook, one idea per scene, punchy on-screen text, a clear call to action. Write real, specific, accurate copy about the user's topic (not generic filler).

${OPS_DOC}

The user's uploaded clips come with transcripts (media_library[].transcript, "[start-end] text" in seconds of that clip). When the user says "this", "that" or "it" next to an attached clip, they mean what is said in the clip: use the transcript as the topic and source material. Never ask what a clip is about when its transcript is there.

${PLAYBOOK}

Reply with: "reply" — one or two friendly sentences to the user describing what you changed (or a question if the request is unclear, with no ops); "ops" — the operations to apply, in order. Only use operations listed above.`;

  const schema = {
    type: 'object', additionalProperties: false, required: ['reply', 'ops'],
    properties: {
      reply: { type: 'string' },
      ops: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['op', 'args_json'], properties: { op: { type: 'string', enum: ['generate', 'set_style', 'set_aspect', 'update_scene', 'add_scene', 'remove_scene', 'duplicate_scene', 'move_scene', 'pacing', 'set_duration', 'captions', 'music', 'look', 'transitions', 'add_title', 'remove_titles', 'color', 'use_media', 'clip_ranges', 'rename', 'graphics', 'remove_graphics', 'bring_back', 'fix_caption', 'brand', 'design_style', 'use_style', 'edit_title', 'adjust_style', 'cutaways', 'remove_cutaways', 'headlines', 'frame', 'keywords', 'watermark', 'zoom', 'cut_range', 'music_range', 'taste', 'undo', 'change_words', 'recolor', 'move_graphic', 'redraw', 'draw_more'] }, args_json: { type: 'string' } } } },
    },
  };
  if (mode === 'server') {
    // the server picks the provider and model, enforces limits and returns {reply, ops}
    const r = await routed('edit', { system, messages: merged, effort: cfg.effort || 'medium' }, r => `ops: ${(r.ops || []).map(o => o.op).join(', ') || 'none'}`);
    const heard = list => { learnSaid(p, list); return (list || []).filter(o => o.op !== 'taste'); }; // what they like is for later videos
    let ops = safeFixes(keepBrand(p, heard(r.ops)), text, ctx), reply = r.reply;
    const picked = ctx.own?.kit || p.settings.template && (ctx.short || (p.chat || []).filter(m => m.role === 'user').length <= 1), inLook = list => (picked ? list.filter(o => !['use_style', 'design_style', 'set_style'].includes(o.op)) : list); // the first edit keeps the template the user picked
    ops = inLook(ops); const lone = ops.find(o => o.op === 'undo'); if (lone) ops = ops.length > 1 ? ops.filter(o => !['redraw', 'draw_more', 'graphics', ...CUTS].includes(o.op)) : ops; if (lone && ops.length === 1) return { reply, ops, charged: (r.credits?.charged || 0) + extra };
    ops = exactly(p, asTheySay(p, ops, text, ctx), text, ctx); if (!ops.length && ctx.which) reply = WHICH[ctx.which];
    const plain = ctx.own?.story && ops.some(o => o.op === 'plain'); ops = ops.filter(o => o.op !== 'plain'); if (plain) { p = asked; Object.assign(ctx.own, { story: false, kit: null, asked: true }); } // only subtitles, only a cut: nothing is designed
    // music only when they ask for it, whatever the editor thinks would suit
    if (!p.settings.music?.on && !MUSIC_WORDS.test([text, ctx.short?.request, (p.chat || []).filter(m => m.role !== 'user').pop()?.text].join(' '))) ops = ops.filter(o => o.op !== 'music' || o.on === false);
    if (ctx.short) ops = fitCut(p, ops, text, ctx);
    const long = ctx.whole && mediaOf(p, ctx.whole);
    if (long) { // all of it, whatever the editor answered
      const cut = ops.find(o => o.op === 'clip_ranges'), kept = (cut?.ranges || []).reduce((n, x) => n + (x.end - x.start || 0), 0);
      const now = scenes(p).filter(c => c.mediaId === long.id).reduce((n, c) => n + c.duration * (c.speed || 1), 0);
      if (cut ? kept < long.duration * 0.95 || cut.tighten !== false : now < long.duration * 0.95) ops = placeWhole([long], ops.filter(o => o.op !== 'clip_ranges' && o.op !== 'generate'));
    }
    if (ops.some(o => o.op === 'generate') && speaks(p) && !asksForPages(text)) {
      // it was about to replace the user's footage with pages: once more, with that ruled out unless the topic is another one
      const again = await routed('edit', { system, messages: [...merged.slice(0, -1), { role: 'user', content: [].concat(merged[merged.length - 1].content).map(b => (typeof b === 'string' ? b : b.text || '')).join('\n') + '\n\nYour first answer used generate, which throws the user\'s own footage away and leaves a slideshow. Edit the footage instead: clip_ranges from the transcript (keep the person on screen), then graphics about what is said, in the chosen look. Only if the request is about a subject that has nothing to do with what is said in the clip may you use generate.' }], effort: cfg.effort || 'medium' }, r2 => `ops: ${(r2.ops || []).map(o => o.op).join(', ') || 'none'}`).catch(e => { console.warn('second edit failed', e.message); return null; });
      if (again?.ops?.length) { extra += again.credits?.charged || 0; ops = inLook(safeFixes(keepBrand(p, heard(again.ops).filter(o => o.op !== 'plain')), text, ctx)); reply = again.reply || reply; }
    }
    let missing = leftOut(p, ops, text), whole = !!long, warn = '';
    if (missing.length === 1 && isTake(missing[0]) && saysOnCut(p, text, ctx, missing[0].duration) !== 'cut') { ops = placeWhole(missing, ops); missing = []; whole = true; stepNote('edit', 'left the clip out; placed whole'); } // it goes in whole anyway: no need to ask again
    if (missing.length) {
      // captions and graphics, but the clip itself was never placed: once more, and if it is still missing the whole clip goes in
      const again = await routed('edit', { system, messages: [...merged.slice(0, -1), { role: 'user', content: [].concat(merged[merged.length - 1].content).map(b => (typeof b === 'string' ? b : b.text || '')).join('\n') + '\n\nYour first answer never put the user\'s clip on the timeline, which is empty, so there would be nothing to watch. Answer again and include clip_ranges: the parts that fit the request, or the whole clip (tighten:false) if they only asked for captions, graphics or other additions.' }], effort: cfg.effort || 'medium' }, r2 => `ops: ${(r2.ops || []).map(o => o.op).join(', ') || 'none'}`).catch(e => { console.warn('second edit failed', e.message); return null; });
      extra += again?.credits?.charged || 0;
      if (again?.ops?.some(o => o.op === 'clip_ranges' || o.op === 'use_media')) { ops = inLook(safeFixes(keepBrand(p, heard(again.ops).filter(o => o.op !== 'plain')), text, ctx)); reply = again.reply || reply; }
      missing = leftOut(p, ops, text);
      if (missing.length) { ops = placeWhole(missing, ops); whole = true; stepNote('edit', 'left the clip out; placed whole'); }
    }
    // a template chosen in AI settings wins over the editor's own style choice (a style picked with a brand look wins over both)
    const tpl = !ctx.own?.kit && !p.brand?.style && cfg.template && (STYLES[cfg.template] || libraryKit(cfg.template)) ? cfg.template : null;
    if (tpl && ops.some(o => o.op === 'clip_ranges' || o.op === 'generate' || o.op === 'use_style' || o.op === 'design_style' || o.op === 'set_style'))
      ops = [{ op: 'use_style', id: tpl }, ...ops.filter(o => !['use_style', 'design_style', 'set_style'].includes(o.op))];
    const chosen = ops.find(o => o.op === 'clip_ranges')?.ranges;
    if (!whole) { const kept = keepTakes(p, ops, text, ctx); if (kept.whole) stepNote('edit', 'a clip under 2 minutes stays whole'); ops = kept.ops; whole = kept.whole; if (kept.held) warn = KEPT_WHOLE; }
    // quality control on the cut, before anything is built on it; and never longer than a short, unless they asked
    if (!whole) ops = fitCut(p, ops, text, ctx);
    if (qaOn() && !whole && !givenLength(p, text, ctx) && ops.some(o => o.op === 'clip_ranges')) { try { ops = fitCut(p, await qaCut(p, ops, text, maxOf(p, text, ctx), ctx), text, ctx); } catch (e) { console.warn('cut QA failed', e.message); } }
    if (!whole) ops = toLength(p, asItIs(p, soundCut(p, ops, text, ctx), text, ctx), text, ctx);
    // a video that is drawn from scratch stays that: nothing ready-made goes on it
    const kept = look ? keepDrawing(p, ops, text, look) : { ops, other: true }, stays = !!look && !kept.other; ops = kept.ops;
    // second pass: a director plans the graphics for the cut the editor chose
    // (not for a cutaway style: there the footage does that job)
    const styled = ops.filter(o => o.op === 'use_style' || o.op === 'design_style').pop(), sid = styled && (styled.id || styled.base || styled.kit?.base);
    const footage = sid ? !!(libraryKit(sid) || STYLES[sid]?.kit)?.cutaways : !styled && !!kitOf(p)?.cutaways;
    // "Own style": the video is told in a way of its own. If that fails, a style is designed and the usual graphics are made.
    const cutOp = ops.find(o => o.op === 'clip_ranges'), drawn = p.clips.filter(isTold).length, lost = !stays && cutOp && (drawn ? losesScenes(p, cutOp) : !p.clips.some(c => c.type === 'graphic')); // the scenes follow a later cut by themselves; only when nearly none is left are new ones made
    const keep = !ctx.own && !stays && p.own?.made && kitOf(p)?.way && tells(p, text) && !styled && (ops.some(o => o.op === 'graphics') || lost) ? { way: kitOf(p).way, kit: kitOf(p) } : null; let told = false;
    if (ctx.own?.story && !ops.length) { ctx.own.kit = null; ctx.own.asked = true; } // it asked something back: nothing to design yet
    else if (ctx.own?.story || keep) {
      let t = null;
      try {
        const before = drawSpent();
        try { t = await drawStory(p, ops, text, ctx, keep); } catch (e) { console.warn('drawing from scratch failed', e.message); stepNote('draw', `failed: ${e.message}`); if (e.code === 'no_credits') throw e; if (e.code === 'no_footage' && ctx.own) ctx.own.blind = true; } finally { extra += drawSpent() - before; }
        if (!t && keep?.way !== 'drawn') t = await tellStory(p, ops, text, ctx, keep);
        if (t) { told = true; extra += t.charged || 0; ops = [...ops.filter(o => !['graphics', 'add_title', 'zoom', 'frame', 'headlines'].includes(o.op)), t.op]; if (t.missing) warn = [warn, t.missing === 1 ? 'One part of the drawing did not work out, so your footage is shown plain there.' : 'Some parts of the drawing did not work out, so your footage is shown plain there.'].filter(Boolean).join('\n'); if (ctx.own) Object.assign(ctx.own, { kit: t.kit, say: t.say }); else if (t.say) reply = t.say; }
      } catch (e) { console.warn('telling the story failed', e.message); if (e.code === 'no_credits') throw e; stepNote('story', `failed: ${e.message}`); }
      if (!told && ctx.own) { const o = await ownStyle(asked, text, ctx); Object.assign(ctx.own, { kit: null, ...(o || {}), story: false }); if (o?.charged) { extra += o.charged; ctx.own.charged = 0; } if (o?.kit) p = dressed(p, o.kit); }
    }
    if (!stays) ops = ops.filter(o => o.op !== 'redraw' && o.op !== 'draw_more');
    else {
      // new words that fit are put in at once and cost nothing; for the others a designer makes room
      ops = ops.flatMap(o => {
        if (o.op !== 'change_words') return [o]; const { missed } = newWords(p, o); if (!missed.length) return [o]; const left = pairsOf(o).filter(x => !missed.some(m => m[0] === x[0] && m[1] === x[1]));
        return [...(left.length ? [{ ...o, lines: left }] : []), ...missed.flatMap(([a, b]) => { const c = pictureAt(p, { words: a, at: o.at })[0]; return c && isDrawn(c) ? [{ op: 'redraw', ask: b ? `The words “${a}” become “${b}”. Everything else stays as it is.` : `Take out the words “${a}”. Everything else stays as it is.`, from: +(c.start + 0.05).toFixed(2), to: +(c.start + 0.1).toFixed(2) }] : []; })];
      });
      if (!ctx.agreed && !allBack(ops)) { // a change that has a lot drawn again says first what it takes
        const n = wishesOf(p, ops.filter(o => o.op === 'redraw'), text).size, m = zhortsModel(), cost = Math.max(5, Math.round(n * m.per10 / (1 + m.looks) * 0.7 / 5) * 5);
        if (n > 3 && cost > 30) return { reply: `That means drawing ${n} pictures again, for about ${cost} credits. Shall I go ahead?`, ops: [], asks: { text, credits: cost }, charged: (r.credits?.charged || 0) + extra };
      }
      // asked for at a moment that has no drawing yet: it is drawn, not changed
      const there = o => o.from == null || !isFinite(+o.from) || p.clips.some(c => isDrawn(c) && c.start < (+o.to > +o.from ? +o.to : +o.from + 0.1) && end(c) > +o.from); ops = ops.map(o => (o.op === 'redraw' && p.clips.some(isDrawn) && !there(o) ? { ...o, op: 'draw_more' } : o));
      if (!allBack(ops) && ops.some(o => o.op === 'redraw')) {
        const d = await redraw(p, ops, text); ops = d.ops; extra += d.charged || 0; if (d.say) reply = d.say;
        if (d.failed) { const sorry = d.poor ? poorNote(d.poor) : FAILED; if (ops.length) warn = [warn, sorry].filter(Boolean).join('\n'); else reply = sorry; }
      }
      const m = await drawnToo(p, ops, text, look); ops = m.ops; extra += m.charged || 0; if (m.say) reply = m.say;
      if (m.warn) { if (ops.length) warn = [warn, m.warn].filter(Boolean).join('\n'); else reply = m.warn; }
    }
    if (!told && !stays && !plain && !footage && !(drawn && !lost && !styled && !ops.some(o => o.op === 'graphics')) && cfg.director !== 'off' && ops.some(o => o.op === 'clip_ranges' || o.op === 'graphics')) {
      try {
        const d = await directGraphics(p, ops, cfg);
        if (d) extra += d.charged;
        if (d?.op) { ops = [...ops.filter(o => o.op !== 'graphics'), d.op]; if (d.note) reply = `${reply} ${d.note}`.trim(); }
      } catch (e) { console.warn('graphics director failed', e.message); }
    }
    // last pass: quality control on what would really land on the timeline
    if (!told && !stays && cfg.qa !== 'off' && ops.some(o => o.op === 'graphics')) {
      try {
        const q = await qualityCheck(p, ops, reply, cfg);
        if (q) { ops = q.ops; if (q.reply) reply = q.reply; }
      } catch (e) { console.warn('quality check failed', e.message); }
    }
    if (ops.some(o => CUTS.includes(o.op)) && scenes(p).length && !ctx.short) reply = trueLength(whole || told ? reply : saysTheCut(p, ops, chosen, reply), wantedSeconds(text), wholeLength(withOps(p, ops)));
    return { reply, ops, charged: (r.credits?.charged || 0) + extra + spentQA(), ...(warn ? { warning: warn } : {}) };
  }
  bus.emit('ai', { step: 'edit', state: 'start' });
  const res = await askClaude(cfg, { system, messages: merged, schema });
  const txt = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const parsed = JSON.parse(txt);
  const all = parsed.ops.map(o => { let a = {}; try { a = JSON.parse(o.args_json || '{}'); } catch {} return { ...a, op: o.op }; }), ops = all.filter(o => o.op !== 'taste'); learnSaid(p, all);
  bus.emit('ai', { step: 'edit', state: 'done', result: { ops } });
  const kept = keepTakes(p, exactly(p, asTheySay(p, safeFixes(keepBrand(p, ops), text, ctx), text, ctx), text, ctx), text, ctx), done = kept.whole ? kept.ops : toLength(p, asItIs(p, fitCut(p, kept.ops, text, ctx), text, ctx), text, ctx);
  return { reply: !done.length && ctx.which ? WHICH[ctx.which] : parsed.reply, ops: done };
}

export async function plan(p, text, ctx) {
  const step = !ctx.comments?.length && !ctx.attachments?.length && !ctx.markup && stepIn(text); if (step) return { ops: [step], reply: '', engine: 'app' };
  const plain = !ctx.comments?.length && !ctx.attachments?.length && !ctx.markup && !ctx.pick && !ctx.agreed && plainEdit(p, text); if (plain) return plain;
  const local = () => {
    if (ctx.short) return { ops: [...shortOps(p, ctx.short), { op: 'captions', on: true }], reply: `I cut the short “${ctx.short.title}” and put captions on it.` };
    const r = ctx.comments?.length ? commentsPlan(p, ctx.comments, ctx.typed) : localPlan(p, text, ctx); if (p.clips.some(isDrawn)) r.ops = r.ops.filter(o => !['generate', 'graphics', 'headlines'].includes(o.op)); const missing = leftOut(p, r.ops, text);
    return { ...r, ops: missing.length ? placeWhole(missing, r.ops) : keepTakes(p, r.ops, text, ctx).ops };
  };
  if (claudeMode()) {
    if (claudeMode() === 'server' && !creditsNow()) await refreshCredits(); // the plan decides which models there are
    RUN = { id: 'run_' + Date.now().toString(36), at: Date.now(), projectId: p.id, project: p.name, request: text, editor: aiName(), steps: [], ...(ctx.job ? { job: ctx.job.id, had: ctx.job.back ? ctx.job.had : 0, asked: new Map() } : {}) }; seedChance(ctx.job?.id);
    const done = (r, error) => {
      const run = RUN; RUN = null; seedChance(); if (!run) return; delete run.asked; delete run.had; delete run.gone;
      const cut = r?.ops?.find(o => o.op === 'clip_ranges'), gfx = r?.ops?.find(o => o.op === 'graphics'), style = r?.ops?.find(o => o.op === 'design_style' || o.op === 'use_style');
      Object.assign(run, {
        secs: +run.steps.reduce((n, s) => n + (s.secs || 0), 0).toFixed(1), credits: +run.steps.reduce((n, s) => n + (s.credits || 0), 0).toFixed(4),
        error: error || undefined, reply: r?.reply, ops: (r?.ops || []).map(o => o.op),
        cut: cut ? { parts: cut.ranges.length, kept: +cut.ranges.reduce((n, x) => n + (x.end - x.start), 0).toFixed(1), ranges: cut.ranges.map(x => [+(+x.start).toFixed(1), +(+x.end).toFixed(1)]), shape: ['hook', 'point', 'closing'].filter(k => cut.ranges.some(x => x.part === k)).join(' ') } : null,
        style: style ? (style.op === 'use_style' ? 'used ' + style.id : 'designed ' + (style.kit?.name || '') + (style.base || style.kit?.base ? ' on ' + (style.base || style.kit.base) : '')) : null,
        graphics: (gfx?.items || []).map(i => ({ kind: i.kind, at: i.src ?? i.at, duration: i.duration, layout: i.layout, text: i.headline || i.stat || i.quote || i.name || '', points: i.points || i.draw?.items?.map(x => x?.label), draw: i.draw?.type, synced: !!i.points_src })),
        source: p.media.filter(m => m.type === 'video').map(m => ({ name: m.name, seconds: +(m.duration || 0).toFixed(1) })),
      });
      saveRun(run); noteRun(run);
    };
    let own = null; under = null; const over = doing('edit');
    try {
      const offer = await chooseShort(p, text, ctx); if (!offer) own = wantsOwnStyle(p, text) && tells(p, text) && claudeMode() === 'server' ? { story: true, kit: normalizeKit(BARE), charged: 0 } : await ownStyle(p, text, ctx);
      if (own?.story) registerKit(own.kit);
      const r = offer || wear(await claudePlan(own?.kit ? dressed(p, own.kit) : p, text, own?.kit ? { ...ctx, own: Object.assign(own, { bare: p }) } : ctx), own); if (RUN?.gone) throw RUN.gone;
      if (ctx.best) { r.charged = (r.charged || 0) + ctx.best.charged; if (ctx.short && ctx.best.others) r.warning = [r.warning, ctx.best.others === 1 ? OTHER_ONE : `Your clip is longer than 2 minutes, so I made a short from its strongest moment. There are ${ctx.best.others} more good ones: write “show the shorts” to see them.`].filter(Boolean).join('\n'); } r.engine = 'claude'; r.engineName = aiName();
      if (under) { // it is said when another model than the chosen one did the design
        const lite = pipelineOf().name; if (under === 'off') r.engineName = lite;
        r.warning = [r.warning, under === 'off' ? `${aiName()} isn’t available right now, so ${lite} made this.` : under === 'failed' ? `${aiName()} had trouble this time, so another model did part of the design.` : `There weren’t enough credits for ${aiName()}, so ${lite} did part of the design.`].filter(Boolean).join('\n');
      }
      done(r); return r; }
    catch (e) {
      done(null, e.message);
      console.warn(e);
      if (e.gaveUp && ctx.job) throw e; // no connection: it is taken up again later, not made by something else
      if (e.code !== 'no_credits' && (scenes(p).length || p.media.some(m => m.type === 'video'))) return { reply: NO_ANSWER, ops: [], engine: 'claude', engineName: aiName() }; // the simple editor would only guess at a video it can't see
      const r = local(); r.ops = keepBrand(p, r.ops); r.engine = 'local';
      if (own?.kit && !own.story) wear(r, own);
      r.warning = e.code === 'no_credits' ? `${e.message} Used the built-in engine instead.` : `${aiName()} request failed (${e.message}) — used the built-in engine instead.`;
      return r;
    } finally { over(); }
  }
  const r = local(); r.ops = keepBrand(p, r.ops); r.engine = 'local';
  if (FROM_SCRATCH.test(text)) r.warning = 'Log in to have a style designed for this video.';
  return r;
}

const NO_ANSWER = 'The AI didn’t answer this time, so I left your video as it is. Please try again in a moment.';
export const HELP_SHORT = `I couldn't turn that into an edit. Try other words, like “make it faster” or “add captions”, or connect Claude in Settings for open-ended requests.`;
export const HELP = `I couldn't map that to an edit yet. Try things like: “make a 20s short about sleep”, “scene 2 headline "Drink water"”, “faster”, “cinematic style”, “16:9”, “add captions”, “upbeat music”, “teal and orange grade”, “whip transitions”, “remove scene 3”, “add a title "Day 1"” — or connect Claude in Settings for open-ended requests.`;
