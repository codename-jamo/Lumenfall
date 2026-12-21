// The Lamplighter (the builder): Flare, Bridge Lamp, Bell. Assembled into the ability table by ./index.js (flares and
// bells burn out in index.js updateAbilities; a flare's light is index.js flareLights). Each returns a reason to refuse, or nothing.
import { DATA } from '../../core/data.js';
import { num } from '../cards.js';
import { clampWalkable } from '../world.js';
import { plantLamp } from '../lamps.js';
import { aimPoint, fxEvent } from './index.js';

const A = () => DATA.abilities;

export function flare(G, P, l) {
  const [x, z] = aimPoint(G, P, A().aimRange);
  G.flares = G.flares || []; G.flareSeq = (G.flareSeq || 0) + 1;
  G.flares.push({ id: G.flareSeq, x, z, until: G.time + num('flare', 'time', l), owner: P.id || 0, lit: true, kind: 'flare', t0: G.time });
  G.audio.flare && G.audio.playAt('flare', x, z, x, z);
  fxEvent(G, 'sparks', x, 0.6, z, 30, true, 5);
  G.stats.flares = (G.stats.flares || 0) + 1;
  return null;
}
export function bridge_lamp(G, P, l) {
  if (P.lamps <= 0) return 'No lamp charges to throw';
  const [x, z] = aimPoint(G, P, num('bridge_lamp', 'range', l));
  if (Math.hypot(x - P.x, z - P.z) < 2) return 'Aim further out to throw a lamp';
  const [lx, lz] = clampWalkable(G.world, x, z, 0.5);
  const lamp = plantLamp(G, lx, lz, P.lampType, P.id || 0);
  lamp.linkBonus = num('bridge_lamp', 'link', l); lamp.thrown = true;
  P.lamps--;
  G.audio.throwWhoosh && G.audio.throwWhoosh();
  return null;
}
export function bell(G, P, l) {
  const [x, z] = aimPoint(G, P, A().aimRange);
  const R = num('bell', 'radius', l), T = num('bell', 'time', l);
  let n = 0;
  for (const e of G.enemies) {
    if (e.dead || e.type === 'lampEater' || Math.hypot(e.x - x, e.z - z) > R) continue;
    e.pullUntil = G.time + T; e.pullX = x; e.pullZ = z; e.pullStun = l >= 3; e.stunned = false; n++;
  }
  G.bells = G.bells || []; G.bells.push({ x, z, until: G.time + T });
  G.audio.bellAbility && G.audio.playAt('bellAbility', x, z, x, z);
  fxEvent(G, 'ring', x, z, 2.2, 1, 0.82, 0.4);
  G.stats.bellPulled = (G.stats.bellPulled || 0) + n;
  return null;
}
