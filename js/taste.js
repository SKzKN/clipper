// What one person likes, learned while they work, so that their next videos lean that way without being told:
//   · the look of every video they export or send on to an editor (an export says "this one is good"), and
//   · what they say in the chat about the look, the movement, the letters, the colours (the op `taste`, js/ai.js).
// It is kept on this device and in their account, in a small file next to their clips, and shown in AI settings, where they can
// take things out. What belongs to a brand is only used for that brand: one client's taste is not another's.
import { bus } from './util.js';
import { cloudHooks, STYLES } from './store.js';

const KEY = who => 'zhorts.taste.' + who, me = () => cloudHooks.uid() || 'local';
const LOOKS = 8, SAYS = 30, CODES = 3; // how much is kept; of the code of a movement they liked only the newest few
const empty = () => ({ items: [], gone: {} });
const read = who => { try { const f = JSON.parse(localStorage.getItem(KEY(who))); return Array.isArray(f?.items) ? { items: f.items, gone: f.gone || {} } : empty(); } catch { return empty(); } };
const write = (who, f) => { try { localStorage.setItem(KEY(who), JSON.stringify(f)); return true; } catch (e) { console.warn('taste not saved', e.message); return false; } };
// Two copies merge by the newest entry, so no device can wipe what another one learned.
export function mergeTaste(a, b) {
  const gone = { ...a.gone }, byId = new Map();
  for (const [id, t] of Object.entries(b.gone || {})) gone[id] = Math.max(gone[id] || 0, t);
  for (const x of [...a.items, ...(b.items || [])]) if (x?.id && !((byId.get(x.id)?.at || 0) >= (x.at || 0) && byId.has(x.id))) byId.set(x.id, x);
  const all = [...byId.values()].filter(x => (x.at || 0) > (gone[x.id] || 0)).sort((x, y) => y.at - x.at || (x.id < y.id ? -1 : 1));
  let looks = 0, says = 0, codes = 0;
  const items = all.filter(x => (x.kind === 'look' ? ++looks <= LOOKS : ++says <= SAYS)).map(x => { if (!x.code || ++codes <= CODES) return x; const { code, ...rest } = x; return rest; });
  return { items, gone: Object.fromEntries(Object.entries(gone).sort((x, y) => y[1] - x[1]).slice(0, 60)) };
}
export const listTaste = () => read(me()).items;

let syncing = Promise.resolve();
// Bring this device and the account together: after signing in, and after everything learned.
export function syncTaste() {
  syncing = syncing.then(async () => {
    const who = me(); if (who === 'local' || !cloudHooks.tasteFile) return;
    const draft = read('local'); if (draft.items.length && write(who, mergeTaste(read(who), draft))) localStorage.removeItem(KEY('local')); // learned before signing in
    try {
      const cloud = await cloudHooks.tasteFile.read(); if (me() !== who) return;
      const all = mergeTaste(read(who), cloud || empty()); if (JSON.stringify(all) !== JSON.stringify(read(who))) write(who, all);
      if ((all.items.length || Object.keys(all.gone).length) && JSON.stringify(all) !== JSON.stringify(cloud)) await cloudHooks.tasteFile.write(all);
    } catch (e) { console.warn('taste not synced', e.message || e); } // it stays on this device and goes up next time
  });
  return syncing;
}
function put(items, gone = {}) { if (!items.length && !Object.keys(gone).length) return; write(me(), mergeTaste(read(me()), { items, gone })); bus.emit('taste'); syncTaste(); }
export const forgetTaste = ids => put([], Object.fromEntries(ids.map(id => [id, Date.now()])));

// ---------------------------------------------------------------- learning
const cut = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n), brandOf = p => p.brand?.id || '';
const drawnIn = p => p.clips.filter(c => c.type === 'graphic' && c.graphic?.draw?.type === 'code' && !c.disabled).sort((a, b) => a.start - b.start);
const hash = s => { let h = 5381; for (const ch of s) h = (h * 33 ^ ch.codePointAt(0)) >>> 0; return h.toString(36); };
// A video they finished: how it looks and what moves in it, in words.
export function learnExport(p) {
  const drawn = drawnIn(p), ready = p.clips.filter(c => ['graphic', 'scene'].includes(c.type) && !c.disabled && !drawn.includes(c)), kit = p.kit || STYLES[p.settings.style]?.kit || {}, c = kit.colors || {};
  if (!drawn.length && !ready.length) return; // only footage and subtitles: that says nothing about a design
  const ideas = [...new Set(drawn.map(x => cut(x.graphic.draw.idea, 220)).filter(Boolean))].slice(0, 3), kinds = [...new Set(ready.map(x => x.graphic?.draw?.type || x.graphic?.kind || 'full-screen page'))].slice(0, 6);
  put([{ id: 'x_' + p.id, kind: 'look', at: Date.now(), brand: brandOf(p), video: cut(p.name, 60), name: cut(kit.name || STYLES[p.settings.style]?.name, 40), drawn: drawn.length > 0, about: cut(kit.mood, 160), world: cut(kit.direction, 400), moves: drawn.length ? ideas : kinds,
    colors: Object.fromEntries(['bg', 'ink', 'accent'].filter(k => c[k]).map(k => [k, c[k]])), fonts: [...new Set([kit.fonts?.head, kit.fonts?.body].filter(Boolean))], captions: p.settings.captions?.on ? p.settings.captions.style : 'none' }]);
}
// What they said, as the editor understood it: ops `taste` { like, avoid, forget, at }
export function learnSaid(p, ops) {
  const items = [], gone = {}, list = v => [].concat(v ?? []).filter(x => typeof x === 'string').map(x => cut(x, 200)).filter(x => x.length > 3).slice(0, 4), have = listTaste();
  for (const o of ops || []) {
    if (o?.op !== 'taste') continue;
    for (const t of list(o.forget)) for (const x of have) if (x.kind === 'say' && x.text.toLowerCase() === t.toLowerCase()) gone[x.id] = Date.now();
    const at = o.at == null ? NaN : +o.at, on = isFinite(at) ? drawnIn(p).find(c => c.start <= at && c.start + c.duration > at) : null, code = on?.graphic.draw.code;
    for (const [k, like] of [['like', true], ['avoid', false]]) list(o[k]).forEach((text, i) => { const id = 's_' + hash(`${like} ${brandOf(p)} ${text.toLowerCase()}`), old = have.find(x => x.id === id); items.push({ ...old, id, kind: 'say', at: (old?.at || Date.now()) + 1, brand: brandOf(p), like, text, ...(like && !i && code && code.length < 9000 ? { code } : {}) }); });
  }
  if (items.length || Object.keys(gone).length) put(items, gone);
}

// ---------------------------------------------------------------- using it
// → { likes, avoids, looks } for this project, newest first. until: only what was known then (work that is taken up again asks the same question)
function tasteFor(p, until = Infinity) {
  const mine = listTaste().filter(x => (x.brand || '') === brandOf(p) && x.at < until), says = mine.filter(x => x.kind === 'say');
  return { likes: says.filter(x => x.like).slice(0, 8), avoids: says.filter(x => !x.like).slice(0, 8), looks: mine.filter(x => x.kind === 'look' && x.id !== 'x_' + p.id).slice(0, 3) };
}
const quoted = l => l.map(x => `“${x.text}”`).join('; ');
const said = t => [t.likes.length && `They said they like: ${quoted(t.likes)}.`, t.avoids.length && `They said they don't like: ${quoted(t.avoids)}. Keep that out.`].filter(Boolean).join(' ');
// for the editor: what it chooses itself (subtitles, pace, kinds of graphics), and what is known already
export function tasteForEditor(p, until) {
  const t = tasteFor(p, until), caps = t.looks.map(x => x.captions).filter(Boolean), same = caps.length > 1 && caps.every(c => c === caps[0]) ? caps[0] : ''; if (!t.likes.length && !t.avoids.length && !t.looks.length) return '';
  return `\n\nThis client's taste, learned from their earlier videos. Follow it where the request leaves something open; what they ask for now always comes first. ${said(t)}${t.looks.length ? ` Looks of videos they finished: ${t.looks.map(x => `“${x.name}”${x.about ? ` (${x.about})` : ''}`).join('; ')}.` : ''}${same ? ` Subtitles in them: ${same === 'none' ? 'none' : `style "${same}"`}.` : ''}`;
}
// for every designer: one or two sentences
export function tasteInShort(p, until) { const t = tasteFor(p, until), s = said(t); return s && `This client's taste (what they ask for now comes first): ${s}`; }
// for the one who invents the look: what they liked, and how it moved
export function tasteInFull(p, until) {
  const t = tasteFor(p, until), moved = t.likes.find(x => x.code); if (!t.looks.length && !moved) return '';
  return [`What this client likes, seen in videos they finished. Lean this one that way, so that they recognise their taste: the same kind of movement, material, letters and treatment of the footage. The idea and the picture are still new and grow out of the words of THIS video: never show an earlier picture, its words or its composition again.`,
    ...t.looks.map((x, i) => `${i + 1}. “${x.name}”: ${[x.about, x.world].filter(Boolean).map(t => t.replace(/[.\s]*$/, '.')).join(' ')}${x.moves?.length ? ` What moved: ${x.moves.join(' / ').replace(/[.\s]*$/, '.')}` : ''}${Object.keys(x.colors || {}).length ? ` Colours: ${Object.values(x.colors).join(', ')}.` : ''}${x.fonts?.length ? ` Letters: ${x.fonts.join(', ')}.` : ''}`),
    moved && `The code of a movement they said they like (“${moved.text}”). Take over HOW it moves and feels, not what it shows:\n${moved.code}`].filter(Boolean).join('\n');
}
bus.on('exported', p => { try { learnExport(p); } catch (e) { console.warn('nothing learned from this export', e.message); } });
