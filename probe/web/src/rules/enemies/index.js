// Enemies (rules): spawn, damage, kills and Blazing bursts, targeting, watchers, surge goals and the shared per-frame
// update loop. Each enemy type's own behaviour lives in wisp.js, gloam.js, snuffer.js, lampEater.js; how they look
// (meshes, poses, dissolve) is drawn by view/enemyView.js. No three.js here.
import { DATA } from '../../core/data.js';
import { sample, beamsReaching, BLAZING, DARK, DIM, LIT } from '../light.js';
import { clampWalkable, walkableAt } from '../world.js';
import { fieldTo, stepAlong, lookAhead, clearLine, clearPath, nearestWalkable, cellX, cellZ } from '../nav.js';
import { angleWrap } from '../../core/math.js';
import { removeLamp, snuffStreetLamp, lampNum } from '../lamps.js';
import { lampLv, tlv, tnum, lvIn, snuffSlow } from '../cards.js';
import { updateWisp, wispWatchY, wispSurgeY } from './wisp.js';
import { updateGloam } from './gloam.js';
import { updateSnuffer } from './snuffer.js';
import { updateLampEater } from './lampEater.js';

// optional sound hooks (the audio engineer may add these; silently skipped if absent)
export const sfx = (G, name, ...a) => { const f = G.audio[name]; if (typeof f === 'function') f.apply(G.audio, a); };

export function spawnEnemy(G, type, x, z) {
  const D = DATA.enemies[type];
  // health x the team factor: v8.8 G.murkHp for every Murk; v8.9 the Lamp-Eater uses its own G.bossHp instead
  const hpk = type === 'lampEater' ? (G.bossHp || 1) : (G.murkHp || 1);
  // (the mesh is made by view/enemyView.js the first time it draws this enemy)
  const e = {
    type, D, x, z, y: 0, vx: 0, vz: 0, px: 0, pz: 0, hp: D.hp * hpk, maxHp: D.hp * hpk, lvl: 0,
    flash: 0, rise: 0, dead: false, deadT: 0, state: 'approach', t: 0, cd: 0, critCd: 0, beamed: false, beamedT: 0,
    slowT: 0, yaw: 0, scale: 1, target: null, snuffT: 0, retarget: 0, seed: G.rng(), lastHitSnd: 0,
  };
  e.id = G.enemyUid = (G.enemyUid || 0) + 1; // co-op snapshots name enemies by id
  if (type === 'lampEater') { e.scale = 1; e.state = 'approach'; e.spawnT = D.spawnWispEvery; }
  G.enemies.push(e);
  G.fx.puff(x, 0.3, z, type === 'lampEater' ? 30 : 6, type === 'lampEater' ? 3 : 1.4, true, 1.2);
  return e;
}

export function damageEnemy(G, e, amount, source) {
  if (e.dead || e.rise < 0.5) return;
  if (e.scripted) { if (G.time - e.lastHitSnd > 0.25) { G.fx.sparks(e.x, 2.2, e.z, 3, false, 2); e.lastHitSnd = G.time; } return; } // taught cut: it lands first
  if (e.frShield && source !== 'beam' && source !== 'burst') return;   // the First Round (v8.17): only the beam hurts its Wisps
  if (source === 'burn') e.burnT = G.time;   // (the First Round tutorial calls out the first Wisp the light burns)
  const lvl = e.lvl;
  const st = G.stats0;
  let mult = 1;
  if (source === 'beam') mult = lvl === BLAZING ? st.critMult : DATA.light.enemyDamageTaken[lvl];
  else if (source === 'arc' || source === 'furnace') mult = DATA.light.enemyDamageTaken[lvl];
  let dmg = amount * mult;
  // Barbed Jaws (TEAM, v8.7): pinned, tripped or stunned Murk take more damage from everyone
  if ((e.pinUntil > G.time || e.stunUntil > G.time) && tlv(G, 'barbed_jaws')) dmg *= tnum(G, 'barbed_jaws', 'bonus');
  if (e.type === 'lampEater' && lvl < BLAZING) {
    dmg *= DATA.enemies.lampEater.nonBlazingDamage;
    if (G.time - e.lastHitSnd > 0.25) { G.fx.sparks(e.x, 2.5 * e.scale, e.z, 3, false, 2); e.lastHitSnd = G.time; }
    G.ui.hint(DATA.hints.boss, 'bossImmune');   // once per key
    if (dmg <= 0) return;
  }
  e.hp -= dmg;
  e.flash = source === 'beam' || source === 'burn' || source === 'furnace' ? Math.max(e.flash, 0.18) : Math.min(1, e.flash + 0.7);
  if (e.hp <= 0) killEnemy(G, e, source, lvl);
}

function killEnemy(G, e, source, lvl) {
  e.dead = true; e.deadT = 0; e.hp = 0; e.killedBy = source;
  G.stats.kills++;
  G.fx.sparks(e.x, e.y + 1, e.z, e.type === 'lampEater' ? 60 : 12, lvl >= LIT, 4);
  G.fx.puff(e.x, e.y + 0.6, e.z, e.type === 'lampEater' ? 30 : 5, e.type === 'lampEater' ? 3 : 1.2, true);
  G.audio.playAt('enemyDie', e.x, e.z, e.type);
  // fling the corpse away from the lantern (it dissolves while drifting)
  if (source === 'beam' || source === 'burst') {
    const bm = e.lastBeam || G.beam;
    const ox = source === 'beam' ? bm.ox : (e.burstX ?? e.x), oz = source === 'beam' ? bm.oz : (e.burstZ ?? e.z);
    const dx = e.x - ox, dz = e.z - oz, d = Math.hypot(dx, dz) || 1;
    e.px += dx / d * DATA.beam.killKnock / e.D.mass; e.pz += dz / d * DATA.beam.killKnock / e.D.mass;
  }
  // Snap Trap III: a Murk killed while pinned by it bursts like a Blazing kill
  const pinBurst = e.pinBurst && e.pinUntil > G.time;
  if (pinBurst && !e.burstOwner) e.burstOwner = e.pinOwner || null;
  const blazingBurst = (source === 'beam' && lvl === BLAZING) || source === 'burst' || e.type === 'lampEater' || pinBurst;
  const chain = source === 'burst' ? (e.chainN || 0) + 1 : 0;
  if (blazingBurst) G.pendingBursts.push({ x: e.x, z: e.z, t: source === 'burst' ? DATA.beam.chainDelay : 0, from: e, big: e.type === 'lampEater', chain, owner: e.burstOwner || (e.lastBeam && e.lastBeam.P) || null });
  // hit-stop: a short real-time slow-mo on the kill that starts a Blazing burst (and a shorter one per chain link)
  if (blazingBurst) G.hitStop = Math.max(G.hitStop || 0, DATA.beam.hitStop * (chain ? 0.6 : 1) * (e.type === 'lampEater' ? 4 : 1));
}

export function doBurst(G, b) {
  const O = b.owner || G.player, st = O.stats0 || G.stats0;   // the killer's cards (Chain Flash) size the burst
  const R = st.burstRadius * (b.big ? 2.5 : 1);
  const chain = b.chain || 0;
  G.fx.burst(b.x, b.z, R);
  // chained bursts escalate: more sparks, a rising column, harder shake, a counter
  if (chain > 0) {
    G.fx.sparks(b.x, 1.2, b.z, 10 + chain * 8, true, 5 + chain);
    for (let i = 0; i < 6 + chain * 3; i++) G.fx.glow.emit(b.x, 0.4 + i * 0.35, b.z, 0, 2 + chain, 0, 0.45, 1, 0.9, 0.6, 1, 0.5 - i * 0.02, 0.05, 0);
    if (chain >= 1) G.ui.toast(`CHAIN \u00D7${chain + 1}`, 'good');
  }
  G.fx.addShake(0.25 + 0.1 * Math.min(4, chain));
  G.audio.playAt('burst', b.x, b.z, chain); // chain index: the audio engineer may pitch it up per link
  G.stats.bursts++;
  G.ui.flash(0.12 + 0.04 * Math.min(3, chain));
  for (const o of G.enemies) {
    if (o.dead || o === b.from) continue;
    const d2 = (o.x - b.x) ** 2 + (o.z - b.z) ** 2;
    if (d2 < R * R) {
      const d = Math.sqrt(d2) || 1;
      o.px += (o.x - b.x) / d * 6 / o.D.mass; o.pz += (o.z - b.z) / d * 6 / o.D.mass;
      o.chainN = chain; o.burstX = b.x; o.burstZ = b.z; o.burstOwner = O;
      damageEnemy(G, o, st.burstDamage, 'burst');
    }
  }
  // Chain Flash III: each burst sets off one more at the nearest Murk just outside it
  if (!b.extra && O.cards && lvIn(O.cards, 'chain_flash') >= 3) {
    let best = null, bd = (R * 2.2) ** 2;
    for (const o of G.enemies) { if (o.dead || o === b.from) continue; const d2 = (o.x - b.x) ** 2 + (o.z - b.z) ** 2; if (d2 >= R * R && d2 < bd) { bd = d2; best = o; } }
    if (best) G.pendingBursts.push({ x: best.x, z: best.z, t: DATA.beam.chainDelay, from: null, big: false, chain: chain + 1, owner: O, extra: true });
  }
}

export function clearEnemies(G, dissolve = true) {
  // (view/enemyView.js drops the meshes of enemies that leave G.enemies)
  for (const e of G.enemies) {
    if (dissolve && !e.dead) { e.dead = true; e.deadT = 0; G.fx.sparks(e.x, 1, e.z, 6, true, 2); }
  }
  if (!dissolve) G.enemies.length = 0;
}

export function findBell(G, e) {
  const T = DATA.lamps.types.bell;
  let best = null, bd = Infinity;
  for (const l of G.lamps) {
    if (l.type !== 'bell' || !l.lit) continue;
    const R = lampNum(G, l, 'range') || T.lureRange;
    const d = (l.x - e.x) ** 2 + (l.z - e.z) ** 2;
    if (d < R * R && d < bd) { bd = d; best = l; }
  }
  return best;
}

function inSlowBell(G, e) {
  for (const l of G.lamps) if (l.type === 'bell' && l.lit && (l.x - e.x) ** 2 + (l.z - e.z) ** 2 < l.dimR * l.dimR && lampLv(G, l) >= 3) return true;
  return false;
}
function snuffGoal(G, l) {
  // Loopwright III: surges can't snuff a lamp in a loop
  if (l.looped && l.connected && tlv(G, 'loopwright') >= 3) { l.surgeSnuff = 0; G.fx.sparks(l.x, 2.6, l.z, 12, true, 3); G.ui.toast('The loop held: the surge could not snuff it', 'good'); return; }
  if (l.kind === 'planted') removeLamp(G, l); else snuffStreetLamp(G, l);
  l.surgeSnuff = 0;
  G.stats.surgeSnuffed = (G.stats.surgeSnuffed || 0) + 1;
  G.ui.toast('The surge snuffed a lamp', 'bad');
}

// ---- WATCHERS (v8; Wisps only since v8.11): unaggroed Murk that hang just outside your light ring (mostly glowing eyes), creep in as your ring
// shrinks, scatter when beamed, and commit to an attack after a while (sooner when you're low). Real enemies.
export function watcherCount(G) { let n = 0; for (const e of G.enemies) if (!e.dead && (e.state === 'watch' || e.state === 'scatter')) n++; return n; }
export function startWatch(G, e, P) {
  const W = DATA.watchers;
  e.state = 'watch'; e.watchT = 0; e.commitAt = G.rng.range(W.commit[0], W.commit[1]);
  e.watchAng = Math.atan2(e.x - P.x, e.z - P.z); e.posed = false;
  G.stats.watchers = (G.stats.watchers || 0) + 1;
}
// inside a CONNECTED light's ring (the chain's ground): watchers won't step into it
function inConnectedLight(G, x, z) {
  for (const s of G.lights) { if (s.player || !s.connected) continue; if ((x - s.x) ** 2 + (z - s.z) ** 2 <= s.dim * s.dim) return true; }
  return false;
}
// v8.11 the nearest dark, walkable spot on the ring of radius R around P, searching out from bearing ang (15 degree
// steps both ways, then a ring further out). A spot counts when its orbit centre (R + orbit) is dark too.
// Returns { a, R } or null when your chain's light covers the whole ring.
function darkSpot(G, P, ang, R, orbit) {
  for (const rr of [R, R + 2.5]) {
    for (let k = 0; k <= 12; k++) {
      for (const sg of k ? [1, -1] : [1]) {
        const a = ang + sg * k * 0.2618, sx = Math.sin(a), cz = Math.cos(a);
        const x = P.x + sx * rr, z = P.z + cz * rr, ox = P.x + sx * (rr + orbit), oz = P.z + cz * (rr + orbit);
        if (!walkableAt(G.world, ox, oz, 0.4) || inConnectedLight(G, x, z) || inConnectedLight(G, ox, oz)) continue;
        return { a, R: rr };
      }
    }
  }
  return null;
}
// behaviour while watching / scattering: sets the steering target. Returns { tx, tz, speed, want }, or null when it
// commits to an attack (it is an ordinary hunter from then on).
// v8.11 WATCHERS NEVER FREEZE: v8 parked a watcher on the spot when its spot was inside your chain's light (it could stand
// still 15 m away for over a minute, and its patience ran at 30% while you stood in light). Now it prowls a slow loop in
// the dark just outside your ring, moves along the edge to the nearest dark spot when its own spot is lit, commits when
// your light leaves it nowhere to stand, and never waits longer than watchers.maxWait.
function watchStep(G, e, P, dt, dpx, dpz, dP) {
  const Wt = DATA.watchers, D = e.D, st = P.stats0 || G.stats0;
  const oilF = Math.max(0, Math.min(1, P.oil / st.maxOil));
  e.watchAll = (e.watchAll || 0) + dt;
  if (e.beamed && e.state === 'watch') {
    e.state = 'scatter'; e.scatterEnd = e.t + Wt.scatterTime;
    // a scattered watcher comes back sooner, and nearer to its attack
    e.commitAt = Math.min(e.commitAt, e.watchT + 3 + 5 * e.seed);
    G.audio.playAt('watcherScatter', e.x, e.z, e.x, e.z);
  }
  if (e.state === 'scatter' && e.t > e.scatterEnd) e.state = 'watch';
  if (e.state === 'scatter') {
    // v8.11: flee to a walkable dark spot a few metres further out (v8 aimed at a point twice as far away, often inside a
    // building: it ran to the nearest wall and jittered there for the rest of the scatter)
    if (!(e.fleeT > e.t)) {
      e.fleeT = e.t + 0.5;
      const sp = darkSpot(G, P, Math.atan2(-dpx, -dpz), Math.max(dP, 4) + 5, 0);
      e.fleeX = sp ? P.x + Math.sin(sp.a) * sp.R : e.x - dpx / (dP || 1) * 4; e.fleeZ = sp ? P.z + Math.cos(sp.a) * sp.R : e.z - dpz / (dP || 1) * 4;
    }
    if (Math.hypot(e.fleeX - e.x, e.fleeZ - e.z) > 0.8) return { tx: e.fleeX, tz: e.fleeZ, speed: D.speed * 1.15, want: true };
    e.state = 'watch';   // got there: back to prowling
  }
  e.watchT += dt * (P.inMurk ? 1 : Wt.lightPatience);
  if (!P.alive || e.watchT > e.commitAt * (0.35 + 0.65 * oilF) || e.watchAll > Wt.maxWait || (e.noSpotT || 0) > Wt.noSpotCommit) {
    e.state = 'approach';
    G.stats.watcherCommits = (G.stats.watcherCommits || 0) + 1;
    G.audio.playAt('watcherCommit', e.x, e.z, e.x, e.z);
    return null;
  }
  // its bearing from you follows it as you walk (slowly), so it keeps to its side of you
  const gap = Wt.gap[0] + (Wt.gap[1] - Wt.gap[0]) * (1 - oilF), R = Math.max(2.5, (P.glowR || 0) + gap), orb = Wt.orbit;
  const cur = Math.atan2(e.x - P.x, e.z - P.z);
  let da = cur - e.watchAng; da = Math.atan2(Math.sin(da), Math.cos(da));
  e.watchAng += da * Math.min(1, dt * 0.8);
  // the nearest dark spot on the edge of your light (looked up a few times a second)
  if (!(e.spotT > G.time)) {
    e.spotT = G.time + 0.3;
    const sp = darkSpot(G, P, e.watchAng, R, orb);
    if (sp) { e.spotA = sp.a; e.spotR = sp.R; e.noSpot = false; } else e.noSpot = true;
  }
  e.noSpotT = e.noSpot ? (e.noSpotT || 0) + dt : 0;
  const a = e.spotA ?? e.watchAng, rr = e.noSpot || e.spotR === undefined ? R : Math.max(R, e.spotR);
  // prowl: a slow loop around a point just beyond the ring, chasing a point a little ahead of itself on the loop
  const cx = P.x + Math.sin(a) * (rr + orb), cz = P.z + Math.cos(a) * (rr + orb);
  const dC = Math.hypot(e.x - cx, e.z - cz);
  if (!e.orbDir) e.orbDir = e.seed < 0.5 ? 1 : -1;
  let tx = cx, tz = cz, speed = D.speed * Wt.speed;
  if (dC > orb + 2) speed *= 1.6;   // on its way to the edge
  else {
    const q = Math.atan2(e.x - cx, e.z - cz) + e.orbDir * 0.9;
    tx = cx + Math.sin(q) * orb; tz = cz + Math.cos(q) * orb;
    speed *= Wt.prowl;
    // the loop runs into a wall or your light: turn back (it paces along the edge instead)
    if ((!walkableAt(G.world, tx, tz, D.radius) || inConnectedLight(G, tx, tz)) && !(e.orbFlip > e.t)) { e.orbDir = -e.orbDir; e.orbFlip = e.t + 1; }
  }
  if (!e.posed && dC < orb + 1.5 && dP < rr + orb + 3) {
    e.posed = true;
    if (dP < 16) { G.audio.playAt('watcherCue', e.x, e.z, e.x, e.z); if (!G.tut) G.ui.caption(DATA.hints.watcher, 'cap:watcher'); }
  }
  return { tx, tz, speed, want: true };
}

// Who an enemy goes for: the nearest lamplighter still standing (co-op); solo: you.
// v8.2 Shutter: a lamplighter with a closed lantern is invisible: Murk go for the spot they last saw them.
function targetOf(G, e) {
  const Ps = G.players && G.players.length ? G.players : [G.player];
  let best = null, bd = Infinity, hidden = null;
  for (const P of Ps) {
    if (!P.alive) continue;
    if (P.shutT > G.time) { hidden = hidden || P; continue; }
    const d = (P.x - e.x) ** 2 + (P.z - e.z) ** 2; if (d < bd) { bd = d; best = P; }
  }
  if (best) return best;
  if (hidden) return ghostOf(hidden);
  return G.player;
}
function ghostOf(P) {
  const g = P.ghost || (P.ghost = { id: -1, fake: true, alive: true, state: 'up', invuln: 1e9, radius: 0.4, vx: 0, vz: 0, glowR: 0, litR: 0, inMurk: true, beam: { on: false } });
  g.x = P.shutX ?? P.x; g.z = P.shutZ ?? P.z; g.oil = P.oil; g.stats0 = P.stats0;
  return g;
}
// beam damage multiplier from abilities (Overcharge, the shot after a Shutter)
export function beamMul(G, P) {
  if (!P) return 1;
  let m = 1;
  if (P.overT > G.time) m *= P.overMul || 1.5;
  if (P.shutBonusUntil > G.time) m *= DATA.abilities.shutBonus;
  return m;
}

export function updateEnemies(G, dt) {
  const st0 = G.stats0;
  const list = G.enemies;
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    const P = targetOf(G, e);
    let st = st0, beam = G.beam;
    e.t += dt;
    if (e.dead) {
      e.deadT += dt;
      const a = 1 - e.deadT / DATA.enemies.dissolveTime;
      if (a <= 0) list.splice(i, 1);   // (the view fades it out meanwhile: view/enemyView.js)
      continue;
    }
    const D = e.D;
    e.rise = Math.min(1, e.rise + dt / 0.7);
    const smp = sample(G, e.x, e.z, D.radius);
    e.lvl = smp.level;
    const bms = e.rise >= 0.5 ? beamsReaching(G, e.x, e.z, D.radius * 0.8) : [];
    e.beamed = bms.length > 0;
    let nb = bms.length;
    e.critCd -= dt; e.cd -= dt;
    e.gutter = Math.max(0, (e.gutter || 0) - dt);
    const guttering = e.gutter > 0;

    // ---- light effects
    let slow = 1;
    // each beam on it sears it (co-op: two lanterns on one Murk = twice the sear); its owner's cards count
    for (let bi = 0; bi < nb; bi++) {
      beam = bms[bi]; st = (beam.P && beam.P.stats0) || st0; e.lastBeam = beam;
      e.beamedT = 0.4;
      const pre = e.lvl;
      if (pre === BLAZING && e.critCd <= 0) {
        e.critCd = DATA.beam.critPopCooldown;
        G.fx.sparks(e.x, e.y + 1.2 * e.scale, e.z, 10, true, 5);
        G.audio.playAt('crit', e.x, e.z);
        G.stats.crits++;
        damageEnemy(G, e, DATA.beam.critPop, 'beam');
        if (e.dead) break;
      }
      damageEnemy(G, e, st.beamDps * dt * beamMul(G, beam.P), 'beam');
      if (e.dead) break;
      slow = e.type === 'lampEater' ? 0.8 : st.beamSlow;
      const dx = e.x - beam.ox, dz = e.z - beam.oz, d = Math.hypot(dx, dz) || 1;
      // focus: 0 at the cone's edge, 1 dead centre. A centred beam shoves much harder.
      const c = (dx * beam.dx + dz * beam.dz) / d;
      const focus = Math.max(0, Math.min(1, (c - beam.cos) / (1 - beam.cos)));
      e.focus = focus;
      const push = st.beamPush / D.mass * (e.type === 'lampEater' ? 0.3 : 1) * (DATA.beam.focusPushMin + (DATA.beam.focusPushMax - DATA.beam.focusPushMin) * focus);
      e.px += (dx / d) * push * dt * 4; e.pz += (dz / d) * push * dt * 4;
      if (G.fx.rng() < dt * 30) G.fx.ember(e.x + (G.fx.rng() - 0.5) * 0.5, e.y + 0.6 + G.fx.rng() * e.scale, e.z + (G.fx.rng() - 0.5) * 0.5, -dx / d * 1.5, 1.5, -dz / d * 1.5, 1.2, e.lvl === BLAZING);
      if (e.type === 'snuffer' && bi === 0) e.snuffT = Math.max(0, e.snuffT - dt * 3);
    }
    if (e.dead) continue;
    if (!nb) e.beamedT -= dt;
    beam = nb ? bms[0] : G.beam; st = st0;
    const mirrored = G.time - (e.mirrorHitT ?? -9) < 0.15; // caught by a mirror post's ray (lamps.js)
    if (mirrored) { slow = Math.min(slow, e.type === 'lampEater' ? 0.8 : st.beamSlow); e.beamedT = Math.max(e.beamedT, 0.2); }
    if (e.lvl === BLAZING) damageEnemy(G, e, DATA.light.blazingBurnDps * dt, 'burn');
    if (e.dead) continue;
    if (e.lvl <= DIM && e.beamedT <= 0) {
      const regen = (D.regenDark || 0) * (e.lvl === DARK ? 1 : 0.4);
      e.hp = Math.min(e.maxHp, e.hp + regen * dt);
    }

    // ---- behaviour: desired direction
    let tx = P.x, tz = P.z, speed = D.speed, want = true;
    const dpx = P.x - e.x, dpz = P.z - e.z, dP = Math.hypot(dpx, dpz);
    // ---- surge Murk: head for the target lamp and snuff it, unless you're right on top of them
    let surging = false;
    // a spent surge (its lamp is out, or it lost it) that isn't fighting you sinks back into the Murk after a while
    if (e.surge && !e.goal && e.type !== 'lampEater') {
      e.spentT = dP > 16 ? (e.spentT || 0) + dt : 0;
      if (e.spentT > 12) { e.dead = true; e.deadT = 0; G.fx.puff(e.x, 0.8, e.z, 4, 1.2, true, 1); continue; }
    }
    if (e.goal && e.type !== 'snuffer' && e.type !== 'lampEater') {
      const l = e.goal;
      if (l.lit === false || (l.kind === 'planted' && !G.lamps.includes(l))) e.goal = null; // already snuffed: the surge spent, now they hunt you
      else if (l === G.world.hearth) e.goal = null;
    }
    const pinned = e.pinUntil > G.time;   // v8.7 Snap Trap: can't move, strike or snuff
    if (e.goal && !pinned && e.type !== 'snuffer' && e.type !== 'lampEater' && dP > 6 && !(e.state === 'tell' || e.state === 'lunge' || e.state === 'windup')) {
      surging = true;
      const l = e.goal, dl = Math.hypot(l.x - e.x, l.z - e.z);
      tx = l.x; tz = l.z;
      if (dl < 2.2 && e.rise >= 1 && l.kind === 'decoy') { want = false; if (!e.beamed) l.snuffing = true; }
      else if (dl < 2.2 && e.rise >= 1) {
        want = false;
        if (!e.beamed) { l.surgeSnuff = (l.surgeSnuff || 0) + dt; l.surgeTouch = G.time; }
        if (l.wardT > G.time && tlv(G, 'ward_coils') >= 3) { damageEnemy(G, e, (tnum(G, 'ward_coils', 'dps') || 0) * dt, 'ward'); if (e.dead) continue; }
        const f = Math.min(1, (l.surgeSnuff || 0) / (DATA.surge.snuffTime * snuffSlow(G, 'lamp')));
        if (G.fx.rng() < dt * 4) G.fx.groundArc(l.x, l.z, 1.3, 0, Math.PI * f, 0.14, 0.4, 0.95, 0.9, 0.9, Math.max(1, Math.round(12 * f)));
        if (G.fx.rng() < dt * 10) G.fx.puff(l.x, 1 + G.fx.rng() * 2, l.z, 1, 1, true, 1.4);
        if (f >= 1) { snuffGoal(G, l); e.goal = null; } // one lamp per surge: then they hunt you
      }
    }
    // v8.2 the Bell ability: pulled toward the bell for a few seconds; Bell III stuns them once they reach Lit light
    if (pinned) { surging = true; want = false; }
    else if (e.type !== 'lampEater' && e.stunUntil > G.time) { surging = true; want = false; }
    else if (e.type !== 'lampEater' && e.pullUntil > G.time) {
      surging = true; tx = e.pullX; tz = e.pullZ; speed = D.speed * 1.25;
      want = Math.hypot(tx - e.x, tz - e.z) > 1.2;
      if (e.state === 'watch' || e.state === 'scatter') e.state = 'approach';
      if (e.pullStun && !e.stunned && e.lvl >= LIT) { e.stunned = true; e.stunUntil = G.time + DATA.abilities.bellStun; G.fx.sparks(e.x, 1.2, e.z, 8, true, 2); }
    }
    let watching = false;
    if (!surging && (e.state === 'watch' || e.state === 'scatter')) {
      const w = watchStep(G, e, P, dt, dpx, dpz, dP);
      if (w) { watching = true; tx = w.tx; tz = w.tz; speed = w.speed; want = w.want; if (e.type === 'wisp') wispWatchY(e); }
    }
    // ---- per-type behaviour (wisp.js, gloam.js, snuffer.js, lampEater.js): reads and updates the steering in SV
    if (surging || watching) { /* steering below */ } else {
      const sv = SV;
      sv.P = P; sv.D = D; sv.dt = dt; sv.dpx = dpx; sv.dpz = dpz; sv.dP = dP; sv.guttering = guttering; sv.beam = beam;
      sv.tx = tx; sv.tz = tz; sv.speed = speed; sv.want = want;
      if (e.type === 'wisp') updateWisp(G, e, sv);
      else if (e.type === 'gloam') updateGloam(G, e, sv);
      else if (e.type === 'snuffer') { if (updateSnuffer(G, e, sv)) continue; }
      else if (e.type === 'lampEater') updateLampEater(G, e, sv);
      tx = sv.tx; tz = sv.tz; speed = sv.speed; want = sv.want;
      sv.P = sv.D = sv.beam = null;
    }

    if (surging && e.type === 'wisp') wispSurgeY(e);

    // ---- move: straight at the target when the way is clear, else along the nav field (around the blocks)
    // v8.11: the clear-way test uses the Murk's own width against the real buildings (the 1 m grid let a Gloam clip
    // corners), and along the field it aims at the furthest point it can walk to in a straight line (string-pulling),
    // so it rounds a corner in one smooth line instead of zig-zagging cell to cell.
    e.navOn = false;
    if (want && e.state !== 'retreat' && e.rise >= 0.6) {
      const nav = G.world.nav, dT = Math.hypot(tx - e.x, tz - e.z), rw = D.radius * Math.min(e.scale, 1.2) * 0.85;
      // (v8.8: or when the straight line looked clear but a building corner is stopping it: e.stallT)
      if (dT > 1.2 && (dT > 16 || e.stallT > 0.3 || !clearLine(nav, e.x, e.z, tx, tz) || (e.type !== 'lampEater' && !clearPath(G.world, e.x, e.z, tx, tz, rw)))) {
        const nearP = Math.hypot(tx - P.x, tz - P.z) < 4;
        const ax = nearP ? P.x : tx, az = nearP ? P.z : tz;
        const field = fieldTo(nav, ax, az, G.time, nearP ? 0.4 : 1.0);
        [tx, tz] = e.type === 'lampEater' ? stepAlong(nav, field, e.x, e.z) : lookAhead(G.world, nav, field, e.x, e.z, rw, 8);
        e.navOn = true;
      }
    }
    let ddx = tx - e.x, ddz = tz - e.z; const dl = Math.hypot(ddx, ddz) || 1;
    ddx /= dl; ddz /= dl;
    // separation. v8.11: a neighbour in the way is slid round (sideways, on the side we are already heading) instead of
    // pushed straight back, and one behind doesn't hold us up, so a pack flows through a doorway rather than jamming in it.
    let sepX = 0, sepZ = 0;
    for (const o of list) {
      if (o === e || o.dead) continue;
      const sx = e.x - o.x, sz = e.z - o.z, s2 = sx * sx + sz * sz, rr = (D.radius + o.D.radius) * 1.1;
      if (s2 >= rr * rr || s2 < 1e-6) continue;
      const s = Math.sqrt(s2), ax = sx / s, az = sz / s, over = 1 - s / rr;
      const ahead = -(ddx * ax + ddz * az);   // > 0: it is in front of us
      if (ahead > 0) {
        let txn = -az, tzn = ax;
        const side = txn * ddx + tzn * ddz;
        if (side < 0 || (Math.abs(side) < 0.1 && e.id > o.id)) { txn = -txn; tzn = -tzn; }
        sepX += txn * ahead * 1.2 + ax * over * 0.6; sepZ += tzn * ahead * 1.2 + az * over * 0.6;
      } else { sepX += ax * (0.25 + over * 0.6); sepZ += az * (0.25 + over * 0.6); }
    }
    if (sepX || sepZ) {
      ddx += sepX; ddz += sepZ;
      const l3 = Math.hypot(ddx, ddz);
      // never let the push-apart cancel the step (that was the dead stop behind a neighbour): keep moving at least sideways
      if (l3 > 1e-3) { ddx /= l3; ddz /= l3; }
    }
    // steer around round obstacles (the lighthouse / beacon) instead of pinning against them
    for (const o of G.world.obstacles) {
      const rx = e.x - o.x, rz = e.z - o.z, d = Math.hypot(rx, rz) || 1e-3;
      const clear = o.r + D.radius * e.scale + 0.6;
      if (d > clear + 3.5) continue;
      const inward = -(ddx * rx + ddz * rz) / d;           // >0: heading toward the obstacle
      const lateral = Math.abs(ddx * rz - ddz * rx);          // how far the straight path passes from its centre
      if (inward <= 0.1 || lateral > clear || Math.hypot(tx - e.x, tz - e.z) < d - o.r) continue;
      // tangent on the side the target is on
      let txn = -rz / d, tzn = rx / d;
      if ((tx - e.x) * txn + (tz - e.z) * tzn < 0) { txn = -txn; tzn = -tzn; }
      const w = Math.min(1, (clear + 3.5 - d) / 3.5) * inward;
      ddx = ddx * (1 - w) + txn * w + rx / d * w * 0.3; ddz = ddz * (1 - w) + tzn * w + rz / d * w * 0.3;
      const l2 = Math.hypot(ddx, ddz) || 1; ddx /= l2; ddz /= l2;
    }
    // (v8.11: it starts walking over the last part of its rise instead of standing up and only then setting off)
    if (e.rise < 0.6) want = false; else if (e.rise < 1) speed *= e.rise;
    e.steerX = tx; e.steerZ = tz; e.wantMove = want;   // (read by the aidebug view only)
    if (G.lamps.length && inSlowBell(G, e)) speed *= 0.5;   // Bell Lamp III: Murk in its ring move at half speed
    const sp = want ? speed * slow * (guttering ? DATA.enemies.gutterSlow : 1) : 0;
    const k = Math.min(1, dt * 6);
    e.vx += (ddx * sp - e.vx) * k; e.vz += (ddz * sp - e.vz) * k;
    e.px *= Math.max(0, 1 - dt * 4); e.pz *= Math.max(0, 1 - dt * 4);
    if (e.pinUntil > G.time) e.vx = e.vz = e.px = e.pz = 0;   // pinned: held where it stands
    let nx = e.x + (e.vx + e.px) * dt, nz = e.z + (e.vz + e.pz) * dt;
    const wx = nx - e.x, wz = nz - e.z;
    [nx, nz] = clampWalkable(G.world, nx, nz, D.radius * Math.min(e.scale, 1.2));
    // v8.8 STALLED: it wants to move but a wall takes most of the step (the straight line clipped a corner the 1 m grid
    // missed). After 0.3 s it follows the nav field instead (above) until it has moved freely for a while.
    const ww = wx * wx + wz * wz;
    if (want && ww > 1e-4 && (nx - e.x) ** 2 + (nz - e.z) ** 2 < ww * 0.09) e.stallT = Math.min(2, (e.stallT || 0) + dt);
    else if (e.stallT) e.stallT = Math.max(0, e.stallT - dt * 0.25);
    // v8.8 STUCK INSIDE A HOUSE: two buildings that touch (a seam narrower than the Murk) made clampWalkable push it out of
    // one box straight into the other and back, every step, so it stayed inside the wall for good. If its centre ends up
    // inside a building / the water / an obstacle, put it on the nearest walkable cell.
    if (e.type !== 'lampEater' && !walkableAt(G.world, nx, nz, 0.05)) { const nav = G.world.nav, c = nearestWalkable(nav, nx, nz); nx = cellX(nav, c); nz = cellZ(nav, c); }
    e.x = nx; e.z = nz;
    // face movement / player
    let faceX = dpx, faceZ = dpz;
    if (e.type === 'snuffer' && e.target) { faceX = e.target.x - e.x; faceZ = e.target.z - e.z; }
    const ll = e.state === 'drink' ? e.drinkLamp : (e.state === 'lampTell' || e.state === 'lampLunge') ? e.lungeLamp : null;
    if (e.type === 'lampEater' && ll) { faceX = ll.x - e.x; faceZ = ll.z - e.z; }
    if (e.type === 'wisp' && (e.state === 'tell' || e.state === 'lunge')) { faceX = (e.lockX ?? P.x) - e.x; faceZ = (e.lockZ ?? P.z) - e.z; }
    const yawT = e.type === 'gloam' && e.state === 'windup' ? e.windYaw : Math.atan2(faceX, faceZ);
    e.yaw += angleWrap(yawT - e.yaw) * Math.min(1, dt * (e.type === 'gloam' && e.state === 'windup' ? 20 : 8));
    e.strikeT = Math.max(0, (e.strikeT || 0) - dt);

    // for the view (view/enemyView.js poses the mesh from these each frame); the hit flash fades here
    e.flash = Math.max(0, e.flash - dt * 4);
    e.mirrored = mirrored; e.guttering = guttering;
    if (e.beamed && G.time - e.lastHitSnd > 0.12) { e.lastHitSnd = G.time; G.audio.playAt('sizzle', e.x, e.z, e.lvl === BLAZING); }
  }
  // a lamp nobody is snuffing recovers
  for (const arr of [G.world.streetLamps, G.lamps]) for (const l of arr) {
    if (l.surgeSnuff > 0 && G.time - (l.surgeTouch || 0) > 0.3) l.surgeSnuff = Math.max(0, l.surgeSnuff - dt * 0.5);
  }
}
// the steering state handed to the per-type update (reused: one per frame loop, no allocation)
const SV = { P: null, D: null, dt: 0, dpx: 0, dpz: 0, dP: 0, guttering: false, beam: null, tx: 0, tz: 0, speed: 0, want: true };

// v8.5: lights being snuffed, for the minimap (host here; co-op clients fill it from the snapshot in net.js)
export function markSnuff(G, id, x, z, f) { (G.snuffMarks || (G.snuffMarks = new Map())).set(id, { x, z, f, t: G.time }); }
