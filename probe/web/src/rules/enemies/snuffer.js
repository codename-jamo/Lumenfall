// The Snuffer: goes for the link in your chain whose loss would cut off the most lights, stands at it and snuffs it
// (a lamp, a street lamp or a dark house). Called from updateEnemies (index.js) with the steering state `sv`
// ({ tx, tz, speed, want } in/out); returns true when the Snuffer died this frame (the loop skips the rest).
import { DATA } from '../../core/data.js';
import { removeLamp, snuffStreetLamp } from '../lamps.js';
import { loseHouse } from '../houses.js';
import { tlv, tnum, snuffSlow } from '../cards.js';
import { nearestDecoy } from '../classes/tinkerer.js';
import { damageEnemy, markSnuff, sfx } from './index.js';
import { bfs, nearestWalkable, cellX, cellZ } from '../nav.js';

// Snuffers go for the link in your chain whose loss would cut off the most lights (chain.js cutValue),
// then the nearest lamp, then a dark house.
// v8.8 (the stuck Snuffer): distance is the WALKING distance (one BFS from the Snuffer), not the straight line, and the
// light it already goes for gets a bonus (D.keepTarget). With straight-line distance it re-picked every 1.2 s between two
// lights that lay on opposite sides of a block: walking toward one around the block took it further from that one in a
// straight line, so it turned back, and paced up and down the same street forever.
function snufferTarget(G, e) {
  const D = e.D, R2 = D.seekRange * D.seekRange;
  // the taught cut (night 1 tutorial): this one goes for the lamp it was sent at
  if (e.scripted) {
    const l = e.scripted;
    if (l.lit !== false && (l.kind !== 'planted' || G.lamps.includes(l))) return { obj: l, x: l.x, z: l.z, kind: l.kind === 'planted' ? 'lamp' : 'street' };
    e.scripted = null;
  }
  // v8.7 a Decoy Lamp within decoySnuffers m comes first
  const dc = nearestDecoy(G, e.x, e.z, DATA.abilities.decoySnuffers);
  if (dc) return { obj: dc, x: dc.x, z: dc.z, kind: 'decoy' };
  let best = null, bs = -Infinity;
  const nav = G.world.nav, cur = e.target && e.target.obj;
  const dist = nav ? bfs(nav, [nearestWalkable(nav, e.x, e.z)], Math.ceil(D.seekRange * 2)) : null;
  const consider = (obj, x, z, kind, value) => {
    const d2 = (x - e.x) ** 2 + (z - e.z) ** 2;
    if (d2 > R2) return;
    let dw = Math.sqrt(d2);
    if (dist) { const c = dist[nearestWalkable(nav, x, z)]; if (c === 65535) return; dw = Math.max(dw, c); }   // can't walk there: skip
    const s = value * 10 - dw * 0.15 + (obj === cur ? D.keepTarget : 0);
    if (s > bs) { bs = s; best = { obj, x, z, kind }; }
  };
  for (const l of G.lamps) if (l.lit) consider(l, l.x, l.z, 'lamp', (l.cutValue || 0) + (l.connected ? 0.5 : 0));
  for (const l of G.world.streetLamps) if (l.lit) consider(l, l.x, l.z, 'street', (l.cutValue || 0) + (l.connected ? 0.5 : 0));
  for (const h of G.world.houses) if (h.state === 'dark') consider(h, h.x, h.z, 'house', 0);
  return best;
}

export function updateSnuffer(G, e, sv) {
  const { P, D, dt, dP } = sv;
  e.retarget -= dt;
  if (e.retarget <= 0 || !e.target || (e.target.kind !== 'house' && !e.target.obj.lit) || (e.target.kind === 'house' && e.target.obj.state !== 'dark')) {
    // (v6 fix: only a NEW target resets the snuff progress; v5 reset it on every 1.2 s re-pick, so a 2.4 s snuff never landed)
    const was = e.target && e.target.obj, nt = snufferTarget(G, e);
    e.target = nt; e.retarget = 1.2;
    if (!nt || nt.obj !== was) { e.snuffT = 0; e.announced = false; }
  }
  if (e.target) {
    sv.tx = e.target.x; sv.tz = e.target.z;
    const dT = Math.hypot(sv.tx - e.x, sv.tz - e.z);
    // tether: a thin teal line from its snuffer bell to the light it is going for
    if (e.rise >= 1 && dP < 45) {
      const o = e.target.obj, k = e.target.kind;
      const ex = k === 'house' ? (o.lanternX ?? o.x) : o.x, ez = k === 'house' ? (o.lanternZ ?? o.z) : o.z;
      const ey = k === 'street' ? 3.4 : 2.4;
      const close = dT < 1.4, pulse = close ? 0.5 + 0.5 * Math.sin(G.time * 14) : 0;
      const s = Math.sin(e.yaw), c = Math.cos(e.yaw);
      G.fx.dashLine(e.x + c * 0.6 + s * 0.3, 3.0, e.z - s * 0.6 + c * 0.3, ex, ey, ez, close ? 0.13 : 0.09,
        0.55, 1, 0.95, close ? 0.65 + 0.35 * pulse : 0.7, 0.45, -G.time * 3, false);
      if (close) {
        const need = k === 'house' ? (D.snuffTimeHouse * snuffSlow(G, 'house')) : (D.snuffTimeLamp * snuffSlow(G)), f = Math.min(1, e.snuffT / need);
        // snuff progress: a teal ring closing around the light's foot
        G.fx.groundArc(ex, ez, 1.1, 0, Math.PI * f, 0.12, 0.4, 0.95, 0.9, 0.85, Math.max(1, Math.round(12 * f)));
      }
    }
    if (dT < 1.4 && e.target.kind === 'decoy') { sv.want = false; if (e.rise >= 1) e.target.obj.snuffing = true; }
    else if (dT < 1.4 && e.hold) sv.want = false;   // First Round (v8.14): it waits at the lamp while the player looks away
    else if (dT < 1.4) {
      sv.want = false;
      e.snuffT += dt;
      // Ward Coils (TEAM): a lamp an Arc-wright beamed lately shocks the Snuffer at it
      if (e.target.kind !== 'house' && e.target.obj.wardT > G.time) {
        const wd = tnum(G, 'ward_coils', 'dps') || 0;
        if (wd) { damageEnemy(G, e, wd * dt, 'ward'); if (G.fx.rng() < dt * 10) G.fx.dashLine(e.target.obj.x, 2.4, e.target.obj.z, e.x, 1.6, e.z, 0.06, 0.7, 0.9, 1, 0.9, 0.3, 0, false); if (e.dead) return true; }
      }
      if (e.target.kind !== 'house') markSnuff(G, e.id, e.target.obj.x, e.target.obj.z, Math.min(1, e.snuffT / (D.snuffTimeLamp * snuffSlow(G))));
      else markSnuff(G, e.id, e.target.obj.lanternX ?? e.target.obj.x, e.target.obj.lanternZ ?? e.target.obj.z, Math.min(1, e.snuffT / (D.snuffTimeHouse * snuffSlow(G, 'house'))));
      if (e.snuffT > 0.3 && !e.announced) {
        e.announced = true;
        if (dP < 35) { G.ui.hint(DATA.hints.snuffer, 'snuffer', true); if (!G.fr) G.ui.story('snuffer'); G.audio.playAt('snufferHiss', e.x, e.z); }
        else G.ui.toast(e.target.kind === 'house' ? 'A house is going dark: see the map' : 'A lamp is going out: see the map', 'bad');
        G.audio.playAt('telegraph', e.x, e.z, 'snuffer', (e.target.kind === 'house' ? (D.snuffTimeHouse * snuffSlow(G, 'house')) : (D.snuffTimeLamp * snuffSlow(G))) - 0.3);
      }
      if (G.fx.rng() < dt * 12) G.fx.puff(sv.tx, 1 + G.fx.rng() * 2, sv.tz, 1, 1, true, 1.4);
      const need = e.target.kind === 'house' ? (D.snuffTimeHouse * snuffSlow(G, 'house')) : (D.snuffTimeLamp * snuffSlow(G));
      if (e.snuffT >= need) {
        const t = e.target;
        // Long Thread III: each light survives one Snuffer per night (it frays instead)
        if (t.kind !== 'house' && !t.obj.frayed && tlv(G, 'long_thread') >= 3) { t.obj.frayed = true; G.fx.sparks(t.obj.x, 2.6, t.obj.z, 10, true, 2); G.ui.toast('Long Thread: the lamp frayed but held', 'good'); }
        else if (t.kind === 'lamp') removeLamp(G, t.obj);
        else if (t.kind === 'street') snuffStreetLamp(G, t.obj);
        else loseHouse(G, t.obj, 'snuffer');
        if (e.scripted) { e.scripted = null; if (G.tut) G.tut.cutDone = true; }
        e.target = null; e.snuffT = 0; e.announced = false;
      }
    } else { e.snuffT = 0; e.announced = false; }
  } else {
    // nothing to snuff: lurk near you
    // (v8.8: on walkable ground, so it doesn't press against a wall when the circle passes through a building)
    const ang = e.seed * 6.28 + e.t * 0.3, nav = G.world.nav;
    sv.tx = P.x + Math.cos(ang) * 7; sv.tz = P.z + Math.sin(ang) * 7;
    if (nav) { const c = nearestWalkable(nav, sv.tx, sv.tz); sv.tx = cellX(nav, c); sv.tz = cellZ(nav, c); }
  }
  return false;
}
