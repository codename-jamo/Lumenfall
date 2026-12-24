// Art pass (art3): landmark props and street dressing. Geometry only: parts go into the caller's merged `walls` list
// (wall shader); glass comes back as one placed geometry for the caller's glass PartList (so glass states / halos work
// exactly as before: street lamp head centred at y 3.45, Hearth flame ~3.65, beacon flame ~4.35, lamp room 16.4).
// Nothing here is solid: collision/nav are unchanged (dressing sits on kerbs, block edges and existing solids).
import * as THREE from 'three';
import { makeRng, hashSeed } from '../core/math.js';
import { place } from './geom.js';
import { box, taperBox } from './houseModels.js';

const cyl = (rt, rb, h, seg = 8, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open).toNonIndexed();
const oct = (r) => new THREE.OctahedronGeometry(r);
const cone = (r, h, seg = 4) => new THREE.ConeGeometry(r, h, seg).toNonIndexed();
const add = (walls, g, x, y, z, ry = 0, rx = 0, rz = 0) => { place(g, x, y, z, ry, 1, 1, 1, rx, rz); walls.push(g); return g; };

// ---------------------------------------------------------------- street lamp: a gaslamp post
// fluted foot, tapering iron post, ladder-rest crossbar, collar, tapered 4-pane glass, crown cap + finial.
export function streetLampModel(l, walls) {
  const { x, z } = l;
  const heavy = l.kind === 'cross' || l.kind === 'plaza';
  add(walls, cyl(heavy ? 0.26 : 0.2, heavy ? 0.32 : 0.25, 0.22, 6), x, 0.11, z, Math.PI / 6);
  add(walls, cyl(0.15, heavy ? 0.24 : 0.19, 0.5, 6, true), x, 0.47, z, Math.PI / 6);
  add(walls, box(0.3, 0.08, 0.3), x, 0.74, z);
  add(walls, cyl(0.055, 0.085, 2.3, 6, true), x, 1.93, z);
  add(walls, cyl(0.11, 0.08, 0.14, 6, true), x, 2.62, z);
  // ladder rest: the lamplighter's crossbar, rotated per lamp so the street isn't a row of identical crosses
  const a = (l.id * 2.39996) % Math.PI;
  add(walls, box(0.86, 0.06, 0.06), x, 2.75, z, a);
  for (const s of [-1, 1]) add(walls, oct(0.06), x + Math.cos(a) * 0.43 * s, 2.75, z - Math.sin(a) * 0.43 * s);
  add(walls, cyl(0.09, 0.06, 0.22, 6, true), x, 3.06, z);
  add(walls, box(0.3, 0.06, 0.3), x, 3.2, z);
  // crown: a flared pyramid cap, a ring of four little spikes and a finial
  add(walls, box(0.46, 0.06, 0.46), x, 3.72, z);
  add(walls, cone(0.4, 0.38, 4), x, 3.94, z, Math.PI / 4);
  for (let i = 0; i < 4; i++) { const q = i * Math.PI / 2; add(walls, cone(0.035, 0.16, 3), x + Math.sin(q) * 0.21, 3.82, z + Math.cos(q) * 0.21); }
  add(walls, box(0.04, 0.22, 0.04), x, 4.2, z);
  add(walls, oct(0.07), x, 4.33, z);
  // glass: wider at the top (the classic gaslamp lantern), centre 3.45 as before
  const head = taperBox(0.3, 0.48, 0.3, 1.32);
  place(head, x, 3.45, z);
  return head;
}

// ---------------------------------------------------------------- the Hearth: a crowned iron brazier
export function hearthModel(H, walls) {
  const { x, z } = H;
  add(walls, cyl(2.4, 2.6, 0.35, 8), x, 0.17, z, Math.PI / 8);
  add(walls, cyl(1.75, 1.95, 0.55, 8), x, 0.62, z, Math.PI / 8);
  add(walls, cyl(1.85, 1.85, 0.08, 8), x, 0.93, z, Math.PI / 8);
  // four bent legs: a lower splayed foot and an upper strut meeting the bowl
  for (let i = 0; i < 4; i++) {
    const q = i * Math.PI / 2 + Math.PI / 4, sx = Math.sin(q), sz = Math.cos(q);
    add(walls, box(0.18, 1.0, 0.18), x + sx * 1.25, 1.35, z + sz * 1.25, q, -0.45);
    add(walls, box(0.16, 0.9, 0.16), x + sx * 1.15, 2.15, z + sz * 1.15, q, 0.35);
    add(walls, new THREE.SphereGeometry(0.15, 6, 4).toNonIndexed(), x + sx * 1.47, 1.75, z + sz * 1.47);
    add(walls, box(0.34, 0.12, 0.34), x + sx * 1.55, 0.98, z + sz * 1.55, q);
  }
  add(walls, cyl(0.5, 0.35, 0.5, 8), x, 1.9, z);                 // central stem
  add(walls, cyl(1.55, 0.75, 0.75, 12), x, 2.62, z);             // bowl
  add(walls, new THREE.TorusGeometry(1.55, 0.09, 4, 16).toNonIndexed().rotateX(Math.PI / 2), x, 3.0, z);
  add(walls, new THREE.TorusGeometry(1.15, 0.07, 4, 14).toNonIndexed().rotateX(Math.PI / 2), x, 2.45, z);
  // crown: twelve iron spikes on the rim, alternating tall and short, leaning out
  for (let i = 0; i < 12; i++) {
    const q = i * Math.PI / 6, tall = i % 2 === 0, r = 1.58;
    add(walls, cone(0.09, tall ? 0.75 : 0.4, 4), x + Math.sin(q) * r, 3.0 + (tall ? 0.37 : 0.2), z + Math.cos(q) * r, q, 0.22);
  }
  // flame: three interlocking cones (one glass part)
  const parts = [];
  const f1 = cone(0.9, 1.6, 7); place(f1, x, 3.7, z); parts.push(f1);
  const f2 = cone(0.55, 1.15, 6); place(f2, x + 0.45, 3.45, z + 0.2, 0.6); parts.push(f2);
  const f3 = cone(0.5, 1.0, 6); place(f3, x - 0.35, 3.4, z - 0.35, 1.1); parts.push(f3);
  return parts;
}

// ---------------------------------------------------------------- the great beacon (nights 1-2): a caged fire basket
export function beaconModel(B, walls) {
  const { x, z } = B;
  add(walls, cyl(1.35, 1.5, 0.5, 8), x, 0.25, z, Math.PI / 8);
  add(walls, cyl(1.05, 1.25, 0.7, 8), x, 0.85, z, Math.PI / 8);
  add(walls, cyl(1.12, 1.12, 0.08, 8), x, 1.22, z, Math.PI / 8);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    add(walls, box(0.14, 2.6, 0.14), x + Math.sin(a) * 0.75, 2.45, z + Math.cos(a) * 0.75, a, 0.13 * -1);
    add(walls, new THREE.SphereGeometry(0.11, 5, 3).toNonIndexed(), x + Math.sin(a) * 0.92, 1.3, z + Math.cos(a) * 0.92);
  }
  add(walls, new THREE.TorusGeometry(0.62, 0.05, 4, 10).toNonIndexed().rotateX(Math.PI / 2), x, 2.4, z);
  add(walls, cyl(1.05, 0.6, 0.35, 10), x, 3.55, z);
  // basket cage: vertical bars around the flame + a top hoop + crown spikes
  for (let i = 0; i < 10; i++) {
    const q = i * Math.PI / 5;
    add(walls, box(0.06, 1.2, 0.06), x + Math.sin(q) * 1.0, 4.25, z + Math.cos(q) * 1.0, q, 0, -0.12 * 0);
    add(walls, cone(0.06, 0.45, 4), x + Math.sin(q) * 1.05, 5.05, z + Math.cos(q) * 1.05, q, 0.25);
  }
  add(walls, new THREE.TorusGeometry(1.02, 0.06, 4, 14).toNonIndexed().rotateX(Math.PI / 2), x, 4.85, z);
  add(walls, new THREE.TorusGeometry(1.0, 0.05, 4, 14).toNonIndexed().rotateX(Math.PI / 2), x, 3.75, z);
  const flame = cyl(0.55, 0.75, 1.1, 8); place(flame, x, 4.35, z);
  return flame;
}

// ---------------------------------------------------------------- the harbour lighthouse (night 3)
// returns { lamp, door, windows } glass geometries (lamp room centre 16.4 as before)
export function lighthouseModel(B, walls) {
  const { x, z } = B;
  add(walls, cyl(2.9, 3.2, 0.8, 12), x, 0.4, z);                // stone foot
  add(walls, cyl(1.7, 2.4, 15, 12), x, 7.5, z);
  for (let i = 0; i < 3; i++) add(walls, cyl(2.3 - i * 0.22, 2.35 - i * 0.22, 0.6, 12), x, 3 + i * 4, z);
  // corbels under the gallery + gallery deck + railing
  for (let i = 0; i < 12; i++) { const q = i * Math.PI / 6; add(walls, box(0.25, 0.7, 0.6), x + Math.sin(q) * 1.95, 14.6, z + Math.cos(q) * 1.95, q); }
  add(walls, cyl(2.5, 2.4, 0.3, 12), x, 15.1, z);
  for (let i = 0; i < 16; i++) { const q = i * Math.PI / 8; add(walls, box(0.06, 0.9, 0.06), x + Math.sin(q) * 2.4, 15.7, z + Math.cos(q) * 2.4); }
  add(walls, new THREE.TorusGeometry(2.4, 0.05, 4, 20).toNonIndexed().rotateX(Math.PI / 2), x, 16.15, z);
  // lamp room mullions, roof, vent ball, weather vane
  for (let i = 0; i < 8; i++) { const q = i * Math.PI / 4; add(walls, box(0.1, 2.3, 0.1), x + Math.sin(q) * 1.43, 16.4, z + Math.cos(q) * 1.43); }
  add(walls, cyl(1.55, 1.55, 0.18, 12), x, 17.55, z);
  add(walls, cone(1.8, 1.8, 12), x, 18.4, z);
  add(walls, new THREE.SphereGeometry(0.3, 8, 5).toNonIndexed(), x, 19.45, z);
  add(walls, cyl(0.04, 0.04, 1.4, 4), x, 20.2, z);
  add(walls, box(0.9, 0.25, 0.03), x + 0.3, 20.6, z, 0.7);
  // door frame
  add(walls, box(1.8, 0.25, 0.4), x, 2.4, z - 2.25);
  const door = new THREE.PlaneGeometry(1.3, 2.3).toNonIndexed(); place(door, x, 1.15, z - 2.25, Math.PI);
  // small windows climbing the tower (glass, boarded look)
  const wins = [];
  for (let i = 0; i < 4; i++) {
    const q = i * 2.2 + 0.6, y = 5 + i * 2.4, r = 2.25 - (y / 15) * 0.68 + 0.03;
    const g = new THREE.PlaneGeometry(0.55, 0.9).toNonIndexed(); place(g, x + Math.sin(q) * r, y, z + Math.cos(q) * r, q); wins.push(g);
  }
  const lamp = cyl(1.4, 1.4, 2.2, 12); place(lamp, x, 16.4, z);
  return { lamp, door, windows: wins };
}

// ---------------------------------------------------------------- street dressing
// Kerbs around every block (low, on the street side of the block edge; walk-over height), railings along the canal,
// iron arches over the bridges, bollards at the Hearth square corners. All visual; nothing enters the nav grid.
export function streetDressing(world, walls) {
  const ar = makeRng(hashSeed('art3-dress', world.seed, world.nightIndex));
  const K = 0.28, KH = 0.13;
  if (world.blockMap) {
    // v8.14 street districts: bollards at the corners of the open squares; kerbs and railings come with the canal
    for (const q of world.squares) {
      if (q.kind === 'court') continue;
      for (const [a, b] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
        const lx = a * (q.hw - 0.5), lz = b * (q.hd - 0.5), cx = q.x + q.ax * lx - q.az * lz, cz = q.z + q.az * lx + q.ax * lz;
        add(walls, cyl(0.13, 0.17, 0.75, 6), cx, 0.38, cz);
        add(walls, oct(0.16), cx, 0.8, cz);
      }
    }
  } else for (const blk of world.blocks) {
    const { x0, x1, z0, z1 } = blk;
    const water = (zz) => world.water.some((w) => zz > w.z0 - 0.5 && zz < w.z1 + 0.5);
    // north / south edges (skip where the canal kerb already runs)
    for (const [zz, s] of [[z0, -1], [z1, 1]]) {
      if (water(zz + s * 0.5)) continue;
      add(walls, box(x1 - x0 + 2 * K, KH, K), (x0 + x1) / 2, KH / 2, zz + s * K / 2);
    }
    for (const [xx, s] of [[x0, -1], [x1, 1]]) add(walls, box(K, KH, z1 - z0), xx + s * K / 2, KH / 2, (z0 + z1) / 2);
    // bollards at the corners of the open squares (Hearth, beacon, plaza): mark the square, never in a street
    if (blk.kind !== 'block') {
      for (const [cx, cz] of [[x0 + 0.5, z0 + 0.5], [x1 - 0.5, z0 + 0.5], [x0 + 0.5, z1 - 0.5], [x1 - 0.5, z1 - 0.5]]) {
        add(walls, cyl(0.13, 0.17, 0.75, 6), cx, 0.38, cz);
        add(walls, oct(0.16), cx, 0.8, cz);
      }
    }
  }
  // canal railings: posts every ~2 m on the kerb + a top rail and a mid rail (water is solid anyway)
  if (!world.canal) for (const w of world.water) {
    const L = w.x1 - w.x0;
    for (const zz of [w.z0 + 0.15, w.z1 - 0.15]) {
      add(walls, box(L, 0.07, 0.07), (w.x0 + w.x1) / 2, 1.0, zz);
      add(walls, box(L, 0.05, 0.05), (w.x0 + w.x1) / 2, 0.68, zz);
      const n = Math.max(1, Math.round(L / 2.1));
      for (let i = 0; i <= n; i++) {
        const xx = w.x0 + 0.12 + (L - 0.24) * (i / n);
        add(walls, box(0.08, 0.6, 0.08), xx, 0.72, zz);
        if (i % 3 === 0) add(walls, oct(0.08), xx, 1.07, zz);
      }
    }
  }
  // bridges: stone piers at the four corners and an iron bowstring arch along each side (over the existing rails)
  if (world.canalLine >= 0) for (const bi of world.bridges) {
    const z0 = world.canalLine * world.pitch, z1 = z0 + world.S, zc = (z0 + z1) / 2, half = (z1 - z0) / 2;
    for (const xx of [bi * world.pitch + 0.15, bi * world.pitch + world.S - 0.15]) {
      if (xx < 0.5 || xx > world.E - 0.5) continue;
      for (const zz of [z0 + 0.1, z1 - 0.1]) {
        add(walls, box(0.5, 1.4, 0.5), xx, 0.7, zz);
        add(walls, cone(0.38, 0.45, 4), xx, 1.62, zz, Math.PI / 4);
      }
      // arch: segments along a half-ellipse from pier to pier, plus hangers down to the rail
      const segs = 10, rise = 2.3;
      for (let i = 0; i < segs; i++) {
        const t0 = Math.PI * i / segs, t1 = Math.PI * (i + 1) / segs;
        const za = zc - Math.cos(t0) * half, ya = 1.3 + Math.sin(t0) * rise, zb = zc - Math.cos(t1) * half, yb = 1.3 + Math.sin(t1) * rise;
        const len = Math.hypot(zb - za, yb - ya);
        add(walls, box(0.12, len + 0.04, 0.14), xx, (ya + yb) / 2, (za + zb) / 2, 0, Math.atan2(zb - za, yb - ya));
        if (i > 0) add(walls, box(0.04, ya - 0.9, 0.04), xx, (ya + 0.9) / 2, za);
      }
    }
  }
  // sparse harbour clutter by the sea wall (night 3): crates and barrels on the quay edge only
  if (world.isHarbour) {
    for (let x = 6; x < world.E - 6; x += ar.range(14, 26)) {
      const zz = world.E - 0.9;
      if (ar() < 0.5) { add(walls, box(0.9, 0.9, 0.9), x, 0.45, zz, ar.range(-0.3, 0.3)); add(walls, box(0.7, 0.7, 0.7), x + 0.2, 1.25, zz, ar.range(-0.4, 0.4)); }
      else { add(walls, barrel(), x, 0.48, zz); add(walls, barrel(), x + 0.75, 0.48, zz + 0.05); }
    }
  }
}
// a barrel: staves + two hoops
export function barrel() {
  const parts = [cyl(0.34, 0.3, 0.96, 10)];
  const g = parts[0];
  for (const y of [-0.28, 0.28]) { const hp = cyl(0.37, 0.37, 0.06, 10); hp.translate(0, y, 0); parts.push(hp); }
  // merge locally (same attributes)
  const pos = [], nor = [], uv = [];
  for (const p of parts) { pos.push(...p.attributes.position.array); nor.push(...p.attributes.normal.array); uv.push(...p.attributes.uv.array); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  void g;
  return out;
}
