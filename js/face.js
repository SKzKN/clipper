// Where the speaker's face is, measured in the picture itself. The AI that looks at the frames says where it sees a face,
// and that is good enough to know which one is meant, but its edges can be far off (a chin that is really at 68 % of the
// height was put at 51 %), and then a drawing lands on the mouth. So its answer is only the place to start looking: the
// colour of the skin is taken from there, and the patch of that colour is the face. Works for any skin colour, in the
// browser, in a few milliseconds a frame. Boxes are [x, y, width, height] in percent of the frame.

// One frame → the box of the skin of the face (forehead to chin), or null.
export function skinIn(canvas, hint) {
  const W = 108, H = Math.max(24, Math.round(W * canvas.height / canvas.width)), c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(canvas, 0, 0, W, H);
  let d; try { d = g.getImageData(0, 0, W, H).data; } catch { return null; }
  const n = W * H, Y = new Float32Array(n), B = new Float32Array(n), R = new Float32Array(n), skin = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = d[i * 4], v = d[i * 4 + 1], b = d[i * 4 + 2]; Y[i] = 0.299 * r + 0.587 * v + 0.114 * b; B[i] = 128 - 0.169 * r - 0.331 * v + 0.5 * b; R[i] = 128 + 0.5 * r - 0.419 * v - 0.081 * b;
    skin[i] = Y[i] > 35 && R[i] > 134 && R[i] < 180 && B[i] > 75 && B[i] < 128 && r > v && v >= b * 0.92 ? 1 : 0;
  }
  // the colour of this face, in this light: the middle of what is there where the face should be
  const [hx, hy, hw, hh] = hint, cx = (hx + hw / 2) / 100 * W, cy = (hy + hh / 2) / 100 * H, rx = hw / 250 * W, ry = hh / 250 * H, seed = [];
  for (let y = Math.max(0, Math.round(cy - ry)); y < Math.min(H, cy + ry); y++) for (let x = Math.max(0, Math.round(cx - rx)); x < Math.min(W, cx + rx); x++) if (skin[y * W + x]) seed.push(y * W + x);
  if (seed.length < 20) return null;
  const mid = a => { const s = seed.map(i => a[i]).sort((p, q) => p - q); return s[s.length >> 1]; }, y0 = mid(Y), b0 = mid(B), r0 = mid(R), near = new Uint8Array(n), m = new Uint8Array(n);
  for (let i = 0; i < n; i++) near[i] = skin[i] && Math.abs(B[i] - b0) < 11 && Math.abs(R[i] - r0) < 11 && Y[i] > y0 * 0.5 && Y[i] < y0 * 1.65 ? 1 : 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { let k = 0; for (let a = -W; a <= W; a += W) for (let b = -1; b < 2; b++) k += near[y * W + x + a + b]; m[y * W + x] = k >= 5 ? 1 : 0; }
  // the largest patch of it, the nearer to the place the better
  const done = new Uint8Array(n); let best = null;
  for (let i = 0; i < n; i++) {
    if (!m[i] || done[i]) continue; const todo = [i], px = []; done[i] = 1; let sx = 0, sy = 0;
    while (todo.length) { const j = todo.pop(); px.push(j); sx += j % W; sy += (j / W) | 0; for (const k of [j - 1, j + 1, j - W, j + W]) if (k >= 0 && k < n && m[k] && !done[k]) { done[k] = 1; todo.push(k); } }
    if (px.length < n * 0.008) continue; const v = px.length / (1 + 4 * Math.hypot((sx / px.length - cx) / W, (sy / px.length - cy) / H)); if (!best || v > best.v) best = { v, px };
  }
  if (!best) return null;
  const rows = new Int32Array(H), cols = new Int32Array(W); for (const j of best.px) { rows[(j / W) | 0]++; cols[j % W]++; }
  const span = (a, f) => { const top = Math.max(...a) * f; let p = 0, q = a.length - 1; while (a[p] <= top) p++; while (a[q] <= top) q--; return [p, q + 1]; }, [xa, xb] = span(cols, 0.18), [ya, yb] = span(rows, 0.22);
  return [xa / W * 100, ya / H * 100, (xb - xa) / W * 100, (yb - ya) / H * 100];
}

// Several frames → one box that holds the face through them, hair included. hint: where the AI saw it.
// A measurement counts only when it is shaped like a face, lies where the AI saw one, and most frames agree. Otherwise the
// AI's own box is used, a little larger, because nobody checked it.
export function faceBox(frames, hint) {
  if (!frames.length) return hint || null; const said = !!hint; hint ||= frames[0].height > frames[0].width ? [24, 18, 52, 40] : [32, 12, 36, 60]; // it said nothing: look where a speaker usually is
  const [hx, hy, hw, hh] = hint, box = (x0, y0, x1, y1) => { const a = Math.max(0, x0), b = Math.max(0, y0); return [a, b, Math.min(100, x1) - a, Math.min(100, y1) - b].map(v => +v.toFixed(1)); };
  const got = frames.map(c => { try { return skinIn(c, hint); } catch { return null; } }).filter((b, i) => {
    if (!b) return false; const [x, y, w, h] = b, long = h * frames[i].height / (w * frames[i].width), big = w * h / (hw * hh);
    return long > 0.8 && long < 2.6 && big > 0.35 && big < 4 && Math.abs(x + w / 2 - hx - hw / 2) < hw && Math.abs(y + h / 2 - hy - hh / 2) < hh;
  });
  // where they are most of the time: a short lean to the side, or one frame measured wrong, is left out
  const over = (a, b) => { const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]), h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]); return w > 0 && h > 0 ? w * h / (a[2] * a[3] + b[2] * b[3] - w * h) : 0; };
  const sum = b => got.reduce((n, c) => n + over(b, c), 0), mid = got.reduce((m, b) => (m && sum(m) >= sum(b) ? m : b), null), kept = got.filter(b => over(b, mid) >= 0.45);
  if (!kept.length || kept.length < frames.length * 0.5) return !said ? null : box(hx - hw * 0.08, hy - hh * 0.05, hx + hw * 1.08, hy + hh * 1.15);
  let x0 = Math.min(...kept.map(b => b[0])), y0 = Math.min(...kept.map(b => b[1])), x1 = Math.max(...kept.map(b => b[0] + b[2])), y1 = Math.max(...kept.map(b => b[1] + b[3])); const w = x1 - x0, h = y1 - y0;
  x0 -= w * 0.1; x1 += w * 0.1; y0 -= h * 0.1; // the hair
  if (w * h < hw * hh * 0.8) { x0 = Math.min(x0, hx); y0 = Math.min(y0, hy); x1 = Math.max(x1, hx + hw); y1 = Math.max(y1, hy + hh); } // half a face in the light: keep the AI's box as well
  return box(x0, y0, x1, y1);
}

// One frame nobody has looked at → the box of the face in it, hair included, or null. It is looked for in several places,
// and the box that most of them lead to is the face. A wall or a wooden table can have the colour of skin, but it is even:
// a face has eyes, a mouth and shadows.
export function findFace(canvas) {
  const tall = canvas.height > canvas.width, places = tall ? [[24, 14, 52, 40], [10, 14, 46, 38], [44, 14, 46, 38], [30, 8, 40, 28]] : [[38, 12, 24, 50], [50, 12, 24, 50], [26, 12, 24, 50], [62, 12, 24, 50], [14, 12, 24, 50], [44, 8, 14, 30]];
  const W = 80, H = Math.max(20, Math.round(W * canvas.height / canvas.width)), s = document.createElement('canvas'); s.width = W; s.height = H; const g = s.getContext('2d', { willReadFrequently: true }); g.drawImage(canvas, 0, 0, W, H);
  let d; try { d = g.getImageData(0, 0, W, H).data; } catch { return null; }
  const relief = ([x, y, w, h]) => { let n = 0, a = 0, q = 0; for (let j = Math.floor((y + h * 0.2) / 100 * H); j < (y + h * 0.8) / 100 * H && j < H; j++) for (let i = Math.floor((x + w * 0.2) / 100 * W); i < (x + w * 0.8) / 100 * W && i < W; i++) { const k = (j * W + i) * 4, v = 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2]; n++; a += v; q += v * v; } return n ? Math.sqrt(Math.max(0, q / n - (a / n) ** 2)) : 0; };
  const got = []; for (const at of places) {
    const b = skinIn(canvas, at); if (!b) continue; const [x, y, w, h] = b, long = h * canvas.height / (w * canvas.width), big = w * h / 1e4;
    if (long > 0.85 && long < 2.4 && big > 0.012 && big < 0.4 && y < 45 && y + h > 20) got.push(b);
  }
  const near = (a, b) => Math.abs(a[0] + a[2] / 2 - b[0] - b[2] / 2) < Math.max(a[2], b[2]) * 0.35 && Math.abs(a[1] + a[3] / 2 - b[1] - b[3] / 2) < Math.max(a[3], b[3]) * 0.35, votes = b => got.filter(c => near(b, c)).length;
  const worth = b => votes(b) * Math.min(1, relief(b) / 22) * (b[3] > 75 ? 0.75 : 1), best = got.reduce((m, b) => (m && worth(m) >= worth(b) ? m : b), null); if (!best) return null;
  const [x, y, w, h] = best, a = Math.max(0, x - w * 0.1), t = Math.max(0, y - h * 0.15); return [a, t, Math.min(100, x + w * 1.1) - a, Math.min(100, y + h) - t];
}
