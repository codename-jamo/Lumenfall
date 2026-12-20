import * as THREE from 'three';

// Flat graphic look: colours are authored and output as-is (no sRGB/linear conversion anywhere).
THREE.ColorManagement.enabled = false;

// Seeded RNG (mulberry32). All gameplay randomness goes through one of these.
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  const r = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * r());
  r.sign = () => (r() < 0.5 ? -1 : 1);
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  r.weighted = (weights) => {
    let total = 0;
    for (const k in weights) total += weights[k];
    let x = r() * total;
    for (const k in weights) { x -= weights[k]; if (x <= 0) return k; }
    return Object.keys(weights)[0];
  };
  return r;
}

export function hashSeed(...parts) {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= 0x9e3779b9; h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
export const dist2 = (ax, az, bx, bz) => { const dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; };

export function hexVec3(hex) {
  const c = new THREE.Color(hex);
  return new THREE.Vector3(c.r, c.g, c.b);
}

// Set a constant per-vertex attribute on a geometry (before merging).
export function paint(geom, name, values) {
  const g = geom.index ? geom.toNonIndexed() : geom;
  const n = g.attributes.position.count;
  const size = values.length;
  const arr = new Float32Array(n * size);
  for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) arr[i * size + k] = values[k];
  g.setAttribute(name, new THREE.BufferAttribute(arr, size));
  return g;
}

// Merge non-indexed geometries that share attribute names. Returns {geometry, ranges}.
export function merge(geoms) {
  const list = geoms.map((g) => (g.index ? g.toNonIndexed() : g));
  const names = Object.keys(list[0].attributes).filter((n) => list.every((g) => g.attributes[n]));
  let total = 0;
  const ranges = [];
  for (const g of list) { ranges.push({ start: total, count: g.attributes.position.count }); total += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  for (const n of names) {
    const size = list[0].attributes[n].itemSize;
    const arr = new Float32Array(total * size);
    let o = 0;
    for (const g of list) { arr.set(g.attributes[n].array, o); o += g.attributes[n].array.length; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, size));
  }
  out.computeBoundingSphere();
  return { geometry: out, ranges };
}

// Collects parts, remembers the vertex range of each so attributes can be changed later.
export class PartList {
  constructor() { this.parts = []; }
  add(geom) { this.parts.push(geom); return this.parts.length - 1; }
  build() {
    const { geometry, ranges } = merge(this.parts);
    this.geometry = geometry; this.ranges = ranges;
    return geometry;
  }
  setAttr(name, partIndex, values) {
    const attr = this.geometry.attributes[name];
    const r = this.ranges[partIndex];
    const s = attr.itemSize;
    for (let i = r.start; i < r.start + r.count; i++) for (let k = 0; k < s; k++) attr.array[i * s + k] = values[k];
    attr.needsUpdate = true;
  }
}

// Place a geometry: scale, rotate around Y, translate.
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
export function place(geom, x, y, z, rotY = 0, sx = 1, sy = 1, sz = 1, rotX = 0, rotZ = 0) {
  _e.set(rotX, rotY, rotZ, 'YXZ');
  _q.setFromEuler(_e);
  _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
  geom.applyMatrix4(_m);
  return geom;
}

export function radialTexture(inner = 'rgba(255,240,200,1)', outer = 'rgba(255,180,80,0)', size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.55)'));
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

export function angleWrap(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
