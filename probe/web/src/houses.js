// Households: save them (hold interact at the door lantern) or lose them to the Tide / Snuffers.
import { DATA } from './data.js';

export function saveHouse(G, h) {
  if (h.state !== 'dark') return;
  h.state = 'saved';
  G.world.glass.setAttr('aState', h.part, [1]);
  const P = G.player;
  P.oil = Math.min(G.stats0.maxOil, P.oil + DATA.houses.oilRefill);
  P.lamps = Math.min(G.stats0.maxLamps + 1 + G.stats0.houseLamps, P.lamps + DATA.houses.lampCharges + G.stats0.houseLamps);
  G.nightStats.saved++; G.stats.saved++;
  G.fx.sparks(h.lanternX, 2.4, h.lanternZ, 26, true, 4);
  G.fx.burst(h.lanternX, h.lanternZ, 2.5);
  G.audio.houseSaved();
  G.ui.toast(`The ${h.name} household is saved`, 'good');
  G.ui.hint(DATA.hints.houseSaved, 'houseSaved', true);
  G.ui.pulseOil();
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
}

export function updateHouses(G) {
  if (!G.tide.active) return;
  for (const h of G.world.houses) {
    if (h.state === 'dark' && G.tide.s > h.s + DATA.houses.lostMargin) loseHouse(G, h, 'tide');
  }
}
