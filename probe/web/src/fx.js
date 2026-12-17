// Particles (embers, burst sparks, smog puffs), halos around lit glass, ground flashes, screen shake.
import * as THREE from 'three';
import { pointsMaterial } from './shaders.js';
import { U } from './shaders.js';
import { makeRng } from './util.js';

class PointPool {
  constructor(n, additive, soft) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 4);
    this.size = new Float32Array(n);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.max = new Float32Array(n);
    this.base = new Float32Array(n * 4);
    this.grav = new Float32Array(n);
    this.s0 = new Float32Array(n);
    this.s1 = new Float32Array(n);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = pointsMaterial(additive, soft);
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
  emit(x, y, z, vx, vy, vz, life, r, g, b, a, size0, size1, grav = 0) {
    const i = this.next; this.next = (this.next + 1) % this.n;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = life; this.max[i] = life; this.base.set([r, g, b, a], i * 4);
    this.s0[i] = size0; this.s1[i] = size1; this.grav[i] = grav;
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.size[i] = 0; continue; }
      this.life[i] -= dt;
      const t = 1 - Math.max(0, this.life[i]) / this.max[i];
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      const fade = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
      this.col[i * 4] = this.base[i * 4]; this.col[i * 4 + 1] = this.base[i * 4 + 1]; this.col[i * 4 + 2] = this.base[i * 4 + 2];
      this.col[i * 4 + 3] = this.base[i * 4 + 3] * Math.max(0, fade);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = true; a.aColor.needsUpdate = true; a.aSize.needsUpdate = true;
  }
  clear() { this.life.fill(0); this.size.fill(0); }
}

export class FX {
  constructor(scene) {
    this.rng = makeRng(777);
    this.glow = new PointPool(700, true, true);
    this.smoke = new PointPool(380, false, true);
    this.halos = new PointPool(160, true, true); // manual: size/colour set each frame
    scene.add(this.glow.points, this.smoke.points, this.halos.points);
    this.flashes = [];
    this.shake = 0;
    this.shakeT = 0;
  }
  setScale(px) { for (const p of [this.glow, this.smoke, this.halos]) p.mat.uniforms.uScale.value = px; }
  reset() { this.glow.clear(); this.smoke.clear(); this.halos.clear(); this.flashes.length = 0; this.shake = 0; }

  ember(x, y, z, dirx = 0, diry = 0, dirz = 0, spread = 1.5, hot = false) {
    const r = this.rng;
    this.glow.emit(x, y, z, dirx + r.range(-spread, spread), diry + r.range(0, spread * 1.2), dirz + r.range(-spread, spread),
      r.range(0.35, 0.8), 1, hot ? 0.9 : r.range(0.45, 0.7), hot ? 0.6 : 0.15, 1, r.range(0.06, 0.12), 0.02, 4);
  }
  sparks(x, y, z, n, hot = false, speed = 4) {
    for (let i = 0; i < n; i++) {
      const r = this.rng; const a = r() * Math.PI * 2, e = r.range(-0.3, 1);
      this.ember(x, y, z, Math.cos(a) * speed * r.range(0.4, 1), e * speed, Math.sin(a) * speed * r.range(0.4, 1), 0.4, hot);
    }
  }
  puff(x, y, z, n = 6, size = 1.4, dark = true, rise = 0.8) {
    for (let i = 0; i < n; i++) {
      const r = this.rng;
      const c = dark ? r.range(0.01, 0.05) : 0.6;
      this.smoke.emit(x + r.range(-0.5, 0.5), y + r.range(0, 0.6), z + r.range(-0.5, 0.5), r.range(-0.4, 0.4), r.range(0.2, rise + 0.4), r.range(-0.4, 0.4),
        r.range(0.9, 1.8), c, c * (dark ? 2.6 : 1), c * (dark ? 2.6 : 1), dark ? 0.75 : 0.35, size * 0.6, size * 1.6, -0.1);
    }
  }
  burst(x, z, radius) {
    this.flashes.push({ x, z, r: 0.3, R: radius, t: 0, T: 0.45 });
    for (let i = 0; i < 40; i++) {
      const r = this.rng; const a = r() * Math.PI * 2;
      const sp = r.range(3, 9);
      this.glow.emit(x, 1 + r.range(-0.3, 0.6), z, Math.cos(a) * sp, r.range(1, 6), Math.sin(a) * sp, r.range(0.3, 0.7), 1, 0.95, 0.8, 1, r.range(0.12, 0.25), 0.03, 9);
    }
    this.glow.emit(x, 1.1, z, 0, 0, 0, 0.25, 1, 0.97, 0.85, 1, radius * 1.6, radius * 2.6, 0);
  }
  addShake(a) { this.shake = Math.min(1.2, this.shake + a); }
  update(dt) {
    this.glow.update(dt); this.smoke.update(dt);
    const H = this.halos; const a = H.points.geometry.attributes;
    a.position.needsUpdate = true; a.aColor.needsUpdate = true; a.aSize.needsUpdate = true;
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.shakeT += dt;
    // ground flashes -> uniform
    const F = U.uFlash.value; F.fill(0);
    this.flashes = this.flashes.filter((f) => (f.t += dt) < f.T);
    this.flashes.slice(-4).forEach((f, i) => {
      const t = f.t / f.T;
      F[i * 4] = f.x; F[i * 4 + 1] = f.z; F[i * 4 + 2] = f.r + (f.R - f.r) * Math.sqrt(t); F[i * 4 + 3] = 1 - t;
    });
  }
  // halos: list of {x,y,z,size,r,g,b,a}
  setHalos(list) {
    const H = this.halos;
    for (let i = 0; i < H.n; i++) {
      const h = list[i];
      if (!h) { H.size[i] = 0; continue; }
      H.pos[i * 3] = h.x; H.pos[i * 3 + 1] = h.y; H.pos[i * 3 + 2] = h.z;
      H.size[i] = h.size;
      H.col[i * 4] = h.r; H.col[i * 4 + 1] = h.g; H.col[i * 4 + 2] = h.b; H.col[i * 4 + 3] = h.a;
    }
  }
  shakeOffset() {
    const s = this.shake * this.shake * 0.22, t = this.shakeT * 40;
    return [Math.sin(t * 1.3) * s, Math.sin(t * 1.7 + 1) * s, Math.sin(t * 1.1 + 2) * s * 0.5];
  }
}
