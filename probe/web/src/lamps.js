// Planted lamps (your towers), street lamps, and the light-source list fed to gameplay + shader.
import * as THREE from 'three';
import { DATA } from './data.js';
import { U, MAXL, wallMaterial } from './shaders.js';
import { sample, BLAZING } from './light.js';
import { routeS } from './world.js';
import { paint, merge, place } from './util.js';

const HEAD_COLORS = { lamp: 0xffe2a0, arc: 0xcfefff, bell: 0xffd27a, furnace: 0xff9a4a };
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
  l.lit = true;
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
  for (const lamp of G.lamps.slice()) {
    lamp.t += dt;
    const s = Math.min(1, lamp.t * 4);
    lamp.mesh.scale.setScalar(s < 1 ? 0.2 + 0.8 * (1 - (1 - s) * (1 - s)) * (1 + 0.15 * Math.sin(s * 9)) : 1);
    const T = DATA.lamps.types[lamp.type];
    lamp.litR = T.litRadius * st.lampRadius; lamp.dimR = T.dimRadius * st.lampRadius;
    // the Tide snuffs planted lamps not in Blazing light
    if (G.tide.active && routeS(G.world, lamp.x, lamp.z) < G.tide.s) {
      if (sample(G, lamp.x, lamp.z).level < BLAZING) {
        lamp.tideT = (lamp.tideT || 0) + dt;
        if (lamp.tideT > 0.6) { removeLamp(G, lamp); G.ui.hint('Lamp swallowed by the Tide: only Blazing lamps survive it.', 'tideLamp'); continue; }
      } else lamp.tideT = 0;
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

// Builds G.lights (all sources, gameplay) and uploads the nearest MAXL to the shader.
export function buildLights(G) {
  const P = G.player, st = G.stats0, H = DATA.houses, S = DATA.streetLamps, B = DATA.beacon;
  const L = G.lights; L.length = 0;
  L.push({ x: P.x, z: P.z, lit: P.litR, dim: P.glowR, player: true, ref: P });
  const W = G.world;
  if (W) {
    for (const l of W.streetLamps) if (l.lit) L.push({ x: l.x, z: l.z, lit: S.litRadius * st.lampRadius, dim: S.dimRadius * st.lampRadius, ref: l, kind: 'street' });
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
  for (const l of W.streetLamps) if (l.lit) out.push({ x: l.x, y: 3.45, z: l.z, size: 2.2 + 0.08 * Math.sin(t * 7 + l.id), r: 1, g: 0.72, b: 0.35, a: 0.55 });
  for (const h of W.houses) {
    if (h.state === 'saved') out.push({ x: h.lanternX, y: 2.45, z: h.lanternZ, size: 1.5, r: 1, g: 0.7, b: 0.3, a: 0.6 });
    else if (h.state === 'dark') {
      // faint inviting ember in the door lantern
      const p = 0.5 + 0.5 * Math.sin(t * 2.2 + h.id);
      out.push({ x: h.lanternX, y: 2.45, z: h.lanternZ, size: 0.5 + 0.4 * p, r: 1, g: 0.55, b: 0.2, a: 0.35 + 0.35 * p });
    }
  }
  for (const l of G.lamps) {
    const c = l.type === 'arc' ? [0.6, 0.85, 1] : l.type === 'furnace' ? [1, 0.5, 0.2] : [1, 0.75, 0.4];
    out.push({ x: l.x, y: 2.42, z: l.z, size: 1.8 + 0.1 * Math.sin(t * 9 + l.x), r: c[0], g: c[1], b: c[2], a: 0.6 });
  }
  const b = W.beacon;
  if (b.progress > 0 || b.lit) {
    const y = W.isHarbour ? 16.4 : 4.3;
    out.push({ x: b.x, y, z: b.z, size: (W.isHarbour ? 8 : 4) * (0.4 + 0.6 * (b.lit ? 1 : b.progress)), r: 1, g: 0.78, b: 0.45, a: 0.7 });
  }
  return out;
}
