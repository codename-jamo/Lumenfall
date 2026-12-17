// Surges: every ~90-120 s a wave of Murk rolls out of the dark toward your frontier (the connected lamps furthest from
// the Hearth). Announced DATA.surge.warn s early: a horn, a marker at the screen edge pointing at it, and a teal swell of
// smog rising over the rooftops where it starts. The smog wall (the old Tide's look) rolls toward the target lamp and the
// wave walks behind it. Surge Murk that reach the lamp snuff it (src/enemies.js); cutting the chain does the rest.
import * as THREE from 'three';
import { DATA } from './data.js';
import { tideMaterial } from './shaders.js';
import { fieldTo, cellX, cellZ, pathDist } from './nav.js';
import { reclaimedAt } from './chain.js';
import { spawnEnemy } from './enemies.js';

const LAYERS = [{ off: -0.6, op: 0.95 }, { off: 1.6, op: 0.95 }, { off: 4.5, op: 1.0 }, { off: 9, op: 1.0 }, { off: 16, op: 1.0 }];

export class Surges {
  constructor(scene) {
    this.group = new THREE.Group();
    this.mats = [];
    this.planes = LAYERS.map((L, i) => {
      const mat = tideMaterial(i, L.op); this.mats.push(mat);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(40, 18), mat);
      m.renderOrder = 3 + (LAYERS.length - i);
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    });
    this.group.visible = false;
    scene.add(this.group);
    this.reset(null);
  }
  reset(night) {
    this.night = night;
    this.nextT = night ? night.surges.first : 1e9;
    this.cur = null;          // the surge being announced / rolling
    this.count = 0;
    this.intensity = 0;       // 0..1 for sound + fog
    this.group.visible = false;
  }
  // QA + tutorial: announce one now
  force(G) { if (!this.cur) this.nextT = Math.min(this.nextT, DATA.surge.warn); void G; }

  update(G, dt) {
    if (!this.night) return;
    const SD = DATA.surge;
    if (G.phase === 'walk' && !this.cur) {
      const held = G.tut && !G.tut.surgeOk;
      if (!held) this.nextT -= dt;
      else this.nextT = Math.max(this.nextT, SD.warn + 0.5);
      if (this.nextT <= SD.warn) this.announce(G);
    }
    const s = this.cur;
    if (s) {
      s.t += dt;
      if (s.phase === 'warn' && s.t >= SD.warn) this.release(G, s);
      if (s.phase === 'roll') {
        s.front = Math.min(s.len, s.front + SD.speed * dt);
        const alive = s.foes.filter((e) => !e.dead).length;
        if ((alive === 0 && s.t > SD.warn + 3) || s.t > SD.warn + 45) this.finish(G, s);
      }
      // smog rolling off the front
      const fx = s.ox + s.dx * s.front, fz = s.oz + s.dz * s.front;
      if (G.fx.rng() < dt * 24 && s.alpha > 0.2) {
        const lat = (G.fx.rng() - 0.5) * 16;
        G.fx.puff(fx - s.dz * lat, G.fx.rng() * 3, fz + s.dx * lat, 1, 2.6, true, 0.6);
      }
      const want = s.phase === 'warn' ? Math.min(1, s.t / 2) : s.front >= s.len - 0.5 || s.t > SD.warn + 14 ? 0 : 1;
      s.alpha += (want - s.alpha) * Math.min(1, dt * 1.5);
    }
    // intensity: how close the current surge is to you (choir, fog)
    let k = 0;
    if (s) {
      const fx = s.ox + s.dx * s.front, fz = s.oz + s.dz * s.front;
      const d = Math.hypot(fx - G.player.x, fz - G.player.z);
      k = Math.max(0, 1 - d / 45) * s.alpha;
      if (s.phase === 'warn') k = Math.max(k, 0.35 * s.alpha);
    }
    this.intensity += (k - this.intensity) * Math.min(1, dt * 2);
  }

  pickTarget(G) {
    const fr = G.chain.frontier;
    if (!fr.length) return { obj: G.world.hearth, x: G.world.hearth.x, z: G.world.hearth.z, kind: 'hearth' };
    const k = Math.min(3, fr.length), nd = fr[Math.floor(G.rng() * k)];
    return { obj: nd.obj, x: nd.x, z: nd.z, kind: nd.kind };
  }

  announce(G) {
    const W = G.world, nav = W.nav, SD = DATA.surge, H = W.hearth;
    const tgt = this.pickTarget(G);
    const dist = fieldTo(nav, tgt.x, tgt.z, G.time, 0);
    // origin: a dark, reachable spot originMin-originMax m (on foot) from the target, preferably deeper than it
    let best = null, bs = -Infinity;
    const awayX = tgt.x - H.x, awayZ = tgt.z - H.z, al = Math.hypot(awayX, awayZ) || 1;
    for (let k = 0; k < 500; k++) {
      const c = Math.floor(G.rng() * dist.length);
      const d = dist[c];
      if (d === 65535 || d < SD.originMin || d > SD.originMax) continue;
      const x = cellX(nav, c), z = cellZ(nav, c);
      if (reclaimedAt(G, x, z)) continue;
      if (Math.hypot(x - G.player.x, z - G.player.z) < 14) continue;
      const score = ((x - tgt.x) * awayX + (z - tgt.z) * awayZ) / al / 40 + G.rng() * 0.6;
      if (score > bs) { bs = score; best = { x, z }; }
    }
    if (!best) { this.nextT = 20; return; }
    const dx = tgt.x - best.x, dz = tgt.z - best.z, len = Math.hypot(dx, dz) || 1;
    this.cur = { phase: 'warn', t: 0, ox: best.x, oz: best.z, dx: dx / len, dz: dz / len, len: Math.max(0, len - 7), front: 0, alpha: 0,
      target: tgt, foes: [], n: this.night.surges.size + this.night.surges.grow * this.count };
    this.nextT = 1e9;
    this.group.visible = true;
    G.audio.surgeWarn && G.audio.surgeWarn();
    G.ui.caption(DATA.guide.captions.surge, 'cap:surge');
    G.ui.toast('A surge is coming!', 'bad');
    G.stats.surges = (G.stats.surges || 0) + 1;
  }

  release(G, s) {
    s.phase = 'roll'; s.t = DATA.surge.warn;
    const N = this.night, nav = G.world.nav;
    const dist = fieldTo(nav, s.target.x, s.target.z, G.time, 0);
    for (let i = 0; i < s.n; i++) {
      const type = G.rng.weighted(N.surges.weights);
      const lat = (i - (s.n - 1) / 2) * 1.4, back = G.rng.range(0, 4);
      let x = s.ox - s.dz * lat - s.dx * back, z = s.oz + s.dx * lat - s.dz * back;
      if (!isFinite(pathDist(nav, dist, x, z))) { x = s.ox; z = s.oz; }
      const e = spawnEnemy(G, type, x, z);
      e.surge = s; e.goal = s.target.obj; e.rise = 0.3 + 0.05 * i;
      s.foes.push(e);
    }
    G.audio.growl && G.audio.growl(true);
  }

  finish(G, s) {
    this.cur = null; this.count++;
    const ev = this.night.surges.every;
    this.nextT = ev[0] + G.rng() * (ev[1] - ev[0]);
    if (G.tut) G.tut.surgeDone = true;
    for (const e of s.foes) if (!e.dead) { e.surge = null; e.goal = null; }
  }

  // marker for the UI: where it comes from, and whether it is still a warning
  marker() {
    const s = this.cur; if (!s) return null;
    return { x: s.ox + s.dx * s.front, z: s.oz + s.dz * s.front, warn: s.phase === 'warn', t: Math.max(0, DATA.surge.warn - s.t), tx: s.target.x, tz: s.target.z };
  }

  sync(G) {
    const s = this.cur;
    if (!s || s.alpha < 0.01) { this.group.visible = false; return; }
    this.group.visible = true;
    const yaw = Math.atan2(s.dx, s.dz);
    const rise = s.phase === 'warn' ? 0.35 + 0.65 * Math.min(1, s.t / DATA.surge.warn) : 1;
    LAYERS.forEach((L, i) => {
      const m = this.planes[i];
      const f = s.front - L.off;
      const lean = i < 2 ? 0.18 : 0, sy = (i < 2 ? 1 + 0.12 * Math.sin(G.time * 0.35 + i * 1.9) : 1) * rise;
      const fwd = 9 * sy * Math.sin(lean);
      m.rotation.order = 'YXZ';
      m.rotation.set(lean, yaw, 0);
      m.scale.set(1, sy, 1);
      m.position.set(s.ox + s.dx * (f + fwd), -0.5 + 9 * sy * Math.cos(lean), s.oz + s.dz * (f + fwd));
      this.mats[i].uniforms.uOpacity.value = LAYERS[i].op * s.alpha;
    });
  }
}
