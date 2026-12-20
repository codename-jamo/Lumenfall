// Enemies: Wisp, Gloam, Snuffer, Lamp-Eater. Flat soot-dark silhouettes with glowing weak points.
import * as THREE from 'three';
import { DATA } from '../../core/data.js';
import { enemyMaterial } from '../../view/shaders.js';
import { sample, beamsReaching, BLAZING, DARK, DIM, LIT } from '../light.js';
import { clampWalkable } from '../world.js';
import { fieldTo, stepAlong, clearLine } from '../nav.js';
import { angleWrap } from '../../core/math.js';
import { paint, merge, place } from '../../view/geom.js';
import { removeLamp, snuffStreetLamp, lampNum } from '../lamps.js';
import { loseHouse } from '../houses.js';
import { lampLv, tlv, tnum, lvIn, snuffSlow } from '../cards.js';
import { nearestDecoy, burstDecoy } from '../classes/tinkerer.js';

const BODY = [0.07, 0.11, 0.12];
const GLOW = { wisp: 0x8ff7e4, gloam: 0xffb347, snuffer: 0x9be9ff, lampEater: 0x7fffe0 };
const geos = {};
// optional sound hooks (the audio engineer may add these; silently skipped if absent)
const sfx = (G, name, ...a) => { const f = G.audio[name]; if (typeof f === 'function') f.apply(G.audio, a); };

function part(g, col, glow) { g = paint(g, 'color', col); return paint(g, 'aGlow', [glow ? 1 : 0]); }

function buildGeo(type) {
  const P = [];
  const B = BODY;
  if (type === 'wisp') {
    P.push(part(place(new THREE.SphereGeometry(0.28, 8, 6), 0, 0.05, 0), B));
    P.push(part(place(new THREE.ConeGeometry(0.22, 0.9, 6), 0, -0.45, 0, 0, 1, 1, 1, Math.PI), B));
    P.push(part(place(new THREE.SphereGeometry(0.075, 6, 4), -0.1, 0.1, 0.22), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.075, 6, 4), 0.1, 0.1, 0.22), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.12, 6, 4), 0, -0.05, 0), [1, 1, 1], true));
  } else if (type === 'gloam') {
    P.push(part(place(new THREE.SphereGeometry(0.75, 9, 7), 0, 1.35, 0, 0, 1.0, 0.95, 0.8), B));          // hunched torso
    P.push(part(place(new THREE.SphereGeometry(0.55, 8, 6), 0, 1.75, 0.25, 0, 1.4, 0.7, 0.9), B));         // shoulders
    P.push(part(place(new THREE.SphereGeometry(0.28, 7, 5), 0, 1.75, 0.75), B));                            // head, low and forward
    P.push(part(place(new THREE.CylinderGeometry(0.17, 0.26, 1.5, 6), -0.85, 1.05, 0.3, 0, 1, 1, 1, 0.25, 0.2), B)); // arms
    P.push(part(place(new THREE.CylinderGeometry(0.17, 0.26, 1.5, 6), 0.85, 1.05, 0.3, 0, 1, 1, 1, 0.25, -0.2), B));
    P.push(part(place(new THREE.CylinderGeometry(0.2, 0.16, 0.9, 6), -0.35, 0.45, 0), B));
    P.push(part(place(new THREE.CylinderGeometry(0.2, 0.16, 0.9, 6), 0.35, 0.45, 0), B));
    P.push(part(place(new THREE.SphereGeometry(0.06, 5, 4), -0.11, 1.8, 0.99), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.06, 5, 4), 0.11, 1.8, 0.99), [1, 1, 1], true));
    for (let i = 0; i < 3; i++) P.push(part(place(new THREE.BoxGeometry(0.42, 0.06, 0.05), 0.05, 1.25 + i * 0.16, 0.74, 0, 1, 1, 1, 0, -0.35), [1, 1, 1], true)); // ember slashes
  } else if (type === 'snuffer') {
    P.push(part(place(new THREE.ConeGeometry(0.5, 2.1, 7), 0, 1.05, 0), B));
    P.push(part(place(new THREE.SphereGeometry(0.24, 7, 5), 0, 2.1, 0.04), B));
    P.push(part(place(new THREE.ConeGeometry(0.27, 0.5, 7), 0, 2.38, -0.04, 0, 1, 1, 1, -0.35), B)); // hood point
    P.push(part(place(new THREE.CylinderGeometry(0.025, 0.025, 2.9, 4), 0.42, 1.6, 0.15, 0, 1, 1, 1, 0.1, -0.12), B)); // pole
    P.push(part(place(new THREE.ConeGeometry(0.16, 0.32, 6), 0.6, 3.1, 0.3, 0, 1, 1, 1, Math.PI + 0.1), B));         // snuffer bell
    P.push(part(place(new THREE.SphereGeometry(0.045, 5, 4), -0.08, 2.12, 0.24), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.045, 5, 4), 0.08, 2.12, 0.24), [1, 1, 1], true));
  } else if (type === 'lampEater') {
    P.push(part(place(new THREE.SphereGeometry(1.0, 10, 8), 0, 2.4, 0, 0, 1.5, 1.3, 1.1), B));
    P.push(part(place(new THREE.SphereGeometry(0.8, 9, 7), 0, 3.3, 0.3, 0, 2.0, 0.8, 1.0), B));
    P.push(part(place(new THREE.SphereGeometry(0.45, 8, 6), 0, 3.6, 1.1), B));
    P.push(part(place(new THREE.CylinderGeometry(0.3, 0.5, 2.8, 7), -1.8, 2.0, 0.6, 0, 1, 1, 1, 0.3, 0.25), B));
    P.push(part(place(new THREE.CylinderGeometry(0.3, 0.5, 2.8, 7), 1.8, 2.0, 0.6, 0, 1, 1, 1, 0.3, -0.25), B));
    P.push(part(place(new THREE.CylinderGeometry(0.4, 0.3, 1.4, 7), -0.7, 0.7, 0), B));
    P.push(part(place(new THREE.CylinderGeometry(0.4, 0.3, 1.4, 7), 0.7, 0.7, 0), B));
    P.push(part(place(new THREE.SphereGeometry(0.42, 8, 6), 0, 2.5, 1.18), [1, 1, 1], true)); // core
    P.push(part(place(new THREE.SphereGeometry(0.08, 5, 4), -0.18, 3.7, 1.5), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.08, 5, 4), 0.18, 3.7, 1.5), [1, 1, 1], true));
    P.push(part(place(new THREE.BoxGeometry(0.5, 0.06, 0.05), 0, 3.42, 1.52), [1, 1, 1], true)); // maw
  }
  return merge(P).geometry;
}

export function spawnEnemy(G, type, x, z) {
  const D = DATA.enemies[type];
  if (!geos[type]) geos[type] = buildGeo(type);
  const mat = enemyMaterial(GLOW[type]);
  const mesh = new THREE.Mesh(geos[type], mat);
  mesh.position.set(x, -2, z);
  mesh.rotation.order = 'YXZ'; // tilt (rear back / lunge) in the enemy's own frame, then yaw
  G.scene.add(mesh);
  const e = {
    type, D, x, z, y: 0, vx: 0, vz: 0, px: 0, pz: 0, hp: D.hp, maxHp: D.hp, mesh, mat, lvl: 0,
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
  // Kill rule A/B: in "overlap only" the beam (and arc) can't finish an enemy outside Blazing.
  if (G.killRule === 'overlap' && lvl < BLAZING && (source === 'beam' || source === 'arc') && e.hp <= 1) {
    e.hp = 1;
    e.gutter = DATA.enemies.gutterTime; // seared to a gutter: slowed and can't attack until it recovers
  }
  if (e.hp <= 0) killEnemy(G, e, source, lvl);
}

function killEnemy(G, e, source, lvl) {
  e.dead = true; e.deadT = 0; e.hp = 0;
  G.stats.kills++;
  G.fx.sparks(e.x, e.y + 1, e.z, e.type === 'lampEater' ? 60 : 12, lvl >= LIT, 4);
  G.fx.puff(e.x, e.y + 0.6, e.z, e.type === 'lampEater' ? 30 : 5, e.type === 'lampEater' ? 3 : 1.2, true);
  G.audio.enemyDie(e.type);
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
  G.audio.burst(chain); // chain index: the audio engineer may pitch it up per link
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
  for (const e of G.enemies) {
    if (dissolve && !e.dead) { e.dead = true; e.deadT = 0; G.fx.sparks(e.x, 1, e.z, 6, true, 2); }
    if (!dissolve) { G.scene.remove(e.mesh); e.mat.dispose(); }
  }
  if (!dissolve) G.enemies.length = 0;
}

function findBell(G, e) {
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

// Snuffers go for the link in your chain whose loss would cut off the most lights (chain.js cutValue),
// then the nearest lamp, then a dark house.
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
  const consider = (obj, x, z, kind, value) => {
    const d2 = (x - e.x) ** 2 + (z - e.z) ** 2;
    if (d2 > R2) return;
    const s = value * 10 - Math.sqrt(d2) * 0.15;
    if (s > bs) { bs = s; best = { obj, x, z, kind }; }
  };
  for (const l of G.lamps) if (l.lit) consider(l, l.x, l.z, 'lamp', (l.cutValue || 0) + (l.connected ? 0.5 : 0));
  for (const l of G.world.streetLamps) if (l.lit) consider(l, l.x, l.z, 'street', (l.cutValue || 0) + (l.connected ? 0.5 : 0));
  for (const h of G.world.houses) if (h.state === 'dark') consider(h, h.x, h.z, 'house', 0);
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

// ---- WATCHERS (v8): unaggroed Murk that hang just outside your light ring (mostly glowing eyes), creep in as your ring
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
// reclaimed ground under (x, z)? (fog on the enemy's body follows the ground's)
function reclaimedUnder(G, x, z) {
  const R = G.chain && G.chain.reclaimedCells, nav = G.world && G.world.nav;
  if (!R || !nav) return 0;
  const i = Math.floor(x), j = Math.floor(z);
  return i >= 0 && j >= 0 && i < nav.n && j < nav.n && R[j * nav.n + i] ? 1 : 0;
}
// behaviour while watching / scattering: sets the steering target. Returns { tx, tz, speed, want }.
function watchStep(G, e, P, dt, dpx, dpz, dP) {
  const Wt = DATA.watchers, D = e.D, st = P.stats0 || G.stats0;
  const oilF = Math.max(0, Math.min(1, P.oil / st.maxOil));
  if (e.beamed && e.state === 'watch') {
    e.state = 'scatter'; e.scatterEnd = e.t + Wt.scatterTime;
    // a scattered watcher comes back sooner, and nearer to its attack
    e.commitAt = Math.min(e.commitAt, e.watchT + 3 + 5 * e.seed);
    sfx(G, 'watcherScatter', e.x, e.z);
  }
  if (e.state === 'scatter') {
    if (e.t > e.scatterEnd) e.state = 'watch';
    return { tx: e.x + dpx * -2, tz: e.z + dpz * -2, speed: D.speed * 1.15, want: true };
  }
  e.watchT += dt * (P.inMurk ? 1 : 0.3);
  if (!P.alive || e.watchT > e.commitAt * (0.35 + 0.65 * oilF)) {
    e.state = 'approach';
    G.stats.watcherCommits = (G.stats.watcherCommits || 0) + 1;
    sfx(G, 'watcherCommit', e.x, e.z);
    return null;
  }
  // hang just outside the ring, keeping roughly its bearing from you (it follows as you walk) with a slow drift
  const gap = Wt.gap[0] + (Wt.gap[1] - Wt.gap[0]) * (1 - oilF), R = Math.max(2.5, (P.glowR || 0) + gap);
  const cur = Math.atan2(e.x - P.x, e.z - P.z);
  let da = cur - e.watchAng; da = Math.atan2(Math.sin(da), Math.cos(da));
  e.watchAng += da * Math.min(1, dt * 0.8) + dt * 0.22 * Math.sin(e.t * 0.37 + e.seed * 9);
  let tx = P.x + Math.sin(e.watchAng) * R, tz = P.z + Math.cos(e.watchAng) * R;
  let want = true;
  if (inConnectedLight(G, tx, tz)) {
    // the spot is inside your chain's light: wait where it is if that is still dark, else back off
    if (inConnectedLight(G, e.x, e.z)) { tx = e.x + (e.x - P.x); tz = e.z + (e.z - P.z); } else want = false;
  }
  const dT = Math.hypot(tx - e.x, tz - e.z);
  if (dT < 0.5) want = false;
  if (!e.posed && dT < 1.6 && dP < R + 3) {
    e.posed = true;
    if (dP < 16) { sfx(G, 'watcherCue', e.x, e.z); if (!G.tut) G.ui.caption(DATA.hints.watcher, 'cap:watcher'); }
  }
  return { tx, tz, speed: D.speed * Wt.speed * (dT > 4 ? 1.6 : 1), want };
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
      e.mat.uniforms.uAlpha.value = Math.max(0, a);
      e.mat.uniforms.uFlashE.value = Math.max(0, a) * 0.8;
      e.mesh.position.y = e.y + e.deadT * 0.6;
      if (a <= 0) { G.scene.remove(e.mesh); e.mat.dispose(); list.splice(i, 1); }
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
        G.audio.crit();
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
      if (w) { watching = true; tx = w.tx; tz = w.tz; speed = w.speed; want = w.want; if (e.type === 'wisp') e.y = 0.95 + Math.sin(e.t * 2 + e.seed * 9) * 0.12; }
    }
    if (surging || watching) { /* steering below */ } else if (e.type === 'wisp') {
      const bell = dP > 3 ? findBell(G, e) : null;
      if (bell) { tx = bell.x + Math.cos(e.t * 2 + e.seed * 6) * 1.5; tz = bell.z + Math.sin(e.t * 2 + e.seed * 6) * 1.5; }
      const touching = dP < D.radius + P.radius + 0.35;
      if (e.state === 'retreat') {
        tx = e.x - dpx; tz = e.z - dpz;
        if (e.t > e.retreatUntil) e.state = 'approach';
      } else if (e.state === 'tell') {
        // the tell: it stops dead and flares, locked on to where you stood
        want = false;
        if (guttering) e.state = 'approach';
        else if (e.t > e.tellEnd) {
          const lx = e.lockX - e.x, lz = e.lockZ - e.z, l = Math.hypot(lx, lz) || 1;
          e.ldx = lx / l; e.ldz = lz / l; e.state = 'lunge'; e.lungeEnd = e.t + D.lungeTime;
        }
      } else if (e.state === 'lunge') {
        speed = D.lungeSpeed; tx = e.x + e.ldx * 10; tz = e.z + e.ldz * 10;
        e.vx = e.ldx * speed; e.vz = e.ldz * speed; // committed: no steering, no easing in
        if (touching) {
          G.hurtPlayer(D.touchDamage, e.x, e.z, 'wisp', P);
          e.cd = D.touchCooldown; e.state = 'retreat'; e.retreatUntil = e.t + D.retreatTime;
        } else if (e.t > e.lungeEnd) { e.state = 'retreat'; e.retreatUntil = e.t + D.retreatTime * 0.5; e.cd = D.touchCooldown * 0.6; }
      } else if (!bell && !guttering && touching && e.rise >= 1 && e.cd <= 0) {
        G.hurtPlayer(D.touchDamage, e.x, e.z, 'wisp', P);
        e.cd = D.touchCooldown; e.state = 'retreat'; e.retreatUntil = e.t + D.retreatTime;
      } else if (!bell && !guttering && dP < D.lungeRange && dP > 1.2 && e.rise >= 1 && e.cd <= 0) {
        e.state = 'tell'; e.tellEnd = e.t + D.tellTime;
        // lock on a little past you, so a lunge you don't dodge connects
        e.lockX = P.x + dpx / (dP || 1) * 0.8; e.lockZ = P.z + dpz / (dP || 1) * 0.8;
        sfx(G, 'wispTell');
      } else if (!bell) {
        // spiral in
        const side = Math.sin(e.t * 1.7 + e.seed * 10) * 2.5;
        tx = P.x + (-dpz / (dP || 1)) * side; tz = P.z + (dpx / (dP || 1)) * side;
      }
      if (e.beamed && e.state !== 'lunge' && e.state !== 'tell') {
        // shy: dodge sideways out of the cone
        const bx = beam.dx, bz = beam.dz;
        const cross = (e.x - beam.ox) * bz - (e.z - beam.oz) * bx;
        const s = cross >= 0 ? 1 : -1;
        tx = e.x + bz * s * 4 * D.beamShy - bx * 1.5; tz = e.z - bx * s * 4 * D.beamShy - bz * 1.5;
      }
      e.y = 1.1 + Math.sin(e.t * 5 + e.seed * 9) * 0.25 + (e.state === 'tell' ? 0.25 : 0);
    } else if (e.type === 'gloam') {
      const bell = dP > 3.5 ? findBell(G, e) : null;
      if (bell) { tx = bell.x; tz = bell.z; if (Math.hypot(bell.x - e.x, bell.z - e.z) < 1.5) want = false; }
      if (e.state === 'windup') {
        want = false;
        const w = 1 - Math.max(0, e.windEnd - e.t) / D.windup;
        const half = D.attackArcDeg * Math.PI / 360, R = D.attackReach;
        // the hit zone: a dashed arc at full reach + a solid front that sweeps out as the swipe winds up
        G.fx.groundArc(e.x, e.z, R, e.windYaw, half, 0.34, 0.03, 0.01, 0.01, 0.55, 9);   // dark under-stroke: reads on lit cobbles too
        G.fx.groundArc(e.x, e.z, R, e.windYaw, half, 0.16, 1, 0.3, 0.08, 0.6 + 0.4 * w, 9);
        G.fx.groundArc(e.x, e.z, 0.9 + (R - 0.9) * w, e.windYaw, half, 0.09, 1, 0.55, 0.2, 0.35 + 0.4 * w, 1);
        for (const sg of [-1, 1]) {
          const a = e.windYaw + sg * half;
          G.fx.dashLine(e.x + Math.sin(a) * 0.9, 0.06, e.z + Math.cos(a) * 0.9, e.x + Math.sin(a) * R, 0.06, e.z + Math.cos(a) * R, 0.1, 1, 0.38, 0.1, 0.5 + 0.4 * w, 0.3, 0, true);
        }
        if (e.t > e.windEnd) {
          e.state = 'approach'; e.cd = D.attackCooldown; e.strikeT = 0.22;
          let ang = Math.atan2(dpx, dpz) - e.windYaw; ang = Math.atan2(Math.sin(ang), Math.cos(ang));
          const inWedge = dP < R + P.radius && (Math.abs(ang) < half + Math.atan2(P.radius, Math.max(0.3, dP)) || dP < 0.9);
          if (inWedge) G.hurtPlayer(D.attackDamage, e.x, e.z, 'gloam', P);
          G.audio.slam(0.5);
          // the swipe itself: a spray of embers along the arc
          for (let i = 0; i < 12; i++) {
            const a = e.windYaw - half + 2 * half * (i / 11);
            G.fx.ember(e.x + Math.sin(a) * R * 0.85, 0.9, e.z + Math.cos(a) * R * 0.85, Math.sin(a) * 2, 0.5, Math.cos(a) * 2, 0.6, true);
          }
        }
      } else if (!bell && !guttering && dP < D.attackRange && e.cd <= 0 && e.rise >= 1) {
        e.state = 'windup'; e.windEnd = e.t + D.windup; e.windYaw = Math.atan2(dpx, dpz); G.audio.growl();
        sfx(G, 'telegraph', 'gloam', D.windup);
      }
    } else if (e.type === 'snuffer') {
      e.retarget -= dt;
      if (e.retarget <= 0 || !e.target || (e.target.kind !== 'house' && !e.target.obj.lit) || (e.target.kind === 'house' && e.target.obj.state !== 'dark')) {
        // (v6 fix: only a NEW target resets the snuff progress; v5 reset it on every 1.2 s re-pick, so a 2.4 s snuff never landed)
        const was = e.target && e.target.obj, nt = snufferTarget(G, e);
        e.target = nt; e.retarget = 1.2;
        if (!nt || nt.obj !== was) { e.snuffT = 0; e.announced = false; }
      }
      if (e.target) {
        tx = e.target.x; tz = e.target.z;
        const dT = Math.hypot(tx - e.x, tz - e.z);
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
        if (dT < 1.4 && e.target.kind === 'decoy') { want = false; if (e.rise >= 1) e.target.obj.snuffing = true; }
        else if (dT < 1.4) {
          want = false;
          e.snuffT += dt;
          // Ward Coils (TEAM): a lamp an Arc-wright beamed lately shocks the Snuffer at it
          if (e.target.kind !== 'house' && e.target.obj.wardT > G.time) {
            const wd = tnum(G, 'ward_coils', 'dps') || 0;
            if (wd) { damageEnemy(G, e, wd * dt, 'ward'); if (G.fx.rng() < dt * 10) G.fx.dashLine(e.target.obj.x, 2.4, e.target.obj.z, e.x, 1.6, e.z, 0.06, 0.7, 0.9, 1, 0.9, 0.3, 0, false); if (e.dead) continue; }
          }
          if (e.target.kind !== 'house') markSnuff(G, e.id, e.target.obj.x, e.target.obj.z, Math.min(1, e.snuffT / (D.snuffTimeLamp * snuffSlow(G))));
          else markSnuff(G, e.id, e.target.obj.lanternX ?? e.target.obj.x, e.target.obj.lanternZ ?? e.target.obj.z, Math.min(1, e.snuffT / (D.snuffTimeHouse * snuffSlow(G, 'house'))));
          if (e.snuffT > 0.3 && !e.announced) {
            e.announced = true;
            if (dP < 35) { G.ui.hint(DATA.hints.snuffer, 'snuffer', true); G.audio.snufferHiss(); }
            else G.ui.toast(e.target.kind === 'house' ? 'A house is going dark: see the map' : 'A lamp is going out: see the map', 'bad');
            sfx(G, 'telegraph', 'snuffer', (e.target.kind === 'house' ? (D.snuffTimeHouse * snuffSlow(G, 'house')) : (D.snuffTimeLamp * snuffSlow(G))) - 0.3);
          }
          if (G.fx.rng() < dt * 12) G.fx.puff(tx, 1 + G.fx.rng() * 2, tz, 1, 1, true, 1.4);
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
        const ang = e.seed * 6.28 + e.t * 0.3;
        tx = P.x + Math.cos(ang) * 7; tz = P.z + Math.sin(ang) * 7;
      }
    } else if (e.type === 'lampEater') {
      e.spawnT -= dt;
      e.lungeCd = (e.lungeCd || 0) - dt;
      if (e.phase2) speed *= D.phase2Speed;
      if (e.spawnT <= 0) {
        e.spawnT = D.spawnWispEvery;
        for (let k = 0; k < 2; k++) G.spawnNear('wisp', e.x + (G.rng() - 0.5) * 4, e.z + (G.rng() - 0.5) * 4);
      }
      // phase change at half health: it roars, throws out a ring of wisps, then drinks faster and walks faster
      if (!e.phase2 && e.hp < e.maxHp * D.phase2At) {
        e.phase2 = true; e.state = 'roar'; e.roarEnd = e.t + 1.3;
        G.fx.addShake(1.0); G.ui.flash(0.25);
        G.audio.growl(true); sfx(G, 'phase');
        G.ui.toast('The Lamp-Eater roars: it hungers faster now!', 'bad');
        G.fx.puff(e.x, 0.3, e.z, 24, 3, true, 1.5);
        for (let k = 0; k < D.phase2Wisps; k++) {
          const ang = k / D.phase2Wisps * Math.PI * 2;
          const w = G.spawnNear('wisp', e.x + Math.sin(ang) * 4.5, e.z + Math.cos(ang) * 4.5);
          if (w) w.rise = 0.5;
        }
      }
      if (e.state === 'roar') {
        want = false;
        // shock rings rolling out from its feet
        const f = 1 - (e.roarEnd - e.t) / 1.3;
        for (let r = 0; r < 3; r++) { const rr = ((f * 3 + r / 3) % 1) * 7 + 1; G.fx.groundArc(e.x, e.z, rr, 0, Math.PI, 0.2, 0.5, 1, 0.88, 0.8 * (1 - rr / 8), 14); }
        if (G.fx.rng() < dt * 40) G.fx.glow.emit(e.x + (G.fx.rng() - 0.5), 3.4 * e.scale, e.z + (G.fx.rng() - 0.5), (G.fx.rng() - 0.5) * 6, 4, (G.fx.rng() - 0.5) * 6, 0.6, 0.5, 1, 0.88, 1, 0.3, 0.05, 6);
        if (e.t > e.roarEnd) e.state = 'approach';
      } else if (e.state === 'drink') {
        want = false;
        const l = e.drinkLamp;
        if (!l || !l.lit) e.state = 'approach';
        else {
          if (G.fx.rng() < dt * (e.phase2 ? 60 : 30)) G.fx.glow.emit(l.x, 2.4, l.z, (e.x - l.x) * 1.2, 0.8, (e.z - l.z) * 1.2, 0.6, 1, 0.75, 0.4, 1, 0.3, 0.05, 0);
          if (e.t > e.drinkEnd) {
            if (l.kind === 'planted') removeLamp(G, l); else snuffStreetLamp(G, l);
            e.hp = Math.min(e.maxHp, e.hp + D.drinkHeal); // heals, but never past its starting health
            e.scale = Math.min(1.6, e.scale + D.drinkGrow);
            G.audio.gulp(); G.ui.toast('The Lamp-Eater drinks a lamp and grows', 'bad');
            e.state = 'approach';
          }
        }
      } else if (e.state === 'lampTell' || e.state === 'lampLunge') {
        const l = e.lungeLamp;
        if (!l || !l.lit) { e.state = 'approach'; }
        else {
          const dl = Math.hypot(l.x - e.x, l.z - e.z);
          // tell: a heavy teal tether from its maw to the lamp + a dashed lane on the ground
          const tellF = e.state === 'lampTell' ? 1 - Math.max(0, e.tellEnd - e.t) / e.tellDur : 1;
          const pulse = 0.5 + 0.5 * Math.sin(G.time * (10 + 20 * tellF));
          G.fx.dashLine(e.x, 3.4 * e.scale, e.z, l.x, 2.4, l.z, 0.14, 0.5, 1, 0.88, 0.5 + 0.5 * pulse, 0.5, G.time * 6, false);
          G.fx.dashLine(e.x, 0.06, e.z, l.x, 0.06, l.z, 1.6 * e.scale * (0.4 + 0.6 * tellF), 0.35, 0.9, 0.82, 0.18 + 0.2 * tellF, 0.8, G.time * 4, true);
          if (e.state === 'lampTell') {
            want = false;
            if (G.fx.rng() < dt * 25) G.fx.glow.emit(l.x, 2.4, l.z, (e.x - l.x) * 0.6, 0.5, (e.z - l.z) * 0.6, 0.5, 0.5, 1, 0.88, 1, 0.25, 0.05, 0);
            if (e.t > e.tellEnd) { e.state = 'lampLunge'; e.lungeEnd = e.t + 2.0; G.audio.slam(0.6); G.fx.addShake(0.35); }
          } else {
            tx = l.x; tz = l.z; speed = D.lungeSpeed;
            if (G.fx.rng() < dt * 20) G.fx.puff(e.x, 0.2, e.z, 1, 2, true, 0.4);
            if (dl < 1.6 * e.scale + 0.5 && l.kind === 'decoy') { burstDecoy(G, l, 'boss'); e.state = 'approach'; e.lungeCd = 3; G.stats.decoyLunges = (G.stats.decoyLunges || 0) + 1; }   // v8.7: a wasted lunge
            else if (dl < 1.6 * e.scale + 0.5) { e.state = 'drink'; e.drinkLamp = l; e.drinkEnd = e.t + D.drinkTime * (e.phase2 ? D.phase2DrinkMult : 1); e.lungeCd = 3; }
            else if (e.t > e.lungeEnd) { e.state = 'approach'; e.lungeCd = 2; }
          }
        }
      } else if (e.state === 'windup') {
        want = false;
        const w = 1 - Math.max(0, e.windEnd - e.t) / D.windup;
        G.fx.groundArc(e.x, e.z, D.slamRange * e.scale, 0, Math.PI, 0.22, 1, 0.38, 0.1, 0.5 + 0.5 * w, 16);
        G.fx.groundArc(e.x, e.z, D.slamRange * e.scale * w, 0, Math.PI, 0.1, 1, 0.55, 0.2, 0.6, 1);
        if (e.t > e.windEnd) {
          e.state = 'approach'; e.cd = D.cooldown;
          G.fx.addShake(0.5); G.audio.slam(1);
          G.fx.puff(e.x, 0.2, e.z, 16, 2.5, true, 0.6);
          if (dP < D.slamRange * e.scale) {
            G.hurtPlayer(D.slamDamage, e.x, e.z, 'boss', P);
            if (!P.remote) { P.kx += dpx / (dP || 1) * 9; P.kz += dpz / (dP || 1) * 9; }
          }
        }
      } else {
        // find a lamp to drink
        let lamp = null, bd = D.drinkRange * D.drinkRange;
        for (const l of G.lamps) if (l.lit) { const d = (l.x - e.x) ** 2 + (l.z - e.z) ** 2; if (d < bd) { bd = d; lamp = l; } }
        // v8.7 a Decoy Lamp in reach comes first (it pops when the lunge lands: no drink, no heal)
        const dc = nearestDecoy(G, e.x, e.z, D.drinkRange);
        if (dc) { lamp = dc; bd = (dc.x - e.x) ** 2 + (dc.z - e.z) ** 2; }
        const dL = Math.sqrt(bd), reach = 1.6 * e.scale + 0.5;
        if (lamp && dP > 3.5) {
          tx = lamp.x; tz = lamp.z;
          if (dL < reach && lamp.kind === 'decoy') { burstDecoy(G, lamp, 'boss'); e.lungeCd = 3; }
          else if (dL < reach) { e.state = 'drink'; e.drinkLamp = lamp; e.drinkEnd = e.t + D.drinkTime * (e.phase2 ? D.phase2DrinkMult : 1); G.audio.growl(true); }
          else if (dL < D.lungeRange && e.lungeCd <= 0) {
            e.state = 'lampTell'; e.lungeLamp = lamp; e.tellDur = D.lungeTell * (e.phase2 ? 0.7 : 1); e.tellEnd = e.t + e.tellDur;
            G.audio.growl(true); sfx(G, 'telegraph', 'lampEater', e.tellDur);
          }
        } else if (dP < D.slamRange * e.scale * 0.85 && e.cd <= 0) {
          e.state = 'windup'; e.windEnd = e.t + D.windup; G.audio.growl(true); sfx(G, 'telegraph', 'lampEater', D.windup);
        }
      }
      // core: amber when it is in Blazing (vulnerable), teal otherwise
      e.mat.uniforms.uGlowCol.value.set(e.lvl === BLAZING ? 0xffd27a : 0x7fffe0);
    }

    if (surging && e.type === 'wisp') e.y = 1.1 + Math.sin(e.t * 5 + e.seed * 9) * 0.25;

    // ---- move: straight at the target when the way is clear, else along the nav field (around the blocks)
    if (want && e.state !== 'retreat' && e.rise >= 1) {
      const nav = G.world.nav, dT = Math.hypot(tx - e.x, tz - e.z);
      if (dT > 1.2 && (dT > 16 || !clearLine(nav, e.x, e.z, tx, tz))) {
        const nearP = Math.hypot(tx - P.x, tz - P.z) < 4;
        const ax = nearP ? P.x : tx, az = nearP ? P.z : tz;
        const field = fieldTo(nav, ax, az, G.time, nearP ? 0.4 : 1.0);
        [tx, tz] = stepAlong(nav, field, e.x, e.z);
      }
    }
    let ddx = tx - e.x, ddz = tz - e.z; const dl = Math.hypot(ddx, ddz) || 1;
    ddx /= dl; ddz /= dl;
    // separation
    for (const o of list) {
      if (o === e || o.dead) continue;
      const sx = e.x - o.x, sz = e.z - o.z, s2 = sx * sx + sz * sz, rr = (D.radius + o.D.radius) * 1.1;
      if (s2 < rr * rr && s2 > 1e-6) { const s = Math.sqrt(s2); ddx += sx / s * 0.8; ddz += sz / s * 0.8; }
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
    if (e.rise < 1) want = false;
    if (G.lamps.length && inSlowBell(G, e)) speed *= 0.5;   // Bell Lamp III: Murk in its ring move at half speed
    const sp = want ? speed * slow * (guttering ? DATA.enemies.gutterSlow : 1) : 0;
    const k = Math.min(1, dt * 6);
    e.vx += (ddx * sp - e.vx) * k; e.vz += (ddz * sp - e.vz) * k;
    e.px *= Math.max(0, 1 - dt * 4); e.pz *= Math.max(0, 1 - dt * 4);
    if (e.pinUntil > G.time) e.vx = e.vz = e.px = e.pz = 0;   // pinned: held where it stands
    let nx = e.x + (e.vx + e.px) * dt, nz = e.z + (e.vz + e.pz) * dt;
    [nx, nz] = clampWalkable(G.world, nx, nz, D.radius * Math.min(e.scale, 1.2));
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

    enemyVisual(G, e, dt, mirrored, guttering);
    if (e.beamed && G.time - e.lastHitSnd > 0.12) { e.lastHitSnd = G.time; G.audio.sizzle(e.lvl === BLAZING); }
  }
  // a lamp nobody is snuffing recovers
  for (const arr of [G.world.streetLamps, G.lamps]) for (const l of arr) {
    if (l.surgeSnuff > 0 && G.time - (l.surgeTouch || 0) > 0.3) l.surgeSnuff = Math.max(0, l.surgeSnuff - dt * 0.5);
  }
}

// the look of one enemy this frame (pose, squash, tell flashes, light level tint). Shared by the host's simulation and a
// co-op client's replicas (net.js), so both screens show the same tells.
export function enemyVisual(G, e, dt, mirrored, guttering) {
  const D = e.D;
  // Hunter's Eye III: Snuffers drawn through buildings
  if (e.type === 'snuffer') { const see = tlv(G, 'hunters_eye') >= 3; if (e.mat.depthTest === see) { e.mat.depthTest = !see; e.mesh.renderOrder = see ? 8 : 0; } }
  // ---- visuals
  e.flash = Math.max(0, e.flash - dt * 4);
  const m = e.mesh;
  const riseY = (1 - e.rise) * -2.2;
  let sy = 1, sxz = 1, tilt = 0, hot = 0, tellFlash = 0;
  if (e.state === 'windup') {
    const w = Math.min(1, Math.max(0, 1 - (e.windEnd - e.t) / D.windup));
    sy = 1 + 0.18 * w; sxz = 1 - 0.06 * w;
    if (e.type === 'gloam') {
      tilt = -0.55 * Math.sin(w * Math.PI / 2);                 // rears back, torso and arms raised
      hot = 0.5 + 3.5 * w * w + (w > 0.7 ? 1.2 * Math.max(0, Math.sin(G.time * 45)) : 0); // ember slashes flare
    } else hot = 1.5 * w;
  }
  if (e.type === 'gloam' && e.strikeT > 0) { tilt = 0.45 * (e.strikeT / 0.22); hot = 2 * (e.strikeT / 0.22); } // the swing: lurches forward
  if (e.type === 'wisp' && e.state === 'tell') {
    const f = 1 - Math.max(0, e.tellEnd - e.t) / D.tellTime;
    tellFlash = 0.35 + 0.5 * f; sxz = 1 + 0.35 * f; sy = 1 - 0.15 * f;       // swells and flares white
  }
  if (e.type === 'wisp' && e.state === 'lunge') { tellFlash = 0.4; sy = 1.5; sxz = 0.75; tilt = 1.1; }
  if (e.type === 'lampEater') {
    if (e.state === 'roar') { const f = Math.sin(G.time * 30) * 0.04; sy = 1.15 + f; sxz = 1.08 - f; tilt = -0.35; hot = 2.5; }
    else if (e.state === 'lampTell') { const f = 1 - Math.max(0, e.tellEnd - e.t) / e.tellDur; tilt = -0.35 * f; sy = 1 + 0.12 * f; hot = 2 * f * (0.6 + 0.4 * Math.sin(G.time * 25)); }
    else if (e.state === 'lampLunge') { tilt = 0.3; hot = 1; }
    else if (e.state === 'drink') hot = e.phase2 ? 1.5 : 0.8;
  }
  m.position.set(e.x, (e.type === 'wisp' ? e.y : 0) + riseY, e.z);
  m.rotation.set(tilt, e.yaw, 0);
  m.scale.set(sxz * e.scale, sy * e.scale, sxz * e.scale);
  e.mat.uniforms.uLvl.value = e.lvl;
  // watchers: mostly eyes (the body sinks further into the dark), with a slow blink
  const eye = e.state === 'watch' || e.state === 'scatter' ? 1 : 0;
  e.mat.uniforms.uEye.value = eye;
  if (eye && Math.sin(e.t * 1.3 + e.seed * 20) > 0.965) hot = -1.5;
  if (G.world) e.mat.uniforms.uRecl.value = reclaimedUnder(G, e.x, e.z);
  e.mat.uniforms.uFlashE.value = e.rise < 1 ? 0 : Math.min(0.9, e.flash + tellFlash + (e.beamed || mirrored ? 0.08 + 0.06 * Math.sin(G.time * 40) : 0) + (guttering ? 0.2 * Math.max(0, Math.sin(G.time * 18)) : 0));
  e.mat.uniforms.uHot.value = hot;
}

// v8.5: lights being snuffed, for the minimap (host here; co-op clients fill it from the snapshot in net.js)
export function markSnuff(G, id, x, z, f) { (G.snuffMarks || (G.snuffMarks = new Map())).set(id, { x, z, f, t: G.time }); }
