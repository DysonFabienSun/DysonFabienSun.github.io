// DFS particle engine 2: particles that feel each other. No DOM.
//
//   visc     neighbours share velocity, so motion drags whatever is beside it (real viscosity)
//   press    crowded particles push apart, so material moves out of the way instead of overlapping
//   cling    separating particles pull together, which makes strands
//   spring   pull towards the anchor (elastic)
//   give     distance, in px, before the anchor itself is dragged along (yield). Past it, the shape stays bent
//   memory   seconds before a bent anchor starts oozing home
//   flow     how strongly the surrounding liquid carries particles; life = seconds its currents last; curl keeps eddies tight
// Pressure and cling follow Clavet, Beaudoin and Poulin, "Particle-based Viscoelastic Fluid Simulation" (2005).
//   hold     px per second of current needed to loosen a particle that was not touched
//   pull     how firmly strays outside the bounds are eased back in
//   snap     how hard particles come home; above 0 they overshoot a little
//   tip      size of the cursor before it touches anything. radius is its full reach at speed
export const PRESETS = {
  liquid: { radius: 60, push: 0.6, visc: 0.06, press: 0.3, cling: 0, spring: 3, give: 7, memory: 0.7, flow: 4, life: 1.5, curl: 1.5, sink: 0, hold: 170, pull: 420, snap: 1, tip: 9 },
  // loose grains, for pictures that explain something: see grains(). The cursor is a thin blade. wide = its width in dots at full speed, thin = when slow, push = share of the cursor's speed a grain takes on,
  // most = the fastest it can be thrown, fan = sideways drift in px per second (never an angle: that opens into a cone at speed), mix = how differently they fly, drag = how soon they slow down, home = how briskly they return,
  // dense = px of other grains a flying one gets through before it has lost most of its speed, knock = the most speed it passes to one it hits, firm = how fast that one springs back, soft = how ragged the edge of the cut is (0 = a clean line)
  calm: { grains: true, wide: 4, thin: 1.6, push: 1, most: 1900, fan: 45, mix: 0.6, drag: 5, home: 5, dense: 75, knock: 130, firm: 15, soft: 0.6 },
  goo: { radius: 62, push: 0.85, visc: 0.55, press: 0.55, cling: 0.32, spring: 4.5, give: 20, memory: 1.9, flow: 0.6, life: 0.4, curl: 0, sink: 0, hold: 60, pull: 260, snap: 0.5, tip: 9 },
  honey: { radius: 74, push: 0.7, visc: 0.95, press: 0.5, cling: 0.12, spring: 2, give: 5, memory: 2.6, flow: 0.8, life: 0.35, curl: 0, sink: 0, hold: 40, pull: 260, snap: 0.25, tip: 9 },
  globe: { radius: 60, push: 0.6, visc: 0.04, press: 0.3, cling: 0, spring: 2.6, give: 0, memory: 0.95, flow: 5, life: 1.5, curl: 1.5, sink: 26, hold: 110, pull: 0, snap: 1, tip: 9 },
};
// cubic-bezier(.32, 0, .12, 1), as in CSS
const ease = (t) => { let a = 0, b = 1, u = t; for (let i = 0; i < 14; i++) { const x = 3 * (1 - u) * (1 - u) * u * 0.32 + 3 * (1 - u) * u * u * 0.12 + u * u * u; if (x < t) a = u; else b = u; u = (a + b) / 2; } return 3 * (1 - u) * u * u + u * u * u; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), DT = 1 / 120, VMAX = 2400;

export function createGoo({ count = 4200, params = PRESETS.goo, random = Math.random } = {}) {
  const N = count, F = () => new Float32Array(N), I = () => new Int32Array(N);
  const x = F(), y = F(), vx = F(), vy = F(), ox = F(), oy = F(), hx = F(), hy = F(), bx = F(), by = F(), fly = F().fill(-1), wait = F(), sx0 = F(), sy0 = F(), z = F(), z0 = F(), rim = new Uint8Array(N), since = F().fill(99), awake = F(), rho = F(), near = F(), avx = F(), avy = F(), aw = F(), rnd = F(), solid = F().fill(1);
  const colour = new Uint8Array(N), free = new Uint8Array(N), side = new Int8Array(N), cellOf = I(), sorted = I();
  for (let i = 0; i < N; i++) { rnd[i] = random(); side[i] = random() < 0.5 ? -1 : 1; }
  const e = { N, n: 0, z, fly, flying: 0, x, y, vx, vy, hx, hy, bx, by, colour, free, rnd, since, params: { ...params }, shape: null, globe: null, bounds: null, walls: null, spacing: 6 };
  let rect = { x: 0, y: 0, w: 1 }, W = 1600, H = 900, h = 14, rho0 = 1, near0 = 1, bank = 0, forming = 0;

  // ---- neighbours: counting sort into cells of size h, then every pair within h
  let cw = 1, ch = 1, start = new Int32Array(2), pa = new Int32Array(1 << 17), pb = new Int32Array(1 << 17), pq = new Float32Array(1 << 17), np = 0;
  const pairs = (X, Y, first = 0) => { // first: skip the particles before it
    const n = e.n; cw = Math.ceil(W / h) + 6; ch = Math.ceil(H / h) + 6; if (start.length !== cw * ch + 1) start = new Int32Array(cw * ch + 1); else start.fill(0);
    for (let i = first; i < n; i++) { const c = clamp((Y[i] / h + 2) | 0, 0, ch - 1) * cw + clamp((X[i] / h + 2) | 0, 0, cw - 1); cellOf[i] = c; start[c + 1]++; }
    for (let c = 0; c < cw * ch; c++) start[c + 1] += start[c];
    const at = start.slice(0, -1); for (let i = first; i < n; i++) sorted[at[cellOf[i]]++] = i;
    np = 0; const h2 = h * h;
    for (let k = 0; k < n - first; k++) { const i = sorted[k], c = cellOf[i], cx = c % cw;
      for (let m = 0; m < 4; m++) { // rest of own cell, right, and the three below
        let from, to; if (m === 0) { from = k + 1; to = start[c + 1]; } else if (m === 1) { if (cx === cw - 1) continue; from = start[c + 1]; to = start[c + 2]; } else if (m === 2) { const d = c + cw - (cx ? 1 : 0); if (c + cw >= cw * ch) continue; from = start[d]; to = start[c + cw + 1 + (cx < cw - 1 ? 1 : 0)]; } else continue;
        for (let q = from; q < to; q++) { const j = sorted[q], dx = X[j] - X[i], dy = Y[j] - Y[i], d2 = dx * dx + dy * dy; if (d2 < h2 && np < pa.length) { pa[np] = i; pb[np] = j; pq[np++] = 1 - Math.sqrt(d2) / h; } } } }
  };
  const density = () => { rho.fill(0, 0, e.n); near.fill(0, 0, e.n); for (let k = 0; k < np; k++) { const q = pq[k], a = q * q, b = a * q, i = pa[k], j = pb[k]; if (free[i] !== free[j]) continue; rho[i] += a; rho[j] += a; near[i] += b; near[j] += b; } };

  // How crowded each particle is in the finished picture. Pressure only starts above that, or dots that are drawn close together would keep pushing each other away from home.
  const restR = F().fill(1), restN = F().fill(1);

  // ---- homes
  const own = F().fill(1); // a dot's own size within the picture, 1 for nearly all
  const place = () => { const p = e.shape.p; for (let i = 0; i < e.n; i++) if (!free[i]) { const q = p[i]; hx[i] = rect.x + q[0] * rect.w; hy[i] = rect.y + q[1] * rect.w; colour[i] = q[2]; own[i] = q[3] ?? 1; } e.homes = (e.homes ?? 0) + 1; };
  // Pair two point sets so that everyone goes somewhere near: split both at the median, along the longer side, and repeat.
  const match = (ax, ay, bx2, by2, n) => { const a = Array.from({ length: n }, (_, i) => i), b = a.slice(), out = new Int32Array(n), go = (lo, hi) => { if (hi - lo < 2) { if (hi > lo) out[b[lo]] = a[lo]; return; } let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = lo; i < hi; i++) { const X = bx2[b[i]], Y = by2[b[i]]; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; } const h1 = x1 - x0 > y1 - y0, A = h1 ? ax : ay, B = h1 ? bx2 : by2, put = (arr, V) => { const t = arr.slice(lo, hi).sort((i, j) => V[i] - V[j]); for (let i = 0; i < t.length; i++) arr[lo + i] = t[i]; }; put(a, A); put(b, B); const mid = (lo + hi) >> 1; go(lo, mid); go(mid, hi); }; go(0, n); return out; };
  // mode: how a picture turns into the next one.
  //   pour    the side nearest the destination leaves first, the rest follow in one narrowing stream that fills the new picture from its far end
  //   magnet  no path at all: each particle is pulled home by a spring, the middle first, with a little overshoot
  //   ball    everything rolls up into a ball, the ball travels, then it pops open
  //   hop     each particle takes its own arc, in its own time
  e.flight = { height: 1, time: 0.78, shadow: 0.06, mode: "pour" };
  const v0x = F(), v0y = F(), trip = { mode: "hop", ax: 0, ay: 0, bx: 0, by: 0, d: 1, nx: 0, ny: 0, r: 1, T: 0.78, D: 0.78, mx: 0, my: 0, ox: 0, oy: 0, cx: 0, cy: 0, vx: 0, vy: 0, px: 0, py: 0, clump: false }, heavy = new Uint8Array(N);
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, back = (t) => { t = clamp(t, 0, 1) - 1; return 1 + 2.2 * t * t * t + 1.2 * t * t; };
  let kept = 0;
  const rnd2 = F(); for (let i = 0; i < N; i++) rnd2[i] = random(); const size = (i) => 0.7 + 0.65 * rnd2[i];
  // ---- colour: each particle remembers the one it left with and blends into the new one on the way
  const from = new Uint32Array(N), was = new Uint32Array(N); let ink = [], inkKey = "";
  const pack = (s) => { const q = s.length === 4 ? [1, 2, 3].map((k) => parseInt(s[k] + s[k], 16)) : [1, 3, 5].map((k) => parseInt(s.slice(k, k + 2), 16)); return (q[0] << 16) | (q[1] << 8) | q[2]; };
  const blend = (a, b, t) => { const m = (k) => Math.round(((a >> k) & 255) + (((b >> k) & 255) - ((a >> k) & 255)) * t) << k; return m(16) | m(8) | m(0); };
  const target = (i) => ink[e.tint ? e.tint[i] : Math.min(colour[i], ink.length - 1)] ?? 0xffffff;
  const now = (i) => { const b = target(i); if (fly[i] < 0 || from[i] === b) return b; const w = clamp((fly[i] - wait[i]) / trip.D, 0, 1); return blend(from[i], b, Math.round(w * w * (3 - 2 * w) * 10) / 10); };
  e.setShape = (shape, r, loose = 0) => {
    const m0 = kept, m = Math.min(shape.p.length, N - loose), px = new Float32Array(m), py = new Float32Array(m), pz = new Float32Array(m); let pickFrom = null;
    for (let j = 0; j < m0; j++) was[j] = now(j);
    const ovx = vx.slice(0, m0), ovy = vy.slice(0, m0), air = fly.slice(0, m0), heavy0 = heavy.slice(0, m0), wait0 = wait.slice(0, m0);
    if (m0) { pickFrom = Array.from({ length: m0 }, (_, i) => i); for (let i = m0 - 1; i > 0; i--) { const j = (random() * (i + 1)) | 0; [pickFrom[i], pickFrom[j]] = [pickFrom[j], pickFrom[i]]; } for (let i = 0; i < m; i++) { const j = pickFrom[i % m0]; px[i] = x[j]; py[i] = y[j]; pz[i] = z[j]; } }
    rect = { ...r }; e.shape = shape; e.n = m + loose; kept = m; for (let i = 0; i < e.n; i++) free[i] = i >= m ? 1 : 0;
    place(); e.spacing = shape.sp * rect.w; h = e.spacing * (loose ? 2.35 : 2.05); // how far a particle feels its neighbours; snow keeps a little more room
    pairs(hx, hy); density(); const s = [...rho.slice(0, m)].sort((a, b) => a - b), t = [...near.slice(0, m)].sort((a, b) => a - b); rho0 = s[(m * 0.6) | 0] || 1; near0 = t[(m * 0.6) | 0] || 1; for (let i = 0; i < e.n; i++) { restR[i] = i < m ? Math.max(rho0, rho[i]) : rho0; restN[i] = i < m ? Math.max(near0, near[i]) : near0; }
    const to = m0 ? match(px, py, hx, hy, m) : null; let far = 1;
    for (let i = 0; i < m; i++) { rim[i] = rho[i] < rho0 * 0.86 ? 1 : 0; const j = to ? to[i] : i; from[i] = pickFrom ? was[pickFrom[j % m0]] : 0xffffff; sx0[i] = to ? px[j] : hx[i]; sy0[i] = to ? py[j] : hy[i]; z0[i] = to ? pz[j] : 0; x[i] = sx0[i]; y[i] = sy0[i]; fly[i] = 0; const o = pickFrom ? pickFrom[j % m0] : 0, stuck = !m0 || air[o] < 0 || (!heavy0[o] && air[o] <= wait0[o]); v0x[i] = stuck ? 0 : ovx[o]; v0y[i] = stuck ? 0 : ovy[o]; vx[i] = v0x[i]; vy[i] = v0y[i]; }
    plan(m);
    bx.fill(0); by.fill(0); since.fill(99); awake.fill(0); solid.fill(1); forming = e.flying = m; for (const a of [u, v, u2, v2, pr]) a.fill(0); stirred = 0;
  };
  const plan = (m) => {
    const t = trip, T = e.flight.time; t.mode = e.flight.mode; t.T = T; t.ax = t.ay = t.bx = t.by = 0;
    for (let i = 0; i < m; i++) { t.ax += sx0[i] / m; t.ay += sy0[i] / m; t.bx += hx[i] / m; t.by += hy[i] / m; }
    // after a long jump the old picture is far off the screen: start from just outside instead (far enough that it never pops into view), or it arrives late
    const edge = clamp(t.ay, -0.25 * H, 1.25 * H) - t.ay; if (edge) { for (let i = 0; i < m; i++) { sy0[i] += edge; y[i] += edge; } t.ay += edge; }
    const dx = t.bx - t.ax, dy = t.by - t.ay; t.d = Math.hypot(dx, dy) || 1; t.nx = -dy / t.d; t.ny = dx / t.d; if (t.nx * (W / 2 - (t.ax + t.bx) / 2) < 0) { t.nx = -t.nx; t.ny = -t.ny; } // bow towards the middle of the window
    let lo = 1e9, hi = -1e9; t.r = 1; for (let i = 0; i < m; i++) { const q = (sx0[i] - t.ax) * dx + (sy0[i] - t.ay) * dy; lo = Math.min(lo, q); hi = Math.max(hi, q); t.r = Math.max(t.r, Math.hypot(hx[i] - t.bx, hy[i] - t.by)); }
    t.D = T * { pour: 0.92, magnet: 1, ball: 1.3, hop: 1 }[t.mode];
    // Redirected in mid-air: the particles become one heavy clump. It keeps its speed over the page and a spring pulls its centre to the new picture: see drive(). On the way each particle slides from its old place in the clump to its new one.
    let going = 0; for (let i = 0; i < m; i++) if (Math.abs(v0x[i]) + Math.abs(v0y[i]) > 60) going++;
    const was = t.clump && e.flying > 0; t.clump = t.mode === "pour" && going > m * 0.3; t.mx = t.my = 0;
    if (t.clump) { for (let i = 0; i < m; i++) { t.mx += v0x[i] / m; t.my += v0y[i] / m; } t.vx = t.mx; t.vy = t.my; t.cx = t.ox = t.ax; t.cy = t.oy = t.ay; if (!was) { t.px = t.cx; t.py = t.cy; } t.D = Math.max(0.5, t.D * 1.25); }
    heavy.fill(t.clump ? 1 : 0, 0, m);
    for (let i = 0; i < m; i++) {
      wait[i] = t.mode === "pour" ? T * (0.46 * (1 - ((sx0[i] - t.ax) * dx + (sy0[i] - t.ay) * dy - lo) / (hi - lo || 1)) + 0.07 * rnd[i]) : t.mode === "magnet" ? T * (0.3 * Math.hypot(hx[i] - t.bx, hy[i] - t.by) / t.r + 0.04 * rnd[i]) : t.mode === "ball" ? T * 0.12 * rnd[i] : ((rim[i] ? 0 : 0.2) + rnd[i] * 0.16) * (T / 0.78);
      if (heavy[i]) wait[i] *= 0.5; else if (Math.abs(v0x[i]) + Math.abs(v0y[i]) > 60) wait[i] *= 0.15; } // already moving: keep going
  };
  const travel = (i, dt) => { // one step in the air; true once it has landed
    const t = trip, age = fly[i] - wait[i], w = clamp(age / t.D, 0, 1), ox0 = x[i], oy0 = y[i], up = Math.min(1, t.d / 220), hump = Math.sin(Math.PI * w);
    if (age <= 0 && !heavy[i]) return false;
    if (t.mode === "magnet") { const o = (8.5 / t.T) * smooth(age / (0.55 * t.T)), sw = (1 - w) * 420 * up, ex = hx[i] - x[i], ey = hy[i] - y[i];
      vx[i] += (o * o * ex - 1.36 * o * vx[i] + sw * Math.sin(y[i] * 0.011 + age * 3)) * dt; vy[i] += (o * o * ey - 1.36 * o * vy[i] + sw * Math.cos(x[i] * 0.011 - age * 3)) * dt; x[i] += vx[i] * dt; y[i] += vy[i] * dt; z[i] = z0[i] * (1 - w);
      return age > 2.2 * t.T || (age > 0.8 * t.T && ex * ex + ey * ey < 0.5 && Math.abs(vx[i]) + Math.abs(vy[i]) < 24); }
    if (t.mode === "pour") { const k = 1 - (1 - w ** 1.55) ** 2.7, b = Math.sin(Math.PI * k), cx0 = t.ax + (t.bx - t.ax) * k, cy0 = t.ay + (t.by - t.ay) * k;
      let px = sx0[i] + (hx[i] - sx0[i]) * k, py = sy0[i] + (hy[i] - sy0[i]) * k; const side = ((px - cx0) * t.nx + (py - cy0) * t.ny) * 0.66 * b * up, bow = b * (Math.min(95, t.d * 0.09) + 8 * Math.sin(k * 7 + fly[i] * 5)) * up;
      x[i] = px + t.nx * (bow - side); y[i] = py + t.ny * (bow - side); z[i] = z0[i] * (1 - w) + e.flight.height * 14 * b * up; }
    else if (t.mode === "ball") { const c0 = smooth((w - 0.12) / 0.6), g1 = smooth(w / 0.4), q = (w - 0.6) / 0.4, g2 = q > 0 ? back(q) : 0, a = i * 2.39996 + fly[i] * 7, rb = Math.sqrt(rnd[i]) * t.r * 0.3, s = 1 - g1;
      const bx0 = (sx0[i] - t.ax) * s + Math.cos(a) * rb * g1, by0 = (sy0[i] - t.ay) * s + Math.sin(a) * rb * g1;
      x[i] = t.ax + (t.bx - t.ax) * c0 + bx0 * (1 - g2) + (hx[i] - t.bx) * g2; y[i] = t.ay + (t.by - t.ay) * c0 + by0 * (1 - g2) + (hy[i] - t.by) * g2; z[i] = z0[i] * (1 - w) + e.flight.height * Math.min(90, t.d * 0.16) * Math.sin(Math.PI * c0); }
    else { const k2 = w * w * w * (w * (w * 6 - 15) + 10), ddx = hx[i] - sx0[i], ddy = hy[i] - sy0[i]; x[i] = sx0[i] + ddx * k2; y[i] = sy0[i] + ddy * k2; z[i] = z0[i] * (1 - w) + e.flight.height * (46 + Math.min(110, Math.hypot(ddx, ddy) * 0.2)) * (0.7 + 0.6 * rnd[i]) * 4 * k2 * (1 - k2); }
    if (heavy[i]) { const all = wait[i] + t.D, W1 = clamp(fly[i] / all, 0, 1), go = smooth(W1), lock = smooth((W1 - 0.5) / 0.5), q = fly[i] / (0.4 * all), own = q < 1 ? fly[i] * (1 - q) ** 2 : 0, pinch = 1 - 0.35 * Math.sin(Math.PI * W1) ** 2 * up;
      x[i] = t.cx + (t.bx - t.cx) * lock + ((sx0[i] - t.ox) * (1 - go) + (hx[i] - t.bx) * go) * pinch + (v0x[i] - t.mx) * own; y[i] = t.cy + (t.by - t.cy) * lock + ((sy0[i] - t.oy) * (1 - go) + (hy[i] - t.by) * go) * pinch + (v0y[i] - t.my) * own; }
    else { const fade = age * (1 - w) ** 3; x[i] += v0x[i] * fade; y[i] += v0y[i] * fade; }
    vx[i] = (x[i] - ox0) / dt; vy[i] = (y[i] - oy0) / dt; return w >= 1; // momentum from an interrupted flight fades out
  };
  // carry: the page scrolled. Everything goes with it, in flight or not: particles fly on the page, from one picture to the next, and scrolling only moves the view.
  // Without carry the globe was shaken, and the particles stay behind.
  e.move = (dx, dy, carry = false) => { if (carry) { for (let i = 0; i < e.n; i++) { x[i] += dx; y[i] += dy; if (fly[i] >= 0) { sx0[i] += dx; sy0[i] += dy; } } const t = trip; t.ax += dx; t.ay += dy; t.bx += dx; t.by += dy; t.ox += dx; t.oy += dy; t.cx += dx; t.cy += dy; t.px += dx; t.py += dy; } if (e.bounds) { e.bounds.x += dx; e.bounds.y += dy; } rect.x += dx; rect.y += dy; if (e.globe) { e.globe.x += dx; e.globe.y += dy; } place(); };
  // The clump's centre: a spring with weight, on the page
  const drive = (dt) => { const t = trip, o = 6.6 / t.D; for (let n = 0; n < 4; n++) { const s = dt / 4, k = 1 - Math.exp(-s / 0.05); t.px += (t.bx - t.px) * k; t.py += (t.by - t.py) * k; /* the pull moves over to a new target instead of jumping: rounder turns */
    const away = t.vx * (t.bx - t.cx) + t.vy * (t.by - t.cy) < 0 ? 2.9 : 1.8; /* no swinging past; heading away from the picture, it brakes harder */ t.vx += (o * o * (t.px - t.cx) - away * o * t.vx) * s; t.vy += (o * o * (t.py - t.cy) - away * o * t.vy) * s; t.cx += t.vx * s; t.cy += t.vy * s; } };
  // Some dots were given a new home (their points in shape.p changed). They swim there on their own spring; everyone else stays put.
  e.rehome = (ids = []) => { for (const i of ids) { awake[i] = 0; bx[i] = by[i] = 0; since[i] = 99; } place(); pairs(hx, hy); density(); for (let i = 0; i < kept; i++) { restR[i] = Math.max(rho0, rho[i]); restN[i] = Math.max(near0, near[i]); } };
  e.scatterLoose = () => { const g = e.globe; for (let i = 0; i < e.n; i++) if (free[i] && g) { const a = random() * 6.283, d = Math.sqrt(random()) * g.r * 0.9; x[i] = g.x + Math.cos(a) * d; y[i] = g.y + Math.sin(a) * d; vx[i] = vy[i] = 0; } };
  e.gather = (r) => { for (let i = 0; i < e.n; i++) if (!free[i]) { const a = random() * 6.283, d = Math.sqrt(random()) * r; x[i] = sx0[i] = hx[i] + Math.cos(a) * d; y[i] = sy0[i] = hy[i] + Math.sin(a) * d; } };
  e.reset = () => { place(); for (let i = 0; i < e.n; i++) { if (free[i]) { const g = e.globe, a = random() * 6.283, d = Math.sqrt(random()); x[i] = g ? g.x + Math.cos(a) * d * g.r * 0.9 : W * random(); y[i] = g ? g.y + Math.sin(a) * d * g.r * 0.9 : H * random(); } else { x[i] = hx[i]; y[i] = hy[i]; } vx[i] = vy[i] = bx[i] = by[i] = awake[i] = 0; since[i] = 99; fly[i] = -1; z[i] = 0; } for (const a of [u, v, u2, v2, pr]) a.fill(0); stirred = 0; forming = 0; e.flying = 0; };

  // ---- cursor
  const c = { x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, t: 0, on: false, idle: 9, reach: 9, grow: 0, speed: 0, seen: 9, most: 0 }; e.cursor = c;
  e.pointer = (px, py, t) => { if (!c.on) { Object.assign(c, { x: px, y: py, px, py, vx: 0, vy: 0, t, on: true, idle: 0 }); return; } const dt = clamp((t - c.t) / 1000, 0.001, 0.1), k = 1 - Math.exp(-dt / 0.014); c.vx += ((px - c.x) / dt - c.vx) * k; c.vy += ((py - c.y) / dt - c.vy) * k; c.x = px; c.y = py; c.t = t; c.idle = 0; };
  e.leave = () => { c.on = false; c.vx = c.vy = 0; };
  e.burst = (px, py, r = 210, s = 1300) => { for (let i = 0; i < e.n; i++) { const dx = x[i] - px, dy = y[i] - py, d = Math.hypot(dx, dy) + 1; if (d < r) { const k = 1 - d / r; vx[i] += (dx / d) * k * s; vy[i] += (dy / d) * k * s; awake[i] = 1; since[i] = 0; } } stir(px, py, r, (dx, dy, d) => [(dx / d) * s * 0.4, (dy / d) * s * 0.4]); };

  // ---- surrounding liquid: incompressible grid
  const CELL = 24; let gw = 0, gh = 0, u, v, u2, v2, pr, dv, wall, stirred = 0, wallKey = "";
  e.resize = (w, hh) => { W = w; H = hh; gw = Math.ceil(w / CELL) + 2; gh = Math.ceil(hh / CELL) + 2; const G = () => new Float32Array(gw * gh); u = G(); v = G(); u2 = G(); v2 = G(); pr = G(); dv = G(); wall = new Uint8Array(gw * gh); wallKey = ""; stirred = 0; };
  const cx = (i) => (i - 0.5) * CELL;
  const at = (a, px, py) => { const gx = clamp(px / CELL + 0.5, 0, gw - 1.001), gy = clamp(py / CELL + 0.5, 0, gh - 1.001), i = gx | 0, j = gy | 0, fx = gx - i, fy = gy - j, o = j * gw + i; return (a[o] * (1 - fx) + a[o + 1] * fx) * (1 - fy) + (a[o + gw] * (1 - fx) + a[o + gw + 1] * fx) * fy; };
  e.flowAt = (px, py) => [at(u, px, py), at(v, px, py)];
  const stir = (px, py, r, f) => { for (let j = Math.max(1, ((py - r) / CELL) | 0); j < Math.min(gh - 1, (py + r) / CELL + 2); j++) for (let i = Math.max(1, ((px - r) / CELL) | 0); i < Math.min(gw - 1, (px + r) / CELL + 2); i++) { const dx = cx(i) - px, dy = cx(j) - py, d = Math.hypot(dx, dy) + 1; if (d < r) { const [a, b] = f(dx, dy, d), w = 1 - d / r, o = j * gw + i; u[o] += a * w; v[o] += b * w; } } stirred = VMAX; };
  // Shaking: a few big eddies and a jolt, scaled by how hard
  e.shake = (power = 1, jx = 0, jy = 0) => { const g = e.globe, X = g ? g.x : rect.x + rect.w / 2, Y = g ? g.y : rect.y + rect.w / e.shape.ar / 2, R = g ? g.r : rect.w * 0.6; for (let k = 0; k < 5; k++) { const a = random() * 6.283, d = R * 0.6 * random(), s = (random() < 0.5 ? -1 : 1) * (500 + 500 * random()) * power, r = R * (0.45 + 0.35 * random()); stir(X + Math.cos(a) * d, Y + Math.sin(a) * d, r, (dx, dy, q) => [(-dy / q) * s + jx, (dx / q) * s + jy]); } for (let i = 0; i < e.n; i++) { awake[i] = 1; since[i] = 0; vx[i] += jx * 0.5 + (random() - 0.5) * 200 * power; vy[i] += jy * 0.5 - 160 * power * random(); } };
  const liquid = (dt) => {
    const q = e.params, g = e.globe, key = g ? `${g.x | 0},${g.y | 0},${g.r | 0}` : "";
    if (key !== wallKey) { wallKey = key; for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) wall[j * gw + i] = g ? (Math.hypot(cx(i) - g.x, cx(j) - g.y) > g.r - CELL * 0.4 ? 1 : 0) : i < 1 || j < 1 || i > gw - 2 || j > gh - 2 ? 1 : 0; }
    // Only the rows where something moves, plus eight either side: a tall layer costs no more than a short one. Everything outside is still
    let J0 = gh, J1 = 0; for (let j = 1; j < gh - 1; j++) for (let o = j * gw, m = o + gw; o < m; o++) if (Math.abs(u[o]) + Math.abs(v[o]) > 1) { if (j < J0) J0 = j; J1 = j + 1; break; }
    if (!J1) { for (const a of [u, v, u2, v2, pr]) a.fill(0); stirred = 0; return; }
    J0 = Math.max(1, J0 - 8); J1 = Math.min(gh - 1, J1 + 8); for (const a of [u, v, u2, v2, pr, dv]) { a.fill(0, 0, J0 * gw); a.fill(0, J1 * gw); }
    const fade = Math.exp(-dt / q.life); let top = 0;
    for (let j = J0; j < J1; j++) for (let i = 1; i < gw - 1; i++) { const o = j * gw + i; if (wall[o]) { u2[o] = v2[o] = 0; continue; } const px = cx(i) - u[o] * dt, py = cx(j) - v[o] * dt; u2[o] = at(u, px, py) * fade; v2[o] = at(v, px, py) * fade; }
    [u, u2] = [u2, u]; [v, v2] = [v2, v];
    if (q.curl > 0) { // keep eddies from smearing out
      for (let j = J0; j < J1; j++) for (let i = 1; i < gw - 1; i++) { const o = j * gw + i; dv[o] = 0.5 * (v[o + 1] - v[o - 1] - u[o + gw] + u[o - gw]); }
      for (let j = Math.max(2, J0); j < Math.min(gh - 2, J1); j++) for (let i = 2; i < gw - 2; i++) { const o = j * gw + i; if (wall[o]) continue; const nx = Math.abs(dv[o + 1]) - Math.abs(dv[o - 1]), ny = Math.abs(dv[o + gw]) - Math.abs(dv[o - gw]), l = Math.hypot(nx, ny) + 1e-3; u[o] += (ny / l) * dv[o] * q.curl * dt; v[o] -= (nx / l) * dv[o] * q.curl * dt; } }
    for (let j = J0; j < J1; j++) for (let i = 1; i < gw - 1; i++) { const o = j * gw + i; dv[o] = wall[o] ? 0 : 0.5 * (u[o + 1] - u[o - 1] + v[o + gw] - v[o - gw]); }
    for (let n = 0; n < 14; n++) for (let j = J0; j < J1; j++) for (let i = 1; i < gw - 1; i++) { const o = j * gw + i; if (!wall[o]) { const p = pr[o]; pr[o] = ((wall[o - 1] ? p : pr[o - 1]) + (wall[o + 1] ? p : pr[o + 1]) + (wall[o - gw] ? p : pr[o - gw]) + (wall[o + gw] ? p : pr[o + gw]) - dv[o]) * 0.25; } }
    for (let j = J0; j < J1; j++) for (let i = 1; i < gw - 1; i++) { const o = j * gw + i; if (wall[o]) continue; const p = pr[o]; u[o] = clamp(u[o] - 0.5 * ((wall[o + 1] ? p : pr[o + 1]) - (wall[o - 1] ? p : pr[o - 1])), -VMAX, VMAX); v[o] = clamp(v[o] - 0.5 * ((wall[o + gw] ? p : pr[o + gw]) - (wall[o - gw] ? p : pr[o - gw])), -VMAX, VMAX); top = Math.max(top, Math.abs(u[o]) + Math.abs(v[o])); }
    stirred = top;
  };

  // ---- time: fixed steps, so every refresh rate feels the same
  // Flyers move once per frame with the frame's own time. In fixed steps they would stand still on every other frame of a 240 Hz screen while the page scrolls on, which shows as flutter.
  const flyers = (dt) => { const parts = Math.max(1, Math.ceil(dt * 90)); let up = 0; for (let p = 0; p < parts; p++) { up = 0; if (trip.clump) drive(dt / parts); for (let i = 0; i < e.n; i++) if (fly[i] >= 0) { fly[i] += dt / parts; if (travel(i, dt / parts)) { fly[i] = -1; x[i] = hx[i]; y[i] = hy[i]; z[i] = 0; vx[i] = vy[i] = 0; } else up++; } } forming = e.flying = up; };
  e.step = (dt) => { if (e.flying) flyers(Math.min(dt, 0.05)); bank = Math.min(bank + dt, 0.05); const n = Math.floor(bank / DT); for (let k = 0; k < n; k++) sub(k, n); bank -= n * DT; if (n) { c.px = c.x; c.py = c.y; } e.ahead = bank; };
  // Snow for a picture that stands still, composed instead of simulated: a bank around the feet and some flakes in the air, clear of the figure and its face.
  e.arrange = (lying = 0.8) => { const g = e.globe; if (!g) return; let seed = 7; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), R = g.r, D = e.spacing * 0.56, own = [], loose = []; for (let i = 0; i < e.n; i++) (free[i] ? loose : own).push(i);
    const clear = (X, Y, d) => { for (const i of own) if (Math.abs(hx[i] - X) < d && Math.hypot(hx[i] - X, hy[i] - Y) < d) return false; return true; };
    const top = (X) => R * (0.8 - 0.035 * Math.sin((X / R) * 4.2 + 0.9) - 0.018 * Math.sin((X / R) * 9.5 + 2)); // the line of the drifts, below the centre
    const bank = Math.round(loose.length * lying), lay = (p) => { seed = 7; const l = []; for (let row = 0, Y = R; Y > R * 0.6; Y -= p * 0.87, row++) for (let X = -R + (row % 2) * p * 0.5; X < R; X += p) { const a = X + (rand() - 0.5) * p * 0.42, b = Y + (rand() - 0.5) * p * 0.42; if (b > top(a) && Math.hypot(a, b) < R - D * 1.15 && clear(g.x + a, g.y + b, D * 1.7)) l.push([a, b]); } return l; };
    let lo = D * 0.8, hi = D * 5; for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (lay(m).length > bank) lo = m; else hi = m; } const spots = lay(hi), air = [];
    while (spots.length + air.length < loose.length) { let best = null, far = -1; for (let k = 0; k < 14; k++) { const a = rand() * 6.283, d = Math.sqrt(rand()) * R * 0.92, X = Math.cos(a) * d, Y = Math.sin(a) * d; if (Y > top(X) - D * 3 || Math.hypot(X, Y + R * 0.29) < R * 0.45 || !clear(g.x + X, g.y + Y, D * 3)) continue; let q = 1e9; for (const [m, n] of air) q = Math.min(q, Math.hypot(m - X, n - Y)); q *= 0.75 + 0.35 * (Y / R); if (q > far) { far = q; best = [X, Y]; } } if (best) air.push(best); }
    const all = spots.concat(air); loose.forEach((i, k) => { x[i] = g.x + all[k][0]; y[i] = g.y + all[k][1]; vx[i] = vy[i] = 0; }); e.ahead = 0; };
  let clock = 0;
  // Loose grains. The cursor cuts a thin line, and what it cuts flies on the way the cursor was going, like juice off a blade; each grain has its own weight, angle and time to come home.
  const turn = F(), late = F(); for (let i = 0; i < N; i++) { turn[i] = random() + random() - 1; late[i] = random(); }
  const hurt = new Uint8Array(N), next = I(); let cells = new Int32Array(1), tw = 1, th = 1, tkey = "";
  // where the grains rest, one list per cell
  const table = () => { const s = e.spacing; tw = Math.ceil(W / s) + 3; th = Math.ceil(H / s) + 3; if (cells.length !== tw * th) cells = new Int32Array(tw * th); cells.fill(-1); for (let i = 0; i < kept; i++) { const o = clamp((hy[i] / s + 1) | 0, 0, th - 1) * tw + clamp((hx[i] / s + 1) | 0, 0, tw - 1); next[i] = cells[o]; cells[o] = i; } };
  // A flying grain among resting ones: it loses speed and the one it touches twitches along with it. Nothing else is passed on, so the picture stays put
  const brush = (i, dt) => {
    const v0 = Math.hypot(vx[i], vy[i]); if (v0 < 90) return; const q = e.params, s = e.spacing, gx = (x[i] / s + 1) | 0, gy = (y[i] / s + 1) | 0; if (gx < 1 || gy < 1 || gx > tw - 2 || gy > th - 2) return;
    let best = -1, near2 = s * s * 0.6; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) for (let j = cells[(gy + b) * tw + gx + a]; j >= 0; j = next[j]) if (j !== i && (!awake[j] || hurt[j])) { const dx = x[j] - x[i], dy = y[j] - y[i], d2 = dx * dx + dy * dy; if (d2 < near2) { near2 = d2; best = j; } }
    if (best < 0) return; const keep = Math.exp((-v0 * dt) / q.dense), g = Math.min(q.knock, v0 * 0.3) / v0, m = 1 - Math.exp(-dt * 60);
    vx[best] += (vx[i] * g - vx[best]) * m; vy[best] += (vy[i] * g - vy[best]) * m; awake[best] = hurt[best] = 1; since[best] = 0; vx[i] *= keep; vy[i] *= keep;
  };
  const grains = (k, steps) => {
    if (tkey !== e.homes) { tkey = e.homes; table(); }
    const q = e.params, dt = DT; c.idle += dt; if (c.idle > 0.035) { const s = Math.exp(-dt * 30); c.vx *= s; c.vy *= s; }
    const S = Math.hypot(c.vx, c.vy), ux = S ? c.vx / S : 0, uy = S ? c.vy / S : 0, lx = (c.x - c.px) / steps, ly = (c.y - c.py) / steps, x0 = c.px + lx * k, y0 = c.py + ly * k, L2 = lx * lx + ly * ly, T = q.most * (1 - Math.exp((-S * q.push) / q.most)), hit = c.on && S > 25; let busy = 0;
    const want = clamp(S / 900, 0, 1), sp = want * (2 - want); c.speed += (sp - c.speed) * (1 - Math.exp(-dt / (sp > c.speed ? 0.04 : 0.14))); // the blade widens with speed and narrows again
    const R = c.reach = Math.max(4, e.spacing * 0.5 * (q.thin + (q.wide - q.thin) * c.speed));
    for (let i = 0; i < kept; i++) {
      if (hit) { let dx = x[i] - x0, dy = y[i] - y0; const l = L2 ? clamp((dx * lx + dy * ly) / L2, 0, 1) : 0; dx -= lx * l; dy -= ly * l; const d2 = dx * dx + dy * dy;
        const own = R * (1 + q.soft * (1.1 * rnd2[i] - 0.45)), rim = R * (1 + 1.1 * q.soft); // each grain has its own reach, so the edge is ragged instead of ruled
        if (d2 < own * own) { // along with the cursor, drifting only a little to the side; light grains fly further
          const g = T * (1 - q.mix + q.mix * rnd[i]) * (1 - (q.soft * d2) / (rim * rim)), f = Math.min(q.fan, g * 0.35) * turn[i], m = 1 - Math.exp(-dt * 260 * Math.min(1, 2 * (1 - d2 / (own * own))));
          vx[i] += (ux * g - uy * f - vx[i]) * m; vy[i] += (uy * g + ux * f - vy[i]) * m; hurt[i] = 0; awake[i] = 1; since[i] = 0; }
        else if (d2 < rim * rim && (!awake[i] || hurt[i])) { const g = Math.min(q.knock, S * 0.3) * (1 - d2 / (rim * rim)) * 1.6, m = 1 - Math.exp(-dt * 60); vx[i] += (ux * g - vx[i]) * m; vy[i] += (uy * g - vy[i]) * m; awake[i] = hurt[i] = 1; since[i] = 0; } } // just missed: a nudge
      const ax = hx[i] - x[i], ay = hy[i] - y[i], far = ax * ax + ay * ay; since[i] += dt;
      if (awake[i] && far < 0.09 && Math.abs(vx[i]) + Math.abs(vy[i]) < 1.5 && since[i] > 0.2) { awake[i] = hurt[i] = 0; x[i] = hx[i]; y[i] = hy[i]; vx[i] = vy[i] = 0; continue; }
      if (!awake[i] && far < 0.0025 && !vx[i] && !vy[i]) continue;
      // first it glides and slows down, then its own spring takes over. Grains travelling to a new home are brisk, as before
      if (awake[i] && !hurt[i]) brush(i, dt);
      const own = awake[i] && !hurt[i] && far < 160000, t = own ? smooth((since[i] - 0.05 - 0.22 * late[i]) / 0.3) : 1, o = hurt[i] ? q.firm : own ? q.home * (0.75 + 0.6 * late[i]) * (0.25 + 0.75 * t) : 8.5, den = 1 + dt * (own ? q.drag * (1 - t) + 2 * o * 0.82 : 2 * o);
      vx[i] = (vx[i] + dt * o * o * ax) / den; vy[i] = (vy[i] + dt * o * o * ay) / den; x[i] += vx[i] * dt; y[i] += vy[i] * dt; if (awake[i]) busy++;
    }
    e.busy = busy;
  };
  function sub(k, steps) {
    if (e.params.grains) return grains(k, steps);
    clock += DT; const q = e.params, n = e.n, dt = DT; c.idle += dt; if (c.idle > 0.035) { const s = Math.exp(-dt * 30); c.vx *= s; c.vy *= s; } 
    let S = Math.hypot(c.vx, c.vy); const cap = S > VMAX ? VMAX / S : 1, cvx = c.vx * cap, cvy = c.vy * cap; S *= cap; const hit = c.on && S > 20, ux = S ? cvx / S : 0, uy = S ? cvy / S : 0;
    const x0 = c.px + ((c.x - c.px) * k) / steps, y0 = c.py + ((c.y - c.py) * k) / steps, lx = (c.x - c.px) / steps, ly = (c.y - c.py) / steps, L2 = lx * lx + ly * ly;
    // reach: just the cursor's own size until it touches particles while moving, then it opens up on a curve and follows the speed
    c.seen += dt; const on = c.seen < 0.12 && S > 45; c.grow = clamp(c.grow + (on ? dt / 0.17 : -dt / 0.3), 0, 1);
    const want = clamp(S / 1000, 0, 1), sp = want * (2 - want); c.speed += (sp - c.speed) * (1 - Math.exp(-dt / (sp > c.speed ? 0.05 : 0.14)));
    const R = c.reach = q.tip + Math.max(0, q.radius - q.tip) * ease(c.grow) * c.speed * c.most, feel = Math.max(R, q.tip + e.spacing); let felt = 0;
    const reach = (px, py) => { const m = L2 ? clamp(((px - x0) * lx + (py - y0) * ly) / L2, 0, 1) : 0; return [px - x0 - lx * m, py - y0 - ly * m]; };
    if (hit) { const r = R * 1.2, a = 1 - Math.exp(-dt * 30), x1 = x0 + lx, y1 = y0 + ly; for (let j = Math.max(1, ((Math.min(y0, y1) - r) / CELL) | 0); j < Math.min(gh - 1, (Math.max(y0, y1) + r) / CELL + 2); j++) for (let i = Math.max(1, ((Math.min(x0, x1) - r) / CELL) | 0); i < Math.min(gw - 1, (Math.max(x0, x1) + r) / CELL + 2); i++) { const [dx, dy] = reach(cx(i), cx(j)), d = Math.hypot(dx, dy); if (d < r) { const w = (1 - d / r) * a, o = j * gw + i; u[o] += (cvx * 0.85 - u[o]) * w; v[o] += (cvy * 0.85 - v[o]) * w; } } stirred = Math.max(stirred, S); }
    const live = stirred > 3; if (live) liquid(dt);
    const g = e.globe, grip = 1 - Math.exp(-dt * 45); let busy = 0, snow0 = 0;
    for (let i = 0; i < n; i++) {
      if (fly[i] >= 0) continue; // in the air: moved once per frame, see flyers()
      let fx = 0, fy = 0; if (live) { fx = at(u, x[i], y[i]); fy = at(v, x[i], y[i]); if (Math.abs(fx) + Math.abs(fy) > (awake[i] ? 28 : q.hold) && forming <= 0) { if (!awake[i]) { awake[i] = 1; since[i] = 0; } if (Math.abs(fx) + Math.abs(fy) > 240) since[i] = Math.min(since[i], q.memory * 0.2); } }
      if (hit) { const [dx, dy] = reach(x[i], y[i]), d2 = dx * dx + dy * dy; if (d2 < feel * feel) felt = free[i] ? Math.max(felt, 0.45) : 1; if (d2 < R * R) { const w = (1 - d2 / (R * R)) * (free[i] && e.globe ? 0.35 : 1), s = -dx * uy + dy * ux, sg = Math.abs(s) > 1 ? Math.sign(s) : side[i], gg = Math.min(1, w * 1.6) * grip; vx[i] += (S * (ux * q.push - uy * sg * 0.3) - vx[i]) * gg; vy[i] += (S * (uy * q.push + ux * sg * 0.3) - vy[i]) * gg; awake[i] = 1; since[i] = 0; } }
      since[i] += dt; const a = awake[i], dr = q.flow * a;
      if (free[i]) {
        // a slow stir along the bottom, each flake on its own rhythm, so snow drifts there instead of piling up
        if (g) { const low = clamp(((y[i] - g.y) / g.r - 0.62) / 0.3, 0, 1), r = rnd[i]; if (low > 0) { fx += low * 5 * Math.sin(clock * (0.5 + 0.4 * r) + r * 97); fy -= low * q.sink * 0.66 * Math.max(0, Math.sin(clock * (0.3 + 0.35 * r) + r * 61)); }
          // the glass is slippery: a flake that lands high on it slides down into the bank instead of sticking there as a crust
          const dx = x[i] - g.x, dy = y[i] - g.y, d = Math.hypot(dx, dy) + 0.01; if (dy > 0 && d > g.r * 0.9) { const k = 130 * clamp((Math.abs(dx) / d - 0.56) * 2.2, 0, 1) * Math.sign(dx); fx -= (dy / d) * k; fy += (dx / d) * k; } }
        vx[i] = (vx[i] + dt * q.flow * fx) / (1 + dt * q.flow); vy[i] = (vy[i] + dt * (q.flow * fy + q.sink * 3 * (0.6 + rnd[i]))) / (1 + dt * q.flow); if (live || (g && y[i] > g.y + g.r * 0.5)) awake[i] = 1; busy += a; snow0 += a; }
      else {
        // the anchor: dragged once stretched past its give, then slowly remembering home
        const t = clamp((since[i] - q.memory * (0.25 + 0.5 * rnd[i])) / q.memory, 0, 1);
        let ax = hx[i] + bx[i] - x[i], ay = hy[i] + by[i] - y[i]; const st = Math.hypot(ax, ay);
        if (a > 0 && st > q.give && forming <= 0) { const m = ((st - q.give) / st) * (1 - Math.exp(-dt * 22)) * (1 - t) ** 2; bx[i] -= ax * m; by[i] -= ay * m; ax -= ax * m; ay -= ay * m; }
        const back = Math.exp(-dt * (4.2 / q.memory + 0.5) * t * t * (3 - 2 * t)); bx[i] *= back; by[i] *= back; solid[i] = a > 0 ? (since[i] > q.memory * 3 ? 0 : 1 - 0.96 * t) : 1; /* late ones stop pushing altogether, or tightly packed dots jam just short of home */ // on the way home, slip past the others instead of jamming
        const o = forming > 0 || a === 0 ? 8.5 : q.spring + (3 + 11 * q.snap) * t, soft = a > 0 ? 1 - 0.42 * q.snap * t : 1, loose = dr * (1 - 0.93 * t), den = 1 + dt * (2 * o * soft + loose), sink = g ? q.sink * (1 - t) * a : 0;
        let gx = 0, gy = 0; const B = e.bounds; if (B && !g && a > 0) { const dx = x[i] - B.x, dy = y[i] - B.y, d = Math.hypot(dx, dy); if (d > B.r) { const f = (q.pull * Math.min(1, 0.25 + (d - B.r) / (B.r * 0.5))) / d; gx = -dx * f; gy = -dy * f; } }
        vx[i] = (vx[i] + dt * (o * o * ax + loose * fx + gx)) / den; vy[i] = (vy[i] + dt * (o * o * ay + loose * (fy + sink) + gy)) / den;
        if (a > 0) { if (Math.abs(bx[i]) + Math.abs(by[i]) < 0.4 && st < 0.8 && Math.abs(vx[i]) + Math.abs(vy[i]) < 6 && since[i] > 0.4) { awake[i] = 0; bx[i] = by[i] = 0; } else busy++; }
      }
    }
    if (felt) { c.seen = 0; c.most += (felt - c.most) * (1 - Math.exp(-dt / 0.06)); } // loose snow only opens it part way
    if (busy && forming <= 0) { pairs(x, y, busy > snow0 ? 0 : kept); // only snow moving: leave the picture out
      let keep = 0; for (let m = 0; m < np; m++) if ((awake[pa[m]] || awake[pb[m]]) && free[pa[m]] === free[pb[m]]) { pa[keep] = pa[m]; pb[keep] = pb[m]; pq[keep++] = pq[m]; }

      // viscosity: move each velocity towards its neighbours' average
      // several passes per step, so thick material moves as a sheet instead of only touching its nearest neighbour
      const passes = Math.max(1, Math.round(q.visc * 9)), mix = Math.min(0.95, q.visc * 1.6);
      for (let r = 0; r < passes; r++) { avx.fill(0, 0, n); avy.fill(0, 0, n); aw.fill(0, 0, n);
        for (let m = 0; m < keep; m++) { const i = pa[m], j = pb[m], w = pq[m]; avx[i] += vx[j] * w; avy[i] += vy[j] * w; aw[i] += w; avx[j] += vx[i] * w; avy[j] += vy[i] * w; aw[j] += w; }
        for (let i = 0; i < n; i++) if (aw[i] > 0) { const nx = avx[i] / aw[i] - vx[i], ny = avy[i] / aw[i] - vy[i]; if (!awake[i]) { if (forming > 0 || q.visc < 0.1 || Math.abs(nx) + Math.abs(ny) < 14) continue; awake[i] = 1; since[i] = 0; } vx[i] += nx * mix * solid[i]; vy[i] += ny * mix * solid[i]; } } }
    for (let i = 0; i < n; i++) { if (fly[i] >= 0) continue; const s = Math.abs(vx[i]) + Math.abs(vy[i]); if (s > VMAX) { vx[i] *= VMAX / s; vy[i] *= VMAX / s; } ox[i] = x[i]; oy[i] = y[i]; x[i] += vx[i] * dt; y[i] += vy[i] * dt; }
    if (busy && forming <= 0) { density(); // pressure and cling, only where something has been touched
      for (let m = 0; m < np; m++) { const i = pa[m], j = pb[m]; if ((!awake[i] && !awake[j]) || free[i] !== free[j]) continue; const snow = free[i] ? 0.22 + 0.5 * rnd2[i] * rnd2[j] : 1, w = pq[m], P = clamp(rho[i] / restR[i] + rho[j] / restR[j] - 2, -2, 3), Q = Math.max(0, near[i] / restN[i] + near[j] / restN[j] - 2); const f = (P > 0 ? P * q.press : free[i] | free[j] ? 0 : P * q.cling) * w + Math.min(3, Q) * q.press * w * w; let dx = x[j] - x[i], dy = y[j] - y[i], d = Math.hypot(dx, dy); if (d < 0.01) { dx = rnd[i] - 0.5; dy = rnd[j] - 0.5; d = Math.hypot(dx, dy) + 0.01; } const s = (snow * clamp(f * h * 0.045, -0.5, free[i] ? 0.12 : 0.9) * Math.min(solid[i], solid[j])) / d, ki = awake[i] ? 1 : 0.15, kj = awake[j] ? 1 : 0.15; x[i] -= dx * s * ki; y[i] -= dy * s * ki; x[j] += dx * s * kj; y[j] += dy * s * kj; } }
    if (g) for (let i = 0; i < n; i++) { const dx = x[i] - g.x, dy = y[i] - g.y, d = Math.hypot(dx, dy), r = g.r - (free[i] ? size(i) * 0.56 + 1.5 * rnd[i] ** 1.5 : 0.56) * e.spacing; if (d > r) { x[i] = g.x + (dx / d) * r; y[i] = g.y + (dy / d) * r; } }
    if (busy) for (let i = 0; i < n; i++) if (awake[i]) { vx[i] = (x[i] - ox[i]) / dt; vy[i] = (y[i] - oy[i]) / dt; }
    // Apply after pressure and velocity reconstruction, so the solver keeps the rebound.
    const walls = e.walls;
    if (walls && busy) for (let i = 0; i < n; i++) if (awake[i]) {
      const X = clamp(x[i], walls.left, walls.right);
      // A home scrolling behind the header must be allowed to leave with the page.
      const Y = clamp(y[i], Math.min(hy[i], walls.top), Math.max(hy[i], walls.bottom));
      if (X === x[i] && Y === y[i]) continue;
      // Lose most of both velocity components, reflecting only the component(s) that hit.
      vx[i] = walls.bounce * (X === x[i] ? vx[i] : Math.sign(X - x[i]) * Math.abs(vx[i]));
      vy[i] = walls.bounce * (Y === y[i] ? vy[i] : Math.sign(Y - y[i]) * Math.abs(vy[i]));
      x[i] = X; y[i] = Y;
    }
    e.busy = busy;
  }
  // ---- snow: flakes differ in size and in how closely they pack, so they heap up instead of lining the glass in rows
  // ---- drawing. Flyers are solid; their shadows go to a small layer that is scaled up, which blurs it for free
  let floor = null;
  const layer = (c0, k) => { const w = Math.ceil(W / k), hh = Math.ceil(H / k); if (!c0 || c0.canvas.width !== w || c0.canvas.height !== hh) { const el = document.createElement("canvas"); el.width = w; el.height = hh; c0 = el.getContext("2d"); }; c0.setTransform(1, 0, 0, 1, 0, 0); c0.clearRect(0, 0, w, hh); c0.setTransform(1 / k, 0, 0, 1 / k, 0, 0); return c0; };
  e.draw = (g, palette, dot, streak = 0.006) => {
    const key = palette.join(); if (key !== inkKey) { inkKey = key; ink = palette.map(pack); }
    const K = palette.length, walls = e.walls, a = e.ahead || 0, col = (i) => (e.tint ? e.tint[i] : Math.min(colour[i], K - 1));
    if (e.flying) {
      floor = layer(floor, 6); floor.fillStyle = "#000"; floor.beginPath();
      for (let i = 0; i < e.n; i++) if (fly[i] >= 0 && z[i] > 1) { const X = x[i] + z[i] * 0.22, Y = y[i] + z[i] * 0.1, R = dot * (1.25 + z[i] * 0.006) * Math.min(1, z[i] / 24); floor.moveTo(X + R, Y); floor.arc(X, Y, R, 0, 6.29); } floor.fill(); // grows from nothing, so it never pops in
      g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.globalAlpha = e.flight.shadow; g.drawImage(floor.canvas, 0, 0, floor.canvas.width * 6, floor.canvas.height * 6); g.restore();
    }
    g.lineCap = "round"; const odd = [];
    for (let k = 0; k < K; k++) {
      g.strokeStyle = g.fillStyle = palette[k]; g.lineWidth = dot * 2; g.beginPath();
      for (let i = 0; i < e.n; i++) {
        if (fly[i] >= 0 || col(i) !== k || (e.globe && free[i])) continue;
        if (own[i] !== 1 && !free[i]) { odd.push(i); continue; }
        const X = x[i] + vx[i] * a, Y = y[i] + vy[i] * a;
        if (walls) {
          // Keep the extrapolated head and the round cap of its trail inside the same edges.
          const top = Math.min(hy[i], walls.top), bottom = Math.max(hy[i], walls.bottom);
          g.moveTo(clamp(X - vx[i] * streak, walls.left, walls.right), clamp(Y - vy[i] * streak, top, bottom));
          g.lineTo(clamp(X + 0.01, walls.left, walls.right), clamp(Y, top, bottom));
        } else {
          g.moveTo(X - vx[i] * streak, Y - vy[i] * streak); g.lineTo(X + 0.01, Y);
        }
      } g.stroke();
      if (odd.length) { g.beginPath(); for (const i of odd) { const X = x[i] + vx[i] * a, Y = y[i] + vy[i] * a, R = dot * own[i]; g.moveTo(X + R, Y); g.arc(X, Y, R, 0, 6.29); } g.fill(); odd.length = 0; }
      if (e.globe) { g.beginPath(); for (let i = 0; i < e.n; i++) if (free[i] && fly[i] < 0 && col(i) === k) { const X = x[i] + vx[i] * a, Y = y[i] + vy[i] * a, R = dot * size(i); g.moveTo(X + R, Y); g.arc(X, Y, R, 0, 6.29); } g.fill(); } }
    if (e.flying) { const by = new Map(); for (let i = 0; i < e.n; i++) if (fly[i] >= 0) { const c = now(i), l = by.get(c); l ? l.push(i) : by.set(c, [i]); }
      for (const [c, l] of by) { g.fillStyle = "#" + c.toString(16).padStart(6, "0"); g.beginPath(); for (const i of l) { const R = dot * (free[i] ? 1 : own[i]) * (1 + z[i] * 0.003), Y = y[i] - z[i]; g.moveTo(x[i] + R, Y); g.arc(x[i], Y, R, 0, 6.29); } g.fill(); } }
  };
  e.resize(1600, 900); e.ahead = 0; e.match = match; return e;
}
