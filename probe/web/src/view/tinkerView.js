// Drawing for the Tinkerer (moved out of rules/classes/tinkerer.js, reorg step 2): Snap Trap and Decoy Lamp meshes,
// their ground arcs, splice and Tripwire Post wires, Spring Lamp steam rings, and the jaws round pinned Murk.
// drawTinker(G, dt) runs on the host and on co-op clients every step (main.js); it only reads the rules lists.
import * as THREE from 'three';
import { COPPER, wirePartner } from '../rules/classes/tinkerer.js';

const BRASS = [1.0, 0.74, 0.36];

let mats = null;
const meshes = new Map();
function trapMesh() {
  if (!mats) {
    mats = { ring: new THREE.TorusGeometry(0.34, 0.05, 5, 14).rotateX(Math.PI / 2), tooth: new THREE.ConeGeometry(0.045, 0.16, 4), plate: new THREE.CylinderGeometry(0.14, 0.16, 0.05, 8),
      post: new THREE.CylinderGeometry(0.04, 0.06, 1.05, 6), head: new THREE.BoxGeometry(0.2, 0.26, 0.2), gear: new THREE.TorusGeometry(0.16, 0.035, 4, 8) };
  }
  const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: 0xd9603b });
  const ring = new THREE.Mesh(mats.ring, m); ring.position.y = 0.06; g.add(ring);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, t = new THREE.Mesh(mats.tooth, m); t.position.set(Math.cos(a) * 0.3, 0.12, Math.sin(a) * 0.3); g.add(t); }
  const p = new THREE.Mesh(mats.plate, m); p.position.y = 0.04; g.add(p);
  g.userData.mat = m;
  return g;
}
function decoyMesh() {
  trapMesh();
  const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: 0x5a3a26 }), hm = new THREE.MeshBasicMaterial({ color: 0xffb070 });
  const post = new THREE.Mesh(mats.post, m); post.position.y = 0.52; g.add(post);
  const head = new THREE.Mesh(mats.head, hm); head.position.y = 1.15; g.add(head);
  const gear = new THREE.Mesh(mats.gear, new THREE.MeshBasicMaterial({ color: 0xd9603b })); gear.position.set(0, 0.7, 0.07); g.add(gear);
  g.userData.mat = hm; g.userData.gear = gear;
  return g;
}
function syncMeshes(G) {
  const want = new Set();
  for (const t of G.traps || []) {
    const k = 't' + t.id; want.add(k);
    let m = meshes.get(k);
    if (!m) { m = trapMesh(); G.scene.add(m); meshes.set(k, m); }
    m.position.set(t.x, 0, t.z);
    const col = t.power >= 2 ? 0xffb070 : t.power ? 0xd9603b : 0x5c5c5c;
    m.userData.mat.color.setHex(col);
  }
  for (const d of G.decoys || []) {
    const k = 'd' + d.id; want.add(k);
    let m = meshes.get(k);
    if (!m) { m = decoyMesh(); G.scene.add(m); meshes.set(k, m); }
    m.position.set(d.x, 0, d.z);
    const f = d.hold ? d.p / d.hold : d.f || 0, blink = Math.sin(G.time * (6 + 18 * f)) > 0;
    m.userData.mat.color.setHex(blink ? 0xffd2a0 : 0xd9603b);
    m.userData.gear.rotation.z = G.time * (2 + 10 * f);
  }
  for (const [k, m] of meshes) if (!want.has(k)) { G.scene.remove(m); m.traverse((o) => { if (o.material && o.material.dispose) o.material.dispose(); }); meshes.delete(k); }
}
// steam rings for Spring Lamp puffs (a small pool of soft white tori)
const PUFF_T = 0.6, puffs = [];
let puffGeo = null;
function puffMesh(G, i) {
  if (puffs[i]) return puffs[i];
  if (!puffGeo) puffGeo = new THREE.TorusGeometry(1, 0.32, 6, 20).rotateX(Math.PI / 2);
  const m = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: 0xe8e4dc, transparent: true, opacity: 0.5, depthWrite: false }));
  m.renderOrder = 6; G.scene.add(m); puffs[i] = m;
  return m;
}
// a hanging wire (a little sag), dashes of brass; spark crawls along it
function wire(G, ax, ay, az, bx, by, bz, col, a, spark) {
  const fx = G.fx, n = 6, L = Math.hypot(bx - ax, bz - az), sag = Math.min(0.9, L * 0.04);
  let px = ax, py = ay, pz = az;
  for (let i = 1; i <= n; i++) {
    const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = ay + (by - ay) * t - Math.sin(t * Math.PI) * sag;
    fx.dashLine(px, py, pz, x, y, z, 0.06, col[0], col[1], col[2], a, 0.5, -G.time * 2, false);
    px = x; py = y; pz = z;
  }
  if (spark && fx.rng() < 0.5) {
    const t = (G.time * 0.6) % 1, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = ay + (by - ay) * t - Math.sin(t * Math.PI) * sag;
    fx.glow.emit(x, y, z, 0, 0, 0, 0.25, 1, 0.8, 0.45, 1, 0.22, 0.04, 0);
  }
}
export function drawTinker(G, dt) {
  const fx = G.fx, t = G.time;
  for (const tr of G.traps || []) {
    const p = 0.5 + 0.5 * Math.sin(t * 4 + tr.id);
    if (tr.power >= 2) { fx.groundArc(tr.x, tr.z, 0.62 + 0.06 * p, t, Math.PI, 0.07, 1, 0.75, 0.45, 0.75, 8, 0.07); if (fx.rng() < dt * 3) fx.sparks(tr.x, 0.3, tr.z, 1, true, 1.2); }
    else if (tr.power) fx.groundArc(tr.x, tr.z, 0.6 + 0.05 * p, t * 0.5, Math.PI, 0.06, COPPER[0], COPPER[1], COPPER[2], 0.55, 8, 0.07);
    else fx.groundArc(tr.x, tr.z, 0.58, 0, Math.PI, 0.04, 0.45, 0.45, 0.45, 0.35, 8, 0.07);
  }
  for (const d of G.decoys || []) {
    const f = d.hold ? d.p / d.hold : d.f || 0;
    fx.groundArc(d.x, d.z, 0.9, 0, Math.PI, 0.06, COPPER[0], COPPER[1], COPPER[2], 0.45, 10, 0.07);
    if (f > 0.01) fx.groundArc(d.x, d.z, 1.15, Math.PI * (1 - f), Math.PI * f, 0.12, 1, 0.7, 0.4, 0.9, Math.max(1, Math.round(10 * f)), 0.08);
    if (fx.rng() < dt * 2) fx.ember(d.x, 1.2, d.z, 0, 0.6, 0, 0.4, true);
  }
  for (const s of G.splices || []) {
    const left = s.until - t, a = left < 3 ? 0.4 + 0.5 * Math.max(0, Math.sin(t * 12)) : 0.85;
    wire(G, s.ax, s.ay, s.az, s.bx, s.by, s.bz, BRASS, a, true);
    if (s.l3 && fx.rng() < dt * 4) { const k = fx.rng(); fx.sparks(s.ax + (s.bx - s.ax) * k, (s.ay + s.by) / 2 - 0.4, s.az + (s.bz - s.az) * k, 1, true, 1.5); }
  }
  for (const l of G.lamps) {
    if (l.type !== 'tripwire' || !l.lit) continue;
    const o = G.netRole === 'client' ? wirePartner(G, l) : l.wireTo;
    if (!o) continue;
    wire(G, l.x, 0.55, l.z, o.x, 0.55, o.z, COPPER, 0.8, false);
    fx.dashLine(l.x, 0.06, l.z, o.x, 0.06, o.z, 0.05, COPPER[0], COPPER[1], COPPER[2], 0.35, 0.3, 0, true);
  }
  // Spring Lamp puffs: a white ring of steam rolling out across the Lit ring and rising, for PUFF_T s
  G.puffRings = (G.puffRings || []).filter((r) => t - r.t0 < PUFF_T);
  for (let i = 0; i < G.puffRings.length; i++) {
    const r = G.puffRings[i], k = (t - r.t0) / PUFF_T;
    fx.groundArc(r.x, r.z, r.R * (0.25 + 0.85 * k), 0, Math.PI, 0.3 * (1 - k) + 0.06, 0.95, 0.93, 0.88, 0.8 * (1 - k), 22, 0.08);
    const m = puffMesh(G, i);
    m.visible = true; m.position.set(r.x, 0.35 + 1.1 * k, r.z);
    const sc = r.R * (0.3 + 0.8 * Math.sqrt(k)); m.scale.set(sc, 1 + 1.5 * k, sc);
    m.material.opacity = 0.55 * (1 - k) * (1 - k);
  }
  for (let i = G.puffRings.length; i < puffs.length; i++) puffs[i].visible = false;
  // pinned Murk: copper jaws closed round their feet
  for (const e of G.enemies) {
    if (e.dead || !(e.pinUntil > t)) continue;
    const R = e.D.radius * Math.min(e.scale || 1, 1.4) + 0.25;
    fx.groundArc(e.x, e.z, R, t * 3, Math.PI, 0.14, COPPER[0], COPPER[1], COPPER[2], 0.95, 6, 0.08);
    fx.groundArc(e.x, e.z, R * 0.7, -t * 3, Math.PI, 0.09, 1, 0.72, 0.42, 0.8, 4, 0.09);
    // the jaws' teeth: short copper spikes standing up round its feet
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + e.id; fx.dashLine(e.x + Math.cos(a) * R, 0.05, e.z + Math.sin(a) * R, e.x + Math.cos(a) * R * 0.8, 0.45, e.z + Math.sin(a) * R * 0.8, 0.07, COPPER[0], COPPER[1], COPPER[2], 0.9, 1, 0, false); }
    if (fx.rng() < dt * 5) fx.sparks(e.x, 0.4, e.z, 1, true, 1.5);
  }
  syncMeshes(G);
}
