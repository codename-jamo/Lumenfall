// Art pass (art3): house dressing. Rooflines, chimneys (with smoke anchors), window trim, door + door lantern.
// Pure geometry builders: every part goes into the caller's merged `walls` list (wall shader) or comes back as a glass
// geometry for the caller's glass PartList. Nothing here touches footprints, collision or gameplay state, and none of it
// draws from the district rng except where noted (buildRoof consumes exactly what the old inline code consumed, so the
// rest of buildMeshes sees the same random stream).
import * as THREE from 'three';
import { makeRng, hashSeed } from '../core/math.js';
import { place } from './geom.js';

export function box(w, h, d) { return new THREE.BoxGeometry(w, h, d).toNonIndexed(); }
function cyl(rt, rb, h, seg = 8, open = false) { return new THREE.CylinderGeometry(rt, rb, h, seg, 1, open).toNonIndexed(); }
// a box with only its front (+z), top and bottom faces (18 verts): trims flush on a wall, sides too small to matter
export function slab(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  const out = new THREE.BufferGeometry();
  for (const n of ['position', 'normal', 'uv']) {
    const a = g.attributes[n], k = a.itemSize, arr = new Float32Array(18 * k);
    [2, 3, 4].forEach((f, i) => arr.set(a.array.subarray(f * 6 * k, f * 6 * k + 6 * k), i * 6 * k));
    out.setAttribute(n, new THREE.BufferAttribute(arr, k));
  }
  return out;
}
// prism along local x, ridge at top, spanning depth d (local z) (same as world.js gable)
export function gable(w, d, rh) {
  const hw = w / 2, hd = d / 2;
  const v = [
    -hw, 0, -hd, -hw, 0, hd, -hw, rh, 0,
    hw, 0, hd, hw, 0, -hd, hw, rh, 0,
    -hw, 0, hd, hw, 0, hd, hw, rh, 0, -hw, 0, hd, hw, rh, 0, -hw, rh, 0,
    hw, 0, -hd, -hw, 0, -hd, -hw, rh, 0, hw, 0, -hd, -hw, rh, 0, hw, rh, 0,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((v.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}
// a box whose top face is shrunk (mansard / hip / tapered lamp glass); keeps per-face uvs
export function taperBox(w, h, d, topX, topZ = topX) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * topX); p.setZ(i, p.getZ(i) * topZ); }
  g.computeVertexNormals();
  return g;
}

// building-local (lx, y, lz) -> world, then push
function put(walls, g, b, lx, y, lz, rotExtra = 0) {
  const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
  place(g, b.x + lx * cs + lz * sn, y, b.z - lx * sn + lz * cs, b.rot + rotExtra);
  walls.push(g);
  return g;
}
function artRng(b, salt) { return makeRng(hashSeed('art3', salt, Math.round(b.x * 10), Math.round(b.z * 10))); }

// one chimney stack: brick body, a cap slab and 1-3 clay pots. Returns the smoke anchor (world xyz) of the top.
function chimney(walls, b, lx, lz, base, top, ar) {
  const cw = ar.range(0.6, 0.95), cd = ar.range(0.55, 0.75), hgt = top - base;
  put(walls, box(cw, hgt, cd), b, lx, base + hgt / 2, lz);
  put(walls, box(cw + 0.22, 0.16, cd + 0.22), b, lx, top + 0.02, lz);
  const pots = cw > 0.8 ? ar.int(2, 3) : ar.int(1, 2);
  for (let i = 0; i < pots; i++) {
    const px = (pots === 1 ? 0 : (i / (pots - 1) - 0.5) * (cw - 0.3));
    put(walls, cyl(0.1, 0.13, 0.42, 5, true), b, lx + px, top + 0.31, lz);
  }
  const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
  return { x: b.x + lx * cs + lz * sn, y: top + 0.55, z: b.z - lx * sn + lz * cs };
}

// Roof + chimneys for one building. Consumes the district rng exactly like the old inline code:
//   gable -> rng.range(2.2, 3.6); then per chimney rng.range(...) x2. Variety comes from a per-building art rng.
// deco.smoke collects chimney tops (with a weight) for the smoke plumes.
export function buildRoof(b, rng, walls, deco) {
  const { w, d, h } = b;
  const ar = artRng(b, 'roof');
  const back = b.kind === 'back';
  let ridge = 0;            // roof height above h at the centre (for chimney height)
  let ridgeAlongZ = false;  // cross gable: the ridge runs front-to-back
  if (b.roof === 'gable') {
    const rh = rng.range(2.2, 3.6);
    ridge = rh;
    const v = ar();
    if (!back && w < d + 0.5 && v < 0.42) {
      // front-facing gable: the townhouse silhouette, gable end to the street, with a bargeboard trim
      ridgeAlongZ = true;
      const rh2 = Math.min(rh + 0.6, w * 0.62);
      ridge = rh2;
      put(walls, gable(d + 0.6, w + 0.45, rh2), b, 0, h, 0, Math.PI / 2);
      put(walls, box(w + 0.5, 0.22, 0.25), b, 0, h + 0.05, d / 2 + 0.2);   // eaves board across the front
      // a round attic window frame in the gable end (wall-coloured ring reads as a silhouette detail)
      if (rh2 > 2.4) { const o = new THREE.TorusGeometry(0.42, 0.09, 3, 8).toNonIndexed(); put(walls, o, b, 0, h + rh2 * 0.42, d / 2 + 0.32); }
    } else {
      const ov = back ? 0.3 : ar.range(0.35, 0.6);
      put(walls, gable(w + ov, d + 0.9, rh), b, 0, h, 0);
      if (!back && w > 6.2 && v < 0.78) {
        // a dormer on the front slope: small box + its own little gable, facing the street
        const dw = ar.range(1.3, 1.8), dx = ar.range(-w / 2 + 1.4, w / 2 - 1.4), dz = d / 4 + 0.1;
        const yb = h + rh * (1 - dz / (d / 2 + 0.45)) - 0.25;
        put(walls, box(dw, 1.15, 1.3), b, dx, yb + 0.5, dz);
        put(walls, gable(1.3 + 0.3, dw + 0.3, 0.7), b, dx, yb + 1.07, dz, Math.PI / 2);
      }
      // ridge cap: a thin raised spine
      put(walls, box(w + ov + 0.1, 0.14, 0.24), b, 0, h + rh + 0.02, 0);
    }
  } else {
    const v = ar();
    if (!back && v < 0.5) {
      // mansard: steep tapered storey + a low cap
      const mh = ar.range(1.6, 2.4);
      put(walls, taperBox(w + 0.35, mh, d + 0.35, 0.78, 0.7), b, 0, h + mh / 2, 0);
      put(walls, box(w * 0.8, 0.18, d * 0.72), b, 0, h + mh + 0.09, 0);
      put(walls, box(w + 0.5, 0.18, d + 0.5), b, 0, h + 0.09, 0);   // cornice
      ridge = mh;
    } else {
      put(walls, box(w + 0.3, 0.6, d + 0.3), b, 0, h + 0.3, 0);        // parapet (as before)
      put(walls, box(w + 0.55, 0.16, d + 0.55), b, 0, h + 0.66, 0);    // coping
      ridge = 0.6;
      if (back && ar() < 0.45) {
        // water tank on stilts / a small tower: breaks the ring's flat skyline
        if (ar() < 0.6) {
          const tx = ar.range(-w / 4, w / 4), tz = ar.range(-d / 4, d / 4);
          for (const [ox, oz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) put(walls, box(0.14, 1.8, 0.14), b, tx + ox, h + 1.5, tz + oz);
          put(walls, cyl(1.15, 1.15, 1.8, 8), b, tx, h + 3.3, tz);
          put(walls, new THREE.ConeGeometry(1.3, 0.8, 8).toNonIndexed(), b, tx, h + 4.6, tz);
        } else {
          const th = ar.range(4, 7), tw = ar.range(2.2, 3.0);
          put(walls, box(tw, th, tw), b, ar.range(-w / 4, w / 4), h + th / 2, 0);
          put(walls, new THREE.ConeGeometry(tw * 0.85, 2.6, 4).toNonIndexed(), b, 0, h + th + 1.3, 0, Math.PI / 4);
        }
      } else if (!back && ar() < 0.35) {
        // skylight / roof hatch
        put(walls, taperBox(1.6, 0.6, 1.2, 0.7), b, ar.range(-w / 4, w / 4), h + 0.9, ar.range(-d / 5, d / 5));
      }
    }
  }
  // chimneys: same draws as before; savable houses always get at least one (it smokes: a home that is still alive)
  let n = b.chimneys;
  const extra = b.savable && n === 0 ? 1 : 0;
  for (let c = 0; c < n + extra; c++) {
    let lx, lz;
    if (c < n) { lx = rng.range(-w / 2 + 0.8, w / 2 - 0.8); lz = rng.range(-d / 4, d / 4); } else { lx = ar.range(-w / 2 + 1, w / 2 - 1); lz = ar.range(-d / 5, d / 5); }
    if (ridgeAlongZ) { lx *= 0.35; }      // keep it near the ridge on a front gable
    const top = h + ridge + ar.range(0.9, 1.9) + (back ? ar.range(0, 2.5) : 0);
    const a = chimney(walls, b, lx, lz, h - 0.2, top, ar);
    if (deco) deco.smoke.push({ ...a, k: b.savable ? 1 : back ? 0.5 : 0.35, home: !!b.savable, r: ar() });
  }
}

// window trim: a sill under and a lintel over a window quad (building-local centre lx, y, plane lz; pane height hh)
export function windowTrim(walls, b, lx, y, lz, hh) {
  if (b.kind !== 'main') return;
  put(walls, slab(1.2, 0.1, 0.2), b, lx, y - hh / 2 - 0.05, lz + 0.06);
  put(walls, slab(1.15, 0.14, 0.12), b, lx, y + hh / 2 + 0.07, lz + 0.03);
}
// per-pane variation for the glass shader: an integer offset on uv.x (the shader reads fract(uv) for shading and
// floor(uv.x) as a pane id), so each window can glow a little differently without a new attribute
export function paneId(q, b, n) {
  const k = 1 + ((hashSeed('pane', Math.round(b.x * 7), Math.round(b.z * 7), n) >>> 0) % 13);
  const uv = q.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) + k);
  return q;
}

// door dressing + the door lantern. Returns the lantern GLASS geometry, already placed (the caller merges it into the
// house's glass part, exactly as the old 0.32 x 0.45 box). lx/lz/ly: the lantern's building-local position.
export function doorLantern(walls, b, frontGround, lx = 1.0, lz = frontGround + 0.25, ly = 2.45) {
  // door frame: posts + lintel + a small canopy and a stone step
  put(walls, box(0.16, 2.5, 0.16), b, -0.72, 1.25, frontGround + 0.06);
  put(walls, box(0.16, 2.5, 0.16), b, 0.72, 1.25, frontGround + 0.06);
  put(walls, box(1.7, 0.2, 0.2), b, 0, 2.42, frontGround + 0.08);
  const can = box(1.9, 0.1, 0.75); put(walls, can, b, 0, 2.72, frontGround + 0.36);
  for (const s of [-1, 1]) { const br = box(0.06, 0.06, 0.6); put(walls, br, b, s * 0.8, 2.55, frontGround + 0.3); }
  put(walls, box(1.8, 0.12, 0.5), b, 0, 0.06, frontGround + 0.25);
  // lantern: wall bracket (scroll arm), a cap, a finial and a bottom plate. The glass is taller than before.
  put(walls, box(0.06, 0.06, lz - frontGround + 0.05), b, lx, ly + 0.42, (frontGround + lz) / 2);
  put(walls, box(0.05, 0.38, 0.05), b, lx, ly + 0.22, frontGround + 0.03);
  put(walls, new THREE.ConeGeometry(0.3, 0.24, 4).toNonIndexed(), b, lx, ly + 0.4, lz, Math.PI / 4);
  put(walls, new THREE.OctahedronGeometry(0.06), b, lx, ly + 0.55, lz);
  put(walls, box(0.3, 0.06, 0.3), b, lx, ly - 0.3, lz);
  put(walls, new THREE.ConeGeometry(0.08, 0.14, 4).toNonIndexed().rotateX(Math.PI), b, lx, ly - 0.4, lz, Math.PI / 4);
  const g = taperBox(0.34, 0.52, 0.34, 1.18);
  const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
  place(g, b.x + lx * cs + lz * sn, ly, b.z - lx * sn + lz * cs, b.rot);
  return g;
}
