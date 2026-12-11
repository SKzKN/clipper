// "Vibe editing" brain: turns prompts into timeline operations.
// Two engines: a built-in offline engine (rule based) and Claude (when an API key is set in Settings).
import { STYLES, LOOKS, MOODS, TRANSITIONS, CAPTION_STYLES, ASPECTS, makeClip, scenes, mainTrack, roleTrack, reflowMain, end, timelineDuration, clipsOn, mediaOf } from './store.js';
import { clamp, snapFrame, uid } from './util.js';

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
export function finalize(p) { reflowMain(p); syncTransitions(p); syncCaptions(p); syncMusic(p); clampTitles(p); }
function clampTitles(p) {
  const dur = timelineDuration(p);
  p.clips = p.clips.filter(c => c.type !== 'title' || c.start < dur);
  p.clips.forEach(c => { if (c.type === 'title' && end(c) > dur) c.duration = snapFrame(dur - c.start); });
}

function sceneClip(p, s, i) {
  const st = STYLES[p.settings.style];
  return makeClip('scene', mainTrack(p).id, 0, s.duration || 3.5, {
    name: (s.headline || 'Scene').replace(/\*/g, '').slice(0, 40),
    scene: { headline: s.headline || '', sub: s.sub || '', kicker: s.kicker || '', voiceover: s.voiceover || '', emoji: s.emoji || '', pi: s.pi ?? i, layout: s.layout || (i === 0 ? 'big' : 'center'), motion: s.motion || (i % 2 ? 'pull' : 'push'), colors: s.colors || null },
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
  if (/\b(remove|delete|drop|cut out|get rid of)\b/.test(lower) && /\b(scene|slide|shot|clip)\b/.test(lower) && idx) ops.push({ op: 'remove_scene', index: idx });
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
    const field = /\b(subtitle|sub ?text|sub|subheading|small text)\b/.test(lower) ? 'sub' : /\b(label|kicker|tag)\b/.test(lower) ? 'kicker' : /\b(voice ?over|narration|caption)\b/.test(lower) ? 'voiceover' : 'headline';
    ops.push({ op: 'update_scene', index: idx || 1, [field]: quoted, ...(field === 'headline' ? { voiceover: quoted } : {}) });
  }
  // overlay title
  const titleM = text.match(/add (?:a |an )?(?:title|text|lower third|overlay)(?: (?:that says|saying|with))?\s*["“]([^"”]+)["”]/i);
  if (titleM) ops.push({ op: 'add_title', text: titleM[1], position: /lower third/i.test(text) ? 'lower' : /bottom/.test(lower) ? 'bottom' : /center|middle/.test(lower) ? 'center' : 'top', index: idx });
  if (/\b(remove|delete|clear)\b.*\b(titles|overlays|text overlays)\b/.test(lower)) ops.push({ op: 'remove_titles' });
  // background colour of a scene
  const colM = lower.match(/\b(background|bg|colou?rs?)\b.*\b(red|blue|green|purple|pink|orange|yellow|black|white|gold|teal)\b/) || lower.match(/\b(red|blue|green|purple|pink|orange|yellow|black|white|gold|teal)\b.*\b(background|bg)\b/);
  if (colM) { const cname = colM.find(x => COLORS[x]); ops.push({ op: 'update_scene', index: idx || 'all', colors: COLORS[cname] }); }
  // emoji
  const em = text.match(/(\p{Extended_Pictographic})/u);
  if (em && /\b(emoji|icon|add)\b/.test(lower)) ops.push({ op: 'update_scene', index: idx || 1, emoji: em[1] });
  else if (/\b(emojis?|icons?)\b/.test(lower) && /\b(remove|no|delete|drop|hide|without|get rid of|lose)\b/.test(lower)) ops.push({ op: 'update_scene', index: scoped ? idx : 'all', emoji: '' });
  // layout / motion
  if (/\b(text|headline)\b.*\b(bottom|lower)\b/.test(lower)) ops.push({ op: 'update_scene', index: idx || 'all', layout: 'bottom' });
  else if (/\b(text|headline)\b.*\b(top|higher)\b/.test(lower)) ops.push({ op: 'update_scene', index: idx || 'all', layout: 'top' });
  else if (/\b(bigger|huge|larger) (text|headline|title|font|words)/.test(lower) || /\b(text|headlines?|titles?|font|words)\b.*\b(bigger|larger|huge)\b/.test(lower)) ops.push({ op: 'update_scene', index: scoped ? idx : 'all', layout: 'big' });
  else if (/\b(smaller|less big) (text|headline|title|font|words)/.test(lower) || /\b(text|headlines?|titles?|font|words)\b.*\b(smaller|less big)\b/.test(lower)) ops.push({ op: 'update_scene', index: scoped ? idx : 'all', layout: 'center' });
  // fonts come with the style, so "different font" picks the next style
  if (/\b(different|another|new|change( the)?|other) (font|typeface)s?\b|\bfonts?\b.*\b(different|change)\b/.test(lower) && !style) {
    const keys = Object.keys(STYLES), cur = keys.indexOf(p.settings.style);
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
  for (const o of ops) {
    try {
      switch (o.op) {
        case 'generate': {
          if (o.style && STYLES[o.style]) p.settings.style = o.style;
          if (o.aspect && ASPECTS[o.aspect]) p.settings.aspect = o.aspect;
          const st = STYLES[p.settings.style];
          p.settings.transition = st.transition; p.settings.music.mood = st.mood; p.settings.captions.style = st.caption;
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
        case 'set_style': if (STYLES[o.style]) { p.settings.style = o.style; const st = STYLES[o.style]; p.settings.transition = st.transition; p.settings.captions.style = st.caption; p.settings.music.mood = st.mood; log.push(`Restyled everything as ${st.name} (fonts, palette, transitions, captions, music)`); } break;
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
- generate {topic, style?, aspect?, scenes:[{headline, sub, kicker, voiceover, emoji, duration, layout?, colors?}]} — replace the generated scenes with a new script. 3–12 scenes. Wrap one key word per headline in *asterisks* to accent it. Headlines ≤ 7 words. voiceover = the spoken line (used for captions). kicker = short label like "01" or "Step 2" (or ""). emoji optional single emoji. duration seconds (1.5–8). layout one of center|big|top|bottom. colors optional [darkHex, midHex, accentHex].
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
- use_media {ids:[media ids], seconds?, topic?} — put the user's uploaded clips on the timeline
- rename {name}`;

function projectSummary(p, ctx) {
  return JSON.stringify({
    name: p.name, settings: p.settings,
    scenes: scenes(p).map((c, i) => ({ n: i + 1, type: c.type, duration: +c.duration.toFixed(2), ...(c.scene ? { headline: c.scene.headline, sub: c.scene.sub, kicker: c.scene.kicker, voiceover: c.scene.voiceover, emoji: c.scene.emoji, layout: c.scene.layout } : { media: c.name }) })),
    titles: p.clips.filter(c => c.type === 'title').map(c => ({ text: c.text.content, start: c.start, duration: c.duration })),
    media_library: p.media.map(m => ({ id: m.id, name: m.name, type: m.type, duration: +m.duration.toFixed(1) })),
    just_attached: ctx.attachments || [],
    selected_scene: ctx.selected != null ? ctx.selected + 1 : null,
  });
}

let sdkPromise;
export async function claudePlan(p, text, ctx = {}) {
  const cfg = aiSettings.get();
  if (!cfg.key) throw new Error('No API key');
  sdkPromise ||= import('https://esm.sh/@anthropic-ai/sdk');
  const { default: Anthropic } = await sdkPromise;
  const client = new Anthropic({ apiKey: cfg.key, dangerouslyAllowBrowser: true });
  const history = (p.chat || []).slice(-8).filter(m => m.text).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
  while (history.length && history[0].role !== 'user') history.shift();
  const merged = [];
  for (const m of history) { if (merged.length && merged[merged.length - 1].role === m.role) merged[merged.length - 1].content += '\n' + m.content; else merged.push({ ...m }); }
  const userMsg = `Current project:\n${projectSummary(p, ctx)}\n\nRequest: ${text}`;
  if (merged.length && merged[merged.length - 1].role === 'user') merged[merged.length - 1].content += '\n\n' + userMsg; else merged.push({ role: 'user', content: userMsg });

  const system = `You are the editor inside Zhorts, a "vibe editing" video app. The user describes what they want and you change their video by returning operations. Short-form video craft matters: strong 1–2s hook, one idea per scene, punchy on-screen text, a clear call to action. Write real, specific, accurate copy about the user's topic (not generic filler).

${OPS_DOC}

Reply with: "reply" — one or two friendly sentences to the user describing what you changed (or a question if the request is unclear, with no ops); "ops" — the operations to apply, in order. Only use operations listed above.`;

  const schema = {
    type: 'object', additionalProperties: false, required: ['reply', 'ops'],
    properties: {
      reply: { type: 'string' },
      ops: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['op', 'args_json'], properties: { op: { type: 'string', enum: ['generate', 'set_style', 'set_aspect', 'update_scene', 'add_scene', 'remove_scene', 'duplicate_scene', 'move_scene', 'pacing', 'set_duration', 'captions', 'music', 'look', 'transitions', 'add_title', 'remove_titles', 'color', 'use_media', 'rename'] }, args_json: { type: 'string' } } } },
    },
  };
  const res = await client.beta.messages.create({
    model: cfg.model || 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: cfg.effort || 'medium', format: { type: 'json_schema', schema } },
    system,
    messages: merged,
  });
  if (res.stop_reason === 'refusal') throw new Error('Claude declined this request.');
  const txt = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const parsed = JSON.parse(txt);
  const ops = parsed.ops.map(o => { let a = {}; try { a = JSON.parse(o.args_json || '{}'); } catch {} return { ...a, op: o.op }; });
  return { reply: parsed.reply, ops };
}

export async function plan(p, text, ctx) {
  const cfg = aiSettings.get();
  if (cfg.key) {
    try { const r = await claudePlan(p, text, ctx); r.engine = 'claude'; return r; }
    catch (e) { console.warn(e); const r = localPlan(p, text, ctx); r.engine = 'local'; r.warning = `Claude request failed (${e.message}) — used the built-in engine instead.`; return r; }
  }
  const r = localPlan(p, text, ctx); r.engine = 'local'; return r;
}

export const SUGGESTIONS = [
  'Make it faster', 'Cinematic style', 'Add karaoke captions', 'Teal & orange grade', 'Whip transitions', 'Make it 16:9', 'Upbeat music', 'Add a title "Day 1"',
];

export const HELP_SHORT = `I couldn't turn that into an edit. Try one of the suggestions above the box, or connect Claude in Settings for open-ended requests.`;
export const HELP = `I couldn't map that to an edit yet. Try things like: “make a 20s short about sleep”, “scene 2 headline "Drink water"”, “faster”, “cinematic style”, “16:9”, “add captions”, “upbeat music”, “teal and orange grade”, “whip transitions”, “remove scene 3”, “add a title "Day 1"” — or connect Claude in Settings for open-ended requests.`;
