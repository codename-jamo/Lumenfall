// Households: save them (hold interact at the door lantern): full oil, +1 lamp, and the house becomes a strong light
// source in your chain (src/chain.js). A Snuffer can put out a dark house (lost).
import { DATA } from '../core/data.js';
import { spawnBarEmbers } from './bar.js';
import { reclaimedAt } from './chain.js';
import { segmentBlocked } from './light.js';

export function saveHouse(G, h) {
  if (h.state !== 'dark') return;
  h.state = 'saved';
  G.world.glass.setAttr('aState', h.part, [1]);
  const P = G.player;
  P.oil = Math.min(G.stats0.maxOil, P.oil + DATA.houses.oilRefill);
  P.lamps = Math.min(G.stats0.maxLamps + 1 + G.stats0.houseLamps, P.lamps + DATA.houses.lampCharges + G.stats0.houseLamps);
  // Household Lamps (Keeper, TEAM): every lamplighter gets lamps for each house saved
  const tl = G.stats0.teamHouseLamps || 0;
  if (tl) for (const Q of G.players) Q.lamps = Math.min(Q.stats0.maxLamps + 1 + tl, Q.lamps + tl);
  G.nightStats.saved++; G.stats.saved++;
  G.fx.sparks(h.lanternX, 2.4, h.lanternZ, 26, true, 4);
  G.fx.burst(h.lanternX, h.lanternZ, 2.5);
  G.audio.houseSaved();
  G.ui.toast(`The ${h.name} household is saved`, 'good');
  G.ui.hint(DATA.hints.houseSaved, 'houseSaved', true);
  G.ui.story('saved');
  G.ui.pulseOil();
  spawnBarEmbers(G, h.lanternX, h.lanternZ, DATA.bar.embers.house, 'house');
}

export function loseHouse(G, h, why) {
  if (h.state !== 'dark') return;
  h.state = 'lost';
  G.world.glass.setAttr('aState', h.part, [2]);
  G.nightStats.lost++; G.stats.lost++;
  G.fx.puff(h.lanternX, 2.5, h.lanternZ, 14, 2.2, true, 1.5);
  const near = (G.player.x - h.lanternX) ** 2 + (G.player.z - h.lanternZ) ** 2 < 60 * 60;
  if (near) G.audio.houseLost();
  G.ui.toast(why === 'snuffer' ? `A Snuffer took the ${h.name} house` : `The ${h.name} household is lost`, 'bad');
  G.ui.hint(DATA.hints.lost, 'lost');
  if (why === 'snuffer') G.ui.story('taken');   // only these come back as Murk at the beacon
}


// v8.8 FOG OF WAR on the maps: a house shows on the minimap and the pause map only once it is FOUND: a standing
// lamplighter came within DATA.houses.discoverRange of its door with no building in the way, or the ground in front of
// it was reclaimed. Saved houses always show. Host-authoritative: h.seen lives on the house and rides the snapshot
// (net.js house chars). Purely informational: nothing in the rules reads it.
export function discoverHouses(G) {
  const W = G.world; if (!W) return;
  const R = DATA.houses.discoverRange, R2 = R * R, Ps = G.players && G.players.length ? G.players : [G.player];
  for (const h of W.houses) {
    if (h.seen) continue;
    if (h.state === 'saved' || reclaimedAt(G, h.x, h.z)) { h.seen = true; continue; }
    for (const P of Ps) {
      if (!P || P.state === 'out' || P.gone) continue;
      if ((P.x - h.x) ** 2 + (P.z - h.z) ** 2 > R2) continue;
      if (segmentBlocked(W, P.x, P.z, h.x, h.z)) continue;
      h.seen = true; break;
    }
  }
}
