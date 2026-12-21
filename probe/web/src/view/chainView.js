// The chain of light as drawn on the ground (drawLinks): looped / bridge / cut-off links and the anchored houses'
// doorstep rings. Reads the rules state built by rules/chain.js (G.chain.links, flareOf); draws through G.fx.
import { flareOf } from '../rules/chain.js';

// The chain on the ground. LOOPED links (two ways home): solid, bright gold with a marching highlight.
// BRIDGE links (a single thread: lose it and everything past it is cut off): thin, flickering amber dashes.
// Cut-off islands: teal. A link flares white-gold as the relink wave passes. Anchored houses get a hearth-like ring.
export function drawLinks(G) {
  const P = G.player, fx = G.fx, t = G.time;
  for (const [a, b, ok, br, e] of G.chain.links) {
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    if ((mx - P.x) ** 2 + (mz - P.z) ** 2 > 75 * 75) continue;
    if (ok) {
      const fa = flareOf(G, a.obj), fb = flareOf(G, b.obj), fl = Math.max(0, Math.max(fa, fb) - 1);
      if (!br) {
        fx.dashLine(a.x, 0.045, a.z, b.x, 0.045, b.z, 0.42 + fl * 0.5, 0.3, 0.2, 0.08, 0.6, 50, 0, true);
        fx.dashLine(a.x, 0.05, a.z, b.x, 0.05, b.z, 0.24 + fl * 0.4, 1, 0.86 + 0.1 * fl, 0.5 + 0.5 * fl, 0.95, 50, 0, true);
        fx.dashLine(a.x, 0.055, a.z, b.x, 0.055, b.z, 0.1, 1, 0.97, 0.8, 0.9, 0.35, -t * 2.2, true);
      } else {
        const fk = 0.5 + 0.3 * Math.sin(t * 11 + e * 1.7) + 0.2 * Math.sin(t * 23 + e);
        fx.dashLine(a.x, 0.045, a.z, b.x, 0.045, b.z, 0.24, 0.16, 0.07, 0.02, 0.7, 0.45, -t * 1.4, true);
        fx.dashLine(a.x, 0.05, a.z, b.x, 0.05, b.z, 0.11 + fl * 0.3, 1, 0.48 + 0.4 * fl, 0.08 + 0.6 * fl, Math.min(1, fk + 0.15 + fl), 0.45, -t * 1.4, true);
      }
    } else fx.dashLine(a.x, 0.05, a.z, b.x, 0.05, b.z, 0.14, 0.37, 0.83, 0.77, 0.45 + 0.25 * Math.sin(t * 9), 0.4, 0, true);
  }
  // anchored houses: a hearth-like doorstep (deep orange double ring that reads on Lit ground) and embers rising
  for (const h of G.world.houses) {
    if (!h.anchor || h.state !== 'saved') continue;
    if ((h.lanternX - P.x) ** 2 + (h.lanternZ - P.z) ** 2 > 70 * 70) continue;
    const ox = h.lightX - h.lanternX, oz = h.lightZ - h.lanternZ, ol = Math.hypot(ox, oz) || 1;
    const cx = h.lanternX + ox / ol * 1.6, cz = h.lanternZ + oz / ol * 1.6;
    const p = 0.5 + 0.5 * Math.sin(t * 3 + h.id);
    fx.groundArc(cx, cz, 1.3 + 0.12 * p, 0, Math.PI, 0.3, 0.75, 0.3, 0.05, 0.95, 12, 0.07);
    fx.groundArc(cx, cz, 0.7, -t * 0.7, Math.PI, 0.22, 1, 0.62, 0.18, 0.95, 6, 0.075);
    fx.groundArc(cx, cz, 2.3, t * 0.4, Math.PI, 0.14, 0.75, 0.3, 0.05, 0.7, 18, 0.07);
    if (fx.rng() < 0.6) fx.ember(cx + (fx.rng() - 0.5) * 0.8, 0.3, cz + (fx.rng() - 0.5) * 0.8, 0, 2.2, 0, 0.35, true);
  }
}
