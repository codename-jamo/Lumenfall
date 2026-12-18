// The run: 3 nights. Each night is a seeded district (Reclaim): push your chain of light from the Hearth to the great
// beacon, light it while it is connected and hold its ring ~30 s, then the dawn draft. Night 3 ends with the Lamp-Eater.
import { DATA } from './data.js';
import { makeRng, hashSeed } from './util.js';
import { generateNight } from './world.js';
import { buildNav, checkReachable, fieldTo, cellX, cellZ, nearestWalkable } from './nav.js';
import { makeChain, reclaimedAt } from './chain.js';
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
    glowMinRadius: p.glowMinRadius, glowMaxRadius: p.glowMaxRadius, maxOil: p.maxOil,
    oilDrainDark: p.oilDrainDark, oilDrainCutOff: p.oilDrainCutOff,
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
  G.stats = { saved: 0, lost: 0, kills: 0, bursts: 0, crits: 0, overheats: 0, lampsRelit: 0, lampsPlanted: 0, damageTaken: 0, time: 0,
    surges: 0, surgeSnuffed: 0, guttered: 0, reclaimedMax: 0 };
  G.player = makePlayer();
  startNight(G, 0);
}

export function startNight(G, idx) {
  G.night = idx;
  const N = DATA.nights[idx];
  G.rng = makeRng(hashSeed(G.seed, 'nightplay', idx));
  if (G.world) { G.scene.remove(G.world.group); G.world.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
  for (const l of G.lamps.slice()) removeLamp(G, l, 'quiet');
  clearEnemies(G, false);
  G.pendingBursts.length = 0;
  G.fx.reset();
  G.world = generateNight(G.seed, idx, N);
  buildNav(G.world);
  G.world.reach = checkReachable(G.world);
  if (!G.world.reach.ok) console.warn('district reachability check failed', G.world.reach.unreachable);
  G.scene.add(G.world.group);
  G.chain = makeChain();
  G.pickups = []; G.hearthLampT = 0;
  G.surge.reset(N);
  const P = G.player, H = G.world.hearth;
  const keepType = P.lampType;
  Object.assign(P, makePlayer());
  P.x = H.x + 1.5; P.z = H.z + 4.2; P.yaw = Math.PI; // just north of the brazier, facing north into the district
  P.lampType = G.unlockedLamps.includes(keepType) ? keepType : 'lamp';
  P.oil = G.stats0.maxOil; P.lamps = G.stats0.maxLamps;
  [P.glowR, P.litR] = glowRadii(P, G.stats0);
  G.nightStats = { saved: 0, lost: 0, houses: G.world.houses.length, time: 0, reclaimed: 0 };
  G.spawnT = N.spawn.firstDelay; G.waveT = 0; G.phase = 'walk'; G.phaseT = 0; G.inStandRing = false;
  G.standBells = 0; G.beaconHinted = false; G.murkDebt = 0; G.murkT = 0;
  // Ledger perk: the street lamps nearest the Hearth are already burning
  if (G.meta && G.meta.flags.prelitFirst) {
    for (const l of G.world.streetLamps) if (Math.hypot(l.x - H.x, l.z - H.z) < 15) { relightStreetLamp(G, l); G.stats.lampsRelit--; }
  }
  G.ui.clearHints(); G.ui.sticky = null;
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
  G.player.lamps = Math.max(G.player.lamps, Math.min(G.stats0.maxLamps, G.player.lamps + 1));
  G.waveT = 1.5;
  // every household a Snuffer took this night comes back as Murk at the stand
  G.murkDebt = G.nightStats.lost * DATA.houses.lostExtraEnemies; G.murkT = 3;
  G.audio.beaconStart();
  G.audio.surgeWarn && G.audio.surgeWarn();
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
    G.ui.banner('DAWN', `The district is yours \u00B7 ${Math.round(G.nightStats.reclaimed * 100)}% reclaimed`, 1e9);
    G.audio.dawn();
  }
}

// A dark, reachable spot at path distance [minD, maxD] from (x, z). opts.notReclaimed keeps it off your chain's ground.
export function spotByPath(G, x, z, minD, maxD, opts = {}) {
  const W = G.world, nav = W.nav, P = G.player;
  const dist = fieldTo(nav, x, z, G.time, 0.5);
  const c0 = nearestWalkable(nav, x, z), i0 = c0 % nav.n, j0 = Math.floor(c0 / nav.n);
  let fallback = null;
  for (let k = 0; k < 160; k++) {
    const i = i0 + Math.round((G.rng() * 2 - 1) * maxD), j = j0 + Math.round((G.rng() * 2 - 1) * maxD);
    if (i < 0 || j < 0 || i >= nav.n || j >= nav.n) continue;
    const c = j * nav.n + i, d = dist[c];
    if (d === 65535 || d < minD || d > maxD) continue;
    const sx = cellX(nav, c), sz = cellZ(nav, c);
    if (Math.hypot(sx - P.x, sz - P.z) < Math.max(opts.minFromPlayer || 0, P.glowR + 1.5)) continue;
    if (worldLevelAt(G, sx, sz) !== DARK) continue;
    if (opts.notReclaimed && reclaimedAt(G, sx, sz)) { fallback = fallback || [sx, sz]; continue; }
    return [sx, sz];
  }
  return fallback;
}

function aliveCount(G) { let n = 0; for (const e of G.enemies) if (!e.dead && !e.surge) n++; return n; }
const lerp = (a, b, t) => a + (b - a) * t;
export function depthOf(G) {
  const W = G.world, P = G.player;
  return Math.max(0, Math.min(1, Math.hypot(P.x - W.hearth.x, P.z - W.hearth.z) / (W.E * 0.85)));
}

export function updateRun(G, dt) {
  const P = G.player, W = G.world, N = DATA.nights[G.night];
  G.phaseT += dt;
  if (['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase)) { G.stats.time += dt; G.nightStats.time += dt; }

  if (G.phase === 'walk') {
    // roaming Murk: more often, more at once and tougher the deeper you are; slower while you stand in connected light
    const S = N.spawn, dp = depthOf(G);
    const held = tutorialHolds(G);
    if (!held) G.spawnT -= dt;
    if (G.spawnT <= 0) {
      G.spawnT = lerp(S.interval[0], S.interval[1], dp) * (P.inMurk ? 1 : DATA.murk.connectedSlow) * G.rng.range(0.75, 1.25);
      if (aliveCount(G) < Math.round(lerp(S.maxAlive[0], S.maxAlive[1], dp))) {
        const w = {}; for (const k in S.weights[0]) w[k] = lerp(S.weights[0][k], S.weights[1][k], dp);
        let type = G.rng.weighted(w);
        // erosion has a ceiling: at most murk.maxSnuffers roaming Snuffers at once (the rest come as Wisps)
        if (type === 'snuffer' && G.enemies.filter((e) => !e.dead && !e.surge && e.type === 'snuffer').length >= DATA.murk.maxSnuffers) type = 'wisp';
        let spot = null;
        // Snuffers rise in the dark next to your thinnest link nearby (the lamp whose loss cuts off the most): a thin line pays
        if (type === 'snuffer') {
          const M = DATA.murk, weak = G.chain.nodes.filter((n) => n.connected && (n.kind === 'street' || n.kind === 'lamp') && (n.obj.cutValue || 0) >= M.snufferHuntMinCut
            && Math.hypot(n.x - P.x, n.z - P.z) < M.snufferHuntRange).sort((a, b) => (b.obj.cutValue || 0) - (a.obj.cutValue || 0))[0];
          if (weak) spot = spotByPath(G, weak.x, weak.z, 9, 20, { notReclaimed: true, minFromPlayer: 9 });
        }
        if (!spot) spot = spotByPath(G, P.x, P.z, DATA.murk.spawnMin, DATA.murk.spawnMax, { notReclaimed: true, minFromPlayer: 10 });
        if (spot) {
          const pack = DATA.enemies[type].pack;
          const n = pack ? G.rng.int(pack[0], pack[1]) : 1;
          for (let k = 0; k < n; k++) spawnEnemy(G, type, spot[0] + (k ? G.rng.range(-1, 1) : 0), spot[1] + (k ? G.rng.range(-1, 1) : 0));
        }
      }
    }
    // no soft-lock: while you carry no lamps and none is waiting at the Hearth, the Hearth kindles a spare (a pickup on its square)
    const H = W.hearth, HS = DATA.hearth;
    const waiting = G.pickups.some((p) => p.from === 'hearth');
    if (P.lamps === 0 && !waiting) {
      G.hearthLampT = (G.hearthLampT || 0) + dt;
      if (G.hearthLampT >= HS.spareLampEvery) {
        G.hearthLampT = 0;
        G.pickups.push({ x: H.x + 1.5, z: H.z + 3.4, kind: 'charge', t: 0, from: 'hearth' });
        G.ui.toast('The Hearth has kindled a spare lamp: fetch it', 'good');
        G.audio.houseSaved && G.audio.houseSaved();
      }
    } else G.hearthLampT = 0;
  } else if (G.phase === 'stand') {
    // the final surge: from every side of the beacon
    const S = N.stand;
    G.spawnT -= dt;
    if (G.spawnT <= 0) {
      G.spawnT = S.interval * G.rng.range(0.75, 1.25);
      if (aliveCount(G) < S.maxAlive) {
        const spot = spotByPath(G, W.beacon.x, W.beacon.z, 13, 24);
        if (spot) {
          const type = G.rng.weighted(S.weights), pack = DATA.enemies[type].pack, n = pack ? G.rng.int(pack[0], pack[1]) : 1;
          for (let k = 0; k < n; k++) spawnEnemy(G, type, spot[0] + (k ? G.rng.range(-1, 1) : 0), spot[1] + (k ? G.rng.range(-1, 1) : 0));
        }
      }
    }
  }

  if (G.tut) updateTutorial(G, dt, () => {
    // the taught first enemy: one wisp, a little way off in the dark
    const sp = spotByPath(G, P.x, P.z, 9, 15);
    if (sp) spawnEnemy(G, 'wisp', sp[0], sp[1]);
  }, (lamp) => {
    // the taught cut: one Snuffer rises right beside a middle link of your chain and puts it out
    const a = G.rng() * Math.PI * 2;
    const e = spawnEnemy(G, 'snuffer', lamp.x + Math.cos(a) * 1.0, lamp.z + Math.sin(a) * 1.0);
    e.scripted = lamp; e.rise = 0.6;
    return e;
  });
  if (G.phase === 'walk') {
    hints(G);
  } else if (G.phase === 'stand') {
    const b = W.beacon;
    if (G.murkDebt > 0) {
      G.murkT -= dt;
      if (G.murkT <= 0) {
        G.murkT = 2.2;
        const sp = spotByPath(G, b.x, b.z, 12, 22);
        if (sp) { spawnEnemy(G, G.rng() < 0.5 ? 'gloam' : 'wisp', sp[0], sp[1]).lost = true; G.murkDebt--; }
      }
    }
    G.inStandRing = Math.hypot(P.x - b.x, P.z - b.z) < DATA.beacon.standRadius;
    G.beaconLinked = !!b.connected;
    if (G.inStandRing && G.beaconLinked) b.progress = Math.min(1, b.progress + dt / N.stand.duration);
    const bells = Math.floor(b.progress * 6);
    if (bells > G.standBells) { G.standBells = bells; G.audio.beaconBell(bells); }
    if (b.progress >= 1) finishStand(G);
  } else if (G.phase === 'dawnT') {
    if (G.phaseT > 3.2) { G.phase = 'dawn'; G.onDawn(); }
  } else if (G.phase === 'bossIntro') {
    if (G.phaseT > 2.5) {
      G.phase = 'boss'; G.phaseT = 0;
      // from the land side of the lighthouse square
      const sp = spotByPath(G, W.beacon.x, W.beacon.z, 9, 14) || [W.beacon.x, W.beacon.z - 9];
      const e = spawnEnemy(G, 'lampEater', sp[0], sp[1]);
      e.rise = 0;
      G.audio.growl(true); G.fx.addShake(0.6);
      G.ui.clearHints();
      G.ui.hint(DATA.hints.boss, 'boss', true);
      G.waveT = 6; G.bossLampT = 0;
      // the lit lighthouse hands you a full set of lamps: you'll need them for Blazing light
      if (G.player.lamps < G.stats0.maxLamps) { G.player.lamps = G.stats0.maxLamps; G.ui.toast('The lighthouse refills your lamps', 'good'); }
    }
  } else if (G.phase === 'boss') {
    const boss = G.enemies.find((e) => e.type === 'lampEater');
    if (!boss || boss.dead) {
      if (!G.bossDeadT) { G.bossDeadT = 0.001; G.audio.win(); clearEnemies(G, true); G.ui.banner('DAWN OVER THE HARBOUR', 'The Lamp-Eater is ash', 1e9); }
    }
    if (G.bossDeadT) { G.bossDeadT += dt; if (G.bossDeadT > 3.5) { G.phase = 'win'; G.onEnd(true); } }
    else {
      // the lit lighthouse keeps handing you lamps: Blazing light is the only thing that hurts the Lamp-Eater
      G.bossLampT = (G.bossLampT || 0) + dt;
      if (G.bossLampT >= DATA.beacon.lighthouseLampEvery) {
        G.bossLampT = 0;
        if (G.player.lamps < G.stats0.maxLamps) { G.player.lamps++; G.ui.toast('The lighthouse hands you a lamp', 'good'); }
      }
      G.waveT -= dt;
      const A = N.bossAdds;
      if (A && G.waveT <= 0) {
        G.waveT = A.interval * G.rng.range(0.8, 1.2);
        if (aliveCount(G) < A.maxAlive + 1) { const sp = spotByPath(G, W.beacon.x, W.beacon.z, 10, 20); if (sp) spawnEnemy(G, G.rng.weighted(A.weights), sp[0], sp[1]); }
      }
    }
  } else if (G.phase === 'snuffed') {
    if (G.phaseT > 2.6) { G.phase = 'lose'; G.onEnd(false); }
  }
}

function hints(G) {
  const P = G.player, W = G.world, H = DATA.hints, ui = G.ui;
  if (G.tut) return;
  for (const l of W.streetLamps) if (!l.lit && Math.hypot(l.x - P.x, l.z - P.z) < 7) { ui.hint(H.relight, 'relight', false, () => W.streetLamps.some((q) => !q.lit && Math.hypot(q.x - P.x, q.z - P.z) < 10)); break; }
  for (const e of G.enemies) if (!e.dead && Math.hypot(e.x - P.x, e.z - P.z) < 13) { ui.hint(H.beam, 'beam'); break; }
  for (const h of W.houses) if (h.state === 'dark' && Math.hypot(h.x - P.x, h.z - P.z) < 9) { ui.hint(H.house, 'house', false, () => W.houses.some((q) => q.state === 'dark' && Math.hypot(q.x - P.x, q.z - P.z) < 12)); break; }
  if (G.stats.lampsRelit >= 2 && P.lamps > 0) ui.hint(H.plant, 'plant');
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
