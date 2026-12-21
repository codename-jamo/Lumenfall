// The Keeper (the medic): Oil Flask, Mend, Sanctuary, and their helpers (pouring oil, finding the teammate / cut-off
// light you aim at). Assembled into the ability table by ./index.js; each returns a reason string to refuse, or nothing.
import { DATA } from '../../core/data.js';
import { num } from '../cards.js';
import { restoreStreetLamp } from '../lamps.js';
import { aimPoint, fxEvent } from './index.js';

const A = () => DATA.abilities;

export function oil_flask(G, P, l) {
  const amt = num('oil_flask', 'amount', l);
  if (G.players.length < 2) {
    // solo: a flask you drink, refilled at stations
    if ((P.flask ?? 1) <= 0) return 'Your flask is empty: refill it at a station';
    if (P.oil >= P.stats0.maxOil - 1) return 'Your oil is full';
    P.flask = 0; P.oil = Math.min(P.stats0.maxOil, P.oil + amt);
    G.audio.oilFlask && G.audio.oilFlask(); G.ui.pulseOil && G.ui.pulseOil();
    fxEvent(G, 'sparks', P.x, 1.2, P.z, 12, true, 2);
    return null;
  }
  const T = teammateInFront(G, P, A().flaskRange, A().flaskCone);
  if (!T) return 'Look at a teammate within 6 m to pour';
  const cost = amt / 2;
  if (P.oil < cost + 5) return `Pouring costs you ${cost} oil`;
  P.oil -= cost;
  pour(G, T, amt);
  if (l >= 3) for (const O of G.players) if (O !== T && O !== P && O.state === 'up' && Math.hypot(O.x - T.x, O.z - T.z) < 4) pour(G, O, amt / 2);
  G.audio.oilFlask && G.audio.oilFlask();
  fxEvent(G, 'sparks', T.x, 1.2, T.z, 16, true, 3);
  G.ui.oilSpent && G.ui.oilSpent(cost);
  return null;
}
export function mend(G, P, l) {
  const t = mendTarget(G, P);
  if (!t) return 'Aim at a cut-off or dim-only lamp within 10 m';
  const extra = num('mend', 'extra', l);
  const doOne = (o) => {
    if (o.dimOnly) { restoreStreetLamp(G, o); return; }
    o.gutterT = Math.max(-extra, (o.gutterT || 0) - extra);   // negative = extra seconds before it starts guttering
    o.flareAt = G.time;
    fxEvent(G, 'sparks', o.x, 2.8, o.z, 14, true, 2);
  };
  doOne(t);
  if (l >= 3) for (const o of cutLights(G)) if (o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 6) doOne(o);
  G.audio.mend && G.audio.playAt('mend', t.x, t.z, t.x, t.z);
  fxEvent(G, 'ring', t.x, t.z, 1.6, 1, 0.85, 0.5);
  G.stats.mends = (G.stats.mends || 0) + 1;
  return null;
}
export function sanctuary(G, P, l) {
  const cost = num('sanctuary', 'cost', l), pool = num('sanctuary', 'pool', l);
  if (P.oil < cost + 10) return `Sanctuary costs ${cost} oil`;
  const [x, z] = aimPoint(G, P, 4);
  P.oil -= cost;
  G.sanct = G.sanct || []; G.sanctSeq = (G.sanctSeq || 0) + 1;
  G.sanct.push({ id: G.sanctSeq, x, z, res: pool, cap: pool, owner: P.id || 0, until: G.time + (l >= 3 ? A().sanctTimeL3 : A().sanctTime) });
  G.audio.sanctuary && G.audio.playAt('sanctuary', x, z, x, z);
  fxEvent(G, 'ring', x, z, A().sanctRadius, 1, 0.75, 0.45);
  G.ui.oilSpent && G.ui.oilSpent(cost);
  return null;
}

function pour(G, T, amt) {
  T.oil = Math.min(T.stats0.maxOil, T.oil + amt);
  G.withCtx(T, () => { G.ui.pulseOil && G.ui.pulseOil(); G.ui.toast(`Oil poured: +${Math.round(amt)}`, 'good'); });
}
function teammateInFront(G, P, range, cone) {
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  let best = null, bs = -Infinity;
  for (const O of G.players) {
    if (O === P || O.state !== 'up') continue;
    const dx = O.x - P.x, dz = O.z - P.z, d = Math.hypot(dx, dz);
    if (d > range) continue;
    const c = d < 0.01 ? 1 : (dx * fx + dz * fz) / d;
    if (c < cone && d > 2.5) continue;
    const s = c * 2 - d / range;
    if (s > bs) { bs = s; best = O; }
  }
  return best;
}
function cutLights(G) {
  const out = [];
  for (const l of G.world.streetLamps) if (l.lit && (l.connected === false || l.dimOnly)) out.push(l);
  for (const l of G.lamps) if (l.lit && l.connected === false) out.push(l);
  return out;
}
function mendTarget(G, P) {
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), cosMax = Math.cos(A().mendCone * Math.PI / 180), R = A().mendRange;
  let best = null, bs = Infinity;
  for (const o of cutLights(G)) {
    const dx = o.x - P.x, dz = o.z - P.z, d = Math.hypot(dx, dz);
    if (d > R) continue;
    const c = d < 0.5 ? 1 : (dx * fx + dz * fz) / d;
    if (c < cosMax && d > 2) continue;
    const s = d * (2 - c);
    if (s < bs) { bs = s; best = o; }
  }
  return best;
}
