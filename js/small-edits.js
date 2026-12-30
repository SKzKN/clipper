// Small changes to a video that is finished: undo, the size and height of the subtitles, other words or another colour in a
// drawing, the moment something is said. They need no designer, so they are done here: at once, exactly, and at no cost.
// Only rules about texts, words and colours: nothing here touches the project or the network (js/ai.js does that).
import { drawnWords, reword } from './drawn.js';

const plain = w => String(w ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const tokens = s => String(s ?? '').split(/[\s/|·•–—]+/).map(plain).filter(Boolean);
const flat = s => tokens(s).join(' ');

// ---------------------------------------------------------------- undo
// "Undo that", "go back", "võta see tagasi": the whole message asks for the last change to go. When something else is asked in the
// same breath ("undo the blue in the title and make it red"), it is an edit like any other. → { op: 'undo' | 'redo', times } or null
const POLITE = '(?:(?:no|nope|please|ok(?:ay)?|oh|hm+|sorry|actually|wait|ei|palun|oih|oota)[,.!\\s]+)*', AFTER = '(?:[\\s,]+(?:please|now|again|too|as well|also|for me|palun|nüüd|uuesti|ka|samuti))*[\\s.!]*';
const whole = list => new RegExp(`^\\s*${POLITE}(?:${list.join('|')})${AFTER}$`, 'iu');
const N = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, üks: 1, kaks: 2, kolm: 3, neli: 4, viis: 5 }, MANY = `(\\d|${Object.keys(N).join('|')})`;
const LAST = '(?:(?:the|my|your|that|this|those)\\s+)?(?:(?:very\\s+)?(?:last|latest|previous|recent)\\s+)?', THING = '(?:one|change|edit|step|thing|version|update)s?';
const UNDO = whole([
  `undo(?:\\s+(?:it|that|this|them|everything you just did|what you (?:just )?did|${LAST}${THING}))?`,
  `(?:revert|reverse|cancel)\\s+(?:it|that|this|${LAST}${THING})`, 'revert', `(?:take|roll|change|turn) (?:it|that|this|${LAST}${THING}) back`, `(?:take|roll|turn) back (?:it|that|${LAST}${THING})`,
  '(?:go|step) back(?: (?:a|one) (?:step|version))?', '(?:go )?back to (?:the )?(?:previous|last) (?:version|one|step)', 'restore (?:the )?(?:previous|last) (?:version|one)',
  '(?:put|change|make|turn|bring) (?:it|that|this|everything) (?:back )?(?:to )?(?:how|the way|like|as|what) (?:it|that) was(?: before)?', '(?:put|bring) (?:it|that) back',
  'võta(?:\\s+(?:see|viimane|eelmine|(?:see|viimane|eelmine)\\s+(?:muudatus|samm)))?(?:\\s+(?:ka|samuti|nüüd|palun))?\\s+tagasi', 'võta tagasi(?:\\s+(?:see|viimane|eelmine))?(?:\\s+(?:muudatus|samm))?',
  'tühista(?:\\s+(?:see|viimane|eelmine))?(?:\\s+(?:muudatus|samm))?', '(?:mine|pane|keera|muuda|too)(?:\\s+see)?\\s+tagasi', 'tagasi',
  '(?:mine\\s+)?(?:tagasi\\s+)?eelmise versiooni juurde(?:\\s+tagasi)?', 'taasta eelmine (?:versioon|seis)', '(?:tee|pane|muuda)(?:\\s+see)?(?:\\s+tagasi)?\\s+nii,?\\s+nagu\\s+(?:see\\s+)?(?:enne|varem)\\s+oli',
]);
const UNDO_MANY = whole([`undo\\s+(?:the\\s+|my\\s+)?(?:last\\s+|previous\\s+)?${MANY}\\s+(?:last\\s+)?(?:changes|edits|steps|things)`, `go back\\s+${MANY}\\s+(?:steps|versions)`, `võta\\s+(?:viimased\\s+)?${MANY}\\s+(?:viimast\\s+)?(?:muudatust|sammu)\\s+tagasi`]);
const REDO = whole([`redo(?:\\s+(?:it|that|${LAST}(?:change|edit|step)))?`, 'undo (?:the|that|my) undo', 'tühista tagasivõtmine', 'tee tagasivõetud muudatus uuesti']);
export function goesBack(text) {
  const many = UNDO_MANY.exec(text), n = many && many.slice(1).find(Boolean)?.toLowerCase(); if (n) return { op: 'undo', times: Math.max(1, N[n] || +n || 1) };
  return UNDO.test(text) ? { op: 'undo', times: 1 } : REDO.test(text) ? { op: 'redo', times: 1 } : null;
}

// ---------------------------------------------------------------- the subtitles
const CAPTIONS = /(?<![\p{L}])(?:captions?|subtitles?|subs|subtiit\p{L}*|kiirtekst\p{L}*)/iu;
const PICTURES = /(?<![\p{L}])(?:stickers?|graphics?|drawings?|drawn|pictures?|images?|icons?|emojis?|titles?|headlines?|cards?|badges?|labels?|logos?|animations?|illustrations?|zoom\p{L}*|music|kleeb\p{L}*|joonis\p{L}*|pil[dt]\p{L}*|graafi\p{L}*|pealkir\p{L}*|kaar[dt]\p{L}*|sil[dt]\p{L}*|ikoon\p{L}*|animatsioon\p{L}*|muusika\p{L}*|suum\p{L}*)(?![\p{L}])/iu;
// "make the captions bigger but leave the stickers alone" is about the captions
const LEFT_ALONE = /(?:[,;.]|(?<![\p{L}])(?:and|but|without|ja|aga|kuid|ning|ilma)(?![\p{L}]))[^,;.]*?(?<![\p{L}])(?:leave|keep|don.?t|do not|without|not|never|only|jäta|ära|ärge|ilma|mitte|ainult)(?![\p{L}])[^,;.]*/giu;
export const onlyCaptions = text => CAPTIONS.test(text) && !PICTURES.test(String(text).replace(LEFT_ALONE, ' '));
const has = (text, words) => new RegExp(`(?<![\\p{L}])(?:${words})(?![\\p{L}])`, 'iu').test(text);
const ABIT = 'a (?:little|bit|touch|tad)(?: bit)?|slightly|somewhat|natuke(?:ne|se)?|veidi|pisut|tiba', ALOT = 'much|a lot|lots|way|far|really|huge|palju|kõvasti|tunduvalt|oluliselt';
// What they want of the subtitles' size and height → { size: times the size they have, up: part of the frame's height, y }
const BIGGER = 'bigger|larger|big|large|increase|enlarge|suurem(?:a(?:ks|d|t)?|ad|aid)?|suuremaks|suurenda\\p{L}*|suureks|suured', SMALLER = 'smaller|small|tiny|decrease|reduce|shrink|väiksem(?:a(?:ks|d|t)?|ad|aid)?|väiksemaks|vähenda\\p{L}*|väikse(?:ks|d)|pisema(?:ks|d)';
const HIGHER = 'higher|up|raise|upwards?|kõrgem(?:al(?:e)?|aks|ad)?|kõrgemale|üles(?:poole)?|ülespoole|tõsta', LOWER = 'lower|down|downwards?|madalam(?:al(?:e)?|aks|ad)?|madalamale|alla(?:poole)?|allapoole';
export function captionWish(text) {
  const t = String(text), out = {}, pc = /(\d{1,3})\s*(?:%|percent|protsen\p{L}*)/iu.exec(t), near = (how, what) => has(t, `(?:${how})(?:\\s+(?!and|ja)\\p{L}+)?\\s+(?:${what})|(?:${what})(?:\\s+(?!and|ja)\\p{L}+)?\\s+(?:${how})`); // “bigger and a bit higher”: only the second is a bit
  const sizes = `${BIGGER}|${SMALLER}`, moves = `${HIGHER}|${LOWER}`, both = has(t, sizes) && has(t, moves), some = (how, what) => (both ? near(how, what) : has(t, how));
  const by = pc ? +pc[1] / 100 : some(ABIT, sizes) ? 0.15 : some(ALOT, sizes) ? 0.5 : 0.25, step = some(ABIT, moves) ? 0.04 : some(ALOT, moves) ? 0.12 : 0.07;
  if (has(t, 'twice|double(?:d)?|2x|kaks korda|topelt')) out.size = 2;
  else if (has(t, BIGGER)) out.size = 1 + by;
  else if (has(t, SMALLER)) out.size = 1 / (1 + by);
  if (has(t, '(?:to|at|on) (?:the )?(?:very )?top|üles serva|ülaserva\\p{L}*|ülemis\\p{L}* serva\\p{L}*|päris üles')) out.y = 0.14;
  else if (has(t, '(?:to|at|in|on) (?:the )?(?:middle|cent(?:re|er))|keskele|keskel')) out.y = 0.5;
  else if (has(t, HIGHER)) out.up = step;
  else if (has(t, LOWER)) out.up = -step;
  return out;
}

// ---------------------------------------------------------------- a request that is about one thing only
// Is there anything else in it, besides words that belong to that thing and small talk? Then the editor reads it.
const TALK = /(?<![\p{L}])(?:please|can|could|would|will|you|i|we|me|my|our|your|the|a|an|and|then|also|just|so|too|it|its|it's|them|they|this|that|these|those|is|are|be|to|of|in|on|at|for|with|want|need|like|should|let's|lets|make|made|do|put|set|get|give|have|has|now|hey|hi|ok|okay|thanks|thank|zhorts|video|here|there|all|every|each|more|even|still|bit|little|palun|kas|saaksid|saad|sa|ma|me|mina|sina|mu|minu|meie|see|seda|selle|need|neid|nende|ja|ning|siis|ka|veel|lihtsalt|on|oleks|olgu|tahan|tahaks|soovin|võiks|võiksid|tee|teha|pane|panna|muuda|nüüd|tere|aitäh|videos?|siin|seal|kõik|iga|natuke\p{L}*|veidi|pisut)(?![\p{L}])/giu;
export function nothingElse(text, ...about) { let t = String(text).replace(/[“„"«][^“”"„»«]*[”“"»]/g, ' '); for (const re of about) t = t.replace(re, ' '); return !/[\p{L}\d]/u.test(t.replace(TALK, ' ')); }
const SIZES = new RegExp(`(?<![\\p{L}])(?:${ABIT}|${ALOT}|bigger|larger|big|large|size|increase|enlarge|smaller|small|tiny|decrease|reduce|shrink|twice|double[d]?|as|2x|higher|up|raise|move|upwards?|lower|down|downwards?|top|middle|cent(?:re|er)|bottom|screen|frame|text|font|letters?|percent|by|slightly|leave|keep|don.?t|do not|touch|change|alone|same|as they are|they are|but|only|without|any|other|else|anything|stickers?|graphics?|title|drawings?|\\d+\\s*%?|suur\\p{L}*|väik\\p{L}*|väiksem\\p{L}*|vähenda\\p{L}*|pisem\\p{L}*|kõrgem\\p{L}*|üles\\p{L}*|tõsta|tõstke|liiguta\\p{L}*|madalam\\p{L}*|alla\\p{L}*|keskel\\p{L}*|ülaser\\p{L}*|ekraani\\p{L}*|kaadri\\p{L}*|korda|kaks|topelt|protsen\\p{L}*|võrra|suurus\\p{L}*|kiri|kirja|jäta\\p{L}*|ära|ärge|puutu\\p{L}*|kleeb\\p{L}*|joonis\\p{L}*|graafi\\p{L}*|pealkir\\p{L}*|aga|kuid|samaks|rahule|ainult|muud|midagi)(?![\\p{L}])|%`, 'giu');
const CAPS = /(?<![\p{L}])(?:captions?|subtitles?|subs|subtiit\p{L}*|kiirtekst\p{L}*)(?![\p{L}])/giu;
export const plainCaptions = text => onlyCaptions(text) && Object.keys(captionWish(text)).length > 0 && nothingElse(text, SIZES, CAPS);
const STEPS = /(?<![\p{L}])(?:zoom\p{L}*|punch\p{L}*|ins?|out|into|cuts?|jump|between|during|after|around|from|don.?t|do not|doesn.?t|not|no|never|without|stop|remove|disable|avoid|turn|off|get rid|rid|picture|image|footage|camera|frame|effect|closer|step\p{L}*|bigger|suum\p{L}*|zuum\p{L}*|suurenda\p{L}*|suurene\p{L}*|lähe\p{L}*|lõi[gk]e\p{L}*|juures|kohal|kohalt|ajal|vahel|pilti?|pildi|kaadrit?|ära|ärge|ei|ilma|mitte|eemalda\p{L}*|lõpeta\p{L}*|lülita|välja|sisse|kaota\p{L}*|efekt\p{L}*)(?![\p{L}])/giu;
export const plainZoom = text => zoomAtCuts(text) != null && nothingElse(text, STEPS);

// ---------------------------------------------------------------- the step closer at the cuts
const ZOOMS = '(?:zoom\\p{L}*|punch(?:es|ing)?[ -]?ins?|closer|bigger|suum\\p{L}*|zuum\\p{L}*|suurenda\\p{L}*|suurene\\p{L}*|lähema\\p{L}*|lähene\\p{L}*)', AT_CUTS = '(?:(?:at|on|in|between|during|after|with|for|around|every|each|the|all)\\s+(?:the\\s+|each\\s+|every\\s+|all\\s+|other\\s+)*(?:jump\\s+)?cuts?|cuts|lõi[gk]e\\p{L}*)';
// "don't zoom at the cuts" → false, "zoom in at every cut" → true, anything else → null
export function zoomAtCuts(text) {
  for (const s of String(text).split(/[.!?;\n]+/)) {
    if (!has(s, AT_CUTS)) continue; if (/same size|sama suur|ühesuuru/iu.test(s)) return false; if (!has(s, ZOOMS)) continue;
    return !has(s, 'no|not|don.?t|do not|doesn.?t|never|without|stop|remove|disable|avoid|get rid of|take (?:out|away)|turn(?:ed|ing)? off|ära|ärge|ei|ilma|mitte|eemalda\\p{L}*|lõpeta\\p{L}*|lülita|kaota\\p{L}*');
  }
  return null;
}

// ---------------------------------------------------------------- when something is said
const same = (a, b) => a === b || (a.length > 4 && b.length > 4 && Math.abs(a.length - b.length) < 3 && a.slice(0, Math.max(4, Math.min(a.length, b.length) - 2)) === b.slice(0, Math.max(4, Math.min(a.length, b.length) - 2)));
// words: [{ w, t, end }] what is heard, in order. → { from, to, i, j }: the stretch that says `phrase` (nearly), or null
export function saidAt(words, phrase, near = null) {
  const q = tokens(phrase).slice(0, 60), ws = words.map(x => plain(x.w)); if (!q.length || !ws.length) return null; let best = null;
  for (let i = 0; i < ws.length; i++) {
    if (!same(ws[i], q[0]) && !(q.length > 3 && same(ws[i], q[1]))) continue; let k = i, hits = 0, last = i;
    for (const w of q) { let at = -1; for (let j = k; j < Math.min(ws.length, k + 3); j++) if (same(ws[j], w)) { at = j; break; } if (at >= 0) { hits++; last = at; k = at + 1; } }
    const score = hits / q.length, off = near == null ? i / 1e6 : Math.abs(words[i].t - near) / 1e3; if (score >= (q.length < 3 ? 1 : 0.7) && (!best || score - off > best.rank)) best = { rank: score - off, i, j: last };
  }
  return best && { from: words[best.i].t, to: words[best.j].end, i: best.i, j: best.j };
}
// The same for a phrase that was not copied exactly: the longest beginning of it that is heard
export function heardNear(words, phrase, near = null) {
  const ts = String(phrase).split(/\s+/).filter(Boolean); let at = saidAt(words, phrase, near); for (let n = Math.min(12, ts.length - 1); !at && n >= Math.min(3, ts.length); n--) at = saidAt(words, ts.slice(0, n).join(' '), near); return at;
}
export const quotes = text => [...String(text).matchAll(/[“„"«]([^“”"„»«]{2,300})[”“"»]/g)].map(m => m[1].trim()).filter(s => /\p{L}/u.test(s));
// "add a sticker when he says it doubles the load": the second it is said
const WHEN = /(?<![\p{L}])(?:when|where|as|while|once|kui|kus|hetkel,? kui|kohas,? kus)\s+(?:he|she|i|they|we|you|it|the speaker|ma|mina|ta|tema|me|nad|sa)\s+(?:says?|said|is saying|talks? about|speaks? about|mentions?|ütle[bnv]\p{L}*|ütleme|ütled|räägi[bnv]\p{L}*|maini[bn]\p{L}*)\s+(?:that\s+|et\s+)?(.+)/iu;
export function whenSaid(text, words) {
  const m = WHEN.exec(String(text)); if (!m) return null; const q = quotes(m[1])[0], ends = m[1].split(/[.,;!?\n]/)[0]; if (q) return saidAt(words, q);
  const ts = ends.split(/\s+/); for (let n = Math.min(12, ts.length); n >= Math.min(2, ts.length); n--) { const at = saidAt(words, ts.slice(0, n).join(' ')); if (at) return at; }
  return null;
}
// Takes whole words out: the pause before them stays, the one after them goes along.
export function wholeWords(words, i, j, stop) {
  const a = words[i], z = words[j], prev = words[i - 1], next = words[j + 1];
  return { from: Math.max(0, a.t - Math.min(0.08, prev ? Math.max(0, a.t - prev.end) / 2 : a.t)), to: next ? next.t - Math.min(0.08, Math.max(0, next.t - z.end) / 2) : stop - z.end < 1.2 ? stop : z.end + 0.15 };
}
// A stretch that begins or stops inside a word: it gets the edge of that word that is nearer.
export function offWords(words, from, to) {
  const edge = t => { const x = words.find(w => t > w.t + 0.05 && t < w.end - 0.05); return x ? (t - x.t < x.end - t ? x.t : x.end) : t; }; const a = edge(from), b = edge(to); return b - a > 0.1 ? { from: a, to: b } : { from, to };
}

// ---------------------------------------------------------------- other words on a drawing
// Words divided over the lines there were, so that every line stays about as full as it was.
function divide(words, lines) {
  if (lines.length === 1) return [words.join(' ')]; let best = null;
  const go = (at, k, out, most) => {
    if (best && most >= best.most) return; const room = Math.max(3, lines[k].length);
    if (k === lines.length - 1) { const s = words.slice(at).join(' '), m = Math.max(most, s.length / room); if (!best || m < best.most) best = { most: m, out: [...out, s] }; return; }
    for (let e = Math.min(at + 1, words.length); e <= words.length; e++) { const s = words.slice(at, e).join(' '); go(e, k + 1, [...out, s], Math.max(most, s.length / room)); }
  };
  go(0, 0, [], 0); return best.out;
}
const fits = (now, was) => now.length <= was.length * 2 + 3;
// from: a line as it is shown, a few lines together, or some words of a line. → the drawing with `to` there; null when it is not on
// it, or the new words are far too long for the place (then a designer makes room).
export function swapWords(q, from, to) {
  const lines = drawnWords(q), key = flat(from); if (!key) return null; const now = String(to ?? '').replace(/\s+/g, ' ').trim(); let at = lines.findIndex(l => flat(l[1]) === key), n = 1;
  if (at < 0) for (let i = 0; i < lines.length && at < 0; i++) for (let j = i + 1, s = flat(lines[i][1]); j < lines.length && j < i + 5; j++) { s += ' ' + flat(lines[j][1]); if (s === key) { at = i; n = j - i + 1; break; } if (!key.startsWith(s)) break; }
  let parts;
  if (at >= 0) parts = divide(now.split(' ').filter(Boolean), lines.slice(at, at + n).map(l => l[1]));
  else {
    at = lines.findIndex(l => (` ${flat(l[1])} `).includes(` ${key} `)); if (at < 0) return null;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${String(from).trim().split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^\\p{L}\\p{N}]+')}(?![\\p{L}\\p{N}])`, 'iu'); parts = [lines[at][1].replace(re, now).replace(/\s+/g, ' ').trim()]; if (parts[0] === lines[at][1]) return null;
  }
  let out = q;
  for (const [k, part] of parts.entries()) {
    const [code, shown] = lines[at + k], caps = shown === shown.toUpperCase() && /\p{L}{2}/u.test(shown), next = caps ? part.toUpperCase() : part; if (!fits(next, code) && !fits(next, shown)) return null;
    out = reword(out, code, next);
  }
  return out;
}

// ---------------------------------------------------------------- other colours in a drawing
const long = h => (h.length === 4 ? '#' + [...h.slice(1)].map(c => c + c).join('') : h).toUpperCase(), rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export const hexIn = v => (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(v || '').trim()) ? long(String(v).trim()) : null);
// The colours drawings are made with, the ones most of them use first
export function coloursIn(codes) {
  const n = new Map(); for (const code of codes) for (const h of new Set((code.match(/#[0-9a-f]{6}(?![0-9a-z])|#[0-9a-f]{3}(?![0-9a-z])/gi) || []).map(long))) n.set(h, (n.get(h) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([h]) => h);
}
function hsl(h) { const [r, g, b] = rgb(h).map(v => v / 255), x = Math.max(r, g, b), m = Math.min(r, g, b), d = x - m, l = (x + m) / 2; return { h: !d ? 0 : (x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60, s: !d ? 0 : d / (1 - Math.abs(2 * l - 1)), l }; }
export function colourName(hex) {
  const { h, s, l } = hsl(hex); if (l < 0.1) return 'black'; if (l > 0.9) return 'white'; if (s < 0.12) return 'grey'; if (h >= 12 && h < 45 && l < 0.36) return 'brown';
  return h < 12 || h >= 345 ? 'red' : h < 40 ? 'orange' : h < 68 ? 'yellow' : h < 165 ? 'green' : h < 196 ? 'teal' : h < 250 ? 'blue' : h < 292 ? 'purple' : 'pink';
}
const NAMED = { red: ['red|puna\\p{L}*', '#E53935'], orange: ['orange|oranž\\p{L}*', '#FF7A1A'], yellow: ['yellow|gold(?:en)?|kuld\\p{L}*|kolla\\p{L}*|kolla[sn]e\\p{L}*', '#FFC928'], green: ['green|rohelis\\p{L}*|roheli\\p{L}*', '#2E9E4F'], teal: ['teal|turquoise|türkiis\\p{L}*', '#14A3A8'], blue: ['blue|sini(?:ne|se\\p{L}*|st|s\\p{L}*)', '#1F77EE'], purple: ['purple|violet|lilla\\p{L}*', '#7C4DFF'], pink: ['pink|roosa\\p{L}*', '#FF4F9A'], white: ['white|val(?:ge|get|geks|ged|gega)\\p{L}*', '#FFFFFF'], black: ['black|must(?:a|ad|aks|aga|e)?', '#141414'], brown: ['brown|pruun\\p{L}*', '#7A4A24'], grey: ['gr[ea]y|hall(?:i|id|iks|iga)?', '#8A8A8A'] };
// "change the orange to blue", "oranži asemel sinine" → { from, to }, when that colour is in use
export function colourSwap(text, used) {
  const t = String(text), said = Object.entries(NAMED).flatMap(([name, [re, hex]]) => [...t.matchAll(new RegExp(`(?<![\\p{L}])(?:${re})(?![\\p{L}])`, 'giu'))].map(m => ({ name, hex, at: m.index, end: m.index + m[0].length }))).sort((a, b) => a.at - b.at), names = [...new Set(said.map(x => x.name))]; if (names.length !== 2) return null;
  const [a, b] = names.map(n => said.find(x => x.name === n)), back = /(?:instead of|rather than|in place of)\s+(?:the\s+|any\s+)?$/i.test(t.slice(0, b.at)) || /^\s+asemel/i.test(t.slice(b.end)), [from, to] = back ? [b, a] : [a, b];
  // "the orange arrow" and "the title from orange to blue" are about one thing, not about the colour as such
  const [x, y] = a.at < b.at ? [a, b] : [b, a], loose = s => !s.replace(LOOSE, ' ').replace(/[\s,.!?:;()"“”„'’-]+/g, ''); if (!loose(t.slice(x.end, y.at)) || !loose(t.slice(0, x.at)) || !loose(t.slice(y.end))) return null;
  return used.some(h => colourName(h) === from.name) ? { from: from.name, to: to.hex } : null;
}
const LOOSE = /(?<![\p{L}])(?:colou?r\p{L}*|shades?|tones?|accents?|parts?|bits?|details?|elements?|everything|everywhere|every|all|any|stuff|things?|stickers?|graphics?|drawings?|pictures?|video|that|which|is|are|it|its|to|be|with|into|by|for|and|in|on|of|from|please|can|could|you|would|i|want|like|change|changed|swap|switch|replace|turn|make|made|use|have|a|an|the|this|my|our|nice|bright|dark|light|instead|rather|than|place|now|värv\p{L}*|toon\p{L}*|osad|kõik\p{L}*|kogu|igal pool|asemel|on|olgu|oleks|olema|tee|teha|muuda|muuta|vaheta|asenda|pane|kasuta|ja|see|mis|palun|kleeb\p{L}*|joonis\p{L}*|graafi\p{L}*|pil[dt]\p{L}*|videos?|heleda\p{L}*|tumeda\p{L}*|hele|tume|ilus\p{L}*)(?![\p{L}])/giu;
// "blue", "sinine" or a code → a colour code
export const colourOf = v => hexIn(v) || Object.values(NAMED).find(([re]) => new RegExp(`^(?:${re})$`, 'iu').test(String(v || '').trim()))?.[1] || null;
const nameOf = v => Object.entries(NAMED).find(([, [re]]) => new RegExp(`^(?:${re})$`, 'iu').test(String(v || '').trim()))?.[0] || null;
// The one colour a request names, or null
export const colourIn = text => { const all = Object.values(NAMED).filter(([re]) => has(text, re)); return all.length === 1 ? all[0][1] : hexIn(/#[0-9a-f]{6}\b/i.exec(String(text))?.[0]); };
// What becomes what, among the colours in use: a colour by its name takes all its shades along → [[from, to], …]
export function colourSwaps(from, to, used) {
  const b = colourOf(to); if (!b) return []; const name = nameOf(from); if (!name) { const a = nearestColour(from, used); return a && a !== b ? [[a, b]] : []; }
  const all = used.filter(h => colourName(h) === name && h !== b); if (!all.length) return []; const l0 = hsl(all[0]).l;
  return all.map((h, i) => [h, i ? shaded(b, hsl(h).l - l0) : b]);
}
const shaded = (hex, by) => '#' + rgb(hex).map(v => Math.round(by < 0 ? v * (1 + Math.max(-0.7, by)) : v + (255 - v) * Math.min(0.7, by)).toString(16).padStart(2, '0')).join('').toUpperCase();
// The colour in use that is meant by this one: itself, or the nearest that looks like it
export function nearestColour(hex, used) {
  const h = hexIn(hex); if (!h) return null; if (used.includes(h)) return h; const c = rgb(h);
  const near = used.map(u => { const d = rgb(u); return [Math.hypot((c[0] - d[0]) * 0.9, (c[1] - d[1]) * 1.2, (c[2] - d[2]) * 0.7), u]; }).sort((a, b) => a[0] - b[0])[0]; return near && (near[0] < 60 || near[0] < 110 && colourName(near[1]) === colourName(h)) ? near[1] : null;
}
export function recolour(code, from, to) {
  const [a, b] = [long(from), long(to)], short = [1, 3, 5].every(i => a[i] === a[i + 1]) ? '#' + a[1] + a[3] + a[5] : null, [r, g, l] = rgb(a);
  let out = code.replace(new RegExp(a + '(?=[0-9a-f]{2}(?![0-9a-z])|(?![0-9a-z]))', 'gi'), b); if (short) out = out.replace(new RegExp(short + '(?![0-9a-z])', 'gi'), b);
  return out.replace(new RegExp(`(rgba?\\(\\s*)${r}(\\s*,\\s*)${g}(\\s*,\\s*)${l}(?=\\s*[,)])`, 'gi'), (_, x, y, z) => x + rgb(b)[0] + y + rgb(b)[1] + z + rgb(b)[2]);
}

// ---------------------------------------------------------------- what is said about it
// The editor writes its reply before the cut is made. When the video came out longer or shorter than the length it names, the
// length in the reply is put right.
export function trueLength(reply, said, secs) {
  if (!said || Math.abs(secs - said) < 1) return reply; const n = String(Math.round(said)), is = String(Math.round(secs));
  return String(reply || '').replace(new RegExp(`(?<![\\d.,:])${n}(?:[.,]0)?(?=[\\s-]*(?:s|secs?|seconds?|sekundi\\p{L}*|sekundit)(?![\\p{L}]))`, 'giu'), is);
}
// "Yes", as an answer to a question about the price
// An answer that says something was changed. Written when nothing was, it is not true.
export const claims = reply => /(?<![\p{L}])(?:done|all set|changed|updated|moved|removed|added|replaced|made|cut|trimmed|took out|turned|set|valmis|tehtud|korras|muutsin|eemaldasin|lisasin|lõikasin|panin|võtsin|tegin|asendasin|tõstsin|uuendasin)(?![\p{L}])/iu.test(String(reply || '')) && !/\?\s*$/.test(String(reply || '')) && !/(?<![\p{L}])(?:can.?t|couldn.?t|not|already|ei|juba)(?![\p{L}])/iu.test(String(reply || ''));
export const saysYes = text => /^\s*(?:yes|yep|yeah|sure|ok(?:ay)?|go(?: ahead| for it)?|do it|please do|jah|jaa|jep|muidugi|tee(?: ära| see ära| seda)?|lase käia|olgu|sobib)(?:[\s,.!]+(?:please|do it|go ahead|palun|tee ära|tee seda|draw them again|joonista uuesti))*[\s.!]*$/iu.test(text);
