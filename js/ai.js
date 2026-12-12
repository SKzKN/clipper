// "Vibe editing" brain: turns prompts into timeline operations.
// Two engines: a built-in offline engine (rule based) and Claude (when an API key is set in Settings).
import { serverAIAvailable, invokeAI } from './cloud.js';
import { SERVER_AI_NAME } from './config.js';
import { STYLES, LOOKS, MOODS, TRANSITIONS, CAPTION_STYLES, ASPECTS, makeClip, scenes, mainTrack, roleTrack, reflowMain, end, timelineDuration, clipsOn, mediaOf, mediaURL, listKits, kitById, saveKit, registerKit, adoptStyle } from './store.js';
import { LIBRARY, libraryKit, fromLibrary } from './style-library.js';
import { clamp, snapFrame, uid } from './util.js';
import { GRAPHIC_KINDS, FONTS } from './graphics.js';

// ---------------------------------------------------------------- helpers
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];
const hash = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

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
    for (const seg of segs) {
      if (seg.end <= a || seg.start >= b) continue;
      const words = String(seg.text).split(/\s+/).filter(Boolean);
      if (!words.length) continue;
      // time each word by its length within the segment, then group 3 words per caption (breaking after punctuation)
      const total = words.reduce((n, w) => n + w.length + 1, 0), span = seg.end - seg.start;
      let acc = 0;
      const at = words.map(w => { const t = seg.start + (acc / total) * span; acc += w.length + 1; return t; });
      const groups = [];
      for (let i = 0; i < words.length;) {
        let j = i + 1;
        while (j < words.length && j - i < 3 && !/[.,!?;:]$/.test(words[j - 1])) j++;
        groups.push([i, j]); i = j;
      }
      for (const [i, j] of groups) {
        const s0 = Math.max(a, at[i]), s1 = Math.min(b, j < words.length ? at[j] : seg.end);
        if (s1 - s0 < 0.08) continue;
        const text = words.slice(i, j).join(' ');
        p.clips.push(makeClip('caption', ct.id, toT(s0), Math.max(1 / 30, (s1 - s0) / sp), { name: text, text: { content: text }, auto: true }));
      }
    }
  }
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
export function finalize(p) { reflowMain(p); placeGraphics(p); syncTransitions(p); syncCaptions(p); syncMusic(p); clampTitles(p); }
const mainEnd = p => scenes(p).reduce((m, c) => Math.max(m, end(c)), 0);
// end cards follow the end of the edit; other graphics stay inside it and never overlap each other
function placeGraphics(p) {
  const me = mainEnd(p);
  const gs = p.clips.filter(c => c.type === 'graphic').sort((a, b) => a.start - b.start);
  for (const c of gs) if (c.atEnd) c.start = snapFrame(me);
  p.clips = p.clips.filter(c => c.type !== 'graphic' || c.atEnd || (me > 0 && c.start < me - 0.5));
  const keep = p.clips.filter(c => c.type === 'graphic' && !c.atEnd).sort((a, b) => a.start - b.start);
  keep.forEach((c, i) => {
    // the face carries the hook: nothing over the first 2 s
    if (c.start < 2 && me > 6) { const e = end(c); c.start = 2; c.duration = snapFrame(Math.max(1.5, e - 2)); }
    if (end(c) > me) c.duration = snapFrame(Math.max(0.5, me - c.start));
    const nx = keep[i + 1]; if (nx && end(c) > nx.start) c.duration = snapFrame(Math.max(0.5, nx.start - c.start));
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
function graphicOf(it) {
  const g = {};
  for (const k of G_FIELDS) if (it[k] != null && it[k] !== '') g[k] = it[k];
  if (it.take && !g.headline) g.headline = it.take;
  if (it.text && !g.headline) g.headline = it.text;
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
  t = t.replace(/^(please\s+)?(make|create|generate|build|produce|do|edit|cut)\s+(me\s+)?(an?\s+)?/i, '')
    .replace(/\b(\d+\s*(s|sec|secs|second|seconds|min|minute)s?)\b/gi, '')
    .replace(/\b(short|video|reel|tiktok|clip|youtube|vertical|horizontal|square|explainer|edit|teaser|promo|ad|trailer)s?\b/gi, '')
    .replace(/\b(cinematic|energetic|minimal|neon|retro|documentary|dreamy|style)\b/gi, '')
    .replace(/\s+/g, ' ').trim();
  t = t.replace(/^(a|an|the)\s+/i, '').replace(/[\s(,;:–—-]+$/, '').trim();
  return t.slice(0, 60) || 'your idea';
}

function writeScript(text, topic, n, secs) {
  const lower = text.toLowerCase();
  const seed = hash(topic);
  const yours = topic.replace(/^(my|our)\b/i, 'your'); // body lines speak to the viewer: "my coffee routine" → "your coffee routine"
  const promo = /\b(product|launch|promo|ad|app|brand|startup|teaser|sale|store)\b/.test(lower);
  const howto = /\b(how to|steps|recipe|guide|tutorial)\b/.test(lower);
  const emoji = Object.entries(EMOJI).find(([k]) => lower.includes(k))?.[1] || '';
  // explicit bullet points in the prompt become scenes
  const bullets = text.split(/\n|;|•/).map(s => s.replace(/^\s*[-*\d.)]+\s*/, '').trim()).filter(s => s && s.length < 90);
  const quoted = [...text.matchAll(/["“]([^"”]{2,80})["”]/g)].map(m => m[1]);
  const custom = quoted.length >= 2 ? quoted : bullets.length >= 3 ? bullets.slice(1) : null;
  const out = [];
  const hook = promo ? `Meet *${cap(topic)}*` : howto ? `How to *${topic.replace(/^how to\s+/i, '')}*` : pick(HOOKS, seed)(topic).replace('60 seconds', `${Math.round(secs)} seconds`);
  out.push({ headline: hook, sub: promo ? 'The upgrade you didn\'t know you needed.' : '', kicker: promo ? 'New' : '', emoji: /\bemojis?\b/.test(lower) ? emoji : '', voiceover: hook.replace(/\*/g, '') + (promo ? '. The upgrade you didn\'t know you needed.' : '. Here\'s what you need to know.') });
  const body = custom || [];
  const bank = promo ? PROMO_POINTS : POINTS;
  const count = custom ? custom.length : n - 2;
  for (let i = 0; i < count; i++) {
    if (custom) { out.push({ headline: custom[i], kicker: String(i + 1).padStart(2, '0'), sub: '', voiceover: custom[i] }); continue; }
    const [h, s] = bank[(Math.abs(seed) + i) % bank.length];
    const kicker = howto ? `Step ${i + 1}` : String(i + 1).padStart(2, '0');
    out.push({ headline: h, sub: s(yours), kicker, voiceover: `${h.replace(/\*/g, '')}. ${s(yours)}` });
  }
  out.push(promo
    ? { headline: 'Try it *today*', sub: 'Link in bio.', kicker: '', voiceover: 'Try it today. Link in bio.', layout: 'big' }
    : { headline: 'Follow for *more*', sub: `More on ${yours} every week.`, kicker: '', voiceover: `Follow for more on ${yours}.`, layout: 'big' });
  const per = secs / out.length;
  out.forEach((s, i) => { s.duration = clamp(i === 0 ? per * 0.9 : per, 1.5, 8); s.pi = i; });
  return out;
}

// ---------------------------------------------------------------- local intent parser
const STYLE_WORDS = { cinematic: 'cinematic', film: 'cinematic', movie: 'cinematic', energetic: 'energetic', hype: 'energetic', bold: 'energetic', fun: 'energetic', minimal: 'minimal', clean: 'minimal', simple: 'minimal', neon: 'neon', cyber: 'neon', retro: 'retro', vintage: 'retro', '90s': 'retro', documentary: 'documentary', doc: 'documentary', archive: 'documentary', dreamy: 'dreamy', soft: 'dreamy', pastel: 'dreamy' };
const LOOK_WORDS = [[/teal.*orange|orange.*teal|blockbuster/, 'teal_orange'], [/black and white|b&w|\bbw\b|monochrome|grayscale|greyscale/, 'bw'], [/\bwarm|golden|sunset/, 'warm'], [/\bcool|cold|blue tone/, 'cool'], [/film look|filmic|kodak|film grade/, 'film'], [/vivid|punchy|saturated|pop more/, 'vivid'], [/faded|matte|washed/, 'faded'], [/moody|darker|dark grade/, 'moody'], [/no grade|remove (the )?grade|ungraded|natural/, 'none']];
const COLORS = { red: ['#2a0508', '#a3121f', '#ff4d5a'], blue: ['#050b2a', '#1b3fa3', '#4d8cff'], green: ['#03200f', '#0f7a3d', '#3dff8a'], purple: ['#14052a', '#5b1fa3', '#b04dff'], pink: ['#2a0518', '#a31f6b', '#ff5fb0'], orange: ['#2a1205', '#c2561a', '#ffb04d'], yellow: ['#2a2405', '#b39a12', '#ffe14d'], black: ['#000000', '#141414', '#3a3a3a'], white: ['#ffffff', '#eeeeee', '#d0d0d0'], gold: ['#1a1205', '#6b4a12', '#e0b15c'], teal: ['#03201f', '#0f7a75', '#3dfff0'] };

function sceneRef(lower, p, ctx) {
  const n = scenes(p).length;
  const m = lower.match(/\b(?:scene|slide|shot|clip)\s*(\d+)/) || lower.match(/\b(\d+)(?:st|nd|rd|th)\s+(?:scene|slide|shot|clip)/);
  if (m) return clamp(+m[1], 1, n);
  if (/\b(first|opening|intro|hook)\b/.test(lower)) return 1;
  if (/\b(last|final|ending|outro|cta)\b/.test(lower)) return n;
  if (/\bsecond\b/.test(lower)) return 2; if (/\bthird\b/.test(lower)) return 3; if (/\bfourth\b/.test(lower)) return 4;
  if (ctx.selected != null) return ctx.selected + 1;
  return null;
}

export function localPlan(p, text, ctx = {}) {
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
  const style = Object.entries(STYLE_WORDS).find(([k]) => new RegExp(`\\b${k}\\b`).test(lower))?.[1];
  let aspect = null;
  if (/9:16|vertical|portrait|tiktok|reels?\b|shorts\b/.test(lower)) aspect = '9:16';
  else if (/16:9|horizontal|landscape|widescreen|youtube video/.test(lower)) aspect = '16:9';
  else if (/1:1|square/.test(lower)) aspect = '1:1';
  else if (/4:5/.test(lower)) aspect = '4:5';

  if (/^\s*undo\b/.test(lower)) return { ops: [{ op: 'undo' }] };

  if (ctx.attachments?.length && (/\b(my|these|this|the)\s+(clips?|footage|videos?|photos?|images?|media)\b/.test(lower) || !wantsNew || n === 0)) {
    ops.push({ op: 'use_media', ids: ctx.attachments, seconds: secs, topic: extractTopic(text) });
  } else if (wantsNew) {
    const topic = extractTopic(text);
    const total = secs || (aspect === '16:9' ? 30 : 20);
    const count = clamp(Math.round(total / 3.6), 3, 12);
    ops.push({ op: 'generate', topic, style: style || null, aspect, scenes: writeScript(text, topic, count, total) });
    if (/\bno music\b/.test(lower)) ops.push({ op: 'music', on: false });
    if (/\bno captions?\b/.test(lower)) ops.push({ op: 'captions', on: false });
    const look = LOOK_WORDS.find(([re]) => re.test(lower));
    if (look) ops.push({ op: 'look', look: look[1] });
    return { ops };
  }

  if (style && !wantsNew && /\b(style|look|vibe|feel|make it|more)\b/.test(lower)) ops.push({ op: 'set_style', style });
  if (aspect && !wantsNew) ops.push({ op: 'set_aspect', aspect });

  // pacing / length ("shorter" / "longer" with a scene number are handled per scene below)
  const sceneNamed = /\b(?:scene|slide|shot|clip)\s*\d|\b\d+(?:st|nd|rd|th)\s+(?:scene|slide|shot|clip)|\b(first|second|third|fourth|last|final|opening|intro|hook|ending|outro)\b/.test(lower);
  const scoped = sceneNamed || ctx.selected != null;
  const exciting = /\b(more )?(exciting|excited|intense|dynamic|hype|hyped)\b/.test(lower);
  if (/\b(faster|snappier|quicker|speed (it )?up|more energy|tighter|punchier|punchy)\b/.test(lower) || (/\bshorter\b/.test(lower) && !secs && !scoped) || (exciting && !scoped)) ops.push({ op: 'pacing', factor: 0.75 });
  else if (/\b(slower|calmer|slow (it )?down|more breathing room|let it breathe)\b/.test(lower) || (/\blonger\b/.test(lower) && !secs && !scoped)) ops.push({ op: 'pacing', factor: 1.3 });
  if (secs && !wantsNew && /\b(make it|total|long|length|duration|trim|cut (it )?(to|down))\b/.test(lower)) ops.push({ op: 'set_duration', seconds: secs });

  // captions
  if (/\b(captions?|subtitles?|subs)\b/.test(lower)) {
    const off = /\b(remove|no|off|without|hide|disable|delete)\b/.test(lower);
    const cs = Object.keys(CAPTION_STYLES).find(k => lower.includes(k)) || (/\bhighlight/.test(lower) ? 'bold' : null);
    ops.push({ op: 'captions', on: !off, style: cs });
  }
  // music
  if (exciting && !/\b(music|beat|soundtrack|song|track|audio bed)\b/.test(lower)) ops.push({ op: 'music', on: true, mood: 'upbeat' });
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
  // fonts come with the style, so "different font" picks the next built-in style (never another client's kit)
  if (/\b(different|another|new|change( the)?|other) (font|typeface)s?\b|\bfonts?\b.*\b(different|change)\b/.test(lower) && !style) {
    const keys = Object.keys(STYLES).filter(k => !STYLES[k].kit), cur = keys.indexOf(p.settings.style);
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

// ---------------------------------------------------------------- apply operations
export function applyOps(p, ops, ctx = {}) {
  const log = [];
  const list = () => scenes(p);
  const at = i => list()[clamp((i | 0) - 1, 0, list().length - 1)];
  const targets = i => (i === 'all' || i == null ? list() : [at(i)].filter(Boolean));
  // a client style chosen in this reply wins over a generic set_style in the same reply
  const styled = ops.some(o => o.op === 'design_style' || o.op === 'use_style');
  for (const o of ops) {
    if (styled && o.op === 'set_style') continue;
    if (styled && o.op === 'generate') delete o.style;
    try {
      switch (o.op) {
        case 'generate': {
          if (o.style && STYLES[o.style]) { p.settings.style = o.style; adoptStyle(p); }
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
          log.push(`Added ${TRANSITIONS[p.settings.transition]} transitions, ${CAPTION_STYLES[p.settings.captions.style]} captions and a ${MOODS[p.settings.music.mood]} music bed`);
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
            p.settings.music.on = false;
            log.push(`Used “${m.name}” as the soundtrack (music bed turned off)`);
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
        case 'clip_ranges': {
          const main = mainTrack(p), a1 = roleTrack(p, 'audio');
          const ranges = (o.ranges || []).map(r => ({ m: mediaOf(p, r.id), start: +r.start, end: +r.end })).filter(r => r.m && r.m.type !== 'audio' && r.end > r.start);
          if (!ranges.length) break;
          const ids = new Set(ranges.map(r => r.m.id));
          const old = p.clips.filter(c => c.mediaId && ids.has(c.mediaId) && (c.trackId === main.id || (c.linkId && p.clips.some(v => v.linkId === c.linkId && v.trackId === main.id))));
          const onMain = old.filter(c => c.trackId === main.id);
          // the user's footage replaces any generated slides; the cut starts the timeline
          const gen = p.clips.filter(c => c.trackId === main.id && c.type === 'scene');
          p.clips = p.clips.filter(c => !gen.includes(c) && c.type !== 'title');
          if (gen.length) reflowMain(p);
          let at = onMain.length && !gen.length ? Math.min(...onMain.map(c => c.start)) : onMain.length ? 0 : list().reduce((m, c) => Math.max(m, end(c)), 0);
          p.clips = p.clips.filter(c => !old.includes(c));
          let total = 0;
          ranges.forEach((r, i) => {
            const s0 = clamp(r.start, 0, r.m.duration), s1 = clamp(r.end, s0 + 0.2, r.m.duration), d = s1 - s0;
            const link = r.m.hasAudio && r.m.type === 'video' ? uid('lk') : undefined;
            const c = makeClip(r.m.type, main.id, 0, d, { name: r.m.name, mediaId: r.m.id, in: s0, linkId: link, motion: r.m.type === 'image' ? 'push' : 'none' });
            c.start = at + i * 1e-4; // keeps the order; reflow packs them
            p.clips.push(c);
            if (link && a1) { const ac = makeClip('audio', a1.id, 0, d, { name: r.m.name, mediaId: r.m.id, in: s0, linkId: link }); ac.start = c.start; p.clips.push(ac); }
            total += d;
          });
          log.push(`Cut ${ranges.length} part${ranges.length > 1 ? 's' : ''} from your clip${ids.size > 1 ? 's' : ''} (${total.toFixed(1)}s in total)`);
          if (o.topic && (!p.name || /^untitled/i.test(p.name))) p.name = cap(o.topic).slice(0, 48);
          break;
        }
        case 'set_style': if (STYLES[o.style]) { p.settings.style = o.style; adoptStyle(p); const st = STYLES[o.style]; p.settings.transition = st.transition; p.settings.captions.style = st.caption; p.settings.music.mood = st.mood; if (st.noMusic) p.settings.music.on = false; log.push(`Restyled everything as ${st.name} (fonts, palette, transitions, captions${st.noMusic ? ', no music bed' : ', music'})`); } break;
        case 'set_aspect': if (ASPECTS[o.aspect]) { p.settings.aspect = o.aspect; log.push(`Reframed to ${ASPECTS[o.aspect].label}`); } break;
        case 'pacing': list().forEach(c => { if (c.type === 'scene' || c.type === 'image') c.duration = snapFrame(clamp(c.duration * o.factor, 1, 12)); }); log.push(o.factor < 1 ? 'Tightened the pacing — every scene is shorter' : 'Slowed the pacing so each scene can breathe'); break;
        case 'set_duration': {
          const cur = list().reduce((s, c) => s + c.duration, 0) || 1; const f = o.seconds / cur;
          list().forEach(c => { c.duration = snapFrame(clamp(c.duration * f, 0.8, 20)); });
          log.push(`Retimed the edit to ~${o.seconds}s`); break;
        }
        case 'captions': p.settings.captions.on = o.on !== false; if (o.style && CAPTION_STYLES[o.style]) p.settings.captions.style = o.style; log.push(o.on === false ? 'Removed captions' : `Captions on · ${CAPTION_STYLES[p.settings.captions.style]} style`); break;
        case 'music': {
          const m = p.settings.music; m.on = o.on !== false; if (o.mood && MOODS[o.mood]) m.mood = o.mood; if (o.volume != null) m.volume = clamp(o.volume, 0, 1); if (o.bpm) m.bpm = clamp(o.bpm, 60, 180); else if (o.mood) m.bpm = null;
          log.push(m.on ? `Music: ${MOODS[m.mood]} bed at ${Math.round(m.volume * 100)}% volume` : 'Removed the music'); break;
        }
        case 'look': if (LOOKS[o.look]) { p.settings.look = o.look; log.push(o.look === 'none' ? 'Removed the colour grade' : `Graded with the ${LOOKS[o.look]} look`); } break;
        case 'transitions': if (TRANSITIONS[o.type]) { p.settings.transition = o.type; log.push(`Transitions set to ${TRANSITIONS[o.type]}`); } break;
        case 'update_scene': {
          const ts = targets(o.index);
          for (const c of ts) {
            if (c.type === 'scene') {
              for (const k of ['headline', 'sub', 'kicker', 'voiceover', 'emoji', 'layout', 'motion', 'colors']) if (o[k] != null) c.scene[k] = o[k];
              if (o.headline) c.name = o.headline.replace(/\*/g, '').slice(0, 40);
            } else if (o.voiceover) c.caption = o.voiceover;
            if (o.duration) c.duration = snapFrame(clamp(o.duration, 0.5, 30));
            if (o.durationDelta) c.duration = snapFrame(clamp(c.duration + o.durationDelta, 0.5, 30));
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
          p.clips.push(makeClip('title', tt.id, start, dur, { name: o.text.slice(0, 30), text: { content: o.text, size: pos === 'lower' ? 54 : 78, y: pos === 'bottom' ? 0.86 : pos === 'center' ? 0.5 : pos === 'lower' ? 0.82 : 0.14, anim: pos === 'lower' ? 'slide' : 'pop', bg: pos === 'lower' ? 'box' : 'pill', layout: pos === 'lower' ? 'lower' : 'center', color: '#ffffff' } }));
          log.push(`Added ${pos === 'lower' ? 'a lower third' : 'a title'} “${o.text}”`); break;
        }
        case 'remove_titles': p.clips = p.clips.filter(c => c.type !== 'title'); log.push('Removed title overlays'); break;
        case 'rename': p.name = String(o.name).slice(0, 60); log.push(`Renamed the project to “${p.name}”`); break;
        case 'graphics': {
          const tt = roleTrack(p, 'titles'); if (!tt) break;
          if (!o.keep) p.clips = p.clips.filter(c => c.type !== 'graphic');
          reflowMain(p);
          const me = mainEnd(p); let n = 0, cta = 0;
          for (const it of o.items || []) {
            const g = graphicOf(it);
            const isEnd = g.kind === 'cta' || it.at === 'end';
            const d = clamp(+it.duration || (isEnd ? 4.5 : g.kind === 'points' || g.kind === 'cards' || g.kind === 'chart' ? 5 : 3.5), 1.2, isEnd ? 8 : 10);
            let t = isEnd ? me : it.id != null && it.src != null ? srcToTimeline(p, it.id, +it.src) : +it.at;
            if (t == null || !isFinite(t)) continue;
            const m = it.media_id ? mediaOf(p, it.media_id) : null;
            const c = makeClip('graphic', tt.id, Math.max(0, t), d, {
              name: String(g.headline || g.quote || g.stat || g.name || g.kind).replace(/\*/g, '').slice(0, 40),
              graphic: g, mediaId: m && m.type !== 'audio' ? m.id : undefined, in: m && m.type === 'video' ? clamp(+it.media_start || 0, 0, Math.max(0, m.duration - 0.5)) : 0,
              atEnd: isEnd || undefined, volume: 0,
            });
            p.clips.push(c); n++; if (isEnd) cta++;
          }
          const kinds = [...new Set(p.clips.filter(c => c.type === 'graphic').map(c => c.graphic.kind))];
          log.push(`Added ${n} motion graphic${n === 1 ? '' : 's'} over your footage (${kinds.join(', ')})${cta ? ' with an end card' : ''}`);
          break;
        }
        case 'remove_graphics': {
          const before = p.clips.length;
          p.clips = p.clips.filter(c => c.type !== 'graphic' || (o.kind && c.graphic?.kind !== o.kind));
          log.push(`Removed ${before - p.clips.length} graphic${before - p.clips.length === 1 ? '' : 's'}`); break;
        }
        case 'fix_caption': {
          const from = String(o.from || '').trim(), to = String(o.to ?? '').trim(); if (!from) break;
          const re = new RegExp(`(^|[^\\p{L}\\p{N}])${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\p{L}\\p{N}])`, 'giu');
          let hits = 0;
          for (const m of p.media) {
            const tr = m.transcript; if (!tr?.segments) continue;
            for (const sg of tr.segments) sg.text = sg.text.replace(re, (all, pre) => { hits++; return pre + to; });
            tr.text = tr.segments.map(x => x.text).join(' ');
          }
          if (hits) log.push(`Fixed “${from}” → “${to}” in the captions (${hits}×)`); break;
        }
        case 'design_style': case 'use_style': {
          if (o.op === 'use_style' && STYLES[o.id] && !STYLES[o.id].kit) { // a built-in house style (e.g. Pioneerlands' brief)
            const st = STYLES[o.id]; delete p.kit; p.settings.style = o.id; p.settings.transition = st.transition; p.settings.captions.on = true; p.settings.captions.style = st.caption; if (st.noMusic) p.settings.music.on = false;
            log.push(`Used the house style ${HOUSE[o.id]?.name ? '“' + HOUSE[o.id].name + '”' : st.name}`); break;
          }
          const baseId = o.base || o.kit?.base;
          const src = o.op === 'use_style' ? kitById(o.id) || libraryKit(o.id) : libraryKit(baseId) ? fromLibrary(baseId, o.kit || {}) : o.kit || o;
          if (!src) break;
          const k = o.op === 'use_style' ? (registerKit(src), src) : saveKit({ ...src, id: undefined });
          p.kit = k; p.settings.style = k.id; delete p.settings.brandColor;
          const st = STYLES[k.id];
          p.settings.transition = 'cut'; p.settings.captions.on = true; p.settings.captions.style = 'block';
          if (k.music) { p.settings.music.on = true; p.settings.music.mood = k.music; p.settings.music.volume = Math.min(p.settings.music.volume ?? 0.3, 0.18); } else p.settings.music.on = false;
          log.push(o.op === 'use_style'
            ? `Used ${k.library ? 'the library' : k.client ? k.client + '\'s' : 'the saved'} style “${k.name}”`
            : `Designed a new style for ${k.client || 'this creator'}: “${k.name}”${libraryKit(k.base) ? ` (built on ${libraryKit(k.base).name})` : ''} — ${k.fonts.head} + ${k.fonts.body}, ${k.colors.bg} / ${k.colors.ink} / ${k.colors.accent}, ${k.texture} ${k.corners ? 'rounded' : 'square'} surfaces, ${k.caption.shape} captions${k.progress.on ? ', progress bar' + (k.progress.icon ? ' ' + k.progress.icon : '') : ''} (saved for their next videos)`);
          void st; break;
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
  finalize(p);
  return log;
}

// ---------------------------------------------------------------- Claude engine
export const aiSettings = {
  get() { try { return { model: 'claude-opus-5-5', effort: 'medium', ...JSON.parse(localStorage.getItem('zhorts.ai') || '{}') }; } catch { return { model: 'claude-opus-5-5', effort: 'medium' }; } },
  set(v) { localStorage.setItem('zhorts.ai', JSON.stringify(v)); },
};

const OPS_DOC = `Operations (each item: {"op": name, "args_json": "<JSON object string>"}):
- generate {topic, style?, aspect?, scenes:[{headline, sub, kicker, voiceover, emoji, duration, layout?, colors?}]} — replace the generated scenes with a new script. 3–12 scenes. Wrap one key word per headline in *asterisks* to accent it. Headlines ≤ 7 words. voiceover = the spoken line (used for captions). kicker = short label like "01" or "Step 2" (or ""). emoji optional single emoji. duration seconds (1.5–8). layout one of center|big|top|bottom. colors optional [darkHex, midHex, accentHex]. In style brief a scene is an editorial page and may carry kind (statement|points|stat|chart|quote|chapter|cta) with points/stat/label/data/meta/url.
- set_style {style: ${Object.keys(STYLES).join('|')}}
- set_aspect {aspect: 9:16|16:9|1:1|4:5}
- update_scene {index (1-based or "all"), headline?, sub?, kicker?, voiceover?, emoji?, duration?, layout?, motion?: push|pull|pan|none, colors?}
- add_scene {after (scene number, 0 = start), headline, sub, kicker, voiceover, emoji, duration}
- remove_scene {index} · duplicate_scene {index} · move_scene {from, to}
- pacing {factor (0.5–1.6, <1 faster)} · set_duration {seconds}
- captions {on: bool, style?: ${Object.keys(CAPTION_STYLES).join('|')}}
- music {on: bool, mood?: ${Object.keys(MOODS).join('|')}, volume?: 0–1, bpm?}
- look {look: ${Object.keys(LOOKS).join('|')}}
- transitions {type: ${Object.keys(TRANSITIONS).join('|')}}
- add_title {text, position: top|center|bottom|lower, index? (scene to sit over), start?, duration?} · remove_titles {}
- color {index or "all", exposure? (-1..1 delta), contrast? (0.5–1.6), saturation? (0–2), temp? (-1..1)}
- use_media {ids:[media ids], seconds?, topic?} — put the user's uploaded clips on the timeline (from their start)
- clip_ranges {ranges:[{id: media id, start: seconds, end: seconds}], topic?} — cut the user's own footage: put exactly these source time ranges on the timeline, in this order, replacing the current clips of those media. Use the transcript timestamps to pick the strongest moments, drop filler, retakes and long pauses, and keep sentences whole. Prefer this over generate when the user's clips contain speech.
- graphics {items:[…], keep?: bool} — motion graphics layered OVER the user's footage (on the titles track; replaces earlier graphics unless keep:true). Each item:
  · WHEN: {id: media id, src: seconds in that source clip where the point is said} (preferred: survives re-cuts; use the transcript times) or {at: timeline seconds}; duration 2.5–6 s. End cards: {kind:"cta"} go after the last clip automatically.
  · kind: page = paper page with a window showing footage (media_id of a b-roll clip + media_start) or a drawn visual (stat/data/points), ONE take line in headline, one mono source/date label in meta · statement = one big serif claim ≤6 words · points = numbered key points (2–5 points, each ≤8 words) under a headline · cards = 2–4 numbered cards · stat = one big number (stat:"$2.4T", label: what it measures) · chart = bars (data:[{label,value}], unit, unitPrefix) · quote = a line said by someone (quote, name, role) · article = a news/article card (headline, dek, meta "OUTLET · 17 NOV 2026", media_id optional photo) · chapter = chapter card (number, headline) · lower = name lower-third (name, role) · cta = end card (kicker, headline, dek, url like "pioneerlands.org/join" or button).
  · layout (not for page/cta/lower): full = page slides over the speaker · split = the speaker keeps the top 42% (left third in 16:9), the slide fills the rest · overlay = framed card over the lower half.
  · text: kicker = short mono label in caps ("THE BRIEF", "HIS READ", "NVIDIA · Q3"), headline with ONE *accent* word, dek = one short grey line, source/meta = where a number comes from and its date.
- remove_graphics {kind?}
- fix_caption {from, to} — fix a word the transcript misheard (names, brands, numbers) everywhere in the captions
- brand {color: "#hex" | null} — the creator's brand accent colour for graphics
- design_style {base?, kit:{name, client, keywords:[…], why, colors:{bg, bg2, ink, accent, accent2, card, muted}, fonts:{head, body, label}, upper, corners (0–40 px), texture: dots|grid|lines|plain|noise|gradient, rail, frame, caption:{shape: block|pill|outline, bg, text, case: upper|sentence, font?}, progress:{on, icon?}, music: none|${Object.keys(MOODS).join('|')}, direction?}} — design a NEW house style for this client and switch the project to it (saved to their library). Fonts must come from: ${Object.keys(FONTS).join(', ')}.
- use_style {id} — switch to a style saved earlier (saved_styles[].id), or to a style_library entry unchanged when the user asks for it by name
  · design_style with base = a style_library id starts from that library style: kit then holds ONLY name, client, keywords, why and what you change (usually colors.accent, sometimes other colours, a font, progress.icon); everything else, including its editing direction, is inherited
- rename {name}`;

// The editing playbook: what the user's own edits taught (Pioneerlands shorts and long-form, client samples, reviews).
const PLAYBOOK = `EDITING PLAYBOOK — learned from this user's own approved edits. Follow it unless the user asks otherwise.

A. Talking-head footage is the show. When the user's clip has speech, KEEP THE PERSON ON SCREEN and build around them. Never replace their footage with generated slides. "Infographic/animated/explainer video on that", "make it look good", "edit this" with a speech clip all mean: cut the clip with clip_ranges, then layer graphics over it with graphics, set_style brief (or a look that matches the creator), and fix_caption for misheard names. Use generate only when there is no footage, or when they explicitly ask for a version without the person.

B. Cutting (clip_ranges). One clear claim or story per short; hook, setup, payoff. Open on the strongest line (a big number, a contrarian claim, a surprising fact), moved up from later if needed; then keep the rest in source order. Start exactly on the first word of a meaningful sentence (no lead-ins like "so, for me the question is"), end on the last word of a full sentence, ending the short on the punchline. Drop fillers, false starts, retakes, repeats, tangents, reading chat/viewer names, and lines that only work while looking at a screen ("look at this chart here"). Never join words so the meaning changes; anyone referred to later ("he", "these three") must be introduced first. Ranges are whole sentences from the transcript times; leave ~0.1 s air at both ends. Length: 45–70 s for a short (≈20 s for a quick showcase). A clip that is already under ~75 s is the user's take: keep ~80–95% of it and only remove fillers, retakes and dead air — never drop whole sentences of substance (the user once had to ask "put that sentence back"). Don't rebuild cuts the user already approved; fix only what they point at.

C. Graphics rhythm. About half the time stays on the face. 3–5 graphics in a 60 s short (≤3 in a 20 s clip), 2.5–5 s each, at least ~4 s apart. Nothing for the first 2.5 s (the face carries the hook) and nothing over the final punchline. Put each graphic on the words where the point is said (src = that line's start in the source clip). Less text, more picture: one idea per graphic; show only the phrase that carries the point — connecting words stay in the captions. Never a graphic and a b-roll page at the same moment.

D. What to show. A surprising number he says → stat (or chart for 2–6 compared values); a list/steps/"three reasons" → points or cards; a claim/verdict → statement (≤6 words, e.g. "Not a *bubble*."); a news story he mentions → article (outlet + date in meta); a b-roll clip of exactly the subject named → page with media_id (the take under it); someone quoted → quote; first appearance of a guest → lower. Real footage of the named company/person only — never a weak generic match; no b-roll is better than the wrong one. Use split when the speaker should stay visible next to a list; overlay for a short card; full for a page moment.

E. Accuracy is the selling point. Numbers on screen exactly as said or as shown in the source (a spoken range stays a range; when he rounds aloud, the source figure may be shown). Never invent data, quotes, ratings or dates. Label opinions and forecasts as his ("HIS READ", "FORECAST", "HIS CLAIM") instead of stating them as fact; market/news graphics carry the date in meta ("NVIDIA · 17 NOV 2026"). Keep the speaker's own words in takes where they are punchy.

F. Look. Every client has their own style (see J); never put one client's look on another. Pioneerlands' house style is "brief" — dotted paper #FBFAF6, ink #161614, one red #C9281D accent, Source Serif headlines, IBM Plex labels, square corners, clean technical lines; no gradients, glows, emoji, teal/cyan, handwriting or doodles; minimal and aesthetic, not flashy. One red accent word per headline. For other creators, match THEIR brand, not a template (J), and build the visual metaphor from their subject. Once a project has its style (current_style), keep it: no set_style unless the user asks for a different look. Captions: style "block" for brief (white CAPS on a black block, 1–3 words, never on the face); keep captions in their own zone. Music: no bed under talking heads by default (the voice leads); if asked, a subtle bed far below the voice. No zoom punch-ins, no flashy transitions between cuts (cut), no title card over the face at the start.

G. Endings. A short may end on a ~4.5 s cta card for the creator's product/site when it fits (kicker, a 3–6 word headline, one grey line, url). Don't add one to plain cuts or when the user said no CTA.

H. Spelling. Fix transcript mishearings of names, brands and numbers with fix_caption (e.g. "Pioneer Lands"/"Pioneer Lens" → "Pioneerlands", "Jens Nhuang" → "Jensen Huang", "cyber cap" → "Cybercab", "Anthropik" → "Anthropic", "Grog" → "Grok", "Starling" → "Starlink", "Vera Ruben" → "Vera Rubin", "Nestle" → "Nasdaq" when talking stocks). Use digits for money and numbers.

J. A style per client. Every client gets their OWN house style, designed the first time they bring a video — never a generic template, never Pioneerlands' look for someone else. When current_style is null and the project has footage: if a saved_styles entry clearly belongs to this same creator/brand (name, brand or topic matches the transcript or project), use_style it; otherwise start with design_style, then cut and add graphics in the same reply. Also design a new one when the user asks for a new look. Design like a brand designer, from evidence: the creator's name/brand/site/product said in the transcript or the request; footage_colors (the main colours sampled from their video, and from any logo or screenshot they attached — reuse their real brand colours, e.g. the colour of their logo, set, shirt or lighting, as accent/ink when they are strong); and their niche and tone. Think of how their audience's world looks: finance/news → editorial paper or a sober terminal; tech/AI → clean grid, mono labels, one electric accent; fitness/sport → bold condensed caps, high contrast; beauty/lifestyle → soft paper, serif or rounded sans, muted warm palette; kids/pets/fun → rounded corners, friendly rounded fonts, a playful progress icon (e.g. 🐕 for a dog trainer); luxury/real estate → dark bg, thin serif, gold/stone accent; education → calm, clear sans, numbered pages. Rules: ONE strong accent (+ an optional second), text colours with strong contrast, a heading font with character and a plain readable body font, a label font (mono or small caps sans), corners/texture that suit the brand. Captions must contrast with their footage. "why" = one sentence on the brand cues you used. Name the style after the client ("Mara Fit — Bold Court"). In your reply, tell the user in one line what the new style is based on. style_library lists 20 proven starting points (id, who it is for, the look): when one fits the client's niche, build on it — design_style {base:id, kit:{…}} — and make it theirs: their name, their real brand colour as accent (from footage_colors or a logo), and a font or progress icon change when it suits them; two clients must never end up with the same look. Design from scratch (no base) when none fits. Once a project has a style, current_style.direction tells you how to edit in it (pace, which graphics to prefer, caption habits) — follow it for every later edit, whichever model you are.

I. Reply. Describe only what your ops actually do (never mention graphics you did not add); the length you state is the sum of your ranges. Say briefly what you cut (the hook you chose and the length), which graphics you added and where, and any caveat (an opinion you labelled, a number you could not verify). Offer 1–2 other strong moments from the transcript as alternatives.`;

// What was said in a clip, as "[start-end] text" lines (seconds in the source clip), capped to keep requests small.
function transcriptOf(m) {
  const t = m.transcript;
  if (!t) return (m.type === 'video' || m.type === 'audio') ? { transcript: 'not transcribed yet' } : {};
  if (t.status !== 'done') return { transcript: t.status === 'none' ? 'no speech' : 'transcription failed' };
  let out = '';
  for (const s of t.segments) { const line = `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}\n`; if (out.length + line.length > 9000) { out += '…(truncated)'; break; } out += line; }
  return { transcript: out || 'no speech', ...(t.lang && t.lang !== 'auto' ? { language: t.lang } : {}) };
}

function projectSummary(p, ctx) {
  return JSON.stringify({
    name: p.name, settings: p.settings,
    scenes: scenes(p).map((c, i) => ({ n: i + 1, type: c.type, start: +c.start.toFixed(2), duration: +c.duration.toFixed(2), ...(c.scene ? { headline: c.scene.headline, sub: c.scene.sub, kicker: c.scene.kicker, voiceover: c.scene.voiceover, emoji: c.scene.emoji, layout: c.scene.layout } : { media: c.name, media_id: c.mediaId, source_start: +(c.in || 0).toFixed(2), source_end: +((c.in || 0) + c.duration * (c.speed || 1)).toFixed(2) }) })),
    titles: p.clips.filter(c => c.type === 'title').map(c => ({ text: c.text.content, start: c.start, duration: c.duration })),
    graphics: p.clips.filter(c => c.type === 'graphic').map(c => ({ at: +c.start.toFixed(2), duration: +c.duration.toFixed(2), ...c.graphic, ...(c.mediaId ? { media_id: c.mediaId } : {}) })),
    media_library: p.media.map(m => ({ id: m.id, name: m.name, type: m.type, duration: +(m.duration || 0).toFixed(1), ...(m.palette ? { footage_colors: m.palette } : {}), ...transcriptOf(m) })),
    current_style: currentStyle(p),
    style_library: LIBRARY.map(k => ({ id: k.id, name: k.name, for: k.for, look: k.mood })),
    saved_styles: [...Object.values(HOUSE), ...listKits().slice(0, 20).map(k => ({ id: k.id, name: k.name, client: k.client, keywords: k.keywords }))],
    just_attached: ctx.attachments || [],
    selected_scene: ctx.selected != null ? ctx.selected + 1 : null,
    ...(ctx.markup ? { markup: { scene: ctx.markup.scene + 1, time_s: ctx.markup.t, marked_elements: ctx.markup.targets, region: ctx.markup.region } } : {}),
  });
}

let sdkPromise;
// Where AI requests go: the Zhorts server when signed in (DeepSeek or Claude, key kept server-side),
// otherwise straight to Claude from the browser with the key from Settings.
export const claudeMode = () => serverAIAvailable() ? 'server' : aiSettings.get().key ? 'browser' : null;
export const aiName = () => claudeMode() === 'server' ? SERVER_AI_NAME : 'Claude';

// House styles already built with a client in earlier work (offered to the AI alongside the saved kits)
const HOUSE = {
  brief: { id: 'brief', name: 'Pioneerlands — Brief', client: 'Pioneerlands (Jo, pioneerlands.org, Pioneer Bonds)', keywords: ['pioneerlands', 'pioneer bonds', 'jo', 'investing', 'stocks', 'AI', 'markets', 'Warsaw', 'TalTech'] },
};
const currentStyle = p => { const k = p.kit || STYLES[p.settings.style]?.kit; return k ? { id: k.id, name: k.name, client: k.client, ...(k.direction ? { direction: k.direction } : {}) } : HOUSE[p.settings.style] || null; };

// The main colours of a clip or image (a few frames), so the AI can design a style from the client's real look.
async function paletteOf(m) {
  const url = mediaURL[m.id]; if (!url) return null;
  const cv = document.createElement('canvas'); cv.width = 48; cv.height = 48; const cx = cv.getContext('2d', { willReadFrequently: true });
  const px = [];
  const grab = el => { cx.drawImage(el, 0, 0, 48, 48); const d = cx.getImageData(0, 0, 48, 48).data; for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]); };
  if (m.type === 'image') {
    const img = new Image(); img.src = url; await img.decode().catch(() => {}); if (img.naturalWidth) grab(img);
  } else if (m.type === 'video') {
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = url;
    await new Promise(r => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 4000); });
    for (const f of [0.15, 0.5, 0.85]) {
      if (!v.duration) break;
      await new Promise(r => { v.onseeked = r; v.currentTime = v.duration * f; setTimeout(r, 2500); });
      if (v.readyState >= 2) grab(v);
    }
    v.removeAttribute('src'); v.load();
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

export async function claudePlan(p, text, ctx = {}) {
  const cfg = aiSettings.get();
  for (const m of p.media) if (!m.palette && (m.type === 'video' || m.type === 'image')) { try { m.palette = await paletteOf(m); } catch {} }
  const mode = claudeMode();
  if (!mode) throw new Error('No API key');
  const history = (p.chat || []).slice(-8).filter(m => m.text).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
  while (history.length && history[0].role !== 'user') history.shift();
  const merged = [];
  for (const m of history) { if (merged.length && merged[merged.length - 1].role === m.role) merged[merged.length - 1].content += '\n' + m.content; else merged.push({ ...m }); }
  const userMsg = `Current project:\n${projectSummary(p, ctx)}\n\nRequest: ${text}`;
  if (merged.length && merged[merged.length - 1].role === 'user') merged[merged.length - 1].content += '\n\n' + userMsg; else merged.push({ role: 'user', content: userMsg });
  if (ctx.markup?.img) {
    const last = merged[merged.length - 1];
    last.content = [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: ctx.markup.img.split(',')[1] } },
      { type: 'text', text: last.content },
    ];
  }

  const system = `You are the editor inside Zhorts, a "vibe editing" video app. The user describes what they want and you change their video by returning operations. Short-form video craft matters: strong 1–2s hook, one idea per scene, punchy on-screen text, a clear call to action. Write real, specific, accurate copy about the user's topic (not generic filler).

${OPS_DOC}

The user's uploaded clips come with transcripts (media_library[].transcript, "[start-end] text" in seconds of that clip). When the user says "this", "that" or "it" next to an attached clip, they mean what is said in the clip: use the transcript as the topic and source material. Never ask what a clip is about when its transcript is there.

${PLAYBOOK}

If the project has a "markup" entry, the user drew on the frame shown in the attached image (the scene number is markup.scene). Their strokes mark what "this", "here" or "that" refers to; "marked_elements" lists what the app found under the strokes, best match first, and "region" is the marked area as fractions of the frame. Apply the change to that element of that scene only, unless they ask for more.

Reply with: "reply" — one or two friendly sentences to the user describing what you changed (or a question if the request is unclear, with no ops); "ops" — the operations to apply, in order. Only use operations listed above.`;

  const schema = {
    type: 'object', additionalProperties: false, required: ['reply', 'ops'],
    properties: {
      reply: { type: 'string' },
      ops: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['op', 'args_json'], properties: { op: { type: 'string', enum: ['generate', 'set_style', 'set_aspect', 'update_scene', 'add_scene', 'remove_scene', 'duplicate_scene', 'move_scene', 'pacing', 'set_duration', 'captions', 'music', 'look', 'transitions', 'add_title', 'remove_titles', 'color', 'use_media', 'clip_ranges', 'rename', 'graphics', 'remove_graphics', 'fix_caption', 'brand', 'design_style', 'use_style'] }, args_json: { type: 'string' } } } },
    },
  };
  if (mode === 'server') {
    // the server picks the provider and model, enforces limits and returns {reply, ops}
    const r = await invokeAI({ system, messages: merged, effort: cfg.effort || 'medium' });
    return { reply: r.reply, ops: r.ops || [], charged: r.credits?.charged };
  }
  let res;
  {
  sdkPromise ||= import('https://esm.sh/@anthropic-ai/sdk');
  const { default: Anthropic } = await sdkPromise;
  const client = new Anthropic({ apiKey: cfg.key, dangerouslyAllowBrowser: true });
  res = await client.beta.messages.create({
    model: cfg.model || 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: cfg.effort || 'medium', format: { type: 'json_schema', schema } },
    system,
    messages: merged,
  });
  }
  if (res.stop_reason === 'refusal') throw new Error('Claude declined this request.');
  const txt = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const parsed = JSON.parse(txt);
  const ops = parsed.ops.map(o => { let a = {}; try { a = JSON.parse(o.args_json || '{}'); } catch {} return { ...a, op: o.op }; });
  return { reply: parsed.reply, ops };
}

export async function plan(p, text, ctx) {
  if (claudeMode()) {
    try { const r = await claudePlan(p, text, ctx); r.engine = 'claude'; r.engineName = aiName(); return r; }
    catch (e) {
      console.warn(e);
      const r = localPlan(p, text, ctx); r.engine = 'local';
      r.warning = e.code === 'no_credits' ? `${e.message} Used the built-in engine instead.` : `${aiName()} request failed (${e.message}) — used the built-in engine instead.`;
      return r;
    }
  }
  const r = localPlan(p, text, ctx); r.engine = 'local'; return r;
}

export const SUGGESTIONS = [
  'Make it faster', 'Cinematic style', 'Add karaoke captions', 'Teal & orange grade', 'Whip transitions', 'Make it 16:9', 'Upbeat music', 'Add a title "Day 1"',
];

export const HELP_SHORT = `I couldn't turn that into an edit. Try one of the suggestions above the box, or connect Claude in Settings for open-ended requests.`;
export const HELP = `I couldn't map that to an edit yet. Try things like: “make a 20s short about sleep”, “scene 2 headline "Drink water"”, “faster”, “cinematic style”, “16:9”, “add captions”, “upbeat music”, “teal and orange grade”, “whip transitions”, “remove scene 3”, “add a title "Day 1"” — or connect Claude in Settings for open-ended requests.`;
