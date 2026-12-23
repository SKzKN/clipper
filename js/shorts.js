// Long clips become shorts. The whole transcript is read once, by one cheap request that picks the best moments;
// after that every step (correcting the words, cutting, graphics, checks) only sees the moment the user chose.
// Nothing here talks to the network, the page or the store: js/ai.js does that.
export const LONG = 180;     // a clip longer than this many seconds is searched for shorts first
export const SHORT_MAX = 60; // a short is never longer, unless the user asks for a longer one
const HOW_MANY = 5;

const spoken = m => m?.transcript?.status === 'done' && m.transcript.segments?.length ? m.transcript.segments : [];
export const isLong = m => m?.type === 'video' && m.duration > LONG && spoken(m).length >= 8;
const len = r => r.end - r.start, sum = rs => rs.reduce((n, r) => n + len(r), 0);

// ---------------------------------------------------------------- what the user asks for
// "a 90 second video" → 90. How long the clip itself is ("my 60 minute podcast") doesn't count.
export function wantedSeconds(text) {
  const re = /(\d+(?:[.,]\d+)?)[\s-]*(seconds?|secs?|sekundi\w*|s|minutes?|mins?|minuti\w*)(?![\p{L}])/giu;
  for (const x of String(text).matchAll(re)) {
    const before = text.slice(Math.max(0, x.index - 24), x.index).toLowerCase(), after = text.slice(x.index + x[0].length, x.index + x[0].length + 24).toLowerCase();
    if (/\b(my|this|our|the|from|of|first|last|minu|meie|selle\w*)\s+(\w+\s+)?$/.test(before) || /^[\s-]*(long\s+)?(podcast|interview|talk|recording|clip|footage|webinar|lecture|stream|episode|klip\w*|salvestus\w*)/.test(after)) continue;
    const n = parseFloat(x[1].replace(',', '.')) * (/^m/i.test(x[2]) ? 60 : 1);
    if (n >= 5 && n <= 1200) return n;
  }
  return null;
}
export const wantsWhole = text => /\b(full|whole|entire|original|complete)[\s-]+(length|video|clip|thing|recording|talk|podcast|interview|episode|footage)\b|\bfull[\s-]?length\b|\b(don.?t|do not|without) (cut|shorten|trim)|\bkeep (it all|all of it|everything|it long)\b|\b(kogu|terve) (video|klip|pikkus|salvestus)|täispik/i.test(text)
  && !/\b(from|of|out of|through) (the |my |this )?(full|whole|entire|complete)\b/i.test(text) && (!/\bshorts?\b/i.test(text) || /\b(keep|full[\s-]?length|don.?t|do not)\b/i.test(text));
export const wantsSearch = text => /\b(find|search|look for|suggest|pick)\b[^.]*\b(short|moment|part|clip|idea|highlight|one)s?\b|\bnew (shorts|moments|ideas)\b/i.test(text);
export const wantsList = text => wantsSearch(text) || /\b(another|other|more|next|different|second)\s+(\w+\s+)?(shorts?|moments?)\b|\b(show|list)\b[^.]*\b(shorts|moments)\b|\ball (of )?(them|the shorts|five|5)\b/i.test(text);

// Which of the offered shorts a message means. placed: a short is already being edited, so only a plain choice counts
// ("make short 2"), not a change that happens to hold a number ("scene 2 is too long").
const ORDER = ['first', 'second', 'third', 'fourth', 'fifth'];
export function pickedShort(text, list, placed) {
  const t = String(text).trim().toLowerCase(), has = n => list.find(s => s.n === n) || null;
  const plain = t.match(/^(?:please\s+)?(?:make|do|edit|create|try|use|take|go with|now|tee)?\s*(?:me\s+)?(?:the\s+)?(?:(?:short|number|nr\.?|no\.?|#)\s*)?(\d|first|second|third|fourth|fifth)(?:\s+(?:one|short))?(?:\s*(?:please|now))?\s*[.!]?$/);
  const loose = placed ? null : t.match(/(?:\bshort|\bnumber|\bnr\.?|#)\s*(\d)\b/) || t.match(/\bthe (first|second|third|fourth|fifth)\b/);
  const hit = (plain || loose)?.[1];
  if (hit) return has(ORDER.includes(hit) ? ORDER.indexOf(hit) + 1 : +hit);
  return list.find(s => s.title.length > 8 && t.includes(s.title.toLowerCase())) || null;
}

// ---------------------------------------------------------------- cutting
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
  return ranges.flatMap(r => inside.map(k => ({ ...r, start: Math.max(r.start, k.start), end: Math.min(r.end, k.end) })).filter(x => len(x) >= 0.4));
}
export function merged(ranges, gap = 0) {
  const out = [];
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) { const l = out[out.length - 1]; if (l && r.start <= l.end + gap) l.end = Math.max(l.end, r.end); else out.push({ ...r }); }
  return out;
}
// The chosen moment as it is cut: all of it, from its first word to its last, because its beginning explains the rest.
// Of what the editor left out (own = what it kept) only short stretches inside stay out: a repeat, a false start, an aside.
export function wholeMoment(moment, own) {
  const kept = merged(own, 0.05), gaps = [];
  moment.forEach((r, i) => {
    let at = r.start;
    for (const k of [...kept.filter(x => x.end > r.start && x.start < r.end), { start: r.end, end: r.end }]) {
      const g = { i, start: at, end: Math.min(k.start, r.end) };
      if (len(g) > 0.3 && !(i === 0 && g.start <= r.start) && !(i === moment.length - 1 && g.end >= r.end)) gaps.push(g);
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
// The message asks for a cut of its own ("make short 2, but only 20 seconds", "without the part about the bank").
export const wantsOwnCut = (text, title = '') => { const t = String(text).replace(title, ' '); return wantedSeconds(t) != null || /\b(only|just|without|except|shorter|shorten|trim|cut|skip|leave out|drop|start (at|with|from)|end (at|with)|ainult|ilma|lühem\w*|välja)\b/i.test(t); };
export const phrasesIn = (m, ranges) => spoken(m).filter(s => ranges.some(r => Math.min(s.end, r.end) - Math.max(s.start, r.start) >= Math.min(0.3, (s.end - s.start) / 2)));

// ---------------------------------------------------------------- the search
export const findPrompt = max => `You find the shorts inside a long recording. You get everything that is said in it, as numbered phrases: "number|second it starts|words". Read ALL of it, to the last phrase, then choose the ${HOW_MANY} moments that work best as separate vertical shorts for people who have never heard of the speaker. Fewer if the recording does not hold ${HOW_MANY} good ones; never the same moment twice; look in every part of the recording, not only its beginning.

A good short:
- makes ONE point, story or piece of advice, and is complete without the rest of the recording: hook, substance, payoff;
- holds everything needed to understand it: what "it", "this" or "that" stands for is said in the short;
- opens on a line that makes a stranger stop: a claim, a number, a question, a tension. Not a greeting, housekeeping or "so, as I said";
- ends on the last word of a sentence that lands. The full stops are the machine's guess: read the next phrase too, and include it when it finishes the thought;
- lasts ${Math.round(max * 0.5)}–${max} seconds, NEVER over ${max}. Check it: the second its last phrase ends minus the second its first phrase starts, added up over its parts.
A short is one stretch of phrases, or 2–3 stretches ("parts") when leaving out what is between them makes it better. The parts play in the order you give them. Never join parts so that the meaning changes.
If the request names a subject, a person or a kind of moment, only choose moments that fit it.
The transcript was made by a machine and may hold misheard words: judge by the sense.

Best one first. "title": at most 7 words, in the language of the recording, true to what is said. "why": at most 14 words, in the language of the request, on why people would watch it.
Answer with "reply": "" and "ops" = exactly one operation: {"op": "shorts", "args": {"items": [{"title": "…", "why": "…", "parts": [[41, 58], [63, 66]]}]}} where [41, 58] means phrases 41 to 58, both included.`;
export const findRequest = (m, text) => `Request: ${text}\n\nThe recording “${m.name}” is ${Math.round(m.duration)} seconds long.\n\n${spoken(m).map((s, i) => `${i + 1}|${Math.round(s.start)}|${s.text}`).join('\n')}`;

// What came back, as shorts that can really be cut: [{ n, title, why, at, secs, ranges: [{ id, start, end }] }]
export function readShorts(ops, m, max) {
  const items = (ops || []).find(o => o.op === 'shorts')?.items, segs = spoken(m), of = () => m, out = [];
  for (const it of Array.isArray(items) ? items : []) {
    let ranges = (Array.isArray(it?.parts) ? it.parts : []).map(x => {
      const a = Math.round(+x?.[0]), b = Math.round(+x?.[1]);
      return a >= 1 && b >= a && segs[a - 1] ? { id: m.id, start: +Math.max(0, segs[a - 1].start - 0.1).toFixed(2), end: +Math.min(m.duration, segs[Math.min(b, segs.length) - 1].end + 0.15).toFixed(2) } : null;
    }).filter(Boolean);
    ranges = ranges.filter((r, i) => !ranges.slice(0, i).some(q => Math.min(q.end, r.end) - Math.max(q.start, r.start) > 0.5));
    if (!ranges.length || !String(it.title || '').trim()) continue;
    ranges = capRanges(ranges, max, of);
    const secs = lasts(ranges, of);
    if (secs < Math.min(8, max * 0.4)) continue;
    if (out.some(o => sum(ranges.flatMap(r => within([r], o.ranges))) > 0.5 * Math.min(sum(ranges), sum(o.ranges)))) continue; // the same moment again
    out.push({ n: out.length + 1, title: String(it.title).replace(/\*/g, '').trim().slice(0, 80), why: String(it.why || '').trim().slice(0, 140), at: ranges[0].start, secs: Math.round(secs), ranges });
    if (out.length === HOW_MANY) break;
  }
  return out;
}
