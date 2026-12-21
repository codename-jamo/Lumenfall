// v9 rig core: procedural low-poly meshes with a rigid per-vertex bone id (no skinning). See shaders.js RIG_VERT.
//
//   const R = new RigBuilder();
//   const hips = R.bone('hips', null, [0, 0.95, 0]);            // name, parent, pivot (rest space)
//   R.add(R.cyl(0.2, 0.25, 0.5, 8), { bone: hips, at: [0, 1.1, 0], col: 0x1d1611 });
//   const rig = R.build();                                       // { geometry, bones, tris, names }
//   const pose = new Pose(rig);  const mat = allyMaterial(hex, pose.mats);
//   each frame: pose.reset(); pose.rot('hips', 0.1, 0, 0); pose.compute();   // the material sees the new matrices
//
// Bones are rigid: a bone matrix = parent * T(pivot + offset) * R(euler, YXZ) * S(scale) * T(-pivot).
// Parents must be created before children. At most RIG_BONES (16) bones per rig.
import * as THREE from 'three';
import { RIG_BONES } from '../shaders.js';
import { place } from '../geom.js';

export const MAX_BONES = RIG_BONES;
const _c = new THREE.Color();

function toRGB(col) {
  if (Array.isArray(col)) return col;
  _c.set(col);
  return [_c.r, _c.g, _c.b];
}

export class RigBuilder {
  constructor() { this.parts = []; this.bones = []; this.names = {}; }
  bone(name, parent = null, pivot = [0, 0, 0]) {
    if (this.bones.length >= MAX_BONES) throw new Error(`rig: more than ${MAX_BONES} bones`);
    const p = parent === null || parent === undefined ? -1 : typeof parent === 'string' ? this.names[parent] : parent;
    if (p === undefined) throw new Error(`rig: unknown parent ${parent}`);
    const i = this.bones.length;
    this.bones.push({ name, parent: p, pivot: new THREE.Vector3(...pivot) });
    this.names[name] = i;
    return i;
  }
  // add a part. o: { at:[x,y,z], rot:[rx,ry,rz] (YXZ), s: number | [sx,sy,sz], bone: index | name, col: hex | [r,g,b],
  //   glow: aGlow code, wob: number | (v) => weight, p: number | (v) => param }  (v = the placed vertex, a Vector3)
  add(g, o = {}) {
    g = g.index ? g.toNonIndexed() : g;
    const at = o.at || [0, 0, 0], r = o.rot || [0, 0, 0];
    const s = o.s === undefined ? [1, 1, 1] : typeof o.s === 'number' ? [o.s, o.s, o.s] : o.s;
    place(g, at[0], at[1], at[2], r[1], s[0], s[1], s[2], r[0], r[2]);
    if (o.flipNormals) { const n = g.attributes.normal.array; for (let i = 0; i < n.length; i++) n[i] = -n[i]; }
    const n = g.attributes.position.count, pos = g.attributes.position;
    const rgb = toRGB(o.col === undefined ? 0x111111 : o.col);
    const col = new Float32Array(n * 3), glow = new Float32Array(n), rig = new Float32Array(n * 3);
    const bone = o.bone === undefined ? 0 : typeof o.bone === 'string' ? this.names[o.bone] : o.bone;
    if (bone === undefined) throw new Error(`rig: unknown bone ${o.bone}`);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      col[i * 3] = rgb[0]; col[i * 3 + 1] = rgb[1]; col[i * 3 + 2] = rgb[2];
      glow[i] = o.glow || 0;
      v.fromBufferAttribute(pos, i);
      rig[i * 3] = bone;
      rig[i * 3 + 1] = typeof o.wob === 'function' ? o.wob(v) : o.wob || 0;
      rig[i * 3 + 2] = typeof o.p === 'function' ? o.p(v) : o.p || 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));
    g.setAttribute('aRig', new THREE.BufferAttribute(rig, 3));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'aGlow', 'aRig'].includes(k)) g.deleteAttribute(k);
    this.parts.push(g);
    return g;
  }
  // add a mesh baked in Blender (probe/tools/models/blender/, e.g. gloamMesh.js). Its bone names must exist here.
  baked(d) {
    const raw = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
    const P = new Int16Array(raw(d.pos).buffer), N = new Int8Array(raw(d.nrm).buffer), C = raw(d.col), Gl = raw(d.glow), Bn = raw(d.bone);
    const map = d.bones.map((nm) => { const i = this.names[nm]; if (i === undefined) throw new Error(`rig: baked mesh bone ${nm} missing`); return i; });
    const n = Gl.length;
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), glow = new Float32Array(n), rig = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) { pos[i] = P[i] / 1000; nrm[i] = N[i] / 127; col[i] = C[i] / 255; }
    for (let i = 0; i < n; i++) { glow[i] = Gl[i] / 10; rig[i * 3] = map[Bn[i]]; }
    if (d.aux) {   // optional int16 pairs: smoke sway weight (aRig.y) and free parameter (aRig.z), both / 1000
      const A = new Int16Array(raw(d.aux).buffer);
      for (let i = 0; i < n; i++) { rig[i * 3 + 1] = A[i * 2] / 1000; rig[i * 3 + 2] = A[i * 2 + 1] / 1000; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));
    g.setAttribute('aRig', new THREE.BufferAttribute(rig, 3));
    this.parts.push(g);
    return g;
  }
  build() {
    const names = ['position', 'normal', 'color', 'aGlow', 'aRig'];
    let total = 0;
    for (const g of this.parts) total += g.attributes.position.count;
    const out = new THREE.BufferGeometry();
    for (const nm of names) {
      const size = this.parts[0].attributes[nm].itemSize, arr = new Float32Array(total * size);
      let o = 0;
      for (const g of this.parts) { arr.set(g.attributes[nm].array, o); o += g.attributes[nm].array.length; }
      out.setAttribute(nm, new THREE.BufferAttribute(arr, size));
    }
    out.computeBoundingSphere();
    out.boundingSphere.radius *= 1.6; // poses move parts outside the rest pose
    return { geometry: out, bones: this.bones, names: this.names, tris: total / 3 };
  }

  // ---- low-poly primitives (all non-indexed, flat-ish shading)
  cyl(rt, rb, h, seg = 8, open = false) { return new THREE.CylinderGeometry(rt, rb, h, seg, 1, open).toNonIndexed(); }
  box(w, h, d) { return new THREE.BoxGeometry(w, h, d).toNonIndexed(); }
  ball(r, ws = 8, hs = 6) { return new THREE.SphereGeometry(r, ws, hs).toNonIndexed(); }
  cone(r, h, seg = 6, open = false) { return new THREE.ConeGeometry(r, h, seg, 1, open).toNonIndexed(); }
  torus(R, r, rs = 4, ts = 12, arc = Math.PI * 2) { return new THREE.TorusGeometry(R, r, rs, ts, arc).toNonIndexed(); }
  oct(r) { return new THREE.OctahedronGeometry(r); }
  // lathe: profile [[r, y], ...] bottom to top, around Y
  lathe(pts, seg = 8, phi0 = 0, phi = Math.PI * 2) {
    const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(1e-4, r), y)), seg, phi0, phi);
    return g.toNonIndexed();
  }
  // a cylinder from point a to point b (rest space), radius ra at a and rb at b. Pass to add() without `at`.
  limb(a, b, ra, rb, seg = 6) {
    const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), d = Bv.clone().sub(A), len = d.length();
    const g = new THREE.CylinderGeometry(rb, ra, len, seg, 1).toNonIndexed();
    g.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    g.applyMatrix4(new THREE.Matrix4().compose(A, q, new THREE.Vector3(1, 1, 1)));
    return g;
  }
  // a flat tapered strip hanging down -y from the origin (smoke ribbons, coat tails, scarf). w0 top width, w1 tip width.
  // bend: z offset at the tip (a curve). twist: radians over the length.
  ribbon(len, w0, w1, segs = 5, bend = 0, twist = 0) {
    const pos = [], nrm = [];
    const pt = (i, side) => {
      const t = i / segs, w = (w0 + (w1 - w0) * t) / 2, a = twist * t;
      const x = Math.cos(a) * w * side, z = Math.sin(a) * w * side + bend * t * t;
      return [x, -len * t, z];
    };
    for (let i = 0; i < segs; i++) {
      const a = pt(i, -1), b = pt(i, 1), c = pt(i + 1, 1), d = pt(i + 1, -1);
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      for (let k = 0; k < 6; k++) nrm.push(0, 0, 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.computeVertexNormals();
    return g;
  }
}

const _inv = new THREE.Matrix4(), _id = new THREE.Matrix4(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _q2 = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
export class Pose {
  constructor(rig, mats) {
    this.rig = rig; this.n = rig.bones.length; this.names = rig.names;
    this.rotA = new Float32Array(this.n * 3); this.offA = new Float32Array(this.n * 3); this.sclA = new Float32Array(this.n * 3);
    this.mats = mats || Array.from({ length: MAX_BONES }, () => new THREE.Matrix4());
    this.reset();
  }
  idx(b) { return typeof b === 'string' ? this.names[b] : b; }
  reset() { this.rotA.fill(0); this.offA.fill(0); this.sclA.fill(1); return this; }
  // accumulate a rotation (radians, applied in YXZ order), an offset (rest space units), a scale
  rot(b, x = 0, y = 0, z = 0) { const i = this.idx(b) * 3; if (i >= 0) { this.rotA[i] += x; this.rotA[i + 1] += y; this.rotA[i + 2] += z; } return this; }
  off(b, x = 0, y = 0, z = 0) { const i = this.idx(b) * 3; if (i >= 0) { this.offA[i] += x; this.offA[i + 1] += y; this.offA[i + 2] += z; } return this; }
  scl(b, x = 1, y = x, z = x) { const i = this.idx(b) * 3; if (i >= 0) { this.sclA[i] *= x; this.sclA[i + 1] *= y; this.sclA[i + 2] *= z; } return this; }
  compute() {
    const B = this.rig.bones;
    for (let i = 0; i < this.n; i++) {
      const pv = B[i].pivot, k = i * 3;
      _e.set(this.rotA[k], this.rotA[k + 1], this.rotA[k + 2], 'YXZ'); _q.setFromEuler(_e);
      _p.set(pv.x + this.offA[k], pv.y + this.offA[k + 1], pv.z + this.offA[k + 2]);
      _s.set(this.sclA[k], this.sclA[k + 1], this.sclA[k + 2]);
      _m.compose(_p, _q, _s);
      _t.makeTranslation(-pv.x, -pv.y, -pv.z);
      _m.multiply(_t);
      const M = this.mats[i];
      if (B[i].parent >= 0) M.multiplyMatrices(this.mats[B[i].parent], _m); else M.copy(_m);
    }
    return this;
  }
  // aim bone b so that its rest-space point `tip` lands on `target` (mesh-local space). The parent must be computed
  // (call compute() first; this recomputes). slide: also translate along the new direction to reach it exactly.
  aim(b, tip, target, slide = false, weight = 1) {
    const i = this.idx(b), bone = this.rig.bones[i], pv = bone.pivot;
    const inv = _inv.copy(bone.parent >= 0 ? this.mats[bone.parent] : _id).invert();
    const tp = _a.copy(target).applyMatrix4(inv);                 // target in the parent's rest space
    const rest = _b.set(tip[0] - pv.x, tip[1] - pv.y, tip[2] - pv.z);
    const want = _d.copy(tp).sub(pv);
    const len = rest.length();
    _q2.setFromUnitVectors(rest.clone().normalize(), want.clone().normalize());
    if (weight < 1) _q2.slerp(_qi, 1 - weight);
    _e.setFromQuaternion(_q2, 'YXZ');
    const k = i * 3;
    this.rotA[k] = _e.x; this.rotA[k + 1] = _e.y; this.rotA[k + 2] = _e.z;
    if (slide) {
      const dir = _b.copy(want).normalize();
      const o = _a.copy(want).sub(dir.multiplyScalar(len)).multiplyScalar(weight);   // (target - pivot) - dir * len
      this.offA[k] = o.x; this.offA[k + 1] = o.y; this.offA[k + 2] = o.z;
    }
    return this.compute();
  }
  // a rest-space point carried by bone b, in the mesh's local space (call after compute)
  point(b, x, y, z, out = new THREE.Vector3()) { return out.set(x, y, z).applyMatrix4(this.mats[this.idx(b)]); }
}

// small animation helpers
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smooth01 = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
export const approach = (cur, target, rate, dt) => cur + (target - cur) * Math.min(1, rate * dt);
