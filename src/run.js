// The run: 3 nights, each a walk down a street with the Tide behind, a beacon stand, then the dawn draft.
// Night 3 ends with the Lamp-Eater. Win/lose + stats.
import { DATA } from './data.js';
import { makeRng, hashSeed } from './util.js';
import { generateNight, HALF_W } from './world.js';
import { worldLevelAt, DARK } from './light.js';
import { spawnEnemy, clearEnemies } from './enemies.js';
import { removeLamp, relightStreetLamp } from './lamps.js';
import { applyMeta, tallyNight, dailySeed } from './meta.js';
import { loseHouse } from './houses.js';
import { makePlayer, glowRadii } from './player.js';
import { startTutorial, updateTutorial, tutorialHolds, endTutorial } from './guide.js';

export function baseStats() {
  const p = DATA.player, b = DATA.beam;
  return {
    glowMinRadius: p.glowMinRadius, glowMaxRadius: p.glowMaxRadius, maxOil: p.maxOil, oilDrain: p.oilDrain,
    moveSpeed: p.moveSpeed, sprintSpeed: p.sprintSpeed, interactSpeed: 1,
    beamDps: b.dps, beamHeat: b.heatPerSecond, beamCool: b.coolPerSecond, beamRange: b.range,
    beamHalfAngle: b.halfAngleDeg * Math.PI / 180, beamPush: b.push, beamSlow: b.slow, critMult: b.critMult,
    burstRadius: b.burstRadius, burstDamage: b.burstDamage,
    maxLamps: DATA.lamps.maxCharges, lampRadius: 1, houseLamps: 0, houseRadius: 1,
  };
}

export function computeStats(cardIds) {
  const s = baseStats();
  for (const id of cardIds) {
    const c = DATA.cards.find((x) => x.id === id);
    if (!c) continue;
    for (const k in c.mul || {}) s[k] *= c.mul[k];
    for (const k in c.add || {}) s[k] += c.add[k];
  }
  // glow ring scales with max oil (Deep Reservoir = bigger ring when full)
  return s;
}

export function newRun(G, seed) {
  G.seed = seed;
  // Ledger perks + Murk Pacts: DATA overrides, restored and re-applied every run (none in #test mode)
  G.meta = applyMeta(G);
  G.daily = seed === dailySeed();
  G.runLog = { saved: [], lost: [] }; G.metaRecorded = false;
  G.rng = makeRng(hashSeed(seed, 'run'));
  G.night = 0;
  G.cards = [];
  G.unlockedLamps = ['lamp'];
  G.stats0 = computeStats(G.cards);
  G.stats = { saved: 0, lost: 0, kills: 0, bursts: 0, crits: 0, overheats: 0, lampsRelit: 0, lampsPlanted: 0, damageTaken: 0, time: 0 };
  G.player = makePlayer();
  startNight(G, 0);
}

export function startNight(G, idx) {
  G.night = idx;
  const N = DATA.nights[idx];
  G.rng = makeRng(hashSeed(G.seed, 'nightplay', idx));
  // tear down the old street
  if (G.world) { G.scene.remove(G.world.group); G.world.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
  for (const l of G.lamps.slice()) removeLamp(G, l, 'quiet');
  clearEnemies(G, false);
  G.pendingBursts.length = 0;
  G.fx.reset();
  G.world = generateNight(G.seed, idx, N);
  G.scene.add(G.world.group);
  G.tide.reset(G.world, N);
  const P = G.player;
  const keepType = P.lampType;
  Object.assign(P, makePlayer());
  P.lampType = G.unlockedLamps.includes(keepType) ? keepType : 'lamp';
  P.oil = G.stats0.maxOil; P.lamps = G.stats0.maxLamps;
  [P.glowR, P.litR] = glowRadii(P, G.stats0);
  G.nightStats = { saved: 0, lost: 0, houses: G.world.houses.length, time: 0 };
  G.spawnT = N.spawn.firstDelay; G.waveT = 0; G.phase = 'walk'; G.phaseT = 0; G.inStandRing = false;
  G.standBells = 0; G.beaconHinted = false; G.murkDebt = 0; G.murkT = 0; G.tideWarnT = 0;
  // Ledger perk: the first street lamp of the night is already burning
  if (G.meta && G.meta.flags.prelitFirst) {
    const first = G.world.streetLamps.filter((l) => l.alley < 0).sort((a, b) => a.s - b.s)[0];
    if (first) { relightStreetLamp(G, first); G.stats.lampsRelit--; }
  }
  G.ui.clearHints(); G.ui.sticky = null; G.rampT0 = 0;
  G.ui.banner(N.name.toUpperCase(), N.title, 5);
  G.ui.fade(false);
  G.audio.nightStart();
  startTutorial(G);
  if (!G.tut) G.ui.hint(DATA.hints.move, 'move');
}

export function startStand(G) {
  if (G.phase !== 'walk') return;
  G.phase = 'stand'; G.phaseT = 0;
  const b = G.world.beacon; b.progress = 0.001;
  G.world.glass.setAttr('aState', b.part, [4]);
  G.player.oil = Math.max(G.player.oil, G.stats0.maxOil * 0.7);
  G.player.lamps = Math.max(G.player.lamps, Math.min(G.stats0.maxLamps, G.player.lamps + 1));
  G.waveT = 1.5;
  // every household the Tide took this night comes back as Murk at the stand
  G.murkDebt = G.nightStats.lost * DATA.houses.lostExtraEnemies; G.murkT = 3;
  G.audio.beaconStart();
  G.ui.clearHints();
  G.ui.banner('HOLD THE BEACON', G.world.isHarbour ? 'The harbour lighthouse' : DATA.nights[G.night].title, 1e9);
  G.ui.hint(DATA.hints.stand, 'stand', true);
  if (G.murkDebt > 0) G.ui.toast(`The lost come back as Murk: +${G.murkDebt}`, 'bad');
}

function finishStand(G) {
  endTutorial(G);
  const W = G.world, b = W.beacon;
  b.lit = true; b.progress = 1;
  G.fx.burst(b.x, b.z, 12);
  G.fx.addShake(0.4);
  G.audio.burst(); G.audio.houseSaved();
  clearEnemies(G, true);
  G.ui.clearHints();
  if (W.isHarbour) {
    b.lighthouse = true;
    G.phase = 'bossIntro'; G.phaseT = 0;
    G.ui.banner('THE LAMP-EATER', 'Burn its core with Blazing light', 1e9);
  } else {
    for (const h of W.houses) if (h.state === 'dark') loseHouse(G, h, 'dawn');
    tallyNight(G);
    G.phase = 'dawnT'; G.phaseT = 0;
    G.ui.banner('DAWN', 'The street is yours', 1e9);
    G.audio.dawn();
  }
}

function spawnSpot(G, around, minD, maxD, tries = 16) {
  const P = G.player, W = G.world;
  for (let i = 0; i < tries; i++) {
    let x, z;
    if (around === 'route') {
      const r = G.rng();
      let s;
      if (r < 0.15 && G.tide.s > 2 && P.s - G.tide.s < 30) s = G.tide.s - G.rng.range(0.5, 5); // out of the Murk itself
      else if (r < 0.65) s = P.s + G.rng.range(minD, maxD);
      else if (r < 0.85) s = Math.max(G.tide.s + 2, P.s - G.rng.range(minD * 0.6, maxD * 0.6));
      else s = P.s + G.rng.range(-maxD * 0.4, maxD * 0.4);
      s = Math.min(s, W.route.L - 2);
      const p = W.route.sample(Math.max(-2, s));
      const lat = G.rng.range(-HALF_W + 0.8, HALF_W - 0.8);
      x = p.x + p.nx * lat; z = p.z + p.nz * lat;
      // when you're deep in an alley, spawn in the alley mouth too
      if (P.s === undefined) continue;
    } else {
      const a = G.rng() * Math.PI * 2, R = W.plaza.r - 0.9;
      x = W.plaza.x + Math.sin(a) * R; z = W.plaza.z + Math.cos(a) * R;
      if (G.rng() < 0.2) { const p = W.route.sample(W.route.L - G.rng.range(2, 10)); x = p.x; z = p.z; }
    }
    const d = Math.hypot(x - P.x, z - P.z);
    if (d < Math.max(minD * 0.6, P.glowR + 1.5)) continue;
    if (worldLevelAt(G, x, z) !== DARK) continue;
    return [x, z];
  }
  return null;
}

function aliveCount(G) { let n = 0; for (const e of G.enemies) if (!e.dead) n++; return n; }

export function updateRun(G, dt) {
  const P = G.player, W = G.world, N = DATA.nights[G.night];
  G.phaseT += dt;
  if (['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase)) { G.stats.time += dt; G.nightStats.time += dt; }

  if (G.phase === 'walk' || G.phase === 'stand') {
    // spawn director
    const cfg = G.phase === 'walk' ? N.spawn : N.stand;
    const held = G.phase === 'walk' && (tutorialHolds(G) || (!G.tut && cfg.waitForMove && P.s < cfg.waitForMove.s && G.nightStats.time < cfg.waitForMove.time));
    if (!held) G.spawnT -= dt;
    if (G.spawnT <= 0) {
      // optional ramp: the walk's spawn interval starts ramp.mult times longer and eases to normal over ramp.time s
      const R = G.phase === 'walk' && cfg.ramp ? Math.max(0, 1 - (G.nightStats.time - (G.rampT0 || 0)) / cfg.ramp.time) : 0;
      G.spawnT = cfg.interval * (1 + (R ? (cfg.ramp.mult - 1) * R : 0)) * G.rng.range(0.75, 1.25);
      if (aliveCount(G) < cfg.maxAlive) {
        const type = G.rng.weighted(cfg.weights);
        const spot = G.phase === 'walk' ? spawnSpot(G, 'route', 10, 24) : spawnSpot(G, 'plaza', 6, 20);
        if (spot) {
          const pack = DATA.enemies[type].pack;
          const n = pack ? G.rng.int(pack[0], pack[1]) : 1;
          for (let k = 0; k < n; k++) spawnEnemy(G, type, spot[0] + (k ? G.rng.range(-1.2, 1.2) : 0), spot[1] + (k ? G.rng.range(-1.2, 1.2) : 0));
        }
      }
    }
  }

  if (G.tut) updateTutorial(G, dt, () => {
    // the taught first enemy: one wisp, a little ahead, in the dark
    const p = W.route.sample(Math.min(W.route.L - 4, P.s + 11));
    for (let k = 0; k < 8; k++) {
      const q = W.route.sample(Math.min(W.route.L - 4, P.s + 9 + k * 1.5));
      if (worldLevelAt(G, q.x, q.z) === DARK) { spawnEnemy(G, 'wisp', q.x, q.z); return; }
    }
    spawnEnemy(G, 'wisp', p.x, p.z);
  });
  if (G.phase === 'walk') {
    hints(G);
  } else if (G.phase === 'stand') {
    const b = W.beacon;
    if (G.murkDebt > 0) {
      G.murkT -= dt;
      if (G.murkT <= 0) {
        G.murkT = 2.2;
        const sp = spawnSpot(G, 'plaza', 6, 20);
        if (sp) { spawnEnemy(G, G.rng() < 0.5 ? 'gloam' : 'wisp', sp[0], sp[1]).lost = true; G.murkDebt--; }
      }
    }
    G.inStandRing = Math.hypot(P.x - b.x, P.z - b.z) < DATA.beacon.standRadius;
    if (G.inStandRing) b.progress = Math.min(1, b.progress + dt / N.stand.duration);
    const bells = Math.floor(b.progress * 6);
    if (bells > G.standBells) { G.standBells = bells; G.audio.beaconBell(bells); }
    if (b.progress >= 1) finishStand(G);
  } else if (G.phase === 'dawnT') {
    if (G.phaseT > 3.2) { G.phase = 'dawn'; G.onDawn(); }
  } else if (G.phase === 'bossIntro') {
    if (G.phaseT > 2.5) {
      G.phase = 'boss'; G.phaseT = 0;
      // land side of the plaza (back toward the street, off to one flank), never between the lighthouse and the sea
      const pl = W.plaza, side = G.rng.sign(), a = 0.9 * side;
      const dx = -pl.tx * Math.cos(a) - pl.tz * Math.sin(a), dz = -pl.tz * Math.cos(a) + pl.tx * Math.sin(a);
      const e = spawnEnemy(G, 'lampEater', pl.x + dx * (pl.r - 2.5), pl.z + dz * (pl.r - 2.5));
      e.rise = 0;
      G.audio.growl(true); G.fx.addShake(0.6);
      G.ui.clearHints();
      G.ui.hint(DATA.hints.boss, 'boss', true);
      G.waveT = 6;
    }
  } else if (G.phase === 'boss') {
    const boss = G.enemies.find((e) => e.type === 'lampEater');
    if (!boss || boss.dead) {
      if (!G.bossDeadT) { G.bossDeadT = 0.001; G.audio.win(); clearEnemies(G, true); G.ui.banner('DAWN OVER THE HARBOUR', 'The Lamp-Eater is ash', 1e9); }
    }
    if (G.bossDeadT) { G.bossDeadT += dt; if (G.bossDeadT > 3.5) { G.phase = 'win'; G.onEnd(true); } }
    else {
      G.waveT -= dt;
      const A = N.bossAdds;
      if (A && G.waveT <= 0) {
        G.waveT = A.interval * G.rng.range(0.8, 1.2);
        if (aliveCount(G) < A.maxAlive + 1) { const sp = spawnSpot(G, 'plaza', 6, 20); if (sp) spawnEnemy(G, G.rng.weighted(A.weights), sp[0], sp[1]); }
      }
    }
  } else if (G.phase === 'snuffed') {
    if (G.phaseT > 2.6) { G.phase = 'lose'; G.onEnd(false); }
  }
}

function hints(G) {
  const P = G.player, W = G.world, H = DATA.hints, ui = G.ui;
  if (G.tut) { const gap0 = P.s - G.tide.s; if (gap0 < 15 && G.nightStats.time > 6 && G.tideWarnT <= 0) { G.tideWarnT = 1e9; ui.hint(H.tideBehind, null, true); } return; }
  for (const l of W.streetLamps) if (!l.lit && !l.swallowed && Math.hypot(l.x - P.x, l.z - P.z) < 7) { ui.hint(H.relight, 'relight', false, () => W.streetLamps.some((q) => !q.lit && Math.hypot(q.x - P.x, q.z - P.z) < 10)); break; }
  const gap = P.s - G.tide.s;
  if (G.nightStats.time > 6 && G.night === 0) ui.hint(H.tide, 'tide');
  // behind-you warning: once per night when the Tide closes within 15 m
  if (gap < 15 && G.nightStats.time > 6 && G.tideWarnT <= 0) { G.tideWarnT = 1e9; ui.hint(H.tideBehind, null, true); }
  if (gap < 2) ui.hint(H.tideClose, 'tideClose');
  for (const e of G.enemies) if (!e.dead && Math.hypot(e.x - P.x, e.z - P.z) < 13) { ui.hint(H.beam, 'beam'); break; }
  for (const h of W.houses) if (h.state === 'dark' && Math.hypot(h.x - P.x, h.z - P.z) < 9) { ui.hint(H.house, 'house', false, () => W.houses.some((q) => q.state === 'dark' && Math.hypot(q.x - P.x, q.z - P.z) < 12)); break; }
  if (G.stats.kills >= 2 && P.lamps > 0) ui.hint(H.plant, 'plant');
  for (const a of W.alleys) if (Math.abs(a.s - P.s) < 9 && W.houses.some((h) => h.alley === W.alleys.indexOf(a) && h.state === 'dark')) { ui.hint(H.alley, 'alley'); break; }
  if (Math.hypot(W.beacon.x - P.x, W.beacon.z - P.z) < 18 && !G.beaconHinted) { G.beaconHinted = true; ui.hint(H.beaconNear, 'beaconNear', true, () => G.phase === 'walk'); }
}

// Dawn draft: 2 cards, 3 at >=40% houses saved, 4 at >=80%; rarer cards the more you saved;
// every house saved guarantees a rare card in the offer.
export function draftSize(G) {
  const D = DATA.dawn, ns = G.nightStats;
  const share = ns.houses ? ns.saved / ns.houses : 0;
  return { share, n: D.choices + (share >= D.thirdChoiceAtSavedShare ? 1 : 0) + (share >= D.fourthChoiceAtSavedShare ? 1 : 0),
    allSaved: ns.houses > 0 && ns.saved >= ns.houses };
}

export function draftChoices(G) {
  const D = DATA.dawn;
  const { share, n, allSaved } = draftSize(G);
  const pool = DATA.cards.filter((c) => {
    const taken = G.cards.filter((x) => x === c.id).length;
    if (taken >= (c.max || 1)) return false;
    if (c.unlock && G.unlockedLamps.includes(c.unlock)) return false;
    return true;
  });
  const rng = makeRng(hashSeed(G.seed, 'draft', G.night, G.cards.length));
  const out = [];
  while (out.length < n && pool.length) {
    const w = {};
    pool.forEach((c, i) => { w[i] = c.rare ? D.rareWeightBase + D.rareWeightPerSavedShare * share : 1; });
    const i = Number(rng.weighted(w));
    out.push(pool.splice(i, 1)[0]);
  }
  if (allSaved && D.allSavedGuaranteesRare && !out.some((c) => c.rare)) {
    const rares = pool.filter((c) => c.rare);
    if (rares.length) out[out.length - 1] = rares[Math.floor(rng() * rares.length)];
  }
  return out;
}

export function takeCard(G, card) {
  G.cards.push(card.id);
  if (card.unlock && !G.unlockedLamps.includes(card.unlock)) { G.unlockedLamps.push(card.unlock); G.player.lampType = card.unlock; }
  G.stats0 = computeStats(G.cards);
}
