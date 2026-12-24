// The run: 3 nights. Each night is a seeded district (Reclaim): push your chain of light from the Hearth to the great
// beacon, light it while it is connected and hold its ring ~30 s, then the dawn draft. Night 3 ends with the Lamp-Eater.
import { DATA } from '../core/data.js';
import { makeRng, hashSeed } from '../core/math.js';
import { generateNight } from './world.js';
import { buildNav, checkReachable, fieldTo, cellX, cellZ, nearestWalkable } from './nav.js';
import { makeChain, reclaimedAt } from './chain.js';
import { worldLevelAt, DARK } from './light.js';
import { spawnEnemy, clearEnemies, startWatch, watcherCount } from './enemies/index.js';
import { removeLamp, relightStreetLamp } from './lamps.js';
import { clearTinker } from './classes/tinkerer.js';
import { applyMeta, tallyNight, dailySeed } from './meta.js';
import { loseHouse, discoverHouses } from './houses.js';
import { makePlayer, glowRadii, KEEP } from './player.js';
import { initBar, nightBar, spawnBarEmbers } from './bar.js';
import { baseStats, computeStats, CARD, lv, lampTypes, startCards, dealCards, applyCard, classOf } from './cards.js';
import { startTutorial, updateTutorial, tutorialHolds, endTutorial } from './tutorial.js';
import { makeFirstRound, setupFirstRound, updateFirstRound, finishFirstRound, firstRoundWorld, NIGHT as FR_NIGHT } from './firstRound.js';

export { baseStats, computeStats };

// this night's DATA.nights entry (the First Round tutorial has its own: firstRound.js NIGHT)
export const nightData = (G, idx = G.night) => (G.fr ? FR_NIGHT : DATA.nights[idx]);

// Each player's stats: their class + their own cards + every TEAM card anyone holds (folded into everyone's stats).
export function computeAllStats(G) {
  G.computeAllStats = computeAllStats;
  const Ps = G.players, team = {};
  for (const P of Ps) for (const id of new Set(P.cards)) { const c = CARD[id]; if (c && c.tag === 'team') team[id] = Math.max(team[id] || 0, lv(P, id)); }
  for (const P of Ps) {
    P.stats0 = computeStats(P.cards, P.cls, team, Ps.length < 2);
    // the lamp types this player can plant (kept in place: G.unlockedLamps aliases it)
    const types = lampTypes(P);
    P.unlocked.length = 0; P.unlocked.push(...types);
    if (!types.includes(P.lampType)) P.lampType = types[0];
  }
  G.stats0 = G.player.stats0;
}

// The players: solo = one; co-op = G.roster [{id, name, color, remote, replica, peer}] set up by net.js.
// G.player / G.beam / G.stats0 / G.cards / G.unlockedLamps are the LOCAL player's (main.js swaps them to each player
// in turn while the host simulates that player).
function makePlayers(G) {
  const roster = G.roster && G.coop ? G.roster : [{ id: 0 }];
  const C = DATA.coop;
  G.players = roster.map((r) => {
    const P = makePlayer();
    P.id = r.id; P.name = r.name || C.names[r.id % C.names.length]; P.color = r.color || C.colors[r.id % C.colors.length];
    P.remote = !!r.remote; P.replica = !!r.replica; P.peer = r.peer;
    P.cls = DATA.classes[r.cls] ? r.cls : (G.coop ? DATA.classOrder[r.id % DATA.classOrder.length] : (G.cls || DATA.defaultClass));
    P.cards = startCards(P.cls); P.unlocked = []; P.beam.P = P; P.offers = []; P.owed = 0;
    P.lampType = classOf(P).lamp;
    return P;
  });
  G.local = G.players.find((P) => P.id === (G.localId || 0)) || G.players[0];
  G.player = G.local; G.beam = G.local.beam; G.cards = G.local.cards; G.unlockedLamps = G.local.unlocked;
  teamScales(G);
}

// v8.8 player-count scaling: solo a little gentler; each extra lamplighter brings more Murk (caps, surge sizes) and
// tougher Murk (health), since every player adds a beam (the boss: G.bossHp). Call again when the team changes (a player leaves).
export function teamScales(G) {
  const C = DATA.coop, n = (G.players && G.players.length) || 1;
  G.coopScale = n < 2 ? C.soloScale : 1 + C.scalePerExtraPlayer * (n - 1);
  G.murkHp = n < 2 ? 1 : 1 + C.hpPerExtraPlayer * (n - 1);
  // v8.9 the Lamp-Eater has its own, steeper factor (instead of murkHp): a 3-player team melted it on v8.7.
  // A player leaving mid-fight scales a live boss down by the same share (its health fraction stays).
  const BD = DATA.enemies.lampEater, prev = G.bossHp || 1;
  G.bossHp = n < 2 ? 1 : 1 + BD.hpPerExtraPlayer * (n - 1);
  if (G.bossHp !== prev) for (const e of G.enemies || []) {
    if (e.type !== 'lampEater' || e.dead) continue;
    const k = G.bossHp / prev; e.hp *= k; e.maxHp *= k;
  }
}

// fr: the First Round tutorial's state (newFirstRound), else null
export function newRun(G, seed, fr = null) {
  G.fr = fr;
  G.seed = seed;
  // every run starts its clock at 0 (G.time drives timers and some light flicker the rules read, so how long the title
  // screen was up must not matter) and with no ability effects left over from the last run
  if (G.netRole !== 'client') G.time = 0;
  G.flares = []; G.sanct = []; G.bells = [];
  // Ledger perks + Murk Pacts: DATA overrides, restored and re-applied every run (none in #test mode or co-op)
  G.meta = applyMeta(fr ? { testMode: true } : G);   // (none in the First Round either)
  G.daily = seed === dailySeed();
  G.runLog = { saved: [], lost: [] }; G.metaRecorded = false;
  G.rng = makeRng(hashSeed(seed, 'run'));
  G.night = 0;
  makePlayers(G);
  computeAllStats(G);
  initBar(G);
  G.stats = { saved: 0, lost: 0, kills: 0, bursts: 0, crits: 0, overheats: 0, lampsRelit: 0, lampsPlanted: 0, damageTaken: 0, time: 0,
    surges: 0, surgeSnuffed: 0, guttered: 0, reclaimedMax: 0 };
  startNight(G, 0);
}

// v8.10 FIRST ROUND (flag firstRound): the scripted tutorial street, solo. then: 'run' or 'title' (main.js decides).
export function newFirstRound(G, then = 'run') {
  newRun(G, 1, makeFirstRound(then));
}

export function startNight(G, idx) {
  G.night = idx;
  const N = nightData(G, idx);
  G.rng = makeRng(hashSeed(G.seed, 'nightplay', idx));
  if (G.world) G.worldView.hide(G.world);
  for (const l of G.lamps.slice()) removeLamp(G, l, 'quiet');
  clearEnemies(G, false);
  G.pendingBursts.length = 0;
  G.fx.reset();
  G.world = G.fr ? firstRoundWorld() : generateNight(G.seed, idx, N);
  buildNav(G.world);
  G.world.reach = checkReachable(G.world);
  if (!G.world.reach.ok) console.warn('district reachability check failed', G.world.reach.unreachable);
  G.worldView.show(G.world);
  G.chain = makeChain();
  nightBar(G);
  G.pickups = []; G.hearthLampT = 0;
  clearTinker(G);   // v8.7: the Tinkerer's traps, decoy and splices fold up at dawn
  G.surge.reset(N);
  const H = G.world.hearth;
  for (const P of G.players) {
    const keepType = P.lampType, keep = {};
    for (const k of KEEP) if (P[k] !== undefined) keep[k] = P[k];
    Object.assign(P, makePlayer(), keep);
    const off = G.players.length > 1 ? DATA.coop.spawn[P.id % DATA.coop.spawn.length] : [1.5, 4.2];
    P.x = H.x + off[0]; P.z = H.z + off[1]; P.yaw = Math.PI; // just north of the brazier, facing north into the district
    P.lampType = P.unlocked.includes(keepType) ? keepType : P.unlocked[0];
    P.oil = P.stats0.maxOil; P.lamps = P.stats0.maxLamps;
    [P.glowR, P.litR] = glowRadii(P, P.stats0);
  }
  G.beam = G.player.beam;
  G.nightStats = { saved: 0, lost: 0, houses: G.world.houses.length, time: 0, reclaimed: 0 };
  G.spawnT = N.spawn.firstDelay; G.waveT = 0; G.phase = 'walk'; G.phaseT = 0; G.inStandRing = false;
  G.standBells = 0; G.beaconHinted = false; G.murkDebt = 0; G.murkT = 0;
  // Ledger perk: the street lamps nearest the Hearth are already burning
  if (G.meta && G.meta.flags.prelitFirst) {
    for (const l of G.world.streetLamps) if (Math.hypot(l.x - H.x, l.z - H.z) < 15) { l.barDone = true; relightStreetLamp(G, l); G.stats.lampsRelit--; }
  }
  G.ui.clearHints(); G.ui.sticky = null;
  G.ui.banner(N.name.toUpperCase(), N.title, 5);
  if (!G.fr) G.ui.story('night' + (idx + 1));
  G.ui.fade(false);
  G.audio.nightStart();
  if (G.fr) setupFirstRound(G);
  startTutorial(G);
  if (!G.tut) G.ui.hint(DATA.hints.move, 'move');
  // co-op: night 1 is never the taught street; a few short captions instead
  if (G.coop && idx === 0) for (const c of DATA.coop.captions) G.ui.caption(c, null);
}

export function startStand(G) {
  if (G.phase !== 'walk') return;
  G.phase = 'stand'; G.phaseT = 0;
  const b = G.world.beacon; b.progress = 0.001;
  G.world.glass.setAttr('aState', b.part, [4]);
  for (const P of G.players) P.lamps = Math.max(P.lamps, Math.min(P.stats0.maxLamps, P.lamps + 1));
  G.waveT = 1.5;
  // every household a Snuffer took this night comes back as Murk at the stand
  G.murkDebt = G.nightStats.lost * DATA.houses.lostExtraEnemies; G.murkT = 3;
  G.audio.beaconStart();
  G.audio.surgeWarn && G.audio.surgeWarn();
  G.ui.clearHints();
  G.ui.banner('HOLD THE BEACON', G.world.isHarbour ? 'The harbour lighthouse' : nightData(G).title, 1e9);
  if (!G.fr) G.ui.story('beacon');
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
  if (G.fr) { finishFirstRound(G); return; }
  if (W.isHarbour) {
    b.lighthouse = true;
    G.phase = 'bossIntro'; G.phaseT = 0;
    G.ui.banner('THE LAMP-EATER', 'Burn its core with Blazing light', 1e9);
    G.ui.story('boss');
  } else {
    for (const h of W.houses) if (h.state === 'dark') loseHouse(G, h, 'dawn');
    tallyNight(G);
    G.phase = 'dawnT'; G.phaseT = 0;
    G.ui.banner('DAWN', `The district is yours \u00B7 ${Math.round(G.nightStats.reclaimed * 100)}% reclaimed`, 1e9);
    G.ui.story('dawn');
    G.audio.dawn();
  }
}

// A dark, reachable spot at path distance [minD, maxD] from (x, z). opts.notReclaimed keeps it off your chain's ground.
export function spotByPath(G, x, z, minD, maxD, opts = {}) {
  const W = G.world, nav = W.nav, Ps = G.players || [G.player];
  const dist = fieldTo(nav, x, z, G.time, 0.5);
  const c0 = nearestWalkable(nav, x, z), i0 = c0 % nav.n, j0 = Math.floor(c0 / nav.n);
  let fallback = null;
  for (let k = 0; k < 160; k++) {
    const i = i0 + Math.round((G.rng() * 2 - 1) * maxD), j = j0 + Math.round((G.rng() * 2 - 1) * maxD);
    if (i < 0 || j < 0 || i >= nav.n || j >= nav.n) continue;
    const c = j * nav.n + i, d = dist[c];
    if (d === 65535 || d < minD || d > maxD) continue;
    const sx = cellX(nav, c), sz = cellZ(nav, c);
    let near = false;
    for (const P of Ps) if (P.state !== 'out' && Math.hypot(sx - P.x, sz - P.z) < Math.max(opts.minFromPlayer || 0, P.glowR + 1.5)) { near = true; break; }
    if (near) continue;
    if (worldLevelAt(G, sx, sz) !== DARK) continue;
    if (opts.notReclaimed && reclaimedAt(G, sx, sz)) { fallback = fallback || [sx, sz]; continue; }
    return [sx, sz];
  }
  return fallback;
}

function aliveCount(G) { let n = 0; for (const e of G.enemies) if (!e.dead && !e.surge) n++; return n; }
const lerp = (a, b, t) => a + (b - a) * t;
export function depthOf(G, P = G.player) {
  const W = G.world;
  return Math.max(0, Math.min(1, Math.hypot(P.x - W.hearth.x, P.z - W.hearth.z) / (W.E * 0.85)));
}

// Murk spawn around one standing lamplighter (co-op: a random one each time; solo: you, no extra random draw)
function spawnAnchor(G) {
  const Ps = G.players;
  if (!Ps || Ps.length < 2) return G.player;
  const up = Ps.filter((P) => P.alive);
  return up.length ? up[Math.floor(G.rng() * up.length)] : G.player;
}

export function updateRun(G, dt) {
  const W = G.world, N = nightData(G), K = G.coopScale || 1;
  let P = G.player;
  G.phaseT += dt;
  if (['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase)) { G.stats.time += dt; G.nightStats.time += dt; }
  if (W) discoverHouses(G);   // v8.8 fog of war (maps only)

  if (G.phase === 'walk') {
    // roaming Murk: more often, more at once and tougher the deeper you are; slower while you stand in connected light
    const held = tutorialHolds(G) || !!G.fr;   // the First Round sends its own Murk
    // v8: a quiet spell after each spent surge (no roaming spawns)
    if (!held && !G.surge.quiet(G)) G.spawnT -= dt;
    if (G.spawnT <= 0) {
      P = spawnAnchor(G);
      const S = N.spawn, dp = depthOf(G, P);
      G.spawnT = lerp(S.interval[0], S.interval[1], dp) * (P.inMurk ? 1 : DATA.murk.connectedSlow) * G.rng.range(0.75, 1.25);
      if (aliveCount(G) < Math.round(lerp(S.maxAlive[0], S.maxAlive[1], dp) * K)) {
        const w = {}; for (const k in S.weights[0]) w[k] = lerp(S.weights[0][k], S.weights[1][k], dp);
        if (w.snuffer) w.snuffer *= snufferScale(G);
        let type = G.rng.weighted(w);
        // erosion has a ceiling: at most murk.maxSnuffers roaming Snuffers at once (the rest come as Wisps)
        if (type === 'snuffer' && G.enemies.filter((e) => !e.dead && !e.surge && e.type === 'snuffer').length >= (N.snuffers ? N.snuffers.max : DATA.murk.maxSnuffers)) type = 'wisp';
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
          // v8 WATCHERS: out on the Murk's ground, some Wisps wait (v8.11: Wisps only, Gloams always hunt) at the edge of your light before they attack
          const Wt = DATA.watchers;
          let watch = type === 'wisp' && P.inMurk && !G.tut ? Math.max(0, Wt.max - watcherCount(G)) : 0;
          if (watch && G.rng() >= Wt.share) watch = 0;
          for (let k = 0; k < n; k++) {
            const e = spawnEnemy(G, type, spot[0] + (k ? G.rng.range(-1, 1) : 0), spot[1] + (k ? G.rng.range(-1, 1) : 0));
            if (k < watch) startWatch(G, e, P);
          }
        }
      }
    }
    // no soft-lock: while you carry no lamps and none is waiting at the Hearth, the Hearth kindles a spare (a pickup on its square)
    const H = W.hearth, HS = DATA.hearth;
    const waiting = G.pickups.some((p) => p.from === 'hearth');
    if (G.players.some((Q) => Q.lamps === 0) && !waiting) {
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
      if (aliveCount(G) < Math.round(S.maxAlive * K)) {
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
  if (G.fr && ['walk', 'stand'].includes(G.phase)) updateFirstRound(G, dt);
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
    // co-op: any standing lamplighter inside the ring holds it
    const held = G.players.length < 2 ? G.inStandRing : G.players.some((Q) => Q.alive && Math.hypot(Q.x - b.x, Q.z - b.z) < DATA.beacon.standRadius);
    if (held && G.beaconLinked) b.progress = Math.min(1, b.progress + dt / N.stand.duration);
    const bells = Math.floor(b.progress * 6);
    if (bells > G.standBells) { spawnBarEmbers(G, b.useX, b.useZ, (bells - G.standBells) * DATA.bar.embers.beaconStep, 'beacon'); G.standBells = bells; G.audio.beaconBell(bells); }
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
      let refilled = false;
      for (const Q of G.players) if (Q.lamps < Q.stats0.maxLamps) { Q.lamps = Q.stats0.maxLamps; refilled = true; }
      if (refilled) G.ui.toast('The lighthouse refills your lamps', 'good');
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
        let handed = false;
        for (const Q of G.players) if (Q.lamps < Q.stats0.maxLamps) { Q.lamps++; handed = true; }
        if (handed) G.ui.toast('The lighthouse hands you a lamp', 'good');
      }
      G.waveT -= dt;
      const A = N.bossAdds;
      if (A && G.waveT <= 0) {
        G.waveT = A.interval * G.rng.range(0.8, 1.2);
        if (aliveCount(G) < Math.round(A.maxAlive * K) + 1) { const sp = spotByPath(G, W.beacon.x, W.beacon.z, 10, 20); if (sp) spawnEnemy(G, G.rng.weighted(A.weights), sp[0], sp[1]); }
      }
    }
  } else if (G.phase === 'frDone') {
    // the First Round is over ("You're ready"): main.js shows the continue screen
    if (G.phaseT > 3) { G.phase = 'frEnd'; if (G.onFirstRoundEnd) G.onFirstRoundEnd(); }
  } else if (G.phase === 'snuffed') {
    if (G.phaseT > 2.6) { G.phase = 'lose'; G.onEnd(false); }
  }
}

function hints(G) {
  const P = G.player, W = G.world, H = DATA.hints, ui = G.ui;
  if (G.tut || G.fr) return;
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

// Dawn: each player is dealt draftSize() cards from their class pool + the 'any' pool (disjoint between players: a card
// in a teammate's draft or waiting offer is never dealt), weighted toward cards they own; rarer cards the more houses saved.
export function draftChoices(G, P = G.player) {
  const { share, n, allSaved } = draftSize(G);
  return dealCards(G, P, n, { dawn: true, share, guaranteeRare: allSaved && DATA.dawn.allSavedGuaranteesRare });
}

export function takeCard(G, card, P = G.player) {
  const r = applyCard(P, card);
  computeAllStats(G);
  return r;
}

// v8.2: (re)assign a player's class mid-run (QA hook / test): fresh starting cards, lamp, stats
export function setPlayerClass(G, P, cls) {
  if (!DATA.classes[cls]) return false;
  P.cls = cls;
  P.cards.length = 0; P.cards.push(...startCards(cls));
  P.lampType = classOf(P).lamp; P.cd = {}; P.gcd = 0; P.offers = [];
  computeAllStats(G);
  P.lamps = P.stats0.maxLamps; P.oil = P.stats0.maxOil;
  return true;
}

// v8.5: Snuffers arrive later and ramp in (walk phase only): 0 before night.snuffers.from s, then 0 -> 1 over ramp s
export function snufferScale(G) {
  const N = nightData(G) && nightData(G).snuffers;
  if (!N || G.phase !== 'walk') return 1;
  return Math.max(0, Math.min(1, (G.phaseT - N.from) / N.ramp));
}
