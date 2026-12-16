// Brand looks: what a creator sets up once (logo, colours, font, house rules) and picks before a video starts.
// From that the AI designs looks (js/look-ai.js): complete layouts of their own, of which the creator chooses one.
//   { id, name, about, logo: data URL | '', colors: { accent, accent2, bg }, font, notes, book, sample,
//     looks: [{ id, name, idea, at, v: [kit, ...] }], chosen: look id, updatedAt }
// A brand without a chosen look still works: its colours, font and logo are laid over the style of the video (brandKit).
// The project keeps its own copy (p.brand), so changing a saved look never alters a finished video.
import { normalizeKit } from './graphics.js';
import { fromLibrary, libraryKit } from './style-library.js';

const same = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();
const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

// The look this brand's videos are made in, as a style; null until one is designed and chosen.
export const kitNow = l => l.v[l.at ?? l.v.length - 1];
export function brandLook(b, id = b?.chosen) {
  const l = b?.looks?.find(x => x.id === id); if (!l) return null;
  const k = normalizeKit({ ...kitNow(l), id: undefined, name: `${b.name} · ${l.name}`, client: b.name, keywords: [b.name], brand: b.id });
  k.id = `brand_${b.id}_${hash(JSON.stringify(k))}`;
  return k;
}

// The style `base` in this brand's colours, font and captions.
export function brandKit(b, base) {
  if (!b || !base || base.brand === b.id) return base; // already in this brand (and maybe adjusted since): leave it
  const was = base.colors, c = b.colors || {}, accent = c.accent || was.accent;
  const recolour = v => (same(v, was.accent) || same(v, was.accent2) ? accent : v); // the style's own accent, wherever it was used
  const colors = { accent, accent2: c.accent2 || (c.accent ? accent : was.accent2) };
  if (c.bg) Object.assign(colors, { bg: c.bg, bg2: c.bg, card: null, ink: null, muted: null }); // the rest follows from the background
  const caption = { font: b.font || base.caption.font };
  if (recolour(base.caption.bg) !== base.caption.bg) Object.assign(caption, { bg: accent, text: null });
  const changes = {
    name: `${b.name} · ${base.name}`, client: b.name, keywords: [b.name], colors, caption, fonts: b.font ? { head: b.font } : {},
    ...(base.title ? { title: { ...base.title, line2: recolour(base.title.line2), color: recolour(base.title.color) } } : {}),
    ...(base.end ? { end: { ...base.end, last: recolour(base.end.last), chip: recolour(base.end.chip) } } : {}),
  };
  const src = libraryKit(base.id) ? fromLibrary(base.id, changes)
    : { ...base, ...changes, colors: { ...was, ...colors }, fonts: { ...base.fonts, ...changes.fonts }, caption: { ...base.caption, ...caption } };
  const k = normalizeKit({ ...src, id: undefined, brand: b.id });
  k.id = `brand_${b.id}_${hash(JSON.stringify(k))}`;
  return k;
}

// What the AI is told about the brand (never the logo image itself).
export const brandForAI = b => ({ name: b.name, style: b.style ? 'chosen' : 'open', has_logo: !!b.logo, ...(b.about ? { about: b.about } : {}), ...(b.notes ? { rules: b.notes } : {}) });

// On the first cut the brand stands: the AI may pick a style when the creator left that open, nothing else about the look.
export function keepBrand(p, ops) {
  if (!p.brand || p.clips.length) return ops;
  const drop = ['design_style', 'adjust_style', 'brand', ...(p.brand.style ? ['use_style', 'set_style'] : [])];
  return ops.filter(o => !drop.includes(o.op)).map(o => {
    if (o.op !== 'generate') return o;
    const { style, ...rest } = o;
    return { ...rest, ...(style && !p.brand.style ? { style } : {}), scenes: (o.scenes || []).map(({ colors, ...s }) => (void colors, s)) };
  });
}
