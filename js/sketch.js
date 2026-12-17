// A diagram drawn by hand, stroke after stroke, for what neither a list nor a ready-made picture can show.
// { type: 'sketch', view: [w, h], parts: [...] } in the view's own units. A part is a stroke { d, c, w, fill, dash, flow } or
// lettering { text, x, y, size, c, align }. `at` = when it is drawn (seconds into the graphic), `dur` = how long that takes,
// `move` = [{ at, dur, x, y, rot }…] places a part is carried to (rot in degrees, round `pivot`), `shake` = a drill's tremble,
// `out` = when it goes away again.
import { clamp, lerp, easeInOut, easeOut } from './util.js';

const LEN = {};
const pathLen = d => { if (LEN[d] == null) { const el = document.createElementNS('http://www.w3.org/2000/svg', 'path'); el.setAttribute('d', d); try { LEN[d] = el.getTotalLength() || 1; } catch { LEN[d] = 1; } } return LEN[d]; };
const PATHS = {};
const colour = (c, T) => ({ ink: T.ink, accent: T.accent, muted: T.muted, paper: T.paper, card: T.card, mark: T.print?.label || T.accent }[c] || (/^#[0-9a-f]{6}$/i.test(c || '') ? c : T.ink));

function placeAt(part, t) {
  let x = 0, y = 0, rot = 0;
  for (const m of part.move || []) { if (t <= m.at) break; const k = easeInOut(clamp((t - m.at) / (m.dur || 0.5), 0, 1)); x = lerp(x, m.x ?? x, k); y = lerp(y, m.y ?? y, k); rot = lerp(rot, m.rot ?? rot, k); }
  return { x, y, rot };
}
export function drawSketch(ctx, b, q, T, u, t) {
  const [vw, vh] = q.view || [900, 600], s = Math.min(b.w / vw, b.h / vh);
  ctx.save(); ctx.translate(b.x + (b.w - vw * s) / 2, b.y + (b.h - vh * s) / 2); ctx.scale(s, s); ctx.lineCap = ctx.lineJoin = 'round';
  if (q.clip) { ctx.beginPath(); ctx.rect(0, 0, vw, vh); ctx.clip(); } // for a scene that runs on past its edges, like a sea
  for (const p of q.parts || []) {
    const lt = t - (p.at || 0); if (lt <= 0) continue;
    const gone = p.out != null ? clamp((p.out - t) / 0.25, 0, 1) : 1; if (gone <= 0) continue;
    const m = placeAt(p, t), [px, py] = p.pivot || [0, 0], live = p.shake && t > (p.shake.from || 0) && t < (p.shake.to ?? 1e9) ? p.shake.by || 2 : 0;
    ctx.save(); ctx.globalAlpha *= gone * (p.alpha ?? 1); ctx.translate(m.x + live * Math.sin(t * 71), m.y + live * Math.sin(t * 53));
    if (m.rot) { ctx.translate(px, py); ctx.rotate(m.rot * Math.PI / 180); ctx.translate(-px, -py); }
    if (p.text) {
      const k = clamp(lt / 0.28, 0, 1), z = p.size || 44; ctx.globalAlpha *= k; ctx.translate(p.x, p.y + (1 - easeOut(k)) * 14); ctx.rotate((p.tilt || 0) * Math.PI / 180);
      ctx.font = `${T.hw} ${z}px ${T.serif}`; ctx.textAlign = p.align || 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = colour(p.c, T); ctx.fillText(p.text, 0, 0);
    } else if (p.d) {
      const path = (PATHS[p.d] ||= new Path2D(p.d)), k = easeInOut(clamp(lt / (p.dur || 0.5), 0, 1));
      if (p.fill) { ctx.save(); ctx.globalAlpha *= p.w === 0 ? k : clamp(k * 2 - 1, 0, 1); ctx.fillStyle = colour(p.fill, T); ctx.fill(path); ctx.restore(); }
      if (p.w !== 0) {
        ctx.strokeStyle = colour(p.c, T); ctx.lineWidth = p.w || 7;
        if (p.flow) { ctx.globalAlpha *= k; ctx.lineCap = 'butt'; ctx.setLineDash(p.dash || [12, 12]); ctx.lineDashOffset = live || !p.shake ? -t * p.flow : 0; }
        else if (p.dash) { ctx.globalAlpha *= k; ctx.setLineDash(p.dash); }
        else if (k < 1) { const L = pathLen(p.d); ctx.setLineDash([L, L]); ctx.lineDashOffset = L * (1 - k); }
        ctx.stroke(path);
      }
    }
    ctx.restore();
  }
  ctx.restore();
}
