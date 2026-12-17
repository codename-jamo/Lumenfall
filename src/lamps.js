// Planted lamps (your towers), street lamps, and the light-source list fed to gameplay + shader.
import * as THREE from 'three';
import { DATA } from './data.js';
import { U, MAXL, wallMaterial } from './shaders.js';
import { sample, BLAZING, beamReaches, segmentBlocked } from './light.js';
import { routeS } from './world.js';
import { paint, merge, place } from './util.js';

const HEAD_COLORS = { lamp: 0xffe2a0, arc: 0xcfefff, bell: 0xffd27a, furnace: 0xff9a4a, mirror: 0xe8fbff };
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

export function plantLamp(G, x, z, type = 'lamp') {
  const T = DATA.lamps.types[type];
  const mesh = lampMesh(type);
  mesh.position.set(x, 0, z);
  mesh.scale.setScalar(0.01);
  G.scene.add(mesh);
  const lamp = { kind: 'planted', type, x, z, lit: true, mesh, t: 0, zapT: 0.5, ringT: 0, hp: 1,
    litR: T.litRadius, dimR: T.dimRadius };
  G.lamps.push(lamp);
  G.fx.sparks(x, 2.4, z, 14, true, 3);
  G.audio.plant();
  G.stats.lampsPlanted++;
  return lamp;
}

export function removeLamp(G, lamp, why = 'snuffed') {
  lamp.lit = false;
  G.scene.remove(lamp.mesh);
  lamp.mesh.userData.head.material.dispose();
  G.lamps = G.lamps.filter((l) => l !== lamp);
  G.fx.puff(lamp.x, 2.4, lamp.z, 8, 1.2, true);
  if (why !== 'quiet') G.audio.snuff();
}

export function relightStreetLamp(G, l) {
  if (l.swallowed) return;
  l.lit = true; l.pocket = 1; l.swallowT = 0;
  G.world.glass.setAttr('aState', l.part, [4]);
  G.fx.sparks(l.x, 3.4, l.z, 18, true, 3);
  G.audio.relight();
  G.stats.lampsRelit++;
}
export function snuffStreetLamp(G, l) {
  l.lit = false;
  G.world.glass.setAttr('aState', l.part, [5]);
  G.fx.puff(l.x, 3.5, l.z, 8, 1.2, true);
  G.audio.snuff();
}

export function updateLamps(G, dt) {
  const st = G.stats0; // derived stats
  // A lit street lamp the Tide swallows keeps a pocket of light that shrinks over tidePocketTime, then dies
  // for the rest of the night.
  if (G.tide.active) {
    const PT = DATA.streetLamps.tidePocketTime;
    for (const l of G.world.streetLamps) {
      if (l.swallowed || l.s === undefined || G.tide.s < l.s + 0.5) continue;
      if (!l.lit) { l.swallowed = true; continue; }
      l.swallowT = (l.swallowT || 0) + dt;
      const g = l.swallowT / PT;
      l.pocket = Math.max(0, 1 - g) * (g > 0.6 ? 0.88 + 0.12 * Math.sin(G.time * 22 + l.id) : 1);
      if (g >= 1) { l.swallowed = true; l.pocket = 0; snuffStreetLamp(G, l); }
    }
  }
  for (const lamp of G.lamps.slice()) {
    lamp.t += dt;
    const s = Math.min(1, lamp.t * 4);
    lamp.mesh.scale.setScalar(s < 1 ? 0.2 + 0.8 * (1 - (1 - s) * (1 - s)) * (1 + 0.15 * Math.sin(s * 9)) : 1);
    const T = DATA.lamps.types[lamp.type];
    lamp.litR = T.litRadius * st.lampRadius; lamp.dimR = T.dimRadius * st.lampRadius;
    // The Tide snuffs planted lamps not in Blazing light at once; Blazing ones gutter and still burn out
    // after DATA.lamps.tideBurnout seconds (no permanent bunkers).
    lamp.gutter = 0;
    if (G.tide.active && routeS(G.world, lamp.x, lamp.z) < G.tide.s) {
      lamp.inTideT = (lamp.inTideT || 0) + dt;
      const burn = DATA.lamps.tideBurnout;
      if (sample(G, lamp.x, lamp.z).level < BLAZING) lamp.tideT = (lamp.tideT || 0) + dt; else lamp.tideT = 0;
      if (lamp.tideT > 0.6 || lamp.inTideT > burn) {
        removeLamp(G, lamp); G.ui.hint('Lamp swallowed by the Tide: Blazing lamps only hold out a few seconds longer.', 'tideLamp'); continue;
      }
      const g = lamp.inTideT / burn;
      lamp.gutter = g;
      const flick = g > 0.5 ? 0.85 + 0.15 * Math.sin(G.time * (18 + 30 * g) + lamp.x) : 1;
      const k = (1 - 0.45 * g * g) * flick;
      lamp.litR *= k; lamp.dimR *= k;
      if (G.fx.rng() < dt * (2 + 10 * g)) G.fx.puff(lamp.x, 2.5, lamp.z, 1, 0.8, true, 0.5);
    }
    if (lamp.type === 'arc') {
      lamp.zapT -= dt;
      if (lamp.zapT <= 0) {
        let best = null, bd = T.zapRange * T.zapRange;
        for (const e of G.enemies) { if (e.dead) continue; const d = (e.x - lamp.x) ** 2 + (e.z - lamp.z) ** 2; if (d < bd) { bd = d; best = e; } }
        if (best) {
          lamp.zapT = T.zapEvery;
          G.damageEnemy(best, T.zapDamage, 'arc');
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
      for (const e of G.enemies) {
        if (e.dead) continue;
        if ((e.x - lamp.x) ** 2 + (e.z - lamp.z) ** 2 < lamp.litR * lamp.litR) G.damageEnemy(e, T.burnDps * dt, 'furnace');
      }
      if (G.fx.rng() < dt * 14) {
        const a = G.fx.rng() * Math.PI * 2, r = G.fx.rng() * lamp.litR * 0.9;
        G.fx.ember(lamp.x + Math.cos(a) * r, 0.1, lamp.z + Math.sin(a) * r, 0, 1.2, 0, 0.3, false);
      }
    }
  }
}

// Mirror post: while your beam reaches the pane (walls block it), it splits the beam onto the nearest
// reflectTargets enemies within reflectRange that it has a clear line to. Each ray deals reflectShare of your
// beam's sear (Blazing crits apply), slows and shoves.
function updateMirror(G, lamp, T, dt) {
  const head = lamp.mesh.userData.head;
  lamp.lit2 = Math.max(0, (lamp.lit2 || 0) - dt * 4);
  head.rotation.y += dt * (0.6 + 6 * lamp.lit2);
  if (!G.beam.on || lamp.t < 0.25 || !beamReaches(G, lamp.x, lamp.z, 0.45)) { head.material.color.setHex(HEAD_COLORS.mirror); return; }
  lamp.lit2 = 1;
  head.material.color.setRGB(1, 0.97, 0.85);
  const st = G.stats0, R2 = T.reflectRange * T.reflectRange, hy = 2.42;
  const cand = [];
  for (const e of G.enemies) {
    if (e.dead || e.rise < 0.5) continue;
    const d2 = (e.x - lamp.x) ** 2 + (e.z - lamp.z) ** 2;
    if (d2 < R2 && !segmentBlocked(G.world, lamp.x, lamp.z, e.x, e.z)) cand.push({ e, d2 });
  }
  cand.sort((a, b) => a.d2 - b.d2);
  // incoming: the beam visibly strikes the pane
  const B = G.beam;
  G.fx.ray(B.ox + B.dx * 0.8, 1.3, B.oz + B.dz * 0.8, lamp.x, hy, lamp.z, 0.6);
  for (let i = 0; i < Math.min(T.reflectTargets, cand.length); i++) {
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
export function buildLights(G) {
  const P = G.player, st = G.stats0, H = DATA.houses, S = DATA.streetLamps, B = DATA.beacon;
  const L = G.lights; L.length = 0;
  L.push({ x: P.x, z: P.z, lit: P.litR, dim: P.glowR, player: true, ref: P });
  const W = G.world;
  if (W) {
    for (const l of W.streetLamps) {
      if (!l.lit) continue;
      const k = st.lampRadius * (l.pocket === undefined ? 1 : Math.max(0.15, l.pocket));
      L.push({ x: l.x, z: l.z, lit: S.litRadius * k, dim: S.dimRadius * k, ref: l, kind: 'street' });
    }
    for (const h of W.houses) if (h.state === 'saved') L.push({ x: h.lanternX, z: h.lanternZ, lit: H.windowLitRadius * st.houseRadius, dim: H.windowDimRadius * st.houseRadius, ref: h, kind: 'house' });
    const b = W.beacon;
    if (b.progress > 0 || b.lit) {
      let r = b.lit ? B.litRadiusEnd : B.litRadiusStart + (B.litRadiusEnd - B.litRadiusStart) * b.progress;
      if (b.lighthouse) r = B.lighthouseLitRadius;
      L.push({ x: b.x, z: b.z, lit: r, dim: r * 1.3, ref: b, kind: 'beacon' });
    }
  }
  for (const l of G.lamps) if (l.lit) L.push({ x: l.x, z: l.z, lit: l.litR, dim: l.dimR, ref: l, kind: 'lamp' });

  // shader upload: player first, then nearest world lights
  const arr = U.uL.value;
  const others = [];
  for (let i = 1; i < L.length; i++) { const s = L[i]; s._d = (s.x - P.x) ** 2 + (s.z - P.z) ** 2; others.push(s); }
  if (others.length > MAXL - 1) others.sort((a, b) => a._d - b._d);
  const n = Math.min(MAXL, others.length + 1);
  const jitter = P.oil < 30 ? (Math.sin(G.time * 31) * 0.5 + Math.sin(G.time * 13.7) * 0.5) * 0.06 * (1 - P.oil / 30) : 0;
  arr[0] = P.x; arr[1] = P.z; arr[2] = Math.max(0, P.litR + jitter); arr[3] = Math.max(0, P.glowR + jitter);
  for (let i = 1; i < n; i++) { const s = others[i - 1]; arr[i * 4] = s.x; arr[i * 4 + 1] = s.z; arr[i * 4 + 2] = s.lit; arr[i * 4 + 3] = s.dim; }
  U.uLN.value = n;
}

// Halo sprites around every lit glass
export function collectHalos(G) {
  const out = [];
  const W = G.world;
  if (!W) return out;
  const t = G.time;
  for (const l of W.streetLamps) {
    if (!l.lit) continue;
    const k = l.pocket === undefined ? 1 : 0.35 + 0.65 * l.pocket;
    out.push({ x: l.x, y: 3.45, z: l.z, size: (2.2 + 0.08 * Math.sin(t * 7 + l.id)) * k, r: 1, g: 0.72, b: 0.35, a: 0.55 * k });
  }
  for (const h of W.houses) {
    if (h.state === 'saved') out.push({ x: h.lanternX, y: 2.45, z: h.lanternZ, size: 1.5, r: 1, g: 0.7, b: 0.3, a: 0.6 });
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
    const c = l.type === 'arc' ? [0.6, 0.85, 1] : l.type === 'furnace' ? [1, 0.5, 0.2] : l.type === 'mirror' ? [0.85, 0.95, 1] : [1, 0.75, 0.4];
    const g = l.gutter || 0;
    const fl = g > 0 ? (1 - 0.5 * g) * (0.7 + 0.3 * Math.sin(t * (14 + 26 * g) + l.x)) : 1;
    out.push({ x: l.x, y: 2.42, z: l.z, size: (1.8 + 0.1 * Math.sin(t * 9 + l.x)) * fl, r: c[0], g: c[1] * (1 - 0.3 * g), b: c[2] * (1 - 0.5 * g), a: 0.6 * fl });
  }
  const b = W.beacon;
  if (b.progress > 0 || b.lit) {
    const y = W.isHarbour ? 16.4 : 4.3;
    out.push({ x: b.x, y, z: b.z, size: (W.isHarbour ? 8 : 4) * (0.4 + 0.6 * (b.lit ? 1 : b.progress)), r: 1, g: 0.78, b: 0.45, a: 0.7 });
  }
  return out;
}
