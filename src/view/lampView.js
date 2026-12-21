// Planted-lamp meshes (post, head, co-op owner band), the shader upload of the light list (uploadLights) and the
// halo sprites (collectHalos). The rules side (rules/lamps.js) reaches these through G.view (set up in main.js).
import * as THREE from 'three';
import { DATA } from '../core/data.js';
import { U, MAXL, wallMaterial } from './shaders.js';
import { merge, place } from './geom.js';
import { flareOf } from '../rules/chain.js';
import { gutterOf, gutterScale } from '../rules/lamps.js';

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

// owner: the planting player's id (co-op: the post gets a band in their colour)
const bandGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.34, 8);
export function addLampMesh(G, lamp) {
  const mesh = lampMesh(lamp.type);
  mesh.position.set(lamp.x, 0, lamp.z);
  mesh.scale.setScalar(0.01);
  G.scene.add(mesh);
  if (G.coop) {
    const col = DATA.coop.colors[lamp.owner % DATA.coop.colors.length];
    const band = new THREE.Mesh(bandGeo, new THREE.MeshBasicMaterial({ color: col }));
    band.position.y = 1.55; mesh.add(band); mesh.userData.band = band;
  }
  lamp.mesh = mesh;
}

export function removeLampMesh(G, lamp) {
  if (!lamp.mesh) return;
  G.scene.remove(lamp.mesh);
  lamp.mesh.userData.head.material.dispose();
  if (lamp.mesh.userData.band) lamp.mesh.userData.band.material.dispose();
}

// per rendered frame: grow-in scale, the head's gutter tint, the mirror pane's spin and glow (from rules state)
export function syncLampMeshes(G) {
  for (const lamp of G.lamps) {
    if (!lamp.mesh) continue;
    if (lamp.t > 0) {
      const s = Math.min(1, lamp.t * 4);
      lamp.mesh.scale.setScalar(s < 1 ? 0.2 + 0.8 * (1 - (1 - s) * (1 - s)) * (1 + 0.15 * Math.sin(s * 9)) : 1);
    }
    const head = lamp.mesh.userData.head;
    if (lamp.type !== 'mirror') {
      if (lamp.gutter > 0) head.material.color.setRGB(0.55 + 0.45 * (1 - lamp.gutter), 0.85, 0.8 - 0.2 * (1 - lamp.gutter));
      else head.material.color.setHex(HEAD_COLORS[lamp.type]);
    } else {
      head.rotation.y = lamp.spin || 0;
      if (lamp.beamLit) head.material.color.setRGB(1, 0.97, 0.85);
      else head.material.color.setHex(HEAD_COLORS.mirror);
    }
  }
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
