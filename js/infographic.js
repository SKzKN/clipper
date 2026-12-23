// Moving infographics: pictures that explain, drawn in the video's own theme (colours, fonts, corners).
// A graphic of kind "infographic" carries `draw`: { type, items:[{icon,label,value}], … }. Everything here is drawn from
// what the speaker says; nothing is stock footage and no figure is made up (a trend without data has no numbers on it).
import { clamp, lerp, easeOut, easeInOut } from './util.js';
import { drawSketch } from './sketch.js';

export const DRAW_TYPES = ['hub', 'flow', 'crowd', 'map', 'trend', 'compare', 'calendar', 'object', 'share', 'stack', 'timeline', 'rank', 'gauge', 'funnel', 'cycle', 'timer', 'ratio', 'venn', 'choice', 'chat'];

// ---------------------------------------------------------------- icons (24 × 24, stroked)
const ICONS = {
  chart: 'M4 4v16h16M8 15l4-5 3 3 5-7M16 6h4v4',
  candles: 'M6 4v3M6 15v4M4 7h4v8H4zM12 7v3M12 17v3M10 10h4v7h-4zM18 3v3M18 13v4M16 6h4v7h-4z',
  coin: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M15 8.5c-.8-1-1.800-1.500-3-1.500c-1.700 0-3 .9-3 2.400c0 3.400 6.200 1.800 6.200 5.100c0 1.500-1.400 2.500-3.200 2.500c-1.400 0-2.600-.6-3.300-1.700M12 5.200v13.600',
  bank: 'M3 9l9-5 9 5zM5 10v8M9.500 10v8M14.500 10v8M19 10v8M3 20h18',
  factory: 'M3 20V10l6 4v-4l6 4V5h4v15zM7 17h2M12 17h2',
  building: 'M6 21V3h12v18M4 21h16M9.500 7h1M13.500 7h1M9.500 11h1M13.500 11h1M9.500 15h1M13.500 15h1M11 21v-3h2v3',
  chip: 'M7 7h10v10H7zM10 10h4v4h-4zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  brain: 'M12 5a3 3 0 0 0-5.500 1.200A3.300 3.300 0 0 0 4.500 11a3.300 3.300 0 0 0 1.500 5.200A3 3 0 0 0 12 18zM12 5a3 3 0 0 1 5.500 1.200A3.300 3.300 0 0 1 19.500 11a3.300 3.300 0 0 1-1.500 5.200A3 3 0 0 1 12 18M8 10h4M12 13h4',
  robot: 'M5 9h14v10H5zM12 9V5M11 4h2M9 13h.1M15 13h.1M9.500 16h5M3 12v4M21 12v4',
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c3 2.500 4 5.500 4 9s-1 6.500-4 9c-3-2.500-4-5.500-4-9s1-6.500 4-9',
  flag: 'M5 21V4M5 4c3-1.500 5 1.500 8 .5c2-.6 4-1 6-.5v9c-2-.5-4 0-6 .5c-3 1-5-2-8-.5',
  people: 'M9 11a3 3 0 1 0 0-6a3 3 0 1 0 0 6M3 20c0-4 2.500-6 6-6s6 2 6 6M16 11a2.500 2.500 0 1 0-1-4.800M17 14.500c2.500.4 4 2.300 4 5.500',
  person: 'M12 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8M4 21c0-5 3-7.500 8-7.500s8 2.500 8 7.500',
  handshake: 'M2 8l4-2 5 2 2-1 5 1 4-1v9l-3 1-5 4-3-1-6-5H2zM11 8l-3 4c1.500 1.500 3 1 5-1l5 5',
  rocket: 'M12 3c4 2.500 5 7 4 12H8C7 10 8 5.500 12 3zM8 11l-3 4v3l3-2M16 11l3 4v3l-3-2M12 8v2M10 18l2 4 2-4',
  calendar: 'M4 6h16v15H4zM4 11h16M8 3v5M16 3v5M8 15h2M14 15h2M8 18h2',
  pin: 'M12 21c-4.500-5-7-8.500-7-11.500a7 7 0 0 1 14 0c0 3-2.500 6.500-7 11.500M12 12a2.500 2.500 0 1 0 0-5a2.500 2.500 0 1 0 0 5',
  mic: 'M9 4.500a3 3 0 0 1 6 0V11a3 3 0 0 1-6 0zM5.500 10.500a6.500 6.500 0 0 0 13 0M12 17v4M8.500 21h7',
  speech: 'M4 5h16v11h-9l-5 4v-4H4zM8 9h8M8 12h5',
  book: 'M12 6c-2-1.500-5-2-8-1.500v14c3-.5 6 0 8 1.500c2-1.500 5-2 8-1.500v-14C17 4 14 4.500 12 6zM12 6v14',
  graduate: 'M2 9l10-5 10 5-10 5zM6 11.500V16c3 3 9 3 12 0v-4.500M22 9v6',
  gear: 'M12 8.500a3.500 3.500 0 1 0 0 7a3.500 3.500 0 1 0 0-7M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100',
  bulb: 'M9 17c0-2-3-3.500-3-7.500a6 6 0 0 1 12 0c0 4-3 5.500-3 7.500zM9.500 20h5M12 17v-5M10 10l2 2 2-2',
  shield: 'M12 3l8 3v6c0 5-3.500 8-8 9.500C7.500 20 4 17 4 12V6zM8.500 12l2.500 2.500 4.500-5',
  lock: 'M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3M12 15v2',
  scale: 'M12 4v16M7 20h10M4 7l8-2 8 2M4 7l-2.500 7h5zM20 7l-2.500 7h5z',
  target: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7.500a4.500 4.500 0 1 0 0 9a4.500 4.500 0 1 0 0-9M12 12h.1',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3.500 2',
  house: 'M3 11l9-8 9 8M5.500 9v12h13V9M10 21v-6h4v6',
  car: 'M3 16v-4l2-5h12l3 5v4zM3 12h17M7 18.500a1.500 1.500 0 1 0 0-3a1.500 1.500 0 1 0 0 3M16.500 18.500a1.500 1.500 0 1 0 0-3a1.500 1.500 0 1 0 0 3',
  truck: 'M2 6h12v10H2zM14 10h4l4 3v3h-8M6 19a2 2 0 1 0 0-4a2 2 0 1 0 0 4M17.500 19a2 2 0 1 0 0-4a2 2 0 1 0 0 4',
  ship: 'M3 14h18l-3 6H6zM6 14V9h12v5M12 9V4M12 4h4',
  plane: 'M12 2c1 0 1.500 1.500 1.500 3v4l8 5v2l-8-2.500V18l2.500 2v1.500L12 20.500l-4 1V20l2.500-2v-4.500L2.500 16v-2l8-5V5c0-1.500.5-3 1.500-3',
  phone: 'M7 2.500h10v19H7zM11 18.500h2',
  laptop: 'M5 5h14v10H5zM2 19h20l-2-4H4z',
  cart: 'M3 4h3l2.500 11h10L21 7H7M9.500 20h.1M17.500 20h.1',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  news: 'M3 5h14v15H5a2 2 0 0 1-2-2zM17 9h4v9a2 2 0 0 1-4 0M6 8h8v4H6zM6 15h8M6 17.500h5',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 17a4 4 0 1 0 0-8a4 4 0 1 0 0 8',
  play: 'M3 5h18v14H3zM10 9l5 3-5 3z',
  network: 'M12 8a2.500 2.500 0 1 0 0-5a2.500 2.500 0 1 0 0 5M5 21a2.500 2.500 0 1 0 0-5a2.500 2.500 0 1 0 0 5M19 21a2.500 2.500 0 1 0 0-5a2.500 2.500 0 1 0 0 5M11 8l-5 8M13 8l5 8M7.500 18.500h9',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  trophy: 'M7 4h10v6a5 5 0 0 1-10 0zM7 6H3c0 4 1.500 5 4 5M17 6h4c0 4-1.500 5-4 5M12 15v4M8 21h8M9.500 19h5',
  heart: 'M12 20C6 15.500 3 12.500 3 8.800A4.600 4.600 0 0 1 12 7a4.600 4.600 0 0 1 9 1.800c0 3.700-3 6.700-9 11.200',
  leaf: 'M5 19C3 10 9 4 20 4c0 11-5 17-13 15M5 21c1-5 4-9 9-11',
  fire: 'M12 3c1 4 6 6 6 11.500a6 6 0 0 1-12 0C6 11.500 8 10 8.500 7.500c1.500.8 2.200 2 2.500 3.500c1.500-2 1.800-5 1-8',
  drop: 'M12 3c4 5 6.500 8 6.500 11.500a6.500 6.500 0 0 1-13 0C5.500 11 8 8 12 3M9 15a3 3 0 0 0 3 3',
  bolt: 'M13 2L5 13.500h6L10 22l9-12.500h-6z',
  sun: 'M12 7.500a4.500 4.500 0 1 0 0 9a4.500 4.500 0 1 0 0-9M12 2v2.500M12 19.500V22M2 12h2.500M19.500 12H22M5 5l1.700 1.700M17.300 17.300L19 19M5 19l1.700-1.700M17.300 6.700L19 5',
  tool: 'M14.500 4a5 5 0 0 0-5.700 6.700L3 16.500 7.500 21l5.800-5.800A5 5 0 0 0 20 9.500l-3.200 3.200-3.500-3.500L16.500 6z',
  food: 'M7 3v7a2.500 2.500 0 0 1-3-2.500V3M7 10v11M17 3c-2.500 1-3.500 4-3.500 8H17zM17 3v18',
  dumbbell: 'M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12',
  anchor: 'M12 8a2.500 2.500 0 1 0 0-5a2.500 2.500 0 1 0 0 5M12 8v13M8 11h8M4 13c0 5 3 8 8 8s8-3 8-8',
  tree: 'M12 2l5 7h-3l4 6h-5v6h-2v-6H6l4-6H7z',
  warning: 'M12 3.500L22 20H2zM12 10v4.500M12 17h.1',
  check: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M8 12.500l3 3 5.500-6.500',
  cross: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M8.500 8.500l7 7M15.500 8.500l-7 7',
  question: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M9 9.500a3 3 0 1 1 4.500 2.600c-1 .6-1.500 1.100-1.500 2.400M12 17.500h.1',
  star: 'M12 3l2.700 5.800 6.300.8-4.600 4.400 1.200 6.300L12 17.200 6.400 20.300l1.200-6.300L3 9.600l6.300-.8z',
  eye: 'M2 12c3-5 6.500-7 10-7s7 2 10 7c-3 5-6.500 7-10 7s-7-2-10-7M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
};
export const ICON_NAMES = Object.keys(ICONS);
// the icon for a word, when none (or an unknown one) was given
const HINTS = [
  [/stock|share|equit|market|trad(e|ing)|nasdaq|s&p/, 'candles'], [/profit|revenue|growth|earning|return|sales|perform/, 'chart'], [/geo|countr|nation|politic|govern|state\b/, 'flag'],
  [/econom|bank|financ|fund/, 'bank'], [/money|cash|price|cost|pay|salary|invest|dollar|euro/, 'coin'], [/societ|people|audience|communit|customer|team|public/, 'people'],
  [/corporat|company|compan|business|office|firm/, 'building'], [/\bai\b|artificial|intelligen|model|think/, 'brain'], [/robot|automat/, 'robot'], [/tech|chip|comput|hardware|semicond|data/, 'chip'],
  [/innovat|idea|insight/, 'bulb'], [/leader|expert|founder|speaker|person|guest|man|woman/, 'person'], [/world|global|international|europe|america|states|asia/, 'globe'],
  [/industr|factor|manufact|product/, 'factory'], [/school|universit|learn|course|teach/, 'graduate'], [/date|day|week|month|event|calendar/, 'calendar'], [/place|location|city|where/, 'pin'],
  [/talk|speak|voice|podcast|mic/, 'mic'], [/discuss|conversation|question|chat|message/, 'speech'], [/strateg|goal|aim|target/, 'target'], [/law|legal|rule|balance|fair/, 'scale'],
  [/secur|safe|protect|defen/, 'shield'], [/time|hour|minute|year|fast|speed/, 'clock'], [/home|house|real estate|property/, 'house'], [/energ|power|electric/, 'bolt'], [/mechanic|process|system|engine/, 'gear'],
  [/boat|ship|sail|hull/, 'ship'], [/tree|forest|climb/, 'tree'], [/drill|repair|tool|fix|sand/, 'tool'], [/health|love|care/, 'heart'], [/food|eat|meal|cook/, 'food'], [/fit|gym|train|muscle/, 'dumbbell'],
  [/news|article|media/, 'news'], [/risk|danger|warn|avoid|mistake|don.t/, 'warning'], [/win|best|award|success/, 'trophy'], [/video|film|youtube/, 'play'], [/connect|network|partner/, 'network'], [/start|launch|future/, 'rocket'],
];
export const iconFor = (text, name) => (ICONS[name] ? name : (HINTS.find(([re]) => re.test(String(text || '').toLowerCase())) || [0, 'star'])[1]);

// ---------------------------------------------------------------- checking what the AI sent
const str = (v, n = 40) => String(v ?? '').replace(/\*/g, '').trim().slice(0, n);
const item = q => { const o = typeof q === 'string' ? { label: q } : q && typeof q === 'object' ? q : {}; const label = str(o.label ?? o.title ?? o.text, 34), value = str(o.value, 14); return label || value || ICONS[o.icon] ? { icon: iconFor(label, o.icon), label, ...(value ? { value } : {}) } : null; };
const num = v => { const m = String(v ?? '').replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m ? +m[0] : null; };
export function normalizeDraw(d) {
  if (!d || typeof d !== 'object' || !DRAW_TYPES.includes(d.type)) return null;
  const items = (Array.isArray(d.items) ? d.items : []).map(item).filter(Boolean).slice(0, 6), out = { type: d.type };
  if (items.length) out.items = items;
  const centre = item(d.center ?? d.centre); if (centre) out.center = centre;
  if (d.type === 'hub') return items.length >= 2 ? { center: { icon: 'star', label: '' }, ...out } : null;
  if (d.type === 'flow' || d.type === 'stack') return items.length >= 2 ? out : null;
  if (d.type === 'compare') return items.length >= 2 ? { ...out, items: items.slice(0, 2) } : null;
  if (d.type === 'crowd') { out.value = str(d.value, 14); out.label = str(d.label, 44); return num(out.value) != null ? out : null; }
  if (d.type === 'share') { out.value = str(d.value, 10); out.label = str(d.label, 44); const n = num(out.value); return n != null && n >= 0 && n <= 100 ? out : null; }
  if (d.type === 'map') {
    const ps = (Array.isArray(d.places) ? d.places : []).map(q => ({ label: str(q?.label ?? q?.name, 26), lat: +q?.lat, lon: +(q?.lon ?? q?.lng) })).filter(q => isFinite(q.lat) && isFinite(q.lon) && !/^(the )?(countries|country|nations|world|worldwide|global|globe|places|cities|everywhere|societies|economy)$/i.test(q.label) && Math.abs(q.lat) <= 75 && Math.abs(q.lon) <= 180).slice(0, 6);
    return ps.length ? { ...out, places: ps } : null;
  }
  if (d.type === 'trend') {
    out.dir = ['up', 'down', 'volatile'].includes(d.dir) ? d.dir : 'up'; out.label = str(d.label, 34);
    const data = (Array.isArray(d.data) ? d.data : []).map(q => ({ label: str(q?.label, 12), value: num(q?.value), shown: str(q?.value, 12) })).filter(q => q.value != null).slice(0, 8);
    if (data.length >= 2) out.data = data; return out;
  }
  if (d.type === 'calendar') { out.day = str(d.day, 2); out.month = str(d.month, 10); out.weekday = str(d.weekday, 10); out.place = str(d.place, 40); return /^\d{1,2}$/.test(out.day) ? out : null; }
  if (d.type === 'object' && items.length === 2) return { type: 'flow', items }; // two bare parts are a step from one to the other
  if (d.type === 'object' && items.length === 1) return { type: 'object', icon: iconFor(items[0].label, d.icon || items[0].icon), label: items[0].label }; // one part needs no pointer
  if (d.type === 'object') { out.icon = iconFor(d.label, d.icon); out.label = str(d.label, 34); return out; }
  if (d.type === 'timeline') return items.length >= 2 && items.every(x => x.value) ? out : null;
  if (d.type === 'rank') return items.length >= 2 ? { ...out, items: items.slice(0, 5) } : null;
  if (d.type === 'funnel') return items.length >= 3 ? { ...out, items: items.slice(0, 5) } : null;
  if (d.type === 'cycle') return items.length >= 3 ? out : null;
  if (centre && ['venn', 'choice', 'cycle'].includes(d.type)) { const t = String(d.center?.label ?? d.centre?.label ?? '').replace(/\*/g, '').trim(); centre.label = t.length > 50 ? t.slice(0, 50).replace(/\s+\S*$/, '') : t; } // the question or the overlap may be a short sentence
  if (d.type === 'venn') return items.length >= 2 && centre?.label ? { ...out, items: items.slice(0, 3) } : null;
  if (d.type === 'choice') return items.length >= 2 && centre ? { ...out, items: items.slice(0, 2) } : null;
  if (d.type === 'gauge') { const n = num(d.value); Object.assign(out, { value: clamp(n ?? 0, 0, 100), label: str(d.label, 44), low: str(d.low, 18), high: str(d.high, 18), shown: str(d.shown, 10) }); return n != null ? out : null; }
  if (d.type === 'timer') { out.value = str(d.value, 14); out.label = str(d.label, 44); return num(out.value) != null ? out : null; }
  if (d.type === 'ratio') {
    const m = String(d.value ?? '').match(/(\d+)\D+(\d+)/), a = m ? +m[1] : 0, n = m ? +m[2] : 0, hint = iconFor(d.label);
    Object.assign(out, { value: str(d.value, 14), label: str(d.label, 44), icon: ICONS[d.icon] ? d.icon : hint === 'star' ? 'person' : hint, a, n }); return a >= 1 && a < n && n <= 20 ? out : null;
  }
  if (d.type === 'chat') { // messages are longer than labels; value = who sent it
    const ms = (Array.isArray(d.items) ? d.items : []).map(q => (typeof q === 'string' ? { label: q } : q || {})).map(q => ({ label: str(q.label ?? q.text, 80), value: str(q.value ?? q.from ?? q.name, 16) })).filter(q => q.label).slice(0, 4);
    return ms.length ? { type: 'chat', items: ms } : null;
  }
  return null;
}
// A plain text list as a picture instead: connected steps, or parts around one idea.
export function pictureOf(it) {
  const pts = (Array.isArray(it.points) ? it.points : []).map(q => str(typeof q === 'string' ? q : q?.title || q?.text, 34)).filter(Boolean);
  if (pts.length < 2 || pts.length > 6 || pts.some(q => q.length > 32)) return null;
  const steps = /step|process|then|first|how to|→/i.test([it.kicker, it.headline, ...pts].join(' ')), head = str(it.headline, 60);
  return normalizeDraw({ type: steps || pts.length < 3 ? 'flow' : 'hub', center: { label: '', icon: iconFor(head) }, items: pts.map(label => ({ label })) });
}

// ---------------------------------------------------------------- drawing helpers
const PATHS = {};
const pathOf = n => (PATHS[n] ||= new Path2D(ICONS[n] || ICONS.star));
// an icon that draws itself: v 0 → 1
function drawIcon(ctx, name, cx, cy, size, color, v = 1, weight = 1.7) {
  if (v <= 0) return;
  ctx.save(); ctx.translate(cx - size / 2, cy - size / 2); ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color; ctx.lineWidth = weight; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (v < 1) { ctx.setLineDash([70, 70]); ctx.lineDashOffset = 70 * (1 - v); }
  ctx.stroke(pathOf(name)); ctx.restore();
}
const hexRGB = h => { const m = /^#?([0-9a-f]{6})/i.exec(h || ''); const n = m ? parseInt(m[1], 16) : 0x888888; return [n >> 16, (n >> 8) & 255, n & 255]; };
const lumOf = h => { const [r, g, b] = hexRGB(h).map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const con = (a, b) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const alpha = (h, a) => { const [r, g, b] = hexRGB(h); return `rgba(${r},${g},${b},${a})`; };
const onto = (T, fill) => [T.paper, T.ink, '#FFFFFF', '#111111'].sort((a, b) => con(b, fill) - con(a, fill))[0];
const cardInk = T => (con(T.ink, T.card) >= 3 ? T.ink : onto(T, T.card));
const pop = v => { const t = clamp(v, 0, 1); return t <= 0 ? 0 : t >= 1 ? 1 : 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2; }; // lands with a small overshoot

function shape(ctx, cx, cy, r, T) { ctx.beginPath(); if ((T.r || 0) > 2) ctx.arc(cx, cy, r, 0, 7); else ctx.rect(cx - r, cy - r, 2 * r, 2 * r); } // square-cornered themes get square badges
function badge(ctx, name, cx, cy, r, T, v, hot, u) {
  const k = pop(v); if (k <= 0) return;
  const fill = hot ? T.accent : T.card, ink = hot ? onto(T, T.accent) : con(T.ink, T.card) >= 3 ? T.ink : onto(T, T.card);
  ctx.save(); ctx.translate(cx, cy); ctx.scale(k, k); ctx.translate(-cx, -cy);
  shape(ctx, cx, cy, r, T); ctx.fillStyle = fill; ctx.fill();
  if (!hot) { ctx.strokeStyle = T.ink; ctx.lineWidth = Math.max(1.5, 4 * u); ctx.stroke(); }
  drawIcon(ctx, name, cx, cy, r * 1.3, ink, clamp((v - 0.35) / 0.65, 0, 1)); ctx.restore();
}
function wrap(ctx, text, maxW) { const out = []; let l = ''; for (const w of String(text).split(/\s+/)) { const n = l ? l + ' ' + w : w; if (l && ctx.measureText(n).width > maxW) { out.push(l); l = w; } else l = n; } if (l) out.push(l); return out; }
// words that always fit: at most `lines` lines inside maxW. Returns the height used.
function label(ctx, text, x, y, maxW, size, T, o = {}) {
  text = String(text || ''); if (!text) return 0; if (o.upper ?? T.upper) text = text.toUpperCase();
  const face = z => `${o.weight || 700} ${z}px ${o.font || T.sans}`; let z = size, ls;
  for (let i = 0; i < 14; i++) { ctx.font = face(z); ls = wrap(ctx, text, maxW); if (ls.length <= (o.lines || 2) && ls.every(l => ctx.measureText(l).width <= maxW)) break; z *= 0.92; }
  const lh = z * 1.14, h = ls.length * lh; if (o.measure) return h;
  ctx.textAlign = o.align || 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = o.color || T.ink;
  const y0 = o.valign === 'middle' ? y - h / 2 : y; ls.forEach((l, i) => ctx.fillText(l, x, y0 + i * lh)); ctx.textAlign = 'left'; return h;
}
function faded(ctx, v, dy, fn) { if (v <= 0) return; ctx.save(); ctx.globalAlpha *= clamp(v, 0, 1); ctx.translate(0, (1 - easeOut(clamp(v, 0, 1))) * dy); fn(); ctx.restore(); }
// a connection that draws itself, then carries a signal along it
function wire(ctx, a, b, v, T, u, lt, on, seed = 0) {
  if (v <= 0) return; const q = easeInOut(clamp(v, 0, 1)), x = lerp(a.x, b.x, q), y = lerp(a.y, b.y, q);
  ctx.strokeStyle = on ? T.accent : alpha(T.ink, 0.5); ctx.lineWidth = Math.max(2, 5 * u); ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(x, y); ctx.stroke();
  if (v < 1) return;
  for (let i = 0; i < 2; i++) { const t = (lt * 0.55 + i * 0.5 + seed * 0.17) % 1, r = 8 * u * Math.sin(Math.PI * t); ctx.fillStyle = T.accent; ctx.beginPath(); ctx.arc(lerp(a.x, b.x, t), lerp(a.y, b.y, t), Math.max(0, r), 0, 7); ctx.fill(); }
}
// a number that counts up to exactly what was said ("$2.4T", "100,000+")
function counted(raw, v) {
  const m = String(raw).match(/^([^\d-]*)(-?[\d.,]*\d)(.*)$/); if (!m || v >= 1) return String(raw);
  const n = parseFloat(m[2].replace(/,/g, '')), dec = (m[2].split('.')[1] || '').length;
  return m[1] + (n * easeOut(clamp(v, 0, 1))).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: m[2].includes(',') }) + m[3];
}

// ---------------------------------------------------------------- the world, as dots
// Rough outlines of the land ([lon, lat] …), only used to decide where a dot goes.
const LAND = [
  [-168, 66, -156, 71, -128, 70, -110, 68, -95, 69, -82, 68, -81, 60, -94, 59, -92, 56, -82, 55, -79, 51, -76, 58, -70, 61, -64, 59, -56, 52, -66, 50, -60, 46, -70, 43, -74, 40, -76, 35, -81, 31, -80, 25, -83, 29, -90, 29, -97, 27, -97, 22, -91, 18, -87, 21, -88, 16, -83, 15, -83, 10, -77, 8, -82, 8, -87, 13, -95, 16, -105, 20, -109, 25, -114, 31, -117, 33, -122, 37, -124, 46, -131, 54, -141, 60, -152, 59, -163, 55, -158, 58, -166, 62],
  [-54, 82, -22, 82, -20, 72, -32, 68, -43, 60, -51, 64, -55, 70, -68, 76], [-80, 73, -64, 66, -72, 63, -88, 70],
  [-77, 8, -72, 12, -62, 10, -52, 5, -50, 0, -35, -6, -39, -15, -41, -22, -48, -26, -54, -34, -58, -38, -65, -42, -67, -48, -69, -53, -74, -50, -73, -38, -71, -30, -70, -18, -76, -14, -81, -5, -79, 1],
  [-10, 37, -9, 43, -2, 43, -1, 46, -5, 48, 2, 51, 8, 54, 8, 57, 11, 56, 11, 54, 19, 54, 21, 57, 24, 59, 30, 60, 22, 61, 25, 65, 22, 66, 17, 61, 18, 59, 14, 55, 11, 59, 5, 59, 6, 62, 14, 68, 25, 71, 41, 67, 44, 68, 60, 69, 68, 73, 80, 73, 104, 77, 114, 74, 140, 73, 160, 70, 180, 69, 178, 63, 163, 60, 162, 55, 157, 51, 156, 58, 143, 59, 136, 54, 140, 49, 132, 43, 128, 40, 129, 35, 126, 35, 125, 39, 118, 39, 122, 37, 119, 34, 122, 30, 117, 23, 109, 21, 106, 18, 109, 12, 105, 9, 101, 13, 100, 7, 104, 1, 98, 8, 98, 16, 94, 16, 90, 22, 86, 20, 80, 15, 80, 10, 77, 8, 73, 16, 72, 21, 67, 25, 57, 26, 50, 30, 48, 30, 52, 24, 56, 26, 60, 22, 55, 17, 43, 13, 39, 21, 35, 28, 34, 31, 36, 36, 27, 37, 27, 40, 40, 41, 37, 45, 33, 46, 28, 44, 28, 41, 23, 40, 24, 38, 22, 36, 19, 41, 13, 45, 18, 40, 16, 38, 10, 44, 3, 43, 0, 40, -2, 37, -6, 36],
  [-5, 50, 1, 51, 0, 54, -2, 57, -4, 58, -6, 56, -3, 54, -5, 52], [-10, 52, -6, 52, -6, 55, -10, 54], [-24, 64, -14, 64, -15, 66, -23, 66],
  [-6, 35, 10, 37, 11, 34, 20, 31, 32, 31, 35, 28, 37, 21, 43, 12, 51, 12, 41, -2, 39, -8, 41, -15, 35, -20, 35, -25, 28, -33, 18, -34, 12, -18, 13, -8, 9, 4, -8, 4, -13, 8, -17, 15, -17, 21, -10, 30],
  [44, -16, 50, -15, 47, -25, 43, -23], [130, 31, 136, 34, 141, 36, 142, 43, 145, 44, 140, 43, 139, 38, 132, 35], [80, 10, 82, 7, 80, 6],
  [95, 5, 106, -6, 102, -4], [105, -7, 114, -8, 114, -7, 106, -6], [109, 1, 117, 7, 118, 1, 115, -4, 110, -3], [119, 1, 125, 1, 121, -5], [131, -1, 141, -3, 150, -10, 141, -9, 137, -5], [120, 18, 122, 18, 126, 7, 122, 10],
  [114, -22, 122, -18, 130, -12, 136, -12, 136, -16, 141, -11, 146, -19, 153, -26, 150, -37, 144, -38, 138, -34, 131, -31, 124, -33, 115, -34], [173, -35, 178, -38, 174, -41, 168, -46, 172, -41], [145, -41, 148, -41, 147, -43],
];
let DOTS = null;
function landDots() {
  if (DOTS) return DOTS; DOTS = [];
  const inside = (x, y, q) => { let c = false; for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) if ((q[i + 1] > y) !== (q[j + 1] > y) && x < ((q[j] - q[i]) * (y - q[i + 1])) / (q[j + 1] - q[i + 1]) + q[i]) c = !c; return c; };
  for (let lat = -54; lat <= 74; lat += 2) for (let lon = -170, n = 0; lon < 180; lon += 2, n++) { const x = lon + ((lat / 2) & 1 ? 1 : 0); if (LAND.some(q => inside(x, lat, q))) DOTS.push([x, lat]); }
  return DOTS;
}

// ---------------------------------------------------------------- the pictures
// b = the box to fill; rv(i) = 0 → 1 reveal of part i; lt = seconds in, d = length
const PIC = {
  // one thing in the middle that everything else hangs off
  hub(ctx, b, q, T, u, lt, rv) {
    const n = q.items.length, S = Math.min(b.w, b.h), cx = b.x + b.w / 2, cy = b.y + b.h / 2, wide = b.w > b.h * 1.25, r = S * (wide ? (n > 4 ? 0.094 : 0.112) : n > 5 ? 0.083 : 0.092), R = S * (wide ? 0.155 : 0.135), ls = Math.max(26 * u, S * (wide ? (n > 4 ? 0.052 : 0.06) : 0.046));
    const rx = b.w / 2 - Math.max(r, b.w * 0.14), up = b.h / 2 - r, down = b.h / 2 - r - ls * 2.5, pts = q.items.map((_, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n + (n === 2 ? Math.PI / 2 : n === 4 ? Math.PI / 4 : 0), s = Math.sin(a); return { x: cx + Math.cos(a) * rx, y: cy + s * (s < 0 ? up : down) }; });
    const start = clamp(lt / 0.6, 0, 1), pulse = (lt * 0.7) % 1;
    q.items.forEach((_, i) => wire(ctx, { x: cx, y: cy }, pts[i], rv(i) * 1.6, T, u, lt, true, i));
    if (start >= 1) { ctx.strokeStyle = alpha(T.accent, 0.5 * (1 - pulse)); ctx.lineWidth = 5 * u; shape(ctx, cx, cy, R * (1 + pulse * 0.5), T); ctx.stroke(); }
    badge(ctx, q.center.icon, cx, cy, R, T, start, true, u);
    if (q.center.label && q.center.label.length <= 16) { ctx.font = `700 ${ls}px ${T.sans}`; const w = ctx.measureText(T.upper ? q.center.label.toUpperCase() : q.center.label).width + ls; faded(ctx, (lt - 0.35) / 0.3, 14 * u, () => { ctx.fillStyle = T.paper; ctx.fillRect(cx - w / 2, cy + R + ls * 0.25, w, ls * 1.35); label(ctx, q.center.label, cx, cy + R + ls * 0.35, b.w * 0.4, ls, T, { lines: 1 }); }); }
    q.items.forEach((it, i) => {
      const v = clamp(rv(i) * 1.6 - 0.6, 0, 1), p = pts[i], y = p.y + Math.sin(lt * 1.3 + i * 1.9) * 4 * u; badge(ctx, it.icon, p.x, y, r, T, v, false, u);
      faded(ctx, v, 14 * u, () => { const w = Math.min(b.w * 0.3, 2 * Math.min(p.x - b.x, b.x + b.w - p.x)), h = label(ctx, it.label, 0, 0, w, ls, T, { measure: true }); ctx.fillStyle = alpha(T.paper, 0.86); ctx.fillRect(p.x - w / 2, p.y + r + ls * 0.22, w, h + ls * 0.1); label(ctx, it.label, p.x, p.y + r + ls * 0.3, w, ls, T); });
    });
  },
  // cause → effect → result, with something travelling through it
  flow(ctx, b, q, T, u, lt, rv) {
    const n = q.items.length, tall = b.h > b.w * 0.8 && n > 2;
    if (tall) {
      const gap = b.h / n, r = Math.min(gap * 0.34, b.w * 0.1), x = b.x + b.w * 0.16, ls = Math.min(gap * 0.3, 62 * u);
      q.items.forEach((_, i) => { if (i) wire(ctx, { x, y: b.y + gap * (i - 0.5) + r }, { x, y: b.y + gap * (i + 0.5) - r }, rv(i) * 2, T, u, lt, true, i); });
      q.items.forEach((it, i) => { const v = i ? clamp(rv(i) * 2 - 1, 0, 1) : rv(i), y = b.y + gap * (i + 0.5); badge(ctx, it.icon, x, y, r, T, v, i === n - 1, u); faded(ctx, v, 16 * u, () => label(ctx, it.label, x + r * 1.55, y, b.x + b.w - x - r * 1.6, ls, T, { align: 'left', valign: 'middle' })); });
      return;
    }
    const gap = b.w / n, r = Math.min(gap * 0.34, b.h * 0.24), y = b.y + b.h * 0.42, ls = Math.max(24 * u, Math.min(gap * 0.155, 50 * u));
    q.items.forEach((_, i) => { if (i) wire(ctx, { x: b.x + gap * (i - 0.5) + r, y }, { x: b.x + gap * (i + 0.5) - r, y }, rv(i) * 2, T, u, lt, true, i); });
    q.items.forEach((it, i) => { const v = i ? clamp(rv(i) * 2 - 1, 0, 1) : rv(i), x = b.x + gap * (i + 0.5); badge(ctx, it.icon, x, y, r, T, v, i === n - 1, u); faded(ctx, v, 16 * u, () => label(ctx, it.label, x, y + r + ls * 0.5, gap * 0.92, ls, T, { lines: 3 })); });
  },
  // a number of people, as people
  crowd(ctx, b, q, T, u, lt) {
    const v = clamp((lt - 0.3) / 1.9, 0, 1), ga = ctx.globalAlpha, ns = Math.min(b.h * 0.27, 230 * u), txt = counted(q.value, v); ctx.font = `${T.hw} ${ns}px ${T.serif}`;
    const z = Math.min(ns, (ns * b.w * 0.96) / ctx.measureText(q.value).width); ctx.font = `${T.hw} ${z}px ${T.serif}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = T.accent; ctx.fillText(txt, b.x + b.w / 2, b.y); ctx.textAlign = 'left';
    let y = b.y + z * 1.05; const ls = Math.min(46 * u, b.h * 0.07); faded(ctx, (lt - 0.6) / 0.4, 12 * u, () => label(ctx, q.label, b.x + b.w / 2, y, b.w * 0.94, ls, T, { lines: 1 })); if (q.label) y += ls * 1.6;
    const h = b.y + b.h - y, cols = Math.max(8, Math.round(Math.sqrt((110 * b.w) / h))), cw = b.w / cols, rows = Math.max(2, Math.floor(h / (cw * 1.25))), ch = h / rows, s = Math.min(cw, ch) * 0.42;
    for (let i = 0; i < cols * rows; i++) {
      const c = i % cols, row = (i / cols) | 0, far = Math.hypot((c - cols / 2 + 0.5) / cols, (row - rows / 2 + 0.5) / rows) / 0.72, on = clamp((v * 1.25 - far) * 5, 0, 1), px = b.x + cw * (c + 0.5), py = y + ch * (row + 0.5) + Math.sin(lt * 3 + c * 0.9 + row * 1.7) * s * 0.07 * on;
      ctx.fillStyle = on > 0 ? T.accent : alpha(T.ink, 0.16); ctx.globalAlpha = ga * (on > 0 ? 0.35 + 0.65 * on : 1);
      ctx.beginPath(); ctx.arc(px, py - s * 0.62, s * 0.4, 0, 7); ctx.fill(); ctx.beginPath(); ctx.moveTo(px - s * 0.75, py + s); ctx.quadraticCurveTo(px - s * 0.75, py - s * 0.08, px, py - s * 0.08); ctx.quadraticCurveTo(px + s * 0.75, py - s * 0.08, px + s * 0.75, py + s); ctx.fill();
    }
    ctx.globalAlpha = ga;
  },
  // where it happens: the map moves in, pins land, lines connect them
  map(ctx, b, q, T, u, lt, rv) {
    const ps = q.places, lo = Math.min(...ps.map(p => p.lon)), hi = Math.max(...ps.map(p => p.lon)), la = Math.min(...ps.map(p => p.lat)), lb = Math.max(...ps.map(p => p.lat));
    const want = Math.max(ps.length > 1 ? 76 : 58, (hi - lo) * 1.45, ((lb - la) * 1.7 * b.w) / b.h), k = easeInOut(clamp(lt / 1.3, 0, 1)), span = lerp(Math.min(330, want * 2.2), want, k), s = b.w / span, cx = (lo + hi) / 2, cy = lerp(20, (la + lb) / 2 + (ps.length > 1 ? 2 : 0), k);
    const X = lon => b.x + b.w / 2 + (lon - cx) * s, Y = lat => b.y + b.h / 2 - (lat - cy) * s * 1.22;
    ctx.save(); ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip(); ctx.fillStyle = alpha(T.ink, 0.3);
    const r = Math.max(1.5 * u, s * 0.66); for (const [x, y] of landDots()) { const px = X(x), py = Y(y); if (px < b.x - r || px > b.x + b.w + r || py < b.y - r || py > b.y + b.h + r) continue; ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill(); }
    const P = ps.map(p => ({ x: X(p.lon), y: Y(p.lat) }));
    for (let i = 1; i < P.length; i++) {
      const v = clamp(rv(i) * 1.5, 0, 1); if (v <= 0) continue; const a = P[0], e = P[i], mx = (a.x + e.x) / 2, my = (a.y + e.y) / 2 - Math.hypot(e.x - a.x, e.y - a.y) * 0.24, at = t => ({ x: (1 - t) ** 2 * a.x + 2 * t * (1 - t) * mx + t * t * e.x, y: (1 - t) ** 2 * a.y + 2 * t * (1 - t) * my + t * t * e.y });
      ctx.strokeStyle = T.accent; ctx.lineWidth = 5 * u; ctx.lineCap = 'round'; ctx.beginPath(); for (let j = 0; j <= 30; j++) { const z = at((j / 30) * v); j ? ctx.lineTo(z.x, z.y) : ctx.moveTo(z.x, z.y); } ctx.stroke(); const z = at((lt * 0.5 + i * 0.3) % 1); if (v >= 1) { ctx.fillStyle = T.accent; ctx.beginPath(); ctx.arc(z.x, z.y, 9 * u, 0, 7); ctx.fill(); }
    }
    ps.forEach((p, i) => {
      const v = clamp(i ? rv(i) * 1.6 - 0.6 : (lt - 0.7) / 0.45, 0, 1); if (v <= 0) return; const { x, y } = P[i], z = 44 * u, pulse = (lt * 0.8 + i * 0.3) % 1;
      ctx.strokeStyle = alpha(T.accent, 0.8 * (1 - pulse)); ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.ellipse(x, y, z * 1.5 * pulse, z * 0.8 * pulse, 0, 0, 7); ctx.stroke();
      const dy = -(1 - easeOut(v)) * 160 * u; ctx.save(); ctx.globalAlpha *= v; ctx.translate(0, dy); ctx.fillStyle = T.accent; ctx.beginPath(); ctx.arc(x, y - z * 1.35, z * 0.62, Math.PI * 0.86, Math.PI * 0.14); ctx.lineTo(x, y); ctx.closePath(); ctx.fill(); ctx.fillStyle = onto(T, T.accent); ctx.beginPath(); ctx.arc(x, y - z * 1.35, z * 0.24, 0, 7); ctx.fill();
      if (p.label) { const ls = 40 * u; ctx.font = `700 ${ls}px ${T.sans}`; const t = T.upper ? p.label.toUpperCase() : p.label, w = ctx.measureText(t).width + ls, lx = clamp(x - w / 2, b.x + 6 * u, b.x + b.w - w - 6 * u), ly = y + 14 * u; ctx.fillStyle = T.ink; ctx.fillRect(lx, ly, w, ls * 1.5); ctx.fillStyle = onto(T, T.ink); ctx.textBaseline = 'middle'; ctx.fillText(t, lx + ls / 2, ly + ls * 0.78); } ctx.restore();
    });
    ctx.restore();
  },
  // a direction over time. Figures appear only when they were given.
  trend(ctx, b, q, T, u, lt) {
    const shapes = { up: [0.2, 0.26, 0.22, 0.36, 0.33, 0.5, 0.46, 0.68, 0.74, 0.95], down: [0.92, 0.84, 0.88, 0.7, 0.74, 0.55, 0.58, 0.36, 0.3, 0.12], volatile: [0.5, 0.78, 0.36, 0.7, 0.2, 0.62, 0.3, 0.86, 0.42, 0.7] };
    const data = q.data, vals = data ? data.map(p => p.value) : shapes[q.dir], top = Math.max(...vals), low = data ? Math.min(0, ...vals) : 0, ls = 34 * u, head = q.label ? ls * 2 : 0, foot = data ? ls * 1.8 : 0, g = { x: b.x + 6 * u, y: b.y + head + (data ? ls * 1.5 : 0), w: b.w - 40 * u, h: b.h - head - foot - (data ? ls * 1.5 : 0) };
    if (q.label) faded(ctx, lt / 0.4, 10 * u, () => label(ctx, q.label, b.x, b.y, b.w, ls * 1.15, T, { align: 'left', lines: 1 }));
    ctx.strokeStyle = alpha(T.ink, 0.14); ctx.lineWidth = 2 * u; for (let i = 0; i <= 4; i++) { ctx.beginPath(); ctx.moveTo(g.x, g.y + (g.h * i) / 4); ctx.lineTo(g.x + g.w, g.y + (g.h * i) / 4); ctx.stroke(); }
    ctx.strokeStyle = T.ink; ctx.lineWidth = 5 * u; ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(g.x, g.y + g.h); ctx.lineTo(g.x + g.w, g.y + g.h); ctx.stroke();
    const pts = vals.map((v, i) => ({ x: g.x + (g.w * i) / (vals.length - 1), y: g.y + g.h * (1 - (v - low) / (data ? (top - low) * 1.05 || 1 : 1)) })), v = easeInOut(clamp((lt - 0.25) / 1.7, 0, 1)) * (pts.length - 1), seg = Math.min(pts.length - 2, v | 0), f = v - seg, tip = { x: lerp(pts[seg].x, pts[seg + 1].x, f), y: lerp(pts[seg].y, pts[seg + 1].y, f) };
    const line = () => { ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i <= seg; i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.lineTo(tip.x, tip.y); };
    line(); ctx.lineTo(tip.x, g.y + g.h); ctx.lineTo(g.x, g.y + g.h); ctx.closePath(); ctx.fillStyle = alpha(T.accent, 0.16); ctx.fill(); line(); ctx.strokeStyle = T.accent; ctx.lineWidth = 12 * u; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
    const pulse = (lt * 0.9) % 1; ctx.strokeStyle = alpha(T.accent, 1 - pulse); ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.arc(tip.x, tip.y, 16 * u + 34 * u * pulse, 0, 7); ctx.stroke(); ctx.fillStyle = T.accent; ctx.beginPath(); ctx.arc(tip.x, tip.y, 18 * u, 0, 7); ctx.fill();
    if (data) data.forEach((p, i) => faded(ctx, (v - i + 0.4) * 3, 10 * u, () => { const w = g.w / data.length, x = clamp(pts[i].x, b.x + w * 0.4, b.x + b.w - w * 0.4); label(ctx, p.label, x, g.y + g.h + ls * 0.5, w, ls * 0.85, T, { lines: 1, color: T.muted }); label(ctx, p.shown, i ? x : Math.max(x, g.x + ls * 1.6), pts[i].y - ls * 1.75, w, ls, T, { lines: 1 }); }));
  },
  // two sides; with values the heights are true to them, without values the first gives way to the second
  compare(ctx, b, q, T, u, lt, rv) {
    const [p, r] = q.items, gap = b.w * 0.14, w = (b.w - gap) / 2, vals = [num(p.value), num(r.value)], real = vals.every(v => v != null && v >= 0) && Math.max(...vals) > 0, ls = 44 * u, base = b.y + b.h - ls * 2.8, room = base - b.y - (real ? ls * 2.2 : 0);
    [p, r].forEach((it, i) => {
      const v = rv(i), x = b.x + i * (w + gap), hot = i === 1, h = real ? Math.max(8 * u, (room * vals[i]) / Math.max(...vals)) * easeOut(clamp(v, 0, 1)) : room, y = base - h, dim = !real && !hot ? lerp(1, 0.45, clamp(rv(1), 0, 1)) : 1; if (v <= 0) return;
      ctx.save(); ctx.globalAlpha *= dim * (real ? 1 : clamp(v, 0, 1)); ctx.fillStyle = hot ? T.accent : T.card; ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.min((T.r || 0) * u, h / 2)); ctx.fill(); if (!hot) { ctx.strokeStyle = T.ink; ctx.lineWidth = 4 * u; ctx.stroke(); }
      const z = Math.min(w * 0.5, h * 0.55); if (z > 40 * u) drawIcon(ctx, it.icon, x + w / 2, y + h / 2 + Math.sin(lt * 1.6 + i) * 5 * u, z, hot ? onto(T, T.accent) : con(T.ink, T.card) >= 3 ? T.ink : onto(T, T.card), clamp(v * 1.6 - 0.5, 0, 1));
      if (real) label(ctx, counted(it.value, v), x + w / 2, y - ls * 1.75, w, ls * 1.45, T, { lines: 1, font: T.serif, weight: T.hw, color: hot ? T.accent : T.ink }); label(ctx, it.label, x + w / 2, base + ls * 0.45, w * 1.1, ls, T); ctx.restore();
    });
    const v = clamp(rv(1) * 1.4, 0, 1), y = b.y + (base - b.y) / 2, x = b.x + w + gap * 0.2, L = gap * 0.6 * easeOut(v); if (!real && v > 0) { ctx.strokeStyle = T.accent; ctx.lineWidth = 9 * u; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + L, y); ctx.moveTo(x + L - 22 * u, y - 22 * u); ctx.lineTo(x + L, y); ctx.lineTo(x + L - 22 * u, y + 22 * u); ctx.stroke(); }
  },
  // a date: the pages flip until they stop on the day
  calendar(ctx, b, q, T, u, lt) {
    const foot = q.place ? Math.min(b.h * 0.2, 130 * u) : 0, h = b.h - foot, w = Math.min(b.w * 0.7, h * 0.98), x = b.x + (b.w - w) / 2, y = b.y + h * 0.05, H = h * 0.88, band = H * 0.24, r = Math.min((T.r || 0) * u, 40 * u), day = +q.day, n = Math.min(6, Math.max(0, day - 1)), t = easeOut(clamp((lt - 0.25) / 1.5, 0, 1)) * n, at = t | 0, f = t - at;
    const page = (dd, dy) => { ctx.fillStyle = T.card; ctx.fillRect(x, y + band, w, H - band); const z = (H - band) * 0.78; ctx.font = `${T.hw} ${z}px ${T.serif}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = con(T.ink, T.card) >= 3 ? T.ink : onto(T, T.card); ctx.fillText(String(dd), x + w / 2, y + band + (H - band) * 0.53 + dy); ctx.textAlign = 'left'; };
    const k = pop(lt / 0.45); ctx.save(); ctx.translate(x + w / 2, y + H / 2); ctx.scale(k, k); ctx.rotate((1 - k) * -0.06); ctx.translate(-x - w / 2, -y - H / 2); ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, H, r); ctx.clip();
    page(day - n + Math.min(n, at + 1), 0); if (at < n) { const m = y + band + (H - band) / 2; ctx.save(); ctx.translate(0, m); ctx.scale(1, Math.max(0.02, 1 - f)); ctx.translate(0, -m); page(day - n + at, 0); ctx.restore(); }
    ctx.fillStyle = T.accent; ctx.fillRect(x, y, w, band); label(ctx, [q.weekday, q.month].filter(Boolean).join(' · ').toUpperCase(), x + w / 2, y + band / 2, w * 0.9, band * 0.42, T, { valign: 'middle', lines: 1, color: onto(T, T.accent) }); ctx.restore();
    ctx.strokeStyle = T.ink; ctx.lineWidth = 6 * u; ctx.beginPath(); ctx.roundRect(x, y, w, H, r); ctx.stroke(); for (const s of [0.26, 0.74]) { ctx.lineWidth = 12 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x + w * s, y - 22 * u); ctx.lineTo(x + w * s, y + 24 * u); ctx.stroke(); }
    if (lt > 1.8) { const z = clamp((lt - 1.8) / 0.5, 0, 1); ctx.strokeStyle = T.accent; ctx.lineWidth = 12 * u; ctx.beginPath(); ctx.ellipse(x + w / 2, y + band + (H - band) * 0.5, w * 0.44, (H - band) * 0.44, -0.06, -1.9, -1.9 + z * 6.6); ctx.stroke(); } ctx.restore();
    if (q.place) faded(ctx, (lt - 1.1) / 0.4, 16 * u, () => { const ls = Math.min(foot * 0.4, 48 * u); ctx.font = `700 ${ls}px ${T.sans}`; const tw = Math.min(b.w * 0.8, ctx.measureText(T.upper ? q.place.toUpperCase() : q.place).width), x0 = b.x + (b.w - tw - ls * 1.4) / 2, yy = b.y + h + foot * 0.5; drawIcon(ctx, 'pin', x0 + ls * 0.5, yy, ls * 1.4, T.accent, 1, 2.2); label(ctx, q.place, x0 + ls * 1.4, yy, tw + 2, ls, T, { align: 'left', valign: 'middle', lines: 2 }); });
  },
  // one thing, drawn large, with its parts named
  object(ctx, b, q, T, u, lt, rv) {
    const items = (q.items || []).slice(0, 4), S = Math.min(b.w, b.h), cx = b.x + b.w / 2, cy = b.y + b.h * (items.length || !q.label ? 0.5 : 0.44), size = S * (items.length ? 0.46 : 0.66), v = easeInOut(clamp(lt / 1.3, 0, 1)), ls = 42 * u;
    for (let i = 0; i < 3; i++) { const p = (lt * 0.28 + i / 3) % 1; ctx.strokeStyle = alpha(T.accent, 0.35 * (1 - p)); ctx.lineWidth = 4 * u; shape(ctx, cx, cy, size * (0.55 + p * 0.45), T); ctx.stroke(); }
    ctx.fillStyle = alpha(T.accent, 0.12 * v); shape(ctx, cx, cy, size * 0.6, T); ctx.fill(); ctx.save(); ctx.translate(cx, cy + Math.sin(lt * 1.2) * 7 * u); ctx.rotate(Math.sin(lt * 0.8) * 0.02); drawIcon(ctx, q.icon, 0, 0, size * 0.92, T.ink, v, 1.1); ctx.restore();
    items.forEach((it, i) => { const k = clamp(rv(i), 0, 1), left = i % 2 === 0, y = b.y + b.h * (items.length <= 2 ? 0.2 + i * 0.6 : i < 2 ? 0.14 : 0.8), x = left ? b.x + b.w * 0.02 : b.x + b.w * 0.98, tx = cx + (left ? -1 : 1) * size * 0.3, ty = cy + Math.sign(y - cy) * size * 0.3; if (k <= 0) return; wire(ctx, { x: tx, y: ty }, { x: lerp(x, tx, 0.42), y: y + ls * 0.6 }, k * 2, T, u, lt, true, i); faded(ctx, k * 2 - 1, 12 * u, () => label(ctx, it.label, x, y, b.w * 0.36, ls, T, { align: left ? 'left' : 'right' })); });
    if (!items.length && q.label) faded(ctx, (lt - 0.8) / 0.4, 14 * u, () => label(ctx, q.label, cx, b.y + b.h - ls * 2.6, b.w * 0.9, ls * 1.25, T));
  },
  // a part of the whole
  share(ctx, b, q, T, u, lt) {
    const n = num(q.value), ls = 46 * u, foot = q.label ? ls * 2.8 : 0, R = Math.min(b.w, b.h - foot) * 0.43, cx = b.x + b.w / 2, cy = b.y + (b.h - foot) / 2, v = clamp((lt - 0.25) / 1.5, 0, 1), a = (n / 100) * easeOut(v) * Math.PI * 2; ctx.lineWidth = R * 0.26; ctx.lineCap = 'butt'; ctx.strokeStyle = alpha(T.ink, 0.13); ctx.beginPath(); ctx.arc(cx, cy, R * 0.87, 0, 7); ctx.stroke(); ctx.strokeStyle = T.accent; ctx.beginPath(); ctx.arc(cx, cy, R * 0.87, -Math.PI / 2, -Math.PI / 2 + a); ctx.stroke();
    const e = -Math.PI / 2 + a; ctx.fillStyle = T.ink; ctx.beginPath(); ctx.arc(cx + Math.cos(e) * R * 0.87, cy + Math.sin(e) * R * 0.87, R * (0.05 + 0.015 * Math.sin(lt * 5)), 0, 7); ctx.fill(); label(ctx, counted(/%/.test(q.value) ? q.value : q.value + '%', v), cx, cy, R * 1.25, R * 0.52, T, { valign: 'middle', lines: 1, font: T.serif, weight: T.hw }); faded(ctx, (lt - 0.7) / 0.4, 14 * u, () => label(ctx, q.label, cx, b.y + b.h - foot + ls * 0.4, b.w * 0.92, ls, T));
  },
  // layers that rest on each other, the first one at the bottom
  stack(ctx, b, q, T, u, lt, rv) {
    const n = q.items.length, gap = Math.min(b.h / (n + 0.7), b.h * 0.27), w = b.w * 0.4, sk = w * 0.26, th = gap * 0.42, x = b.x + b.w * 0.03, ls = Math.min(gap * 0.32, 54 * u), y0 = b.y + (b.h + gap * n) / 2 - gap * 0.35;
    q.items.forEach((it, i) => {
      const v = clamp(rv(i), 0, 1); if (v <= 0) return; const y = y0 - i * gap - (1 - easeOut(v)) * 240 * u + Math.sin(lt * 1.4 - i * 0.6) * 3 * u, hot = i === n - 1, face = hot ? T.accent : T.card, P = (...q2) => { ctx.beginPath(); q2.forEach(([a, c], j) => (j ? ctx.lineTo(a, c) : ctx.moveTo(a, c))); ctx.closePath(); ctx.fill(); ctx.stroke(); };
      ctx.save(); ctx.globalAlpha *= v; ctx.strokeStyle = T.ink; ctx.lineWidth = 4 * u; ctx.lineJoin = 'round'; ctx.fillStyle = face; P([x, y], [x + w / 2 + sk / 2, y + sk * 0.62], [x + w + sk, y], [x + w / 2 + sk / 2, y - sk * 0.62]); ctx.fillStyle = alpha(T.ink, 0.82); P([x, y], [x + w / 2 + sk / 2, y + sk * 0.62], [x + w / 2 + sk / 2, y + sk * 0.62 + th], [x, y + th]); ctx.fillStyle = alpha(T.ink, 0.62); P([x + w + sk, y], [x + w / 2 + sk / 2, y + sk * 0.62], [x + w / 2 + sk / 2, y + sk * 0.62 + th], [x + w + sk, y + th]);
      drawIcon(ctx, it.icon, x + w / 2 + sk / 2, y, sk * 0.72, hot ? onto(T, T.accent) : con(T.ink, T.card) >= 3 ? T.ink : onto(T, T.card), clamp(v * 1.5 - 0.5, 0, 1)); ctx.restore();
      faded(ctx, v * 2 - 1, 12 * u, () => label(ctx, it.label, x + w + sk + 34 * u, y0 - i * gap + th * 0.4, b.x + b.w - x - w - sk - 34 * u, ls, T, { align: 'left', valign: 'middle' }));
    });
  },
  // dates in order: a line runs through them, each date lands as it is said
  timeline(ctx, b, q, T, u, lt, rv) {
    const it = q.items, n = it.length, wide = n <= 4 && b.w >= b.h * 0.9, dr = 13 * u; // five or more dates stack, so their words stay large
    const P = it.map((_, i) => (wide ? { x: b.x + (b.w * (i + 0.5)) / n, y: b.y + b.h * 0.5 } : { x: b.x + 34 * u, y: b.y + (b.h * (i + 0.5)) / n }));
    const start = wide ? { x: b.x, y: P[0].y } : { x: P[0].x, y: b.y }, end = wide ? { x: b.x + b.w, y: P[0].y } : { x: P[0].x, y: b.y + b.h };
    ctx.lineCap = 'round'; ctx.strokeStyle = alpha(T.ink, 0.16); ctx.lineWidth = 6 * u; ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); ctx.stroke();
    let head = start, last = -1; const seg = i => easeInOut(clamp(rv(i) * 1.6, 0, 1));
    it.forEach((_, i) => { const g = seg(i); if (g <= 0) return; const a = i ? P[i - 1] : start; head = { x: lerp(a.x, P[i].x, g), y: lerp(a.y, P[i].y, g) }; if (g >= 1) last = i; });
    ctx.strokeStyle = T.accent; ctx.lineWidth = 8 * u; ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(head.x, head.y); ctx.stroke();
    const slot = wide ? b.w / n : b.h / n, ys = wide ? Math.min(slot * 0.34, b.h * 0.17, 76 * u) : Math.min(slot * 0.42, 72 * u), ls = wide ? Math.max(20 * u, Math.min(slot * 0.16, 36 * u)) : Math.min(slot * 0.24, 38 * u);
    it.forEach((x, i) => {
      const v = clamp(rv(i) * 1.6 - 0.6, 0, 1); if (v <= 0) return; const p = P[i], k = pop(v), now = i === last && i === n - 1 ? 1 : i === last ? 0.6 : 0;
      if (now) { const pl = (lt * 0.9) % 1; ctx.strokeStyle = alpha(T.accent, (1 - pl) * now); ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.arc(p.x, p.y, dr * (1.4 + pl * 1.8), 0, 7); ctx.stroke(); }
      ctx.fillStyle = T.accent; ctx.beginPath(); ctx.arc(p.x, p.y, dr * 1.25 * k, 0, 7); ctx.fill(); ctx.fillStyle = T.paper; ctx.beginPath(); ctx.arc(p.x, p.y, dr * 0.45 * k, 0, 7); ctx.fill();
      if (wide) {
        faded(ctx, v, 16 * u, () => { label(ctx, x.value, p.x, p.y - dr * 2.4 - ys * 1.1, slot * 0.96, ys, T, { lines: 1, font: T.serif, weight: T.hw, color: T.accent, upper: false }); label(ctx, x.label, p.x, p.y + dr * 2.4, slot * 0.94, ls, T, { lines: 3 }); });
      } else faded(ctx, v, 16 * u, () => { const tx = p.x + dr * 3, w = b.x + b.w - tx; label(ctx, x.value, tx, p.y - ys * 1.02, w, ys, T, { lines: 1, align: 'left', font: T.serif, weight: T.hw, color: T.accent, upper: false }); label(ctx, x.label, tx, p.y + ys * 0.12, w, ls, T, { lines: 2, align: 'left' }); });
    });
  },
  // a ranking as a podium: the first in the middle and highest, the others stepping down to the sides
  rank(ctx, b, q, T, u, lt, rv) {
    const it = q.items, n = it.length, left = [], right = []; for (let i = 1; i < n; i++) (i % 2 ? left.unshift(i) : right.push(i)); const order = [...left, 0, ...right];
    const cw = b.w / n, w = cw * 0.82, ls = Math.max(22 * u, Math.min(cw * 0.15, 40 * u)), base = b.y + b.h - ls * 2.7, r = Math.min(w * 0.24, b.h * 0.1), hmax = base - b.y - r * 2.7, rad = Math.min((T.r || 0) * u, 18 * u);
    ctx.strokeStyle = T.ink; ctx.lineWidth = 5 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(b.x, base); ctx.lineTo(b.x + b.w, base); ctx.stroke();
    order.forEach((k, s) => {
      const v = clamp(rv(k), 0, 1); if (v <= 0) return; const x = b.x + cw * s + (cw - w) / 2, hot = k === 0, full = hmax * (1 - k * (0.62 / Math.max(1, n - 1))), h = full * pop(clamp(v * 1.3, 0, 1)), top = base - h, it0 = it[k];
      ctx.fillStyle = hot ? T.accent : T.card; ctx.beginPath(); ctx.roundRect(x, top, w, h, [rad, rad, 0, 0]); ctx.fill(); if (!hot) { ctx.strokeStyle = T.ink; ctx.lineWidth = 4 * u; ctx.stroke(); }
      const ink = hot ? onto(T, T.accent) : cardInk(T), z = Math.min(w * 0.5, full * 0.42, 150 * u);
      if (h > z * 1.1) { ctx.font = `${T.hw} ${z}px ${T.serif}`; ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(String(k + 1), x + w / 2, top + z * 0.22); ctx.textAlign = 'left'; }
      if (it0.value && h > z * 2.1) label(ctx, it0.value, x + w / 2, top + z * 1.3, w * 0.9, Math.min(z * 0.34, 40 * u), T, { lines: 1, color: ink });
      const bv = clamp(v * 1.6 - 0.6, 0, 1), by = top - r * 1.3 + Math.sin(lt * 1.5 + s) * 4 * u;
      if (hot && bv >= 1) { ctx.save(); ctx.strokeStyle = alpha(T.accent, 0.6); ctx.lineWidth = 5 * u; for (let j = 0; j < 8; j++) { const a = lt * 0.6 + (j * Math.PI) / 4, r1 = r * 1.35, r2 = r * (1.6 + 0.12 * Math.sin(lt * 4 + j)); ctx.beginPath(); ctx.moveTo(x + w / 2 + Math.cos(a) * r1, by + Math.sin(a) * r1); ctx.lineTo(x + w / 2 + Math.cos(a) * r2, by + Math.sin(a) * r2); ctx.stroke(); } ctx.restore(); }
      badge(ctx, it0.icon, x + w / 2, by, r, T, bv, hot, u);
      faded(ctx, v, 12 * u, () => label(ctx, it0.label, x + w / 2, base + ls * 0.45, cw * 0.96, ls, T, { lines: 2 }));
    });
  },
  // how much: a needle swings over a dial and settles on the level
  gauge(ctx, b, q, T, u, lt) {
    const ls = Math.min(42 * u, b.h * 0.075), sh = q.shown ? ls * 2.2 : 0, foot = (q.label ? ls * 2.5 : 0) + sh, R = Math.min(b.w * 0.4, (b.h - foot) * 0.8), th = R * 0.2, cx = b.x + b.w / 2, cy = b.y + (b.h - foot - R - th * 0.5) / 2 + R + th * 0.5;
    const k = clamp((lt - 0.3) / 1.5, 0, 1), e = easeOut(k) + Math.sin(k * Math.PI * 3) * 0.06 * (1 - k) * (k > 0), val = (q.value / 100) * e, a = Math.PI + Math.PI * val;
    ctx.lineCap = 'butt'; ctx.lineWidth = th; ctx.strokeStyle = alpha(T.ink, 0.12); ctx.beginPath(); ctx.arc(cx, cy, R, Math.PI, 2 * Math.PI); ctx.stroke();
    if (val > 0) { ctx.strokeStyle = T.accent; ctx.beginPath(); ctx.arc(cx, cy, R, Math.PI, a); ctx.stroke(); }
    ctx.strokeStyle = alpha(T.ink, 0.55); for (let i = 0; i <= 10; i++) { const t = Math.PI + (Math.PI * i) / 10, r1 = R + th * 0.65, r2 = R + th * (i % 5 ? 0.85 : 1.05); ctx.lineWidth = (i % 5 ? 3 : 5) * u; ctx.beginPath(); ctx.moveTo(cx + Math.cos(t) * r1, cy + Math.sin(t) * r1); ctx.lineTo(cx + Math.cos(t) * r2, cy + Math.sin(t) * r2); ctx.stroke(); }
    ctx.strokeStyle = T.ink; ctx.lineWidth = 11 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(cx - Math.cos(a) * th * 0.5, cy - Math.sin(a) * th * 0.5); ctx.lineTo(cx + Math.cos(a) * R * 0.84, cy + Math.sin(a) * R * 0.84); ctx.stroke();
    ctx.fillStyle = T.ink; ctx.beginPath(); ctx.arc(cx, cy, th * 0.5, 0, 7); ctx.fill(); ctx.fillStyle = T.accent; ctx.beginPath(); ctx.arc(cx, cy, th * 0.2, 0, 7); ctx.fill();
    const ends = [[q.low, cx - R], [q.high, cx + R]]; ends.forEach(([t, x]) => t && faded(ctx, (lt - 0.2) / 0.4, 8 * u, () => label(ctx, t, x, cy + th * 0.75, R * 0.8, ls * 0.75, T, { lines: 2, color: T.muted || T.ink })));
    let y = cy + th * 0.75 + (q.low || q.high ? ls * 1.9 : ls * 0.4);
    if (q.shown) { const s = 1 + 0.12 * Math.sin(clamp((lt - 1.8) / 0.3, 0, 1) * Math.PI); faded(ctx, (lt - 1.5) / 0.3, 0, () => { ctx.save(); ctx.translate(cx, y + ls); ctx.scale(s, s); label(ctx, q.shown, 0, -ls, b.w * 0.6, ls * 1.9, T, { lines: 1, font: T.serif, weight: T.hw, color: T.accent, upper: false }); ctx.restore(); }); y += sh; }
    if (q.label) faded(ctx, (lt - 0.6) / 0.4, 12 * u, () => label(ctx, q.label, cx, y, b.w * 0.94, ls, T, { lines: 2 }));
  },
  // many at the top, few at the bottom: bands that narrow, with a trickle falling through
  funnel(ctx, b, q, T, u, lt, rv) {
    const it = q.items, n = it.length, gap = 8 * u, bh = (b.h - gap * (n - 1)) / n, cx = b.x + b.w / 2, wAt = y => lerp(b.w, b.w * 0.34, (y - b.y) / b.h), shown = it.map((_, i) => clamp(rv(i), 0, 1));
    it.forEach((x, i) => {
      const v = shown[i]; if (v <= 0) return; const y0 = b.y + i * (bh + gap), y1 = y0 + bh, s = 0.7 + 0.3 * easeOut(v), w0 = wAt(y0) * s, w1 = wAt(y1 + gap) * s, last = i === n - 1;
      ctx.save(); ctx.globalAlpha *= clamp(v * 2, 0, 1); ctx.fillStyle = last ? T.accent : alpha(T.accent, 0.14 + (0.42 * i) / Math.max(1, n - 1)); ctx.beginPath(); ctx.moveTo(cx - w0 / 2, y0); ctx.lineTo(cx + w0 / 2, y0); ctx.lineTo(cx + w1 / 2, y1); ctx.lineTo(cx - w1 / 2, y1); ctx.closePath(); ctx.fill(); ctx.restore();
    });
    for (let j = 0; j < 22; j++) { const t = (lt * 0.3 + j / 22) % 1, y = b.y + t * b.h, stop = b.y + ((1 + (j % n)) * b.h) / n, band = Math.min(n - 1, ((y - b.y) / (bh + gap)) | 0); if (y > stop || shown[band] < 1) continue; ctx.fillStyle = alpha(T.ink, 0.28 * Math.min(1, (stop - y) / (20 * u))); ctx.beginPath(); ctx.arc(cx + Math.sin(j * 12.9898) * wAt(y) * 0.36, y, 6 * u, 0, 7); ctx.fill(); }
    it.forEach((x, i) => faded(ctx, shown[i] * 1.6 - 0.4, 10 * u, () => {
      const y0 = b.y + i * (bh + gap), room = wAt(y0 + bh) * 0.84, ink = i === n - 1 ? onto(T, T.accent) : T.ink, lab = T.upper ? x.label.toUpperCase() : x.label; let z = Math.min(bh * 0.4, 64 * u), zl = z * 0.6;
      const width = () => { ctx.font = `${T.hw} ${z}px ${T.serif}`; const a = x.value ? ctx.measureText(x.value).width + z * 0.35 : 0; ctx.font = `700 ${zl}px ${T.sans}`; return a + ctx.measureText(lab).width; };
      const k = Math.min(1, room / width()); z *= k; zl *= k; const tw = width(); let tx = cx - tw / 2; const ty = y0 + bh / 2; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = ink;
      if (x.value) { ctx.font = `${T.hw} ${z}px ${T.serif}`; ctx.fillText(x.value, tx, ty); tx += ctx.measureText(x.value).width + z * 0.35; } ctx.font = `700 ${zl}px ${T.sans}`; ctx.fillText(lab, tx, ty + z * 0.04);
    }));
  },
  // a loop: parts around a ring, arrows from each to the next, then one thing keeps going round
  cycle(ctx, b, q, T, u, lt, rv) {
    const it = q.items, n = it.length, ls = Math.max(22 * u, Math.min(36 * u, b.h * 0.065)), r = Math.min(b.w, b.h) * (n > 4 ? 0.085 : 0.1), cx = b.x + b.w / 2, cy = b.y + b.h / 2 - ls * 0.7, rx = b.w / 2 - Math.max(r * 1.2, b.w * 0.15), ry = (b.h - ls * 3) / 2 - r;
    const A = i => -Math.PI / 2 + (i * 2 * Math.PI) / n, at = a => ({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry }), gapA = (r * 1.5) / ((rx + ry) / 2), closed = clamp((rv(n - 1) - 0.6) * 2.5, 0, 1);
    ctx.font = `700 ${ls}px ${T.sans}`; const lw = Math.min(b.w * 0.34, rx * 1.1), boxes = it.map((x, i) => { const p = at(A(i)), ll = wrap(ctx, T.upper ? x.label.toUpperCase() : x.label, lw), w = Math.min(lw, Math.max(...ll.map(l => ctx.measureText(l).width))) / 2 + 12 * u; return [p.x - w, p.y + r * 0.8, p.x + w, p.y + r + ls * (0.6 + 1.25 * Math.min(2, ll.length))]; });
    const hit = a => { const p = at(a); return boxes.some(q => p.x > q[0] && p.x < q[2] && p.y > q[1] && p.y < q[3]); }; // arrows keep clear of the words
    for (let i = 0; i < n; i++) {
      const v = i === n - 1 ? closed : clamp(rv(i + 1) * 1.6, 0, 1); if (v <= 0) continue; let a0 = A(i) + gapA, a2 = A(i + 1) - gapA; while (a0 < a2 - 0.12 && hit(a0)) a0 += 0.02; while (a2 > a0 + 0.12 && hit(a2 + 0.04)) a2 -= 0.02; const a1 = lerp(a0, a2, easeInOut(v));
      ctx.strokeStyle = T.accent; ctx.lineWidth = 6 * u; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); for (let j = 0; j <= 24; j++) { const p = at(lerp(a0, a1, j / 24)); j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); } ctx.stroke();
      if (v > 0.9) { const p = at(a1), d = at(a1 - 0.02), ang = Math.atan2(p.y - d.y, p.x - d.x), s = 20 * u; ctx.fillStyle = T.accent; ctx.beginPath(); ctx.moveTo(p.x + Math.cos(ang) * s * 0.6, p.y + Math.sin(ang) * s * 0.6); ctx.lineTo(p.x + Math.cos(ang + 2.4) * s, p.y + Math.sin(ang + 2.4) * s); ctx.lineTo(p.x + Math.cos(ang - 2.4) * s, p.y + Math.sin(ang - 2.4) * s); ctx.closePath(); ctx.fill(); }
    }
    const turn = closed >= 1 ? (lt * 0.22) % 1 : -1; let hot = -1; it.forEach((_, i) => { if (rv(i) > 0) hot = i; }); if (turn >= 0) { hot = Math.floor(turn * n + 0.12) % n; const p = at(-Math.PI / 2 + turn * 2 * Math.PI); ctx.fillStyle = alpha(T.accent, 0.25); ctx.beginPath(); ctx.arc(p.x, p.y, 22 * u, 0, 7); ctx.fill(); ctx.fillStyle = T.accent; ctx.beginPath(); ctx.arc(p.x, p.y, 12 * u, 0, 7); ctx.fill(); }
    if (q.center?.label) faded(ctx, (lt - 0.4) / 0.4, 10 * u, () => label(ctx, q.center.label, cx, cy, rx * 0.95, ls * 1.25, T, { valign: 'middle', lines: 2, font: T.serif, weight: T.hw, upper: false }));
    it.forEach((x, i) => { const v = clamp(rv(i) * 1.6 - 0.6, 0, 1), p = at(A(i)); badge(ctx, x.icon, p.x, p.y, r, T, v, i === hot, u); faded(ctx, v, 12 * u, () => label(ctx, x.label, p.x, p.y + r + ls * 0.3, lw, ls, T, { lines: 2 })); });
  },
  // a length of time: a stopwatch sweeps once round while the figure counts up
  timer(ctx, b, q, T, u, lt) {
    const ls = Math.min(42 * u, b.h * 0.075), foot = q.label ? ls * 2.6 : 0, R = Math.min(b.w * 0.34, (b.h - foot) * 0.42), cx = b.x + b.w / 2, cy = b.y + (b.h - foot) / 2 + R * 0.12, k = easeInOut(clamp((lt - 0.3) / 1.6, 0, 1)), land = pop(clamp((lt - 1.9) / 0.4, 0, 1)), ink = cardInk(T);
    ctx.fillStyle = T.ink; ctx.fillRect(cx - R * 0.13, cy - R * 1.27, R * 0.26, R * 0.13); ctx.fillRect(cx - R * 0.05, cy - R * 1.16, R * 0.1, R * 0.18);
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.PI / 4); ctx.fillRect(-R * 0.05, -R * 1.12, R * 0.1, R * 0.14); ctx.restore();
    ctx.fillStyle = T.card; ctx.strokeStyle = T.ink; ctx.lineWidth = 8 * u; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill(); ctx.stroke();
    for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI * 2, big = i % 5 === 0, r1 = R * (big ? 0.8 : 0.85), r2 = R * 0.91; ctx.strokeStyle = alpha(ink, big ? 0.7 : 0.3); ctx.lineWidth = (big ? 4 : 2) * u; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); ctx.stroke(); }
    ctx.lineCap = 'butt'; ctx.lineWidth = R * 0.11; ctx.strokeStyle = alpha(T.accent, 0.15); ctx.beginPath(); ctx.arc(cx, cy, R * 0.66, 0, 7); ctx.stroke();
    if (k > 0) { ctx.strokeStyle = T.accent; ctx.beginPath(); ctx.arc(cx, cy, R * 0.66, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); ctx.stroke(); }
    const ha = -Math.PI / 2 + k * Math.PI * 2; ctx.strokeStyle = ink; ctx.lineWidth = 7 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ha) * R * 0.56, cy + Math.sin(ha) * R * 0.56); ctx.stroke(); ctx.fillStyle = T.accent; ctx.beginPath(); ctx.arc(cx, cy, 11 * u, 0, 7); ctx.fill();
    if (land > 0) { const pl = clamp((lt - 1.9) / 0.9, 0, 1); ctx.strokeStyle = alpha(T.accent, 1 - pl); ctx.lineWidth = 6 * u; ctx.beginPath(); ctx.arc(cx, cy, R * (1.04 + pl * 0.25), 0, 7); ctx.stroke(); }
    faded(ctx, (lt - 0.3) / 0.3, 0, () => { const z = R * 0.36, s = 1 + (land - 1) * 0.15 * (land > 0 && land < 1); ctx.save(); ctx.translate(cx, cy + R * 0.36); ctx.scale(s, s); const t = counted(q.value, k); ctx.font = `${T.hw} ${z}px ${T.serif}`; const w = ctx.measureText(q.value).width, f = Math.min(1, (R * 1.15) / w); ctx.fillStyle = T.card; ctx.fillRect((-w * f) / 2 - z * 0.15, -z * f * 0.62, w * f + z * 0.3, z * f * 1.2); label(ctx, t, 0, 0, R * 1.2, z * f, T, { valign: 'middle', lines: 1, font: T.serif, weight: T.hw, color: ink, upper: false }); ctx.restore(); });
    if (q.label) faded(ctx, (lt - 0.6) / 0.4, 12 * u, () => label(ctx, q.label, cx, cy + R * 1.1 + ls * 0.4, b.w * 0.94, ls, T, { lines: 2 }));
  },
  // "1 in 5": a row of the same thing, and the ones that count light up
  ratio(ctx, b, q, T, u, lt) {
    const n = q.n, rows = n <= 7 ? 1 : 2, cols = Math.ceil(n / rows), ns = Math.min(b.h * 0.22, 150 * u), ls = Math.min(40 * u, b.h * 0.07);
    faded(ctx, (lt - 0.15) / 0.35, 14 * u, () => label(ctx, q.value, b.x + b.w / 2, b.y, b.w * 0.94, ns, T, { lines: 1, font: T.serif, weight: T.hw, color: T.accent, upper: false }));
    let y = b.y + ns * 1.12; if (q.label) { faded(ctx, (lt - 0.45) / 0.35, 10 * u, () => label(ctx, q.label, b.x + b.w / 2, y, b.w * 0.94, ls, T, { lines: 1 })); y += ls * 1.7; }
    const cell = Math.min(b.w / cols, (b.y + b.h - y) / rows), r = cell * 0.38, x0 = b.x + (b.w - cell * cols) / 2, y0 = y + (b.y + b.h - y - cell * rows) / 2, all = 0.5 + n * 0.08, done = clamp((lt - all - 0.3 - q.a * 0.25) / 0.4, 0, 1);
    for (let i = 0; i < n; i++) {
      const c = i % cols, row = (i / cols) | 0, px = x0 + cell * (c + 0.5), py = y0 + cell * (row + 0.5) + Math.sin(lt * 2 + i * 0.8) * 3 * u, v = clamp((lt - 0.5 - i * 0.08) / 0.35, 0, 1), on = i < q.a ? clamp((lt - all - 0.2 - i * 0.25) / 0.4, 0, 1) : 0;
      if (v <= 0) continue;
      if (on > 0) badge(ctx, q.icon, px, py, r, T, on, true, u);
      else { const k = pop(v); ctx.save(); ctx.globalAlpha *= 1 - 0.55 * done; ctx.translate(px, py); ctx.scale(k, k); drawIcon(ctx, q.icon, 0, 0, r * 1.6, T.ink, 1, 1.9); ctx.restore(); }
    }
  },
  // two or three ideas as circles that slide together; where they meet is the point
  venn(ctx, b, q, T, u, lt, rv) {
    const it = q.items, n = it.length, ls = Math.max(22 * u, Math.min(38 * u, b.h * 0.07)), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const R = n === 3 ? Math.min(b.w / 3.2, b.h / 3.05) : Math.min(b.w * 0.3, b.h * 0.47), d = R * (n === 3 ? 0.62 : 0.58), angs = n === 3 ? [Math.PI * 7 / 6, Math.PI * 11 / 6, Math.PI / 2] : [Math.PI, 0];
    const C = angs.map(a => ({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d * (n === 3 ? 1 : 0) + (n === 3 ? -R * 0.08 : 0), a }));
    const at = (c, i) => { const v = clamp(rv(i), 0, 1), k = (1 - easeOut(v)) * R * 0.9; return { x: c.x + Math.cos(c.a) * k, y: c.y + Math.sin(c.a) * k, v }; }, P = C.map(at), circle = p => { ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, 7); };
    P.forEach(p => { if (p.v <= 0) return; ctx.save(); ctx.globalAlpha *= clamp(p.v * 2, 0, 1); circle(p); ctx.fillStyle = alpha(T.accent, 0.14); ctx.fill(); ctx.strokeStyle = T.ink; ctx.lineWidth = 5 * u; ctx.stroke(); ctx.restore(); });
    const mv = clamp(rv(n) * 1.3, 0, 1);
    if (mv > 0) { ctx.save(); P.slice(0, -1).forEach(p => { circle(p); ctx.clip(); }); circle(P[n - 1]); ctx.fillStyle = alpha(T.accent, mv); ctx.fill(); ctx.restore(); }
    it.forEach((x, i) => faded(ctx, P[i].v * 1.6 - 0.6, 10 * u, () => { const c = C[i], k = n === 3 ? 0.5 : 0.48; label(ctx, x.label, c.x + Math.cos(c.a) * R * k, c.y + Math.sin(c.a) * R * k * (n === 3 ? 1 : 0), R * (n === 3 ? 0.9 : 0.8), ls, T, { valign: 'middle', lines: 3 }); }));
    if (mv > 0) {
      const mx = P.reduce((a, p) => a + p.x, 0) / n, my = P.reduce((a, p) => a + p.y, 0) / n, s = ls * 1.1, w = Math.min(R * 1.5, b.w * 0.5), h = label(ctx, q.center.label, 0, 0, w - s, s, T, { measure: true, lines: 2, weight: 800 }), k = pop(mv);
      ctx.save(); ctx.translate(mx, my); ctx.scale(k, k); ctx.font = `800 ${s}px ${T.sans}`; const tw = Math.min(w, Math.max(...wrap(ctx, T.upper ? q.center.label.toUpperCase() : q.center.label, w - s).map(l => ctx.measureText(l).width)) + s);
      ctx.fillStyle = T.ink; ctx.beginPath(); ctx.roundRect(-tw / 2, -h / 2 - s * 0.35, tw, h + s * 0.7, Math.min((T.r || 0) * u, h)); ctx.fill(); label(ctx, q.center.label, 0, 0, w - s, s, T, { valign: 'middle', lines: 2, weight: 800, color: onto(T, T.ink) }); ctx.restore();
    }
  },
  // one situation, two ways out: the path forks and something keeps trying both
  choice(ctx, b, q, T, u, lt, rv) {
    const ls = Math.max(22 * u, Math.min(38 * u, b.h * 0.07)), r0 = Math.min(b.w, b.h) * 0.1, r = Math.min(b.w, b.h) * 0.11, cx = b.x + b.w / 2, top = { x: cx, y: b.y + r0 + 4 * u }, fork = { x: cx, y: b.y + b.h * 0.46 };
    const ends = [0.2, 0.8].map(f => ({ x: b.x + b.w * f, y: b.y + b.h - ls * 2.8 - r })), stem = easeInOut(clamp((lt - 0.35) / 0.45, 0, 1));
    const curve = (e, t) => ({ x: (1 - t) ** 2 * fork.x + 2 * t * (1 - t) * e.x + t * t * e.x, y: (1 - t) ** 2 * fork.y + 2 * t * (1 - t) * fork.y + t * t * e.y });
    ctx.strokeStyle = T.accent; ctx.lineWidth = 8 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(cx, top.y + r0); ctx.lineTo(cx, lerp(top.y + r0, fork.y, stem)); ctx.stroke();
    const br = q.items.map((_, i) => easeInOut(clamp(rv(i) * 1.6, 0, 1)) * (stem >= 1));
    q.items.forEach((_, i) => { if (br[i] <= 0) return; ctx.beginPath(); for (let j = 0; j <= 24; j++) { const p = curve(ends[i], (j / 24) * br[i]); j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); } ctx.lineTo(curve(ends[i], br[i]).x, Math.min(curve(ends[i], br[i]).y, ends[i].y - r)); ctx.stroke(); });
    if (stem >= 1) { const k = pop(clamp((lt - 0.8) / 0.3, 0, 1)); ctx.save(); ctx.translate(fork.x, fork.y); ctx.rotate(Math.PI / 4); ctx.scale(k, k); ctx.fillStyle = T.ink; ctx.fillRect(-14 * u, -14 * u, 28 * u, 28 * u); ctx.restore(); }
    if (br.every(x => x >= 1)) { const t = (lt * 0.45) % 2, side = t < 1 ? 0 : 1, f = t % 1, p = f < 0.35 ? { x: cx, y: lerp(top.y + r0, fork.y, f / 0.35) } : curve(ends[side], (f - 0.35) / 0.65); ctx.fillStyle = alpha(T.accent, 0.25); ctx.beginPath(); ctx.arc(p.x, p.y, 22 * u, 0, 7); ctx.fill(); ctx.fillStyle = T.ink; ctx.beginPath(); ctx.arc(p.x, p.y, 11 * u, 0, 7); ctx.fill(); }
    badge(ctx, q.center.icon, top.x, top.y, r0, T, clamp(lt / 0.5, 0, 1), true, u);
    if (q.center.label) faded(ctx, (lt - 0.3) / 0.4, 10 * u, () => label(ctx, q.center.label, cx + r0 * 1.35, top.y, b.x + b.w - cx - r0 * 1.4, ls * 1.1, T, { align: 'left', valign: 'middle', lines: 3 }));
    q.items.forEach((x, i) => { const v = clamp(rv(i) * 1.6 - 0.6, 0, 1), e = ends[i]; badge(ctx, x.icon, e.x, e.y + Math.sin(lt * 1.4 + i * 2) * 4 * u, r, T, v, false, u); faded(ctx, v, 12 * u, () => label(ctx, x.label, e.x, e.y + r + ls * 0.35, b.w * 0.42, ls, T, { lines: 2 })); });
  },
  // a few messages, as a phone shows them: the other side types, then the bubble pops in
  chat(ctx, b, q, T, u, lt, rv) {
    const it = q.items, fs = Math.max(26 * u, Math.min(46 * u, b.w * 0.05)), pad = fs * 0.75, maxW = b.w * 0.74, rad = (T.r || 0) > 2 ? fs * 1.1 : fs * 0.25, gap = fs * 0.75, ns = fs * 0.62, typeH = fs * 2.1;
    let side = 0; const sides = it.map((x, i) => (i ? (side = x.value && it[i - 1].value && x.value === it[i - 1].value ? side : 1 - side) : 0));
    ctx.font = `600 ${fs}px ${T.sans}`; const L = it.map(x => wrap(ctx, x.label, maxW - 2 * pad).slice(0, 4)), W = L.map(ls => Math.max(...ls.map(l => ctx.measureText(l).width)) + 2 * pad), named = it.map((x, i) => !!x.value && (!i || x.value !== it[i - 1].value)), H = L.map((ls, i) => ls.length * fs * 1.24 + pad * 1.3 + (named[i] ? ns * 1.6 : 0));
    const st = it.map((_, i) => clamp(rv(i), 0, 1)), hOf = i => (st[i] < 0.45 ? typeH + (named[i] ? ns * 1.6 : 0) : H[i]), total = st.reduce((a, v, i) => a + (v > 0 ? hOf(i) + gap : 0), 0), last = H.reduce((a, h) => a + h + gap, -gap), top = b.y + Math.max(0, (b.h - last) / 2), off = Math.max(0, total - gap - (b.y + b.h - top)); // centred on how it ends
    ctx.save(); ctx.beginPath(); ctx.rect(b.x - 10 * u, b.y, b.w + 20 * u, b.h); ctx.clip(); let y = top - off;
    it.forEach((x, i) => {
      const v = st[i]; if (v <= 0) return; const right = sides[i] === 1, fill = right ? T.accent : T.card, ink = right ? onto(T, T.accent) : cardInk(T), h = hOf(i);
      ctx.save(); ctx.globalAlpha *= clamp((y + h - b.y) / h, 0, 1); // a message scrolling out at the top fades
      let by = y; if (named[i]) { ctx.font = `700 ${ns}px ${T.sans}`; ctx.fillStyle = T.muted || T.ink; ctx.textBaseline = 'top'; ctx.textAlign = right ? 'right' : 'left'; ctx.fillText(T.upper ? x.value.toUpperCase() : x.value, right ? b.x + b.w - rad * 0.5 : b.x + rad * 0.5, y); ctx.textAlign = 'left'; by += ns * 1.6; }
      if (v < 0.45) {
        const w = fs * 3.6, bx = right ? b.x + b.w - w : b.x, k = pop(v / 0.15); ctx.save(); ctx.translate(bx + (right ? w : 0), by + typeH); ctx.scale(k, k); ctx.translate(-bx - (right ? w : 0), -by - typeH);
        ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(bx, by, w, typeH, Math.min(rad, typeH / 2)); ctx.fill(); if (!right) { ctx.strokeStyle = T.ink; ctx.lineWidth = 3 * u; ctx.stroke(); }
        for (let j = 0; j < 3; j++) { ctx.fillStyle = alpha(ink === T.ink ? T.ink : ink, 0.4 + 0.6 * Math.max(0, Math.sin(lt * 9 - j * 0.9))); ctx.beginPath(); ctx.arc(bx + w * (0.3 + j * 0.2), by + typeH / 2 - Math.max(0, Math.sin(lt * 9 - j * 0.9)) * 5 * u, fs * 0.17, 0, 7); ctx.fill(); }
        ctx.restore();
      } else {
        const w = W[i], bh = h - (named[i] ? ns * 1.6 : 0), bx = right ? b.x + b.w - w : b.x, k = pop((v - 0.45) / 0.3); ctx.save(); ctx.translate(bx + (right ? w : 0), by + bh); ctx.scale(k, k); ctx.translate(-bx - (right ? w : 0), -by - bh);
        ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(bx, by, w, bh, Math.min(rad, bh / 2)); ctx.fill(); const tx = right ? bx + w - rad * 0.3 : bx + rad * 0.3; ctx.beginPath(); ctx.moveTo(tx - fs * 0.4, by + bh - fs * 0.6); ctx.lineTo(right ? bx + w + fs * 0.35 : bx - fs * 0.35, by + bh + fs * 0.05); ctx.lineTo(tx + (right ? -fs * 0.9 : fs * 0.9), by + bh - fs * 0.1); ctx.fill();
        if (!right) { ctx.strokeStyle = T.ink; ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.roundRect(bx, by, w, bh, Math.min(rad, bh / 2)); ctx.stroke(); }
        ctx.font = `600 ${fs}px ${T.sans}`; ctx.fillStyle = ink; ctx.textBaseline = 'top'; L[i].forEach((l, j) => ctx.fillText(l, bx + pad, by + pad * 0.65 + j * fs * 1.24)); ctx.restore();
      }
      ctx.restore(); y += h + gap;
    });
    ctx.restore();
  },
};

// Draws the picture of a graphic into a box. reveal = seconds at which each part is said (else they follow one another).
export function drawPicture(ctx, b, q, T, u, lt, d, reveal) {
  if (q?.type === 'sketch') return drawSketch(ctx, b, q, T, u, lt);
  const fn = PIC[q?.type]; if (!fn) return; const n = Math.max(1, (q.items || q.places || []).length), step = clamp((d - 2) / n, 0.22, 0.75);
  // a part after the named ones (the middle of a venn) comes after the last of them
  const at = i => (Array.isArray(reveal) && reveal[i] != null ? reveal[i] : i >= n ? Math.max(0.35 + i * step, at(n - 1) + 0.7) : 0.35 + i * step), rv = i => clamp((lt - at(i)) / 0.55, 0, 1);
  ctx.save(); fn(ctx, b, q, T, u, lt, rv); ctx.restore();
}
