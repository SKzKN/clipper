// Long clips become shorts. The whole transcript is read once, by one cheap request that picks the best moments;
// after that every step (correcting the words, cutting, graphics, checks) only sees the moment the user chose.
// Nothing here talks to the network, the page or the store: js/ai.js does that.
export const LONG = 180;     // a clip longer than this many seconds is searched for shorts first
export const SHORT_MAX = 60; // a short is never longer, unless the user asks for a longer one
const HOW_MANY = 5;
// Every short has three parts, in this order, and each range of its cut says which one it is (part):
// 'hook' (the line that makes a stranger stay, often moved up from later), 'point' and 'closing' (the line it ends on).

const spoken = m => m?.transcript?.status === 'done' && m.transcript.segments?.length ? m.transcript.segments : [];
export const isLong = m => m?.type === 'video' && m.duration > LONG && spoken(m).length >= 8;
const len = r => r.end - r.start, sum = rs => rs.reduce((n, r) => n + len(r), 0);

// ---------------------------------------------------------------- what the user asks for
// "a 30 second short", "a thirty-second one": how long it is, never the second one. Lengths go out before a text is read for
// an order, and what is around them stays: "another 30 second short" is still another one.
const COUNT = '(?:\\d+(?:[.,]\\d+)?|(?:twenty|thirty|fou?rty|fifty|sixty|seventy|eighty|ninety)(?:[\\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?|five|six|seven|eight|nine|ten|eleven|twelve|fifteen)';
const LENGTHS = new RegExp(`(?<![\\p{L}\\d])${COUNT}[\\s-]*(?:s|secs?|seconds?|mins?|minutes?|sekundi\\p{L}*|minuti\\p{L}*)(?!\\p{L})`, 'giu');
export const noLengths = text => String(text).replace(LENGTHS, ' ');
// "a 90 second video" → 90. How long the clip itself is ("my 60 minute podcast") doesn't count.
export function wantedSeconds(text) {
  const re = /(\d+(?:[.,]\d+)?)[\s-]*(seconds?|secs?|sekundi(?!ga)\w*|s|minutes?|mins?|minuti(?!ga)\w*)(?![\p{L}])/giu;
  for (const x of String(text).matchAll(re)) {
    const before = text.slice(Math.max(0, x.index - 24), x.index).toLowerCase(), after = text.slice(x.index + x[0].length, x.index + x[0].length + 24).toLowerCase();
    if (/\b(my|this|our|the|from|of|first|last|minu|meie|selle(?!st)\w*)\s+(\w+\s+)?$/.test(before) && !/\bthe (best|strongest|funniest|perfect)\s+$/.test(before) || /^[\s-]*(long\s+)?(podcast|interview|talk|recording|clip|footage|webinar|lecture|stream|episode|klip\w*|salvestus\w*)/.test(after)) continue;
    const n = parseFloat(x[1].replace(',', '.')) * (/^m/i.test(x[2]) ? 60 : 1);
    if (n >= 5 && n <= 1200) return n;
  }
  return null;
}
export const wantsWhole = text => /\b(full|whole|entire|original|complete)[\s-]+(length|video|clip|thing|recording|talk|podcast|interview|episode|footage)\b|\bfull[\s-]?length\b|\b(don.?t|do not|without) (cut|shorten|trim)|\bkeep (it all|all of it|everything|it long)\b|\b(kogu|terve|tervet) (video|klip|pikkus|salvestus)|täispik|(^|\s)ära (lõika|lühenda|kärbi)/i.test(text)
  && !/\b(from|of|out of|through) (the |my |this )?(full|whole|entire|complete)\b/i.test(text) && (!/\bshorts?\b|lühivideo/i.test(text) || /\b(keep|full[\s-]?length|don.?t|do not|kogu pikkus\w*)\b/i.test(text));
export const wantsSearch = text => /\b(find|search|look for|suggest|pick)\b[^.]*\b(short|moment|part|clip|idea|highlight|one)s?\b|\bnew (shorts|moments|ideas)\b|(^|\s)(leia|otsi|paku|soovita)\s[^.]*(lühivideo|hetk|hetki|koht|kohti|lõik|klip|mõtte)/i.test(text);
export const wantsList = text => wantsSearch(text) || /\b(another|other|more|next|different|second)\s+(\w+\s+)?(shorts?|moments?)\b|\b(show|list)\b[^.]*\b(shorts|moments)\b|\ball (of )?(them|the shorts|five|5)\b|(^|\s)(teine|teist|järgmi\w*|muu|muud|veel|näita|kõik)\s+([\p{L}]+\s+)?(lühivideo|hetk|hetki)/iu.test(noLengths(text));

// ---- a clip shorter than this is the user's own take: all of it stays in, pauses too, until they ask for a cut
export const KEEP_WHOLE = 120;
export const isTake = m => m?.type === 'video' && m.duration > 0 && m.duration < KEEP_WHOLE;
// Anything longer can be searched for shorts. Up to LONG seconds the best one is made at once; of a longer clip they choose.
export const canSearch = m => m?.type === 'video' && m.duration >= KEEP_WHOLE && spoken(m).length >= 8;
const L = '[\\p{L}]*', NOT_FOOTAGE = `(?:graphic|text|title|caption|subtitle|anim|motion|transition|zoom|music|beat|logo|graafik|tekst|pealkir|subtiit|animats|üleminek|muusik)`;
// "don't cut", "no jump cuts", "ära hakka lõikama", "ilma lõigeteta": taken out before the text is read for a cut that is asked for
const NO_CUT = new RegExp([
  `(?<![\\p{L}])(?:don.?t|do not|(?<!did )not|never|no|without(?: any)?|zero|avoid)\\s+(?:[\\p{L}]+\\s+){0,2}?(?:cut|trim|short(?:en|er)|tight|crop out|remov(?:e|ing) (?:any|a) )${L}`,
  `(?<![\\p{L}])ära(?:ge)?\\s+(?:[\\p{L}]+\\s+){0,3}?(?:lõi[kg]|kärbi|kärpi|lühenda|lühemaks|eemalda|jäta (?:midagi|mitte midagi) välja)${L}`,
  `(?<![\\p{L}])ilma\\s+(?:[\\p{L}]+\\s+)?(?:lõi[kg]|cut|kärpi|lühenda)${L}`, `(?<![\\p{L}])(?:lõigeteta|lõikamata|kärpimata|lühendamata|mitte\\s+(?:lõi[kg]|kärpi|lühenda)${L})`,
].join('|'), 'giu');
const CUT = new RegExp([
  `(?<![\\p{L}])(?:cut(?!e)|trim|shorten|tighten|condens)${L}`, `(?<!${NOT_FOOTAGE}[\\p{L}]*\\s+(?:[\\p{L}]+\\s+)?)(?<![\\p{L}])(?:shorter|tighter)(?![\\p{L}]|\\s+${NOT_FOOTAGE})`, `(?<![\\p{L}])jump.?cuts?(?![\\p{L}])`, `(?<!${NOT_FOOTAGE}[\\p{L}]*\\s+(?:[\\p{L}]+\\s+)?)(?<![\\p{L}])(?:faster|quicker|snappier|punchier)(?![\\p{L}]|\\s+${NOT_FOOTAGE})`,
  `(?<![\\p{L}])(?:too (?:long|slow)|drags|fast.?paced|(?:better|faster|quicker) pac|(?:up|pick up) the pace)`,
  `(?<![\\p{L}])(?:remove|delete|take out|drop|skip|leave out|get rid of|lose|without|clean up|clean out)(?![\\p{L}])[^.!?\\n]{0,40}?(?<![\\p{L}])(?:parts?|bits?|sections?|sentences?|lines?|pauses?|silences?|gaps?|fillers?|u[mh]+s?|mistakes?|retakes?|repeats?|repetitions?|stumbles?|beginning|start|end|ending|dead air|breaths?|seconds?|(?:where|when) (?:i|we|he|she|they))(?![\\p{L}])`,
  `(?<![\\p{L}])clean (?:it|this|(?:the|my) (?:video|clip|take|footage|talk|speech)) up|clean up (?:the |my )?(?:video|clip|take|footage|talk|speech)`,
  `(?<![\\p{L}])(?:only|just)(?![\\p{L}])[^.!?\\n]{0,30}?(?<![\\p{L}])(?:parts?|bits?|sections?|moments?|sentences?|where|about|best|first|last)(?![\\p{L}])`,
  `(?<![\\p{L}])(?:highlights|highlight reel|teaser|trailer|montage|(?:best|key|strongest|funniest) (?:parts?|bits?|moments?|lines?|of (?:it|this))|summari[sz]e (?:it|this|the))(?![\\p{L}])`,
  `(?<![\\p{L}])(?:start|begin|open)s? (?:at|from|when|where|with the (?:part|line|sentence|moment)|with (?:where|when|["“]))`, `(?<![\\p{L}])(?:end|stop|finish)s? (?:it )?(?:at|when|after|where)(?![\\p{L}])`,
  `(?<![\\p{L}])(?:re-?order|re-?arrange|(?:different|another) order)`, `(?<![\\p{L}])(?:put|move|bring)(?![\\p{L}])[^.!?\\n]{0,30}?(?:part|line|sentence|moment|bit|hook)[^.!?\\n]{0,20}?(?:first|start|beginning|front|end)(?![\\p{L}])`,
  `(?<![\\p{L}])(?:\\d+|two|three|four|five|several|some) (?:shorts|clips|parts|videos)(?![\\p{L}])|(?<![\\p{L}])shorts (?:out of|from)(?![\\p{L}])`,
  `(?<![\\p{L}])(?:välja|ära|maha|lahti|kokku)?(?:lõik[aei]|lõiga|lõiget|kärbi|kärpi|lühenda|tihenda)${L}`, `(?<!${NOT_FOOTAGE}[\\p{L}]*\\s+(?:[\\p{L}]+\\s+)?)(?<![\\p{L}])lühem${L}(?![\\p{L}]|\\s+${NOT_FOOTAGE})`, `(?<!${NOT_FOOTAGE}[\\p{L}]*\\s+(?:[\\p{L}]+\\s+)?)(?<![\\p{L}])(?:kiirem(?:a|aks|ini)?|tempokam${L}|rohkem tempot)(?![\\p{L}]|\\s+${NOT_FOOTAGE})`,
  `(?<![\\p{L}])(?:liiga (?:pikk|aeglane|veniv)|veni[bv])`, `(?<![\\p{L}])jät(?:a|ke)(?![\\p{L}])(?![^.!?\\n]{0,40}${NOT_FOOTAGE})[^.!?\\n]{0,50}?välja`,
  `(?<![\\p{L}])(?:eemalda|kustuta|võta|viska|ilma)(?:ge)?(?![\\p{L}])[^.!?\\n]{0,40}?(?<![\\p{L}])(?:paus|vaiku|osa(?:d|de|deta|ta)?(?![\\p{L}])|lõi[gk]|koh[at]|laus|algus|lõpp|lõpu|kordus|korduse|apsak|vääratus|täitesõna|mõttepaus|sekundi)`, `(?<![\\p{L}])(?:paus(?:e|i)deta|pausid (?:välja|ära|maha))`,
  `(?<![\\p{L}])(?:parima[dt]?|parimatest|olulisema[dt]?|tähtsama[dt]?)\\s+(?:hetk|koh|osa|lõi[gk]|pala)`, `(?<![\\p{L}])(?:tipphet|treiler|tiiser)`,
  `(?<![\\p{L}])(?:ainult|vaid|üksnes)(?![\\p{L}])[^.!?\\n]{0,30}?(?<![\\p{L}])(?:osa|koh[at]|lõi[gk]|hetk|het[ki]|laus|algus|lõpp|lõpu|parim|esime|viima)`,
  `(?<![\\p{L}])(?:alusta|alga|lõpeta)${L}(?![\\p{L}])[^.!?\\n]{0,25}?(?:koha|lause|sekundi|seal|hetke)`, `(?<![\\p{L}])(?:teise järjekor|järjekorda|järjesta)`,
].join('|'), 'iu');
// the length of the video they ask for, in words too ("under a minute", "pool minutit"). "Show it at 10 seconds" is no length.
function lengthIn(text) {
  const t = String(text), n = wantedSeconds(t);
  if (n != null && !/(?<![\p{L}])(?:at|after|every|until|till|from|between|for the (?:first|last)|pärast|iga|alates|kuni)\s+(?:the\s+)?\d+(?:[.,]\d+)?[\s-]*(?:s|sec|min)/iu.test(t.replace(/(?<![\p{L}])kuni\s+\d+[\s-]*(?:sekundi|minuti)(?:ni|line|lise|t)?(?![\p{L}])/giu, x => x.slice(4))) && !/\d\s*(?:sekundil|minutil|sekundist|minutist)(?![\p{L}])/iu.test(t)) return n;
  if (/(?<![\p{L}])(?:half a minute|half.?minute|pool(?:e)? minuti)/iu.test(t)) return 30;
  if (/(?<![\p{L}])(?:a|one) minute and a half|(?<![\p{L}])poolteist minutit/iu.test(t)) return 90;
  if (/(?<![\p{L}])(?:(?:under|below|less than|at most|max(?:imum)?|within|in) (?:a|one) minute|(?:a|one)[\s-]minute[\s-](?:long |short |vertical )?(?:video|short|clip|version|edit|reel)|minutiline|minutilise|(?:alla|kuni|alla ühe|kuni ühe|ühe) minuti(?:ni|line|lise)?)(?![\p{L}])/iu.test(t)) return 60;
  return null;
}
// Do they ask for a cut into a clip of `secs` seconds? A plain "make a short" or "edit this" is no such thing.
export function asksCut(text, secs = KEEP_WHOLE) {
  const t = String(text || ''), rest = t.replace(NO_CUT, ' '), n = lengthIn(t);
  return n != null && n < secs * 0.92 || CUT.test(rest);
}
// …or say that nothing may be cut? ("ära lõika", "keep the full video")
export const forbidsCut = (text, secs = KEEP_WHOLE) => (new RegExp(NO_CUT.source, 'iu').test(String(text || '')) || wantsWhole(String(text || ''))) && !asksCut(text, secs);
// A later message that has to do with what is kept of the footage, loosely read: then the editor's new cut may be shorter.
export const aboutCut = (text, secs = KEEP_WHOLE) => asksCut(text, secs) || !forbidsCut(text, secs) && (wantsOwnCut(text) || /(?<![\p{L}])(?:sentence|section|part|bit|order|footage|laus|lõi[gk]|osa|järjekor|videolõi)/iu.test(text));
export const aboutPauses = text => /(?<![\p{L}])(?:paus|silen|gap|dead air|breath|tight|fast|quick|snapp|punch|pace|pacing|filler|u[mh]+s?(?![\p{L}])|short|clean|vaiku|tempo|kiire|lühe|tihenda|veni)/iu.test(String(text || '').replace(NO_CUT, ' '));

// Which of the offered shorts a message means. placed: a short is already being edited, so only a plain choice counts
// ("make short 2"), not a change that happens to hold a number ("scene 2 is too long").
const ORDER = ['first', 'second', 'third', 'fourth', 'fifth', 'esimene', 'teine', 'kolmas', 'neljas', 'viies'];
export function pickedShort(text, list, placed) {
  const t = String(text).trim().toLowerCase(), has = n => list.find(s => s.n === n) || null;
  const plain = t.match(/^(?:please\s+)?(?:make|do|edit|create|try|use|take|go with|now|tee)?\s*(?:me\s+)?(?:the\s+)?(?:(?:short|lühivideo|number|nr\.?|no\.?|#)\s*)?(\d|first|second|third|fourth|fifth|esimene|teine|kolmas|neljas|viies)(?:\s+(?:one|short|lühivideo))?(?:\s*(?:please|now))?\s*[.!]?$/);
  // "a short 3 minute video", "the first 10 seconds" and "the second half" choose none of them
  const loose = placed ? null : noLengths(t).match(/(?:\bshort|lühivideo|\bnumber|\bnr\.?|#)\s*(\d)\b/) || t.match(/\bthe (first|second|third|fourth|fifth)\b(?!\s+(?:\S+\s+)?(?:seconds?|minutes?|hours?|half|part|time)\b)/);
  const hit = (plain || loose)?.[1];
  if (hit) return has(ORDER.includes(hit) ? ORDER.indexOf(hit) % 5 + 1 : +hit);
  return list.find(s => s.title.length > 8 && t.includes(s.title.toLowerCase())) || null;
}

// ---------------------------------------------------------------- when each word is said
// Measured by the recogniser (seg.at), or estimated: words share the voiced part of the phrase by their length, and the
// end of a sentence or clause is put on the pause that is really there. runs: the voiced parts of the clip (media.speech)
// → { at: when each word starts, to: when it ends }
// The recogniser sometimes puts several words on one instant, often before the voice even starts: they get the least time
// a word takes, one after another, so none of them is lost. voice: when the voice starts.
function spread(at, words, voice, end) {
  const least = w => 0.05 + 0.018 * Math.min(8, w.length); if (!at.some((t, i) => i && t - at[i - 1] < 0.04)) return at;
  const out = [...at]; if (out.length > 1 && out[1] - out[0] < 0.04) out[0] = Math.max(out[0], Math.min(voice, end));
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], out[i - 1] + least(words[i - 1]));
  for (let i = out.length - 1, top = end - 0.05; i >= 0; i--) { out[i] = Math.min(out[i], top); top = out[i] - 0.03; } // and never past the end of the phrase
  return out;
}
export function wordTimes(seg, words, runs) {
  const on = (runs || []).map(([a, b]) => [Math.max(a, seg.start), Math.min(b, seg.end)]).filter(([a, b]) => b - a > 0.05);
  if (!on.length) on.push([seg.start, seg.end]);
  const at = seg.at?.length === words.length && spread(seg.at, words, on[0][0], seg.end);
  if (at) return { at, to: words.map((_, i) => { const t = at[i], next = at[i + 1] ?? seg.end, run = on.find(q => q[1] > t + 0.1); return run ? Math.min(next, Math.max(run[1], t)) : next; }) };
  const ends = []; let v = 0; for (const [a, b] of on) ends.push(v += b - a); // voiced time up to the end of each run
  const total = words.reduce((n, w) => n + w.length + 1, 0), edge = [0]; for (const w of words) edge.push(edge[edge.length - 1] + (w.length + 1) / total * v);
  const pins = [[0, 0]]; // [word, voiced time]
  for (let i = 1; i < words.length; i++) {
    if (!/[.,!?;:…]["'”’)]*$/.test(words[i - 1])) continue;
    const near = ends.slice(0, -1).filter((e, k) => on[k + 1][0] - on[k][1] >= 0.2 && Math.abs(e - edge[i]) < 0.8 && e > pins[pins.length - 1][1] + 0.1).sort((a, b) => Math.abs(a - edge[i]) - Math.abs(b - edge[i]))[0];
    if (near != null) pins.push([i, near]);
  }
  pins.push([words.length, v]);
  const voiced = i => { const k = pins.findIndex(p => p[0] >= i), b = pins[k], a = pins[k - 1]; return !a || b[0] === i ? b[1] : a[1] + (edge[i] - edge[a[0]]) / (edge[b[0]] - edge[a[0]] || 1) * (b[1] - a[1]); };
  const real = (x, start) => { let k = ends.findIndex(e => (start ? x < e - 1e-6 : x <= e + 1e-6)); if (k < 0) k = on.length - 1; return on[k][1] - (ends[k] - x); };
  return { at: words.map((_, i) => real(voiced(i), true)), to: words.map((_, i) => real(voiced(i + 1), false)) };
}
const plain = w => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
// Everything said in a clip, word by word, and its sentences: { start, end, from, to } (from, to: places in `words`)
export function sentencesOf(m) {
  const words = [], list = []; let from = 0;
  for (const s of spoken(m)) { const ws = String(s.text).split(/\s+/).filter(Boolean), t = wordTimes(s, ws, m.speech); ws.forEach((w, i) => words.push({ w, start: t.at[i], end: t.to[i] })); }
  words.forEach((x, i) => {
    if (i < words.length - 1 && !(/[.!?…]["'”’)]*$/.test(x.w) && !/^\d+\.$/.test(x.w))) return; // "12." is a date, not an end
    list.push({ start: words[from].start, end: x.end, from, to: i + 1 }); from = i + 1;
  });
  return { words, list };
}

// ---------------------------------------------------------------- a correction of what was heard
// The words `from` as a pattern. Between them may stand anything that is no letter, so a comma or the end of a phrase hides
// nothing. The end of a sentence may only when it is `loose`; in a title (`inside`) a new line stays where it is.
const STOP = /[.,;:!?…]+$/, EDGES = /^["“”„«‘(–—-]+|["“”«»’)–—.,;:!?…-]+$/g, safe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]");
function heardAs(from, loose, inside) {
  const ws = from.split(/\s+/).map(w => [w.replace(EDGES, ''), w.match(STOP)?.[0] || '']).filter(([w]) => w), gap = `[^\\p{L}\\p{N}${loose ? '' : '.!?…'}${inside ? '\\n' : ''}]+`;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${(ws.length ? ws : [[from, '']]).map(([w, end]) => safe(w) + (end ? `(?:${safe(end)})?` : '')).join(gap)}(?=$|[^\\p{L}\\p{N}])`, 'giu');
}
const pair = (from, to) => { from = String(from ?? '').trim(); to = String(to ?? '').trim(); const end = from.match(STOP)?.[0]; return end && end.length < from.length && to.length > end.length && to.endsWith(end) ? [from.slice(0, -end.length), to.slice(0, -end.length)] : [from, to]; };
const found = (re, text) => [...text.matchAll(re)].map(x => [x.index + x[1].length, x.index + x[0].length]);
const wordsOf = s => String(s.text ?? '').split(/\s+/).filter(Boolean);
// The same correction in a title or a graphic.
export function fixText(text, from, to) { [from, to] = pair(from, to); return text.toLowerCase().includes(to.toLowerCase()) ? text : text.replace(heardAs(from, false, true), (all, before) => before + to); }
// `from` becomes `to` wherever it is said, also where it runs over the end of a phrase into the next one (segs: the phrases of a
// transcript, changed in place). → how many times, or 0 with `there` when the words read like that already
export function fixWords(segs, from, to, runs) {
  [from, to] = pair(from, to); if (!from) return { hits: 0, there: false };
  const all = segs.map(s => wordsOf(s).join(' ')).join('\n'), right = to ? found(heardAs(to, true), all) : [], other = plain(from) !== plain(to); let at = [];
  for (const loose of [false, true]) if (!at.length) at = found(heardAs(from, loose), all).filter(([a, b]) => all.slice(a, b) !== to && !(other && right.some(([x, y]) => x <= a && y >= b)));
  for (const [a, b] of [...at].reverse()) replaceAt(segs, a, b, to, runs); // the last one first: the places before it stay right
  return { hits: at.length, there: right.length > 0 };
}
// Puts `to` in the place [a, b) of the phrases' text. A word that stays keeps its time, and new ones share the time of those they
// replace. Every phrase keeps its own time too, for the pause after it may have been cut out of the video.
function replaceAt(segs, a, b, to, runs) {
  const W = [], first = {}; let i = 0, off = 0, j; // W: the words of the phrases it touches, i up to j
  for (let n; a >= off + (n = wordsOf(segs[i]).join(' ').length); i++) off += n + 1;
  for (j = i; j < segs.length && off < b; j++) { const ws = wordsOf(segs[j]), t = wordTimes(segs[j], ws, runs); if (!ws.length) off++; ws.forEach((w, k) => { W.push({ w, seg: j, t: t.at[k], end: t.to[k], off }); first[j] ??= t.at[k]; off += w.length + 1; }); }
  const u = W.findIndex(x => x.off + x.w.length > a), v = W.filter(x => x.off < b).length - 1, old = W.slice(u, v + 1), share = (list, from, end) => { const all = list.reduce((n, x) => n + x.w.length + 1, 0); let run = 0; for (const x of list) { x.t = from + Math.max(0, end - from) * run / all; run += x.w.length + 1; } };
  const now = (old[0].w.slice(0, a - old[0].off) + to + old.at(-1).w.slice(b - old.at(-1).off)).split(/\s+/).filter(w => (to ? w : plain(w))).map(w => ({ w })), A = old.map(x => plain(x.w)), B = now.map(x => plain(x.w));
  // the words that are in both, in the same order; what is between two of them belongs together: [old words, new words]
  const L = [...A, 0].map(() => Array(B.length + 1).fill(0)), blocks = [];
  for (let x = A.length - 1; x >= 0; x--) for (let y = B.length - 1; y >= 0; y--) L[x][y] = A[x] && A[x] === B[y] ? L[x + 1][y + 1] + 1 : Math.max(L[x + 1][y], L[x][y + 1]);
  const add = (x, x1, y, y1) => { if (x1 - x === y1 - y) for (; x < x1; x++, y++) blocks.push([x, x + 1, y, y + 1]); else if (y1 > y && (x1 > x || !blocks.length)) blocks.push([x, x1, y, y1]); else if (y1 > y) blocks.at(-1)[3] = y1; };
  let x = 0, y = 0, x0 = 0, y0 = 0;
  while (x < A.length && y < B.length) { if (A[x] && A[x] === B[y]) { add(x0, x, y0, y); add(x, x + 1, y, y + 1); x0 = ++x; y0 = ++y; } else if (L[x + 1][y] >= L[x][y + 1]) x++; else y++; }
  add(x0, A.length, y0, B.length);
  if (blocks[1] && !blocks[0][1]) { blocks[1][2] = 0; blocks.shift(); } // new words before the first one that stays share its time
  for (const [x, x1, y, y1] of blocks) { const mine = now.slice(y, y1), was = old.slice(x, x1); share(mine, was[0].t, was.at(-1).end); mine.forEach((w, k) => { w.seg = was[Math.floor(k * was.length / mine.length)].seg; }); }
  for (let s = i; s < j - 1; s++) { // a phrase ends best after a comma, when one stands within two words of its end
    const at = now.findIndex(x => x.seg > s), p = at < 0 ? now.length : at, stop = q => q > 0 && q < now.length && /[.,;:!?…]["”’)]*$/.test(now[q - 1].w); if (!p || stop(p)) continue;
    const q = [p - 1, p + 1, p - 2, p + 2].find(stop); if (q) now.forEach((x, k) => { if (k >= q && k < p) x.seg = s + 1; else if (k >= p && k < q) x.seg = s; });
  }
  for (let s = j - 1; s >= i; s--) {
    const seg = segs[s], ws = [...W.slice(0, u), ...now, ...W.slice(v + 1)].filter(x => x.seg === s); if (!ws.length) { segs.splice(s, 1); continue; }
    // a word that came over from the phrase before or after shares the time of the one it stands beside now
    const from = ws.findIndex(x => x.t >= seg.start - 0.01 && x.t < seg.end), to = ws.filter(x => x.t < seg.end).length;
    if (from < 0) share(ws, seg.start, seg.end); else { if (to < ws.length) share(ws.slice(to - 1), ws[to - 1].t, seg.end); if (from) share(ws.slice(0, from + 1), ws[from].t, ws[from + 1]?.t ?? seg.end); }
    if (s > i && ws[0].t > first[s] + 0.01) seg.start = +ws[0].t.toFixed(3); // its first words went to the phrase before
    if (seg.at?.length === wordsOf(seg).length) seg.at = ws.map(x => +x.t.toFixed(3));
    seg.text = ws.map(x => x.w).join(' ');
  }
}

// ---------------------------------------------------------------- cutting
// A cut that starts or stops in the middle of a sentence gets the whole sentence. What stays out: a word or two of
// lead-in, and a false start (words that are said again right after, or were said just before).
export function wholeSentences(ranges, mediaOf, max = 0) {
  const talk = new Map(), of = id => { if (!talk.has(id)) talk.set(id, sentencesOf(mediaOf(id))); return talk.get(id); };
  const more = ranges.map(() => 0), fit = grown => { // grown: which ranges may get longer; the others lose their broken sentence instead
    const out = [], used = [];
    ranges.forEach((r, n) => {
      const grow = grown[n];
      const { words, list } = of(r.id); if (!list.length) { out.push({ ...r }); return; }
      const inside = t => list.find(s => s.start < t - 0.3 && s.end > t + 0.3), idx = t => { const i = words.findIndex(w => (w.start + w.end) / 2 >= t); return i < 0 ? words.length : i; };
      const again = (a, b) => { // the words between a and b may go
        const gone = words.slice(a, b).map(x => plain(x.w)).filter(Boolean); if (gone.length <= 2) return true;
        const near = new Set([...words.slice(Math.max(0, a - 12), a), ...words.slice(b, b + 12)].map(x => plain(x.w)));
        return words[b - 1].end - words[a].start <= 4 && gone.filter(w => near.has(w)).length >= gone.length / 2;
      };
      let { start, end } = r; const prev = ranges[n - 1], next = ranges[n + 1];
      const s = inside(start), e = inside(end);
      if (s) {
        const i = idx(start), joins = prev?.id === r.id && prev.end > s.start && prev.end <= start + 0.05;
        if (joins ? !again(idx(prev.end), i) : !again(s.from, i)) start = grow || s === e ? Math.max(s.start - 0.08, words[s.from - 1]?.end ?? 0) : s.end + 0.02;
      }
      if (e) {
        const i = idx(end), joins = next?.id === r.id && next.start < e.end && next.start >= end - 0.05;
        if (!(joins && again(i, idx(next.start))) && !(i >= e.to)) end = grow && i - e.from > 2 || s === e ? Math.min(e.end + 0.12, words[e.to]?.start ?? 1e9) : e.start - 0.05;
      }
      more[n] = end - start - len(r);
      // nothing is heard twice
      let parts = [{ ...r, start: Math.max(0, start), end }];
      for (const u of used.filter(u => u.id === r.id)) parts = parts.flatMap(q => (u.end <= q.start || u.start >= q.end ? [q] : [{ ...q, end: u.start }, { ...q, start: u.end }]));
      parts = parts.filter(q => len(q) > 0.3 || len(q) >= len(r));
      for (const q of parts) { used.push(q); const l = out[out.length - 1]; if (l && l.id === q.id && q.start >= l.start && q.start <= l.end + 0.05) l.end = Math.max(l.end, q.end); else out.push({ ...q }); }
    });
    return out;
  };
  const grown = ranges.map(() => true); let out = fit(grown);
  while (max && lasts(out, mediaOf) > max + 0.5 && grown.includes(true)) { const n = more.reduce((b, x, i) => (grown[i] && (b < 0 || x > more[b]) ? i : b), -1); grown[n] = false; out = fit(grown); }
  return out.length && lasts(out, mediaOf) >= Math.min(max || 1e9, lasts(ranges, mediaOf)) * 0.6 ? out : ranges; // no room for whole sentences
}
// A clip that is short already is the user's own take: if the cut dropped a lot of it, it comes back, except for short
// stretches in between (a repeat, a false start). Ranges that change the order are a choice, and stay.
export function wholeTake(ranges, m, mediaOf) {
  const { words } = sentencesOf(m); if (!words.length || ranges.some((r, i) => r.id !== m.id || (i && r.start < ranges[i - 1].start))) return ranges;
  const all = [{ ...ranges[0], start: Math.max(0, words[0].start - 0.1), end: Math.min(m.duration, words[words.length - 1].end + 0.15) }];
  return lasts(ranges, mediaOf) >= lasts(all, mediaOf) * 0.75 ? ranges : wholeMoment(all, ranges);
}
// The parts of a range that hold speech: pauses over ~0.45 s go, with a short breath kept around the words.
export function tightened(r, runs) {
  const said = (runs || []).filter(([a, b]) => b > r.start && a < r.end);
  if (!said.length) return [r];
  const parts = [];
  for (const [a, b] of said) {
    const s = Math.max(r.start, a - 0.1), e = Math.min(r.end, b + 0.14), last = parts[parts.length - 1];
    if (last && s - last.end < 0.16) last.end = Math.max(last.end, e); else parts.push({ ...r, start: s, end: e });
  }
  return parts.filter(x => len(x) >= 0.25);
}
// How long ranges last on the timeline. mediaOf: id → media item
export const lasts = (ranges, mediaOf, tight = true) => ranges.reduce((n, r) => n + (tight ? sum(tightened(r, mediaOf(r.id)?.speech)) : len(r)), 0);
// Ranges that last at most `max` seconds: whole ranges first, then the last one ends where a sentence does.
export function capRanges(ranges, max, mediaOf, tight = true) {
  if (lasts(ranges, mediaOf, tight) <= max + 0.5) return ranges;
  const last = ranges[ranges.length - 1], room = max - lasts([last], mediaOf, tight);
  if (ranges.length > 1 && last.part === 'closing' && room >= max * 0.35) return [...capRanges(ranges.slice(0, -1), room - 0.5, mediaOf, tight), last]; // the point gets shorter, not the closing
  const out = []; let used = 0;
  for (const r of ranges) {
    const d = lasts([r], mediaOf, tight);
    if (used + d <= max) { out.push(r); used += d; continue; }
    const fits = spoken(mediaOf(r.id)).filter(s => s.end > r.start + 1 && s.end < r.end)
      .map(s => ({ s, cut: { ...r, end: Math.min(r.end, s.end + 0.1) } })).filter(x => used + lasts([x.cut], mediaOf, tight) <= max);
    const full = fits.filter(x => /[.!?…]["'”’)]*$/.test(x.s.text.trim()) && used + lasts([x.cut], mediaOf, tight) >= max * 0.6).pop();
    if (full || fits.length) out.push((full || fits[fits.length - 1]).cut);
    else if (used < max * 0.5) out.push({ ...r, end: r.start + (max - used) }); // no phrase ends in time
    break;
  }
  return out;
}
// The part of `ranges` that lies inside `inside` (both of one clip), in the order of `ranges`.
export function within(ranges, inside) {
  return ranges.flatMap(r => inside.map(k => ({ ...r, ...(k.part ? { part: k.part } : {}), start: Math.max(r.start, k.start), end: Math.min(r.end, k.end) })).filter(x => len(x) >= 0.4));
}
export function merged(ranges, gap = 0) {
  const out = [];
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) { const l = out[out.length - 1]; if (l && r.start <= l.end + gap) l.end = Math.max(l.end, r.end); else out.push({ ...r }); }
  return out;
}
// The chosen moment as it is cut: all of it, from its first word to its last, because its beginning explains the rest.
// Of what the editor left out (own = what it kept) only short stretches inside stay out: a repeat, a false start, an aside.
// The hook and the closing stay as they were chosen, and so do the first and the last words of the point.
export function wholeMoment(moment, own) {
  const kept = merged(own, 0.05), gaps = [];
  moment.forEach((r, i) => {
    if (r.part === 'hook' || r.part === 'closing') return;
    const first = i === 0 || moment[i - 1].part === 'hook', last = i === moment.length - 1 || moment[i + 1].part === 'closing'; let at = r.start;
    for (const k of [...kept.filter(x => x.end > r.start && x.start < r.end), { start: r.end, end: r.end }]) {
      const g = { i, start: at, end: Math.min(k.start, r.end) };
      if (len(g) > 0.3 && !(first && g.start <= r.start) && !(last && g.end >= r.end)) gaps.push(g);
      at = Math.max(at, k.end);
    }
  });
  let room = sum(moment) * 0.25; const out = [];
  for (const g of gaps.sort((a, b) => len(a) - len(b))) if (len(g) <= 8 && len(g) <= room) { out.push(g); room -= len(g); }
  return moment.flatMap((r, i) => {
    const parts = []; let at = r.start;
    for (const g of out.filter(x => x.i === i).sort((a, b) => a.start - b.start)) { parts.push({ ...r, start: at, end: g.start }); at = g.end; }
    return [...parts, { ...r, start: at }].filter(x => len(x) >= 0.25);
  });
}
// A chosen moment that only has to be shorter: the editor shortens the point, and the hook and the closing stay as they were chosen.
export const withEnds = (moment, own) => (moment[0]?.part === 'hook' ? [...moment.filter(r => r.part === 'hook'), ...own.filter(r => r.part === 'point'), ...moment.filter(r => r.part === 'closing')] : own);
// The message asks for a cut of its own ("make short 2, but only 20 seconds", "without the part about the bank").
export const wantsOwnCut = (text, title = '') => { const t = String(text).replace(title, ' '); return wantedSeconds(t) != null || /\b(only|just|without|except|shorter|shorten|trim|cut|skip|leave out|drop|start (at|with|from)|end (at|with)|ainult|ilma|lühem\w*|välja)\b|(^|\s)(lõika|lühenda|kärbi|jäta välja|alusta|lõpeta)(?=\s|$)/i.test(t); };
export const phrasesIn = (m, ranges) => spoken(m).filter(s => ranges.some(r => Math.min(s.end, r.end) - Math.max(s.start, r.start) >= Math.min(0.3, (s.end - s.start) / 2)));

// ---------------------------------------------------------------- the search
export const howMany = m => Math.max(1, Math.min(HOW_MANY, Math.floor(m.duration / 45)));
export const findPrompt = (max, many = HOW_MANY) => `You find the shorts inside a long recording. You get everything that is said in it, as numbered phrases: "number|second it starts|words". Read ALL of it, to the last phrase, then choose the ${many === 1 ? 'moment that works' : `${many} moments that work`} best as ${many === 1 ? 'a vertical short' : 'separate vertical shorts'} for people who have never heard of the speaker.${many === 1 ? '' : ` Fewer if the recording does not hold ${many} good ones; never the same moment twice; look in every part of the recording, not only its beginning.`}

Every short has the three parts that keep people watching on social media. ALWAYS all three, heard in this order:
1. "hook": the line that makes a stranger stop, one or two whole sentences, 1 to ${Math.max(3, Math.min(8, Math.round(max * 0.25)))} seconds: a claim, a number, a question, a tension, the surprising end of the story. Nothing is heard before it, so it must be understood by itself. Never a greeting, housekeeping, "so, as I said" or a half sentence. If the moment does not begin with such a line, take the strongest one from later in it, or from elsewhere in the recording when it is about the same thing, and it is heard first. It is not heard a second time: the point must still make sense where it was taken out, or choose another line.
2. "point": ONE point, story or piece of advice that gives what the hook promised, complete without the rest of the recording. It begins where the explanation or the story begins, not by saying the hook again.
3. "closing": the line it ends on, one or two whole sentences, 1 to ${Math.max(3, Math.min(10, Math.round(max * 0.3)))} seconds: the payoff, the lesson, the answer to the hook, or what the viewer is asked to do. Never a line that opens something new or trails off.
A moment without a line for each of the three is not a short: choose another one.

Also:
- What "it", "this", "he" or "that" stands for is said in the short, before it is needed.
- The full stops are the machine's guess: read the next phrase too, and include it when it finishes the thought.
- It lasts ${Math.round(max * 0.5)}–${max} seconds, NEVER over ${max}. Check it: for each stretch the second its last phrase ends minus the second its first phrase starts, added up over the hook, the point and the closing.
- The point is one stretch of phrases, or 2–3 stretches when leaving out what is between them makes it better. They play in the order you give them. Never join stretches so that the meaning changes. No phrase is used twice.
If the request names a subject, a person or a kind of moment, only choose moments that fit it.
The transcript was made by a machine and may hold misheard words: judge by the sense.

Best one first. "title": at most 7 words, in the language of the recording, true to what is said. "why": at most 14 words, in the language of the request, on why people would watch it.
Answer with "reply": "" and "ops" = exactly one operation: {"op": "shorts", "args": {"items": [{"title": "…", "why": "…", "hook": [57, 58], "point": [[41, 52], [59, 63]], "closing": [64, 66]}]}} where [41, 52] means phrases 41 to 52, both included.`;
export const findRequest = (m, text) => `Request: ${text}\n\nThe recording “${m.name}” is ${Math.round(m.duration)} seconds long.\n\n${spoken(m).map((s, i) => `${i + 1}|${Math.round(s.start)}|${s.text}`).join('\n')}`;

// What came back, as shorts that can really be cut: [{ n, title, why, hook, at, secs, ranges: [{ id, start, end, part }] }]
// hook: the words it opens with. A part the answer left out is taken from the point: its first phrase, its last phrase.
export function readShorts(ops, m, max, many = HOW_MANY) {
  const items = (ops || []).find(o => o.op === 'shorts')?.items, segs = spoken(m), of = () => m, out = []; let spare = null;
  const pair = x => { if (Array.isArray(x?.[0])) x = x[0]; const a = Math.round(+x?.[0]), b = Math.min(segs.length, Math.round(+x?.[1])); return a >= 1 && b >= a ? [a, b] : null; };
  const list = x => (Array.isArray(x) ? (Array.isArray(x[0]) ? x : [x]) : []).map(pair).filter(Boolean);
  const less = (parts, [a, b]) => parts.flatMap(([x, y]) => (b < x || a > y ? [[x, y]] : [[x, a - 1], [b + 1, y]].filter(q => q[1] >= q[0])));
  for (const it of Array.isArray(items) ? items : []) {
    if (!String(it?.title || '').trim()) continue;
    let hook = pair(it.hook), closing = pair(it.closing), point = list(it.point ?? it.parts).reduce((all, q) => [...all, ...all.reduce(less, [q])], []); // no phrase twice
    if (hook && closing && closing[0] <= hook[1] && closing[1] >= hook[0]) closing = null;
    for (const q of [hook, closing]) if (q) point = less(point, q);
    if (!hook && point.length) { hook = [point[0][0], point[0][0]]; point = less(point, hook); }
    if (!closing && point.length) { const y = point[point.length - 1][1]; closing = [y, y]; point = less(point, closing); }
    if (!hook || !closing || !point.length) continue;
    // a little air around each part, never a piece of the phrase next to it; parts that follow on from each other touch
    const all = [[...hook, 'hook'], ...point.map(q => [...q, 'point']), [...closing, 'closing']], seam = b => (segs[b - 1].end + segs[b].start) / 2, from = a => Math.max(0, segs[a - 1].start - 0.1, a > 1 ? seam(a - 1) : 0), to = b => Math.min(m.duration, segs[b - 1].end + 0.15, segs[b] ? seam(b) : 1e9);
    let ranges = all.map(([a, b, part], i) => ({ id: m.id, start: +(all[i - 1]?.[1] === a - 1 ? seam(a - 1) : from(a)).toFixed(2), end: +(all[i + 1]?.[0] === b + 1 ? seam(b) : to(b)).toFixed(2), part }));
    ranges = capRanges(ranges, max, of);
    const secs = lasts(ranges, of);
    if (secs < Math.min(8, max * 0.4)) continue;
    if (out.some(o => sum(ranges.flatMap(r => within([r], o.ranges))) > 0.5 * Math.min(sum(ranges), sum(o.ranges)))) continue; // the same moment again
    const found = { n: out.length + 1, title: String(it.title).replace(/\*/g, '').trim().slice(0, 80), why: String(it.why || '').trim().slice(0, 140), hook: segs.slice(hook[0] - 1, hook[1]).map(x => x.text.trim()).join(' ').slice(0, 160), at: (ranges[1] && ranges[0].end !== ranges[1].start ? ranges[1] : ranges[0]).start, // a hook from elsewhere is not where the moment is
       secs: Math.round(secs), ranges };
    if (!ranges.some(r => r.part === 'point') || ranges[ranges.length - 1].part !== 'closing') { spare ||= found; continue; } // no room for all three parts
    out.push(found); if (out.length === many) break;
  }
  return out.length || !spare ? out : [{ ...spare, n: 1 }];
}
// What is missing in a cut that should have the three parts, for the reviewer (js/ai.js qaCut)
export function shapeFaults(ranges) {
  const out = [], is = k => ranges.filter(r => r.part === k);
  if (ranges[0]?.part !== 'hook') out.push(is('hook').length ? 'The hook is not the first thing heard.' : 'No part is marked as the hook.');
  if (!is('point').length) out.push('No part is marked as the point.');
  if (ranges[ranges.length - 1]?.part !== 'closing') out.push(is('closing').length ? 'The closing is not the last thing heard.' : 'No part is marked as the closing.');
  if (sum(is('hook')) > 12) out.push(`The hook lasts ${sum(is('hook')).toFixed(1)} s: that is too long for a hook.`);
  return out;
}
