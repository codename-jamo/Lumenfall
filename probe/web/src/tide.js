// The Tide: a rolling wall of Murk advancing along the route from where you started, slowly speeding up.
import * as THREE from 'three';
import { DATA } from './data.js';
import { U, tideMaterial } from './shaders.js';
import { clamp } from './util.js';

const LAYERS = [
  { off: -0.6, op: 0.95 }, { off: 1.6, op: 0.95 }, { off: 4.5, op: 1.0 }, { off: 9, op: 1.0 }, { off: 16, op: 1.0 },
];

export class Tide {
  constructor(scene) {
    this.group = new THREE.Group();
    this.planes = LAYERS.map((L, i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(56, 18), tideMaterial(i, L.op));
      m.renderOrder = 3 + (LAYERS.length - i);
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    });
    scene.add(this.group);
    this.reset(null, null);
  }
  reset(world, night) {
    this.world = world; this.night = night;
    this.s = night ? night.tide.start : -100;
    this.t = 0; this.speed = 0; this.active = !!night; this.mult = 1;
    this.group.visible = !!night;
  }
  update(G, dt) {
    if (!this.active) return;
    const T = this.night.tide;
    this.t += dt;
    this.speed = Math.min(T.max, T.speed + T.accel * this.t);
    let mult = 1;
    const gap = G.player.s - this.s;
    if (gap > T.catchUpGap) mult *= T.catchUpMult;
    // night 1 while it is still being taught (src/guide.js): the Tide creeps
    if (G.tut && !G.tut.pressure) mult *= DATA.guide.tutorialTideMult;
    // lit street lamps near the front hold it back
    const S = DATA.streetLamps;
    for (const l of this.world.streetLamps) {
      if (l.lit && Math.abs(l.s - this.s) < S.tideSlowRange) { mult *= S.tideSlow; break; }
    }
    if (G.phase === 'stand' || G.phase === 'boss') {
      const cap = this.world.route.L - 14;
      if (this.s >= cap) mult = 0;
    }
    this.mult = mult;
    this.s += this.speed * mult * dt;
    if (G.phase === 'stand' || G.phase === 'boss') this.s = Math.min(this.s, Math.max(this.s - 0.001, this.world.route.L - 14));

    // smog rolling off the front
    const p = this.world.route.sample(Math.max(0, this.s));
    if (G.fx.rng() < dt * 30) {
      const lat = (G.fx.rng() - 0.5) * 10;
      G.fx.puff(p.x + p.nx * lat + p.tx * 0.5, G.fx.rng() * 3, p.z + p.nz * lat + p.tz * 0.5, 1, 2.6, true, 0.6);
    }
  }
  sync(G) {
    if (!this.active) { U.uTide.value.set(0, -1e5, 0, 1); return; }
    const front = this.world.route.sample(this.s);
    U.uTide.value.set(front.x, front.z, front.tx, front.tz);
    const yaw = Math.atan2(front.tx, front.tz);
    LAYERS.forEach((L, i) => {
      const sp = this.world.route.sample(this.s - L.off);
      const m = this.planes[i];
      // the front two layers lean over you and breathe; the bottom edge stays on the ground at the front
      const lean = i < 2 ? 0.18 : 0, sy = i < 2 ? 1 + 0.12 * Math.sin(G.time * 0.35 + i * 1.9) : 1;
      const fwd = 9 * sy * Math.sin(lean);
      m.rotation.order = 'YXZ';
      m.rotation.set(lean, Math.atan2(sp.tx, sp.tz), 0);
      m.scale.set(1, sy, 1);
      m.position.set(sp.x + sp.tx * fwd, -0.5 + 9 * sy * Math.cos(lean), sp.z + sp.tz * fwd);
    });
    void yaw;
    // fog thickens when you are inside
    const depth = clamp((this.s - G.player.s) / 6, 0, 1);
    U.uFogDen.value = DATA.fog.density + (DATA.fog.tideDensity - DATA.fog.density) * depth;
    const fc = U.uFogCol.value;
    const a = new THREE.Color(DATA.palette.fog), b = new THREE.Color(DATA.palette.fogTide);
    fc.set(a.r + (b.r - a.r) * depth, a.g + (b.g - a.g) * depth, a.b + (b.b - a.b) * depth);
  }
  distanceBehind(G) { return G.player.s - this.s; }
}
