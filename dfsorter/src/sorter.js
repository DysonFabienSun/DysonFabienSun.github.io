// The opening: twelve clips made of dots. Kept clips stay whole, clips marked for deletion crumble into a pile. Nothing is ever lost, so U brings them back.
// Units: the stage is 600 wide and 450 high. A point is [x, y, colour, size] in widths.
export const W = 600, H = 450, COLS = 4, CLIPS = 12;
const S = 6, NX = 22, NY = 12, TW = NX * S, TH = NY * S, GAP = 16, X0 = 12, Y0 = 4;
export const PALETTE = ["#E3A24A", "#E279AC", "#A3C45A", "#5F8FE8", "#A37FEA", "#F4F7FA", "#7C5C30", "#7B4662", "#5C6D38", "#3B5482", "#5D4B84", "#7D8894"];
// here colour means the verdict: greys are undecided, cyan is kept, coral is marked for deletion
export const VERDICTS = ["#7F8FA1", "#94A3B3", "#6C7C8E", "#43B6C3", "#C4545C", "#F4F7FA", "#E58A8E"];
const GREY = [0, 1, 2, 1, 2, 0, 1, 0, 2, 0, 1, 2];
const cell = [];
for (let r = 0; r < NY; r++) for (let c = 0; c < NX; c++) {
  if ((r === 0 || r === NY - 1) && (c === 0 || c === NX - 1)) continue; // corners off
  const play = Math.abs(r - 5.5) <= ([3.5, 2.5, 2.5, 1.5, 1.5, 0.5][c - 8] ?? -1);
  cell.push([(c + 0.5) * S, (r + 0.5) * S, play ? 1 : 0]);
}
export const PER = cell.length;
const spot = (k) => [X0 + (k % COLS) * (TW + GAP), Y0 + ((k / COLS) | 0) * (TH + GAP)];
export const frame = (k) => { const [x, y] = spot(k); return { x: x / W, y: y / H, w: TW / W, h: TH / H }; };
const unit = (x, y, c, s) => [x / W, y / W, c, s];
const home = (k) => { const [x, y] = spot(k); return cell.map(([a, b, p]) => unit(x + a, y + b, p ? 5 : GREY[k], 1)); };
// the Keep tray: the same clips at just under half the size
const KEEP = { x: 10, y: 316, k: 0.48, gap: 7 };
const kept = (k, n) => { const x = KEEP.x + (n % 4) * (TW * KEEP.k + KEEP.gap), y = KEEP.y + ((n / 4) | 0) * (TH * KEEP.k + KEEP.gap); return cell.map(([a, b, p]) => unit(x + a * KEEP.k, y + b * KEEP.k, p ? 5 : 3, 0.56)); };
// the Delete later tray: a mound, filled from the floor up
const mound = (() => { const p = [], q = 3.15, mid = 453, floor = 444; let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let r = 0; r < 60; r++) for (let c = -48; c <= 48; c++) { const x = (c + (r % 2) / 2) * q, y = r * q * 0.9; if (Math.abs(x) > 141) continue; p.push([mid + x + (rnd() - 0.5) * 1.3, floor - y - rnd() * 1.1, y + (x / 141) ** 2 * 62 + 7 * Math.sin(x * 0.045 + 1)]); }
  return p.sort((a, b) => a[2] - b[2]).slice(0, PER * CLIPS); })();
const crumbs = (k, n) => mound.slice(n * PER, (n + 1) * PER).sort((a, b) => a[0] - b[0]).map(([x, y]) => [x, y]).reduce((out, m, i) => { out[order[i]] = unit(m[0], m[1], cell[order[i]][2] ? 6 : 4, 0.62); return out; }, []);
const loose = cell.map(([x]) => x + Math.random() * 90), order = cell.map((_, i) => i).sort((a, b) => loose[a] - loose[b]); // roughly left to right, mixed on the way down

export function createSorter() {
  const p = []; for (let k = 0; k < CLIPS; k++) p.push(...home(k));
  const s = { shape: { p, edge: [], ar: W / H, sp: S / W }, log: [], queue: [], clock: 0, dirty: false };
  const send = (k, to, spread) => { to.forEach((q, i) => { const id = k * PER + i; s.queue.push([s.clock + spread * (0.55 * (1 - cell[i][1] / TH) + 0.45 * Math.random()), id, q]); }); };
  const count = (v) => s.log.filter((m) => m === v).length;
  s.count = count; Object.defineProperty(s, "at", { get: () => s.log.length }); Object.defineProperty(s, "done", { get: () => s.log.length === CLIPS });
  // later orders for the same dots overrule earlier ones
  const drop = (k) => { s.queue = s.queue.filter(([, id]) => (id / PER | 0) !== k); };
  s.mark = (v) => { if (s.done) return false; const k = s.at; drop(k); send(k, v === "K" ? kept(k, count("K")) : crumbs(k, count("D")), v === "K" ? 0.12 : 0.34); s.log.push(v); return true; };
  s.undo = () => { if (!s.at) return false; s.log.pop(); const k = s.at; drop(k); send(k, home(k), 0.3); return true; };
  s.restart = () => { s.queue = []; for (let k = 0; k < s.at; k++) send(k, home(k), 0.55); s.log = []; };
  // returns the dots whose homes changed
  s.tick = (dt, now = false) => { s.clock += dt; const hit = []; s.queue = s.queue.filter(([t, id, q]) => { if (!now && t > s.clock) return true; p[id] = q; hit.push(id); return false; }); return hit; };
  return s;
}
