// Planted lamps (your towers), street lamps, and the light-source list fed to gameplay + shader.
import * as THREE from 'three';
import { DATA } from '../core/data.js';
import { spawnBarEmbers } from './bar.js';
import { U, MAXL, wallMaterial } from '../view/shaders.js';
import { BLAZING, beamReaches, segmentBlocked } from './light.js';
import { paint, merge, place } from '../view/geom.js';
import { flareOf } from './chain.js';
import { lampLv, num, tlv, LAMP_CARD } from './cards.js';
import { flareLights, fxEvent } from './classes/index.js';
import { wirePartner, segDist } from './classes/tinkerer.js';
// v8.2 per-level lamp numbers: the owner's level of that lamp's card (cards.js lampLv)
export const lampNum = (G, lamp, key) => num(LAMP_CARD[lamp.type], key, lampLv(G, lamp));
void tlv;
export function lampRing(G, lamp) { return lamp.type === 'long' ? lampNum(G, lamp, 'ring') || 1 : 1; }

const HEAD_COLORS = { hearth: 0xffb070, long: 0xfff0b0, lamp: 0xffe2a0, arc: 0xcfefff, bell: 0xffd27a, furnace: 0xff9a4a, mirror: 0xe8fbff, spring: 0xffa070, tripwire: 0xff8a5a };
let postGeo = null, postMat = null;
const headGeos = {};

function lampMesh(type) {
  if (!postGeo) {
    const parts = [];
    const p = new THREE.CylinderGeometry(0.05, 0.07, 2.2, 6).toNonIndexed(); place(p, 0, 1.1, 0); parts.push(p);
    const f = new THREE.CylinderGeometry(0.35, 0.45, 0.15, 6).toNonIndexed(); place(f, 0, 0.07, 0); parts.push(f);
    const c = new THREE.ConeGeometry(0.26, 0.26, 6).toNonIndexed(); place(c, 0, 2.72, 0); parts.push(c);
    postGeo = merge(parts).geometry;
    postMat = wallMaterial();
  }
  if (!headGeos[type]) {
    let g;
    if (type === 'bell') g = new THREE.CylinderGeometry(0.12, 0.28, 0.4, 8);
    else if (type === 'furnace') g = new THREE.CylinderGeometry(0.32, 0.2, 0.36, 8);
    else if (type === 'arc') g = new THREE.OctahedronGeometry(0.24);
    else if (type === 'spring') g = new THREE.CylinderGeometry(0.2, 0.2, 0.34, 8);   // a squat brass boiler
    else if (type === 'tripwire') g = new THREE.TetrahedronGeometry(0.22);
    else if (type === 'mirror') g = new THREE.BoxGeometry(0.62, 0.62, 0.05).rotateZ(Math.PI / 4); // a diamond pane of polished glass
    else g = new THREE.BoxGeometry(0.24, 0.38, 0.24);
    headGeos[type] = g;
  }
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(postGeo, postMat));
  const head = new THREE.Mesh(headGeos[type], new THREE.MeshBasicMaterial({ color: HEAD_COLORS[type] }));
  head.position.y = 2.42;
  grp.add(head);
  grp.userData.head = head;
  return grp;
}

// owner: the planting player's id (co-op: the post gets a band in their colour). opts.uid / opts.quiet: a co-op client's
// replica of a lamp the host planted (no sound, no stats).
const bandGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.34, 8);
export function plantLamp(G, x, z, type = 'lamp', owner = 0, opts = {}) {
  const T = DATA.lamps.types[type];
  const mesh = lampMesh(type);
  mesh.position.set(x, 0, z);
  mesh.scale.setScalar(0.01);
  G.scene.add(mesh);
  if (G.coop) {
    const col = DATA.coop.colors[owner % DATA.coop.colors.length];
    const band = new THREE.Mesh(bandGeo, new THREE.MeshBasicMaterial({ color: col }));
    band.position.y = 1.55; mesh.add(band); mesh.userData.band = band;
  }
  const lamp = { kind: 'planted', type, x, z, lit: true, mesh, t: 0, zapT: 0.5, ringT: 0, hp: 1,
    litR: T.litRadius, dimR: T.dimRadius, owner };
  lamp.uid = opts.uid !== undefined ? opts.uid : (G.lampUid = (G.lampUid || 0) + 1);
  G.lamps.push(lamp);
  G.fx.sparks(x, 2.4, z, 14, true, 3);
  if (!opts.quiet) { G.audio.plant(); G.stats.lampsPlanted++; }
  return lamp;
}

export function removeLamp(G, lamp, why = 'snuffed') {
  lamp.lit = false;
  G.scene.remove(lamp.mesh);
  lamp.mesh.userData.head.material.dispose();
  if (lamp.mesh.userData.band) lamp.mesh.userData.band.material.dispose();
  G.lamps = G.lamps.filter((l) => l !== lamp);
  G.fx.puff(lamp.x, 2.4, lamp.z, 8, 1.2, true);
  if (why !== 'quiet') G.audio.snuff();
}

// the glass look of a street lamp: 4 lit, 5 dead, 7 dim-only (relit from embers), 8 embers
export function streetGlass(G, l) {
  G.world.glass.setAttr('aState', l.part, [l.lit ? (l.dimOnly ? 7 : 4) : l.ember ? 8 : 5]);
}
export function relightStreetLamp(G, l) {
  l.lit = true; l.gutterT = 0; l.joined = false; l.connected = undefined; l.ember = false; l.dimOnly = false;
  streetGlass(G, l);
  G.fx.sparks(l.x, 3.4, l.z, 18, true, 3);
  G.audio.relight();
  G.stats.lampsRelit++;
  // v8.2: the first relight of this lamp tonight shakes loose embers for the bar (re-relights give nothing)
  if (!l.barDone) { l.barDone = true; if (G.phase === 'walk' || G.phase === 'stand') spawnBarEmbers(G, l.x, l.z, DATA.bar.embers.street, 'street'); }
}
// snuffed (Snuffer, surge, Lamp-Eater): dead, no embers. ember = true: a cut-off lamp that burned out keeps embers.
export function snuffStreetLamp(G, l, ember = false) {
  l.lit = false; l.gutterT = 0; l.joined = false; l.connected = undefined; l.cutValue = 0; l.dimOnly = false; l.ember = !!ember;
  streetGlass(G, l);
  G.fx.puff(l.x, 3.5, l.z, 8, 1.2, true);
  G.audio.snuff();
}
// EMBERS (v8): the chain touched an ember lamp: the relink wave brings it back DIM-ONLY (links, no Lit core)
export function emberRelight(G, l, at) {
  l.lit = true; l.ember = false; l.dimOnly = true; l.gutterT = 0; l.joined = false; l.connected = undefined;
  l.flareAt = at; l.waveAt = at; l.dipAt = undefined;
  streetGlass(G, l);
  G.fx.sparks(l.x, 3.4, l.z, 8, false, 2);
  G.stats.embersRelit = (G.stats.embersRelit || 0) + 1;
}
// a player taps E on a dim-only lamp: full light again
export function restoreStreetLamp(G, l) {
  l.dimOnly = false;
  streetGlass(G, l);
  l.flareAt = G.time;
  G.fx.sparks(l.x, 3.4, l.z, 16, true, 3);
  G.audio.relight();
  G.audio.relinkChime && G.audio.relinkChime(2);
  G.stats.embersRestored = (G.stats.embersRestored || 0) + 1;
}

// gutter 0..1 for a source (cut off from the chain): drives shrink + flicker
export function gutterOf(o) { return Math.min(1, (o.gutterT || 0) / DATA.chain.gutterTime); }
function gutterScale(G, o, seed) {
  const g = gutterOf(o);
  if (g <= 0) return 1;
  const flick = 0.82 + 0.18 * Math.sin(G.time * (14 + 26 * g) + seed);
  return (1 - 0.55 * g * g) * (g > 0.3 ? flick : 1);
}

// view = a co-op client drawing the host's lamps: looks only (no zaps, burns or bells; the host's sounds arrive as events)
export function updateLamps(G, dt, view = false) {
  const st = G.stats0; // derived stats
  for (const lamp of G.lamps.slice()) {
    lamp.t += dt;
    const s = Math.min(1, lamp.t * 4);
    lamp.mesh.scale.setScalar(s < 1 ? 0.2 + 0.8 * (1 - (1 - s) * (1 - s)) * (1 + 0.15 * Math.sin(s * 9)) : 1);
    const T = DATA.lamps.types[lamp.type];
    const k = gutterScale(G, lamp, lamp.x);
    const ring = lampRing(G, lamp);
    lamp.litR = T.litRadius * st.lampRadius * k * ring; lamp.dimR = T.dimRadius * st.lampRadius * k * ring;
    lamp.gutter = gutterOf(lamp);
    const head = lamp.mesh.userData.head;
    if (lamp.type !== 'mirror') {
      if (lamp.gutter > 0) head.material.color.setRGB(0.55 + 0.45 * (1 - lamp.gutter), 0.85, 0.8 - 0.2 * (1 - lamp.gutter));
      else head.material.color.setHex(HEAD_COLORS[lamp.type]);
    }
    if (view) continue;
    if (lamp.type === 'arc') {
      lamp.zapT -= dt;
      if (lamp.zapT <= 0) {
        const zr = lampNum(G, lamp, 'range') || T.zapRange, lvA = lampLv(G, lamp);
        let best = null, bd = zr * zr;
        for (const e of G.enemies) { if (e.dead) continue; const d = (e.x - lamp.x) ** 2 + (e.z - lamp.z) ** 2; if (d < bd) { bd = d; best = e; } }
        if (best) {
          lamp.zapT = lampNum(G, lamp, 'every') || T.zapEvery;
          const zd = lampNum(G, lamp, 'dmg') || T.zapDamage;
          G.damageEnemy(best, zd, 'arc');
          // level 3: the zap jumps to a second Murk within 5 m of the first
          if (lvA >= 3) {
            let b2 = null, d2b = 25;
            for (const e of G.enemies) { if (e.dead || e === best) continue; const d = (e.x - best.x) ** 2 + (e.z - best.z) ** 2; if (d < d2b) { d2b = d; b2 = e; } }
            if (b2) { G.damageEnemy(b2, zd * 0.6, 'arc'); G.fx.dashLine(best.x, 1, best.z, b2.x, 1, b2.z, 0.08, 0.75, 0.92, 1, 0.9, 0.3, 0, false); }
          }
          // jagged bolt of particles
          const n = 10;
          for (let i = 0; i <= n; i++) {
            const t = i / n, j = (i > 0 && i < n) ? 0.35 : 0;
            const x = lamp.x + (best.x - lamp.x) * t + (G.fx.rng() - 0.5) * j, y = 2.42 + (best.y + 0.8 - 2.42) * t + (G.fx.rng() - 0.5) * j, z = lamp.z + (best.z - lamp.z) * t + (G.fx.rng() - 0.5) * j;
            G.fx.glow.emit(x, y, z, 0, 0, 0, 0.18, 0.75, 0.92, 1, 1, 0.22, 0.05, 0);
          }
          G.audio.zap();
        } else lamp.zapT = 0.2;
      }
    } else if (lamp.type === 'bell') {
      lamp.ringT -= dt;
      if (lamp.ringT <= 0) { lamp.ringT = T.ringEvery; G.audio.bellLamp(lamp.x, lamp.z); G.fx.sparks(lamp.x, 2.5, lamp.z, 5, false, 1.5); }
    } else if (lamp.type === 'mirror') {
      updateMirror(G, lamp, T, dt);
    } else if (lamp.type === 'furnace') {
      const dps = lampNum(G, lamp, 'dps') || T.burnDps, edge = lampLv(G, lamp) >= 3;
      for (const e of G.enemies) {
        if (e.dead) continue;
        const d2 = (e.x - lamp.x) ** 2 + (e.z - lamp.z) ** 2;
        if (d2 < lamp.litR * lamp.litR) G.damageEnemy(e, dps * dt, 'furnace');
        else if (edge && d2 < lamp.dimR * lamp.dimR) G.damageEnemy(e, dps * 0.5 * dt, 'furnace');
      }
      if (G.fx.rng() < dt * 14) {
        const a = G.fx.rng() * Math.PI * 2, r = G.fx.rng() * lamp.litR * 0.9;
        G.fx.ember(lamp.x + Math.cos(a) * r, 0.1, lamp.z + Math.sin(a) * r, 0, 1.2, 0, 0.3, false);
      }
    } else if (lamp.type === 'spring') {
      updateSpring(G, lamp, dt);
    } else if (lamp.type === 'tripwire') {
      updateTripwire(G, lamp, T);
    }
  }
}

// v8.7 Spring Lamp (Tinkerer): when Murk step into its Lit ring a steam puff shoves every Murk there push m out (no
// damage), then it recharges for puff s. Spring Lamp III: a Snuffer it puffs loses its snuff progress. Never the boss.
function updateSpring(G, lamp, dt) {
  lamp.zapT -= dt;
  if (lamp.zapT > 0) return;
  const R = lamp.litR, hit = [];
  for (const e of G.enemies) {
    if (e.dead || e.rise < 1 || e.type === 'lampEater' || e.pinUntil > G.time) continue;
    if ((e.x - lamp.x) ** 2 + (e.z - lamp.z) ** 2 < R * R) hit.push(e);
  }
  if (!hit.length) { lamp.zapT = 0.15; return; }
  lamp.zapT = lampNum(G, lamp, 'puff') || 4;
  const push = lampNum(G, lamp, 'push') || 4, l3 = lampLv(G, lamp) >= 3;
  for (const e of hit) {
    const dx = e.x - lamp.x, dz = e.z - lamp.z, d = Math.hypot(dx, dz) || 0.01;
    // an impulse decays as v*(1 - 4dt) per step, so it travels about v/4 m: v = push*4 carries it push m
    const v = push * 4;
    e.px += dx / d * v; e.pz += dz / d * v; e.vx = e.vz = 0;
    if (e.state === 'tell' || e.state === 'windup' || e.state === 'lunge') { e.state = 'approach'; e.cd = Math.max(e.cd || 0, 0.8); }
    if (l3 && e.type === 'snuffer') { e.snuffT = 0; e.announced = false; }
  }
  lamp.puffAt = G.time;
  G.stats.springPuffs = (G.stats.springPuffs || 0) + 1;
  fxEvent(G, 'spring', lamp.x, lamp.z, lamp.litR);   // drawn here and on every client
  G.audio.steamHiss && G.audio.steamHiss(lamp.x, lamp.z);
}
// white steam rolling out across the Lit ring (host and client draw the same)
export function springPuffFx(G, lamp) {
  const fx = G.fx, R = lamp.litR || 4;
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * Math.PI * 2 + fx.rng() * 0.3, sp = R * (0.7 + 0.4 * fx.rng());
    // steam: rolls out across the ring and billows up past head height (so it reads against the dark, not the lit floor)
    fx.smoke.emit(lamp.x + Math.cos(a) * 0.4, 0.4 + fx.rng() * 0.8, lamp.z + Math.sin(a) * 0.4, Math.cos(a) * sp, 0.9 + fx.rng() * 1.1, Math.sin(a) * sp,
      0.8 + fx.rng() * 0.3, 0.8, 0.79, 0.77, 0.8, 1.2, 2.8, -0.4);
    fx.glow.emit(lamp.x + Math.cos(a) * 0.3, 0.6 + fx.rng() * 0.6, lamp.z + Math.sin(a) * 0.3, Math.cos(a) * sp * 0.9, 2 + fx.rng() * 1.5, Math.sin(a) * sp * 0.9,
      0.5 + fx.rng() * 0.2, 0.8, 0.8, 0.76, 0.3, 0.7, 2.0, 0);
  }
  for (let k = 0; k < 6; k++) fx.smoke.emit(lamp.x, 2.6, lamp.z, (fx.rng() - 0.5) * 0.8, 3 + fx.rng() * 2, (fx.rng() - 0.5) * 0.8, 1.1, 0.85, 0.84, 0.82, 0.75, 0.6, 2.6, -1);   // a jet from the boiler head
  // an expanding white ring on the ground for a moment (drawn by tinker.js drawTinker)
  (G.puffRings || (G.puffRings = [])).push({ x: lamp.x, z: lamp.z, R, t0: G.time });
}
// v8.7 Tripwire Post (Tinkerer): a wire to the owner's nearest other lit lamp within wireRange m. A Murk that crosses
// it is stunned for stun s and hurt (each Murk at most once every `every` s). Level 3: the wire links the chain (tinker.js).
function updateTripwire(G, lamp, T) {
  const o = wirePartner(G, lamp);
  lamp.wireTo = o; lamp.wireLv = lampLv(G, lamp);
  if (!o) return;
  const dmg = lampNum(G, lamp, 'dmg') || 20;
  for (const e of G.enemies) {
    if (e.dead || e.rise < 1 || (e.tripT || 0) > G.time) continue;
    if (segDist(e.x, e.z, lamp.x, lamp.z, o.x, o.z) > T.wireWidth + e.D.radius * 0.5) continue;
    e.tripT = G.time + T.every;
    if (e.type !== 'lampEater') {
      e.stunUntil = Math.max(e.stunUntil || 0, G.time + T.stun);
      if (['tell', 'lunge', 'windup'].includes(e.state)) e.state = 'approach';
    }
    G.damageEnemy(e, dmg, 'trip');
    G.fx.sparks(e.x, 0.6, e.z, 10, true, 3);
    G.audio.tripZap && G.audio.tripZap(e.x, e.z);
    G.stats.trips = (G.stats.trips || 0) + 1;
  }
}

// Mirror post: while your beam reaches the pane (walls block it), it splits the beam onto the nearest
// reflectTargets enemies within reflectRange that it has a clear line to. Each ray deals reflectShare of your
// beam's sear (Blazing crits apply), slows and shoves.
function updateMirror(G, lamp, T, dt) {
  const head = lamp.mesh.userData.head;
  lamp.lit2 = Math.max(0, (lamp.lit2 || 0) - dt * 4);
  head.rotation.y += dt * (0.6 + 6 * lamp.lit2);
  // the first beam (any player's) that reaches the pane
  let B = null;
  for (const P of G.players || [G.player]) { const b = P.beam || G.beam; if (b.on && beamReaches(G, lamp.x, lamp.z, 0.45, b)) { B = b; break; } }
  if (!B || lamp.t < 0.25) { head.material.color.setHex(HEAD_COLORS.mirror); return; }
  lamp.lit2 = 1;
  head.material.color.setRGB(1, 0.97, 0.85);
  const st = (B.P && B.P.stats0) || G.stats0, R2 = T.reflectRange * T.reflectRange, hy = 2.42;
  const cand = [];
  for (const e of G.enemies) {
    if (e.dead || e.rise < 0.5) continue;
    const d2 = (e.x - lamp.x) ** 2 + (e.z - lamp.z) ** 2;
    if (d2 < R2 && !segmentBlocked(G.world, lamp.x, lamp.z, e.x, e.z)) cand.push({ e, d2 });
  }
  cand.sort((a, b) => a.d2 - b.d2);
  // incoming: the beam visibly strikes the pane
  G.fx.ray(B.ox + B.dx * 0.8, 1.3, B.oz + B.dz * 0.8, lamp.x, hy, lamp.z, 0.6);
  const nT = lampNum(G, lamp, 'targets') || T.reflectTargets;
  for (let i = 0; i < Math.min(nT, cand.length); i++) {
    const e = cand[i].e, d = Math.sqrt(cand[i].d2) || 1;
    const ey = (e.type === 'wisp' ? e.y : 0.9 * e.scale) + 0.1;
    G.fx.ray(lamp.x, hy, lamp.z, e.x, ey, e.z, 0.9 + 0.15 * Math.sin(G.time * 40 + i));
    e.mirrorHitT = G.time;
    G.damageEnemy(e, st.beamDps * T.reflectShare * dt, 'beam');
    const push = st.beamPush / e.D.mass * (e.type === 'lampEater' ? 0.3 : 1);
    e.px += (e.x - lamp.x) / d * push * dt * 4; e.pz += (e.z - lamp.z) / d * push * dt * 4;
    if (G.fx.rng() < dt * 25) G.fx.ember(e.x, ey, e.z, (e.x - lamp.x) / d * 1.5, 1.2, (e.z - lamp.z) / d * 1.5, 1, e.lvl === BLAZING);
  }
  if (G.fx.rng() < dt * 12) G.fx.ember(lamp.x, hy, lamp.z, 0, 0.5, 0, 1.2, true);
  if (cand.length && typeof G.audio.mirror === 'function') G.audio.mirror(); // self rate-limited
}

// Builds G.lights (all sources, gameplay) and uploads the nearest MAXL to the shader.
// Each world light carries `connected` (set by src/chain.js): the shader draws cut-off rings teal and tints reclaimed ground.
export function buildLights(G) {
  const P = G.player, st = G.stats0, H = DATA.houses, S = DATA.streetLamps, B = DATA.beacon, Hd = DATA.hearth;
  const L = G.lights; L.length = 0;
  L.push({ x: P.x, z: P.z, lit: P.litR, dim: P.glowR, player: true, ref: P, connected: false, down: P.state === 'down' });
  // co-op: every other lamplighter's glow (its own owner). A guttering one is a dim cut-off light (no Lit band).
  if (G.players && G.players.length > 1) for (const O of G.players) {
    if (O === P || O.state === 'out' || O.gone) continue;
    L.push({ x: O.x, z: O.z, lit: O.state === 'down' ? 0 : O.litR, dim: O.glowR, player: true, ref: O, connected: false, down: O.state === 'down' });
  }
  const W = G.world;
  if (W) {
    const hs = (G.chain && G.chain.hearthScale) || 1, hf = 1 + 0.025 * Math.sin(G.time * 5.3) + 0.015 * Math.sin(G.time * 11.1);
    L.push({ x: W.hearth.x, z: W.hearth.z, lit: Hd.litRadius * hs * hf, dim: Hd.dimRadius * hs, ref: W.hearth, kind: 'hearth', connected: true });
    for (const l of W.streetLamps) {
      if (!l.lit) continue;
      const k = st.lampRadius * gutterScale(G, l, l.id);
      // a dim-only lamp (relit from embers) has no Lit core until a player restores it
      L.push({ x: l.x, z: l.z, lit: l.dimOnly ? 0 : S.litRadius * k, dim: S.dimRadius * k, ref: l, kind: 'street', connected: !!l.connected });
    }
    for (const h of W.houses) if (h.state === 'saved') {
      const k = st.houseRadius * (h.connected === false ? DATA.chain.houseCutOffScale : 1);
      L.push({ x: h.lightX, z: h.lightZ, lit: H.lightLitRadius * k, dim: H.lightDimRadius * k, ref: h, kind: 'house', connected: !!h.connected });
    }
    const b = W.beacon;
    if (b.progress > 0 || b.lit) {
      let r = b.lit ? B.litRadiusEnd : B.litRadiusStart + (B.litRadiusEnd - B.litRadiusStart) * b.progress;
      if (b.lighthouse) r = B.lighthouseLitRadius;
      L.push({ x: b.x, z: b.z, lit: r, dim: r * 1.3, ref: b, kind: 'beacon', connected: !!b.connected });
    }
  }
  for (const l of G.lamps) if (l.lit) L.push({ x: l.x, z: l.z, lit: l.litR, dim: l.dimR, ref: l, kind: 'lamp', connected: !!l.connected });
  if (G.flares && G.flares.length) flareLights(G, L);
  uploadLights(G);
}

// Shader upload of G.lights: player first, then the nearest world lights. Visual only: the render path calls this,
// never buildLights (rebuilding the gameplay list once per real frame made the rules depend on frame timing).
export function uploadLights(G) {
  const P = G.player, L = G.lights;
  const arr = U.uL.value, con = U.uLC.value;
  const others = [];
  for (let i = 1; i < L.length; i++) { const s = L[i]; s._d = (s.x - P.x) ** 2 + (s.z - P.z) ** 2; others.push(s); }
  if (others.length > MAXL - 1) others.sort((a, b) => a._d - b._d);
  const n = Math.min(MAXL, others.length + 1);
  const jitter = P.oil < 30 ? (Math.sin(G.time * 31) * 0.5 + Math.sin(G.time * 13.7) * 0.5) * 0.06 * (1 - P.oil / 30) : 0;
  arr[0] = P.x; arr[1] = P.z; arr[2] = Math.max(0, P.litR + jitter); arr[3] = Math.max(0, P.glowR + jitter); con[0] = P.state === 'down' ? -1 : 0;
  const halo = DATA.chain.reclaimHalo;
  for (let i = 1; i < n; i++) {
    const s = others[i - 1], fl = s.ref && s.kind !== 'hearth' && s.kind !== 'beacon' ? flareOf(G, s.ref) : 1;
    arr[i * 4] = s.x; arr[i * 4 + 1] = s.z; arr[i * 4 + 2] = s.lit * fl; arr[i * 4 + 3] = s.dim * Math.min(1.15, fl);
    // connected: the reclaimed halo radius (> 0); cut off: -1
    con[i] = s.player ? (s.down ? -1 : 0) : s.connected ? s.dim * halo : -1;
  }
  U.uLN.value = n;
}

// Halo sprites around every lit glass
export function collectHalos(G) {
  const out = [];
  const W = G.world;
  if (!W) return out;
  const t = G.time;
  const H = W.hearth, hs = (G.chain && G.chain.hearthScale) || 1;
  const hres = H.res === undefined ? 1 : Math.max(0, Math.min(1, H.res / DATA.stations.hearth.capacity));
  out.push({ x: H.x, y: 3.9, z: H.z, size: (6.5 + 0.4 * Math.sin(t * 5.3)) * (0.6 + 0.4 * hs) * (0.55 + 0.45 * hres), r: 1, g: 0.62 + 0.08 * hres, b: 0.25 + 0.07 * hres, a: 0.5 + 0.2 * hres });
  for (const l of W.streetLamps) {
    if (!l.lit) {
      // embers: a small breathing red glow in the dead head until dawn
      if (l.ember) { const br = 0.6 + 0.4 * Math.sin(t * 1.7 + l.id); out.push({ x: l.x, y: 3.3, z: l.z, size: 0.9 + 0.3 * br, r: 1, g: 0.3, b: 0.08, a: 0.55 * br }); }
      continue;
    }
    const g = gutterOf(l), k = (g > 0 ? gutterScale(G, l, l.id) : 1) * flareOf(G, l), hot = Math.max(0, k - 1);
    // dim-only: a smaller, cooler halo
    if (l.dimOnly) { out.push({ x: l.x, y: 3.45, z: l.z, size: (1.2 + 0.06 * Math.sin(t * 9 + l.id)) * k * (1 + hot), r: 0.55, g: 0.78 + 0.2 * hot, b: 0.95, a: Math.min(1, 0.45 * k) }); continue; }
    out.push({ x: l.x, y: 3.45, z: l.z, size: (2.2 + 0.08 * Math.sin(t * 7 + l.id)) * k * (1 + hot), r: 1 - 0.55 * g, g: 0.72 + 0.15 * g + 0.25 * hot, b: 0.35 + 0.45 * g + 0.5 * hot, a: Math.min(1, 0.55 * k) });
  }
  for (const h of W.houses) {
    if (h.state === 'saved' && h.anchor) {
      // an anchor: a hearth-like glow at the door (big, warm, flickering), a second root of your chain
      const fl = 1 + 0.06 * Math.sin(t * 5.3 + h.id) + 0.04 * Math.sin(t * 11.1 + h.id);
      out.push({ x: h.lanternX, y: 2.45, z: h.lanternZ, size: 2.6 * fl * flareOf(G, h), r: 1, g: 0.72, b: 0.32, a: 0.8 });
      const ox = h.lightX - h.lanternX, oz = h.lightZ - h.lanternZ, ol = Math.hypot(ox, oz) || 1;
      const hr = h.res === undefined ? 1 : Math.max(0, Math.min(1, h.res / DATA.stations.house.capacity));
      out.push({ x: h.lanternX + ox / ol * 1.6, y: 0.9, z: h.lanternZ + oz / ol * 1.6, size: 3.4 * fl * (0.45 + 0.55 * hr), r: 1, g: 0.55, b: 0.18, a: 0.35 + 0.25 * hr });
    } else if (h.state === 'saved') out.push({ x: h.lanternX, y: 2.45, z: h.lanternZ, size: h.connected === false ? 1.0 : 1.8, r: 1, g: 0.7, b: 0.3, a: h.connected === false ? 0.35 : 0.65 });
    else if (h.state === 'dark') {
      // inviting ember in the door lantern, readable from ~25 m, plus a slow glint behind one window
      const p = 0.5 + 0.5 * Math.sin(t * 2.2 + h.id);
      out.push({ x: h.lanternX, y: 2.45, z: h.lanternZ, size: 1.3 + 0.9 * p, r: 1, g: 0.6, b: 0.22, a: 0.6 + 0.35 * p });
      const g = Math.max(0, Math.sin(t * 0.9 + h.id * 1.7));
      if (g > 0.6 && h.glintX !== undefined) {
        const k = (g - 0.6) / 0.4;
        out.push({ x: h.glintX, y: h.glintY, z: h.glintZ, size: 1.4 * k, r: 1, g: 0.78, b: 0.4, a: 0.75 * k });
      }
    }
  }
  for (const l of G.lamps) {
    const c = l.type === 'arc' ? [0.6, 0.85, 1] : l.type === 'furnace' ? [1, 0.5, 0.2] : l.type === 'mirror' ? [0.85, 0.95, 1] : l.type === 'spring' || l.type === 'tripwire' ? [1, 0.55, 0.32] : [1, 0.75, 0.4];
    const g = l.gutter || 0;
    const fl = (g > 0 ? (1 - 0.5 * g) * (0.7 + 0.3 * Math.sin(t * (14 + 26 * g) + l.x)) : 1) * flareOf(G, l);
    out.push({ x: l.x, y: 2.42, z: l.z, size: (1.8 + 0.1 * Math.sin(t * 9 + l.x)) * fl, r: c[0] * (1 - 0.55 * g), g: c[1], b: c[2] + (1 - c[2]) * 0.6 * g, a: 0.6 * fl });
  }
  // pickups: a dropped lamp charge, bobbing and glowing where it lies
  for (const p of G.pickups || []) {
    const bob = 0.7 + DATA.pickups.bob * Math.sin(t * 3 + p.x);
    out.push({ x: p.x, y: bob, z: p.z, size: 1.3 + 0.25 * Math.sin(t * 6 + p.z), r: 1, g: 0.86, b: 0.5, a: 0.9 });
  }
  const b = W.beacon;
  if (b.progress > 0 || b.lit) {
    const y = W.isHarbour ? 16.4 : 4.3;
    out.push({ x: b.x, y, z: b.z, size: (W.isHarbour ? 8 : 4) * (0.4 + 0.6 * (b.lit ? 1 : b.progress)), r: 1, g: 0.78, b: 0.45, a: 0.7 });
  }
  return out;
}

// Pickups (dropped lamp charges): walk over one to collect it. Drawn as a bobbing glow + a small ground ring.
// Any standing lamplighter can take one (co-op: whoever walks over it). view: a co-op client only draws them.
export function updatePickups(G, dt, view = false) {
  const list = G.pickups, R = DATA.pickups.radius;
  if (!list || !list.length) return;
  const Ps = G.players || [G.player];
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    p.t += dt;
    const pulse = 0.5 + 0.5 * Math.sin(G.time * 4 + p.x);
    G.fx.groundArc(p.x, p.z, 0.7 + 0.1 * pulse, G.time * 0.8, Math.PI, 0.09, 1, 0.82, 0.42, 0.8, 6, 0.06);
    if (view) continue;
    for (const P of Ps) {
      if (!P.alive || Math.hypot(p.x - P.x, p.z - P.z) > R) continue;
      const take = () => {
        const st = G.stats0, cap = st.maxLamps + 1 + st.houseLamps;
        if (P.lamps >= cap) { if (!p.fullNoted) { p.fullNoted = true; G.ui.toast('Your lamp pouch is full', ''); } return false; }
        P.lamps++;
        list.splice(i, 1);
        G.fx.sparks(p.x, 0.8, p.z, 14, true, 3);
        G.audio.plant && G.audio.click();
        G.audio.relinkChime && G.audio.relinkChime(4);
        G.ui.toast(p.from === 'hearth' ? 'You take the Hearth\u2019s spare lamp' : 'You pick up the lamp charge', 'good');
        G.stats.pickups = (G.stats.pickups || 0) + 1;
        return true;
      };
      if (G.withCtx ? G.withCtx(P, take) : take()) break;
    }
  }
}
