// The Arc-wright (the fighter): Flash, Overcharge, Shutter, plus doFlash / freeFlash (Cold Brass III) and openShutter
// (used by index.js for the second press and the timer). Assembled into the ability table by ./index.js.
import { DATA } from '../../core/data.js';
import { num, lv } from '../cards.js';
import { fxEvent } from './index.js';

const A = () => DATA.abilities;

export function flash(G, P, l) { doFlash(G, P, l); return null; }
export function overcharge(G, P, l) {
  P.overT = G.time + A().overTime; P.overMul = num('overcharge', 'mult', l); P.heat = 0; P.lock = 0;
  G.audio.overcharge && G.audio.overcharge();
  fxEvent(G, 'sparks', P.x, 1.3, P.z, 16, false, 3);
  return null;
}
export function shutter(G, P, l) {
  P.shutT = G.time + num('shutter', 'time', l); P.shutX = P.x; P.shutZ = P.z;
  P.beamOn = false; P.beam.on = false;
  // Murk that were after you lose you (watchers forget, lunges miss the spot)
  for (const e of G.enemies) if (!e.dead && (e.state === 'watch' || e.state === 'scatter')) e.state = 'approach';
  G.audio.shutter && G.audio.shutter();
  fxEvent(G, 'puff', P.x, 1.2, P.z, 6, 1, true, 0.6);
  return null;
}

// Flash: a burst of light around you. Murk knocked back and burned, watchers scatter.
export function doFlash(G, P, l) {
  const R = num('flash', 'radius', l), dmg = num('flash', 'dmg', l);
  for (const e of G.enemies) {
    if (e.dead) continue;
    const dx = e.x - P.x, dz = e.z - P.z, d = Math.hypot(dx, dz) || 0.01;
    if (d > R + e.D.radius) continue;
    e.lastBeam = P.beam;
    G.damageEnemy(e, dmg * (e.type === 'lampEater' ? 0.5 : 1), 'flash');
    e.px += dx / d * A().flashPush / e.D.mass; e.pz += dz / d * A().flashPush / e.D.mass;
    if (e.state === 'watch') { e.state = 'scatter'; e.scatterEnd = e.t + DATA.watchers.scatterTime; }
    if (e.state === 'tell' || e.state === 'windup') { e.state = 'approach'; e.cd = Math.max(e.cd || 0, 1); }
  }
  G.audio.flash && G.audio.playAt('flash', P.x, P.z, P.x, P.z);
  fxEvent(G, 'flashOut', P.x, P.z, R);
  fxEvent(G, 'addShake', 0.3);
  G.stats.flashes = (G.stats.flashes || 0) + 1;
}
// Cold Brass III: overheating sets off a free Flash (at your Flash level, or level 1)
export function freeFlash(G, P) { doFlash(G, P, Math.max(1, lv(P, 'flash'))); }

export function openShutter(G, P) {
  P.shutT = 0; P.shutBonusUntil = G.time + A().shutBonusTime + 0.5;
  G.audio.unshutter && G.audio.unshutter();
  fxEvent(G, 'sparks', P.x, 1.3, P.z, 10, true, 2);
}
