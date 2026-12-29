const sizeK = (px) => Math.min(1, Math.max(0, (48 - px) / 32));
export const BODY = [0.64, 0.82, 0.8];
export function figure({ hx, hy, rx, ry, bodyBottom, px, ink, head, tuft, body = BODY }) {
  const k = sizeK(px);
  const sw = 2.4 + k * 1.0;   // outline and body
  const fs = 1.3 + k * 1.9;   // smile
  const er = 1.15 + k * 1.25; // eye radius
  const ex = rx * 0.6;
  const b = bodyBottom;
  // Body: two open lines that swell outwards just below the head (convex), then run near-parallel to the crop.
  // Never pinched in under the head and never flared only at the bottom.
  const [s, p, e] = body;
  const y0 = hy + ry * 0.93;
  const side = (d) => `M${hx + d * rx * s} ${y0}C${hx + d * rx * (s + (p - s) * 0.75)} ${y0 + 5} ${hx + d * rx * p} ${y0 + 12} ${hx + d * rx * e} ${b + 2}`;
  let f = `<path d="${side(-1)}${side(1)}" stroke="${ink}" stroke-width="${sw}" fill="none" stroke-linecap="round"/>`;
  f += `<ellipse cx="${hx}" cy="${hy}" rx="${rx}" ry="${ry}" fill="${head}" stroke="${ink}" stroke-width="${sw}"/>`;
  // Eyes on the midline, directly above the smile tips; the right eye sits a hair lower, as drawn.
  const ey = hy - k * 0.12 * ry;
  f += `<circle cx="${hx - ex}" cy="${ey - 0.2}" r="${er}" fill="${ink}"/><circle cx="${hx + ex}" cy="${ey + 0.2}" r="${er}" fill="${ink}"/>`;
  f += `<path d="M${hx - ex - 0.6} ${hy + ry * (0.22 + k * 0.08)}C${hx - ex + 5} ${hy + ry * (0.56 + k * 0.06)} ${hx + ex - 4} ${hy + ry * (0.59 + k * 0.06)} ${hx + ex + 0.4} ${hy + ry * (0.27 + k * 0.08)}" stroke="${ink}" stroke-width="${fs}" fill="none" stroke-linecap="round"/>`;
  // Tuft: secondary, dropped at 24 px and below.
  if (px > 24) f += `<path d="M${hx} ${hy - ry}l-4.6 -3.6M${hx} ${hy - ry}l-.3 -5M${hx} ${hy - ry}l4.6 -3.4" stroke="${tuft}" stroke-width="2" stroke-linecap="round"/>`;
  return f;
}
