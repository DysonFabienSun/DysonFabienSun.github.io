// The same clips in the same four boxes, twice: first by game folder, then by when they were recorded. One new recording joins at the front.
// Same point format as sorter.js. Wide: four boxes in a row (1200 across). Narrow: two by two (600 across).
import { PALETTE } from "./sorter.js";
export { PALETTE };
const NX = 20, NY = 11, S = 6, TW = NX * S, TH = NY * S, PLAY = [3, 3, 2, 2, 1, 0], cell = [];
for (let r = 0; r < NY; r++) for (let c = 0; c < NX; c++) if (!((r === 0 || r === NY - 1) && (c === 0 || c === NX - 1))) cell.push([(c + 0.5) * S, (r + 0.5) * S, Math.abs(r - 5) <= (PLAY[c - 7] ?? -1) ? 1 : 0]);
const PER = cell.length;
export const GAMES = ["Call of Duty", "VALORANT", "Tarkov", "Helldivers 2"], DAYS = ["Today", "Yesterday", "2 days ago", "3 days ago"];
// the game of each clip, newest first; the first one is recorded while you watch
const ORDER = [3, 0, 1, 0, 2, 1, 3, 0, 1, 2, 3, 0, 2, 1, 2, 3];
export function createTimeline(wide) {
  const W = wide ? 1200 : 600, across = wide ? 4 : 2, fw = (W - 20 * (across - 1)) / across, head = wide ? 38 : 46, tag = wide ? 26 : 32, gx = (fw - 2 * TW) / 3, fh = head + 16 + 2 * (TH + tag) + 8;
  const boxes = GAMES.map((_, g) => ({ x: (g % across) * (fw + 20), y: ((g / across) | 0) * (fh + 20), w: fw, h: fh })), H = (4 / across) * (fh + 20) - 20;
  const slot = (n) => { const b = boxes[n >> 2], k = n & 3; return [b.x + gx + (k % 2) * (TW + gx), b.y + head + 16 + (k >> 1) * (TH + tag)]; };
  const inFolder = []; { const n = [0, 0, 0, 0]; ORDER.forEach((g, i) => { if (i) inFolder[i] = g * 4 + n[g]++; }); inFolder[0] = ORDER[0] * 4 + 3; }
  const put = (n, i, size) => { const [x, y] = slot(n); return cell.map(([a, b, p]) => [(x + a) / W, (y + b) / W, p ? 5 : ORDER[i], size]); };
  const p = []; ORDER.forEach((_, i) => p.push(...put(inFolder[i], i, i ? 1 : 0.01)));
  const s = { shape: { p, edge: [], ar: W / H, sp: S / W }, W, H, boxes, head, tag, slots: Array.from({ length: 16 }, (_, n) => { const [x, y] = slot(n); return { x, y: y + TH, w: TW }; }), merged: false, fresh: 0, clock: 0, queue: [] };
  // which game sits in each slot right now, or -1
  s.who = () => { const out = Array(16).fill(-1); ORDER.forEach((g, i) => { if (i || s.fresh) out[s.merged ? i : inFolder[i]] = g; }); return out; };
  const send = (i, n, size, wait, spread) => put(n, i, size).forEach((q, k) => s.queue.push([s.clock + wait + spread * (0.6 * (1 - cell[k][1] / TH) + 0.4 * Math.random()), i * PER + k, q]));
  s.merge = () => { if (s.merged) return; s.merged = true; s.queue = []; // the hidden clip waits just above its place, so it drops in
    ORDER.forEach((_, i) => { if (i) send(i, i, 1, i * 0.05, 0.25); }); put(0, 0, 0.01).forEach((q, k) => s.queue.push([s.clock + 0.5, k, [q[0], q[1] - 0.09, q[2], q[3]]])); };
  s.arrive = () => { if (!s.merged || s.fresh) return false; s.fresh = 1; s.queue = s.queue.filter(([, id]) => id >= PER); send(0, 0, 1, 0, 0.35); return true; };
  s.split = () => { s.merged = false; s.fresh = 0; s.queue = []; ORDER.forEach((_, i) => send(i, inFolder[i], i ? 1 : 0.01, i * 0.03, 0.25)); };
  s.tick = (dt, now = false) => { s.clock += dt; const hit = []; s.queue = s.queue.filter(([t, id, q]) => { if (!now && t > s.clock) return true; p[id] = q; hit.push(id); return false; }); return hit; };
  return s;
}
