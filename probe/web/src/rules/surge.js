// Surges: every ~90-120 s a wave of Murk rolls out of the dark toward your frontier (the connected lamps furthest from
// the Hearth). Announced DATA.surge.warn s early: a horn, a marker at the screen edge pointing at it, and a teal swell of
// smog rising over the rooftops where it starts. The smog wall (the old Tide's look) rolls toward the target lamp and the
// wave walks behind it. Surge Murk that reach the lamp snuff it (src/enemies.js); cutting the chain does the rest.
import * as THREE from 'three';
import { DATA } from '../core/data.js';
import { tideMaterial } from '../view/shaders.js';
import { fieldTo, cellX, cellZ, pathDist } from './nav.js';
import { reclaimedAt } from './chain.js';
import { spawnEnemy } from './enemies/index.js';
import { snufferScale } from './run.js';
import { tnum } from './cards.js';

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
    this.hush = false;        // v8 staging: the silence before the horn (audio reads it)
    this.quietUntil = -1;     // v8: no roaming spawns until G.time passes this (after a surge is spent)
    this.drag = 0;            // v8 anti-drag step (0 = none): surges grow the longer the night runs
    this.flickT = 0;
  }
  // v8 anti-drag: the step for a night time (0 before DATA.surge.dragAfter)
  dragStep(t) { const SD = DATA.surge; return t < SD.dragAfter ? 0 : Math.min(SD.dragMax, 1 + Math.floor((t - SD.dragAfter) / SD.dragEvery)); }
  quiet(G) { return G.time < this.quietUntil; }
  // v8.7 Linesman's Map (TEAM): the warning comes a few seconds earlier
  warnTime(G) { return DATA.surge.warn + (tnum(G, 'linesman', 'warn') || 0); }
  // QA + tutorial: announce one now
  force(G) { if (!this.cur) this.nextT = Math.min(this.nextT, DATA.surge.warn); void G; }

  update(G, dt) {
    this.G = G;
    if (!this.night) return;
    const SD = DATA.surge;
    // anti-drag: a night that runs long grows its surges a step every dragEvery s (caption the first time)
    const dg = this.dragStep(G.nightStats.time || 0);
    if (dg > this.drag) {
      if (this.drag === 0 && G.phase === 'walk') { G.ui.caption(DATA.hints.drag, 'cap:drag'); G.ui.toast('The night drags on: the surges grow', 'bad'); }
      this.drag = dg;
      if (!this.cur && this.nextT < 1e8) this.nextT = Math.min(this.nextT, Math.max(SD.warn + SD.hush + 1, this.gap(G) * 0.5));
    }
    this.hush = false;
    const WT = this.warnTime(G);
    if (G.phase === 'walk' && !this.cur) {
      const held = G.tut && !G.tut.surgeOk;
      if (!held) this.nextT -= dt;
      else this.nextT = Math.max(this.nextT, WT + 0.5);
      // the hush: ambience cuts out a few seconds before the horn
      this.hush = this.nextT <= WT + SD.hush && !held;
      if (this.nextT <= WT) this.announce(G);
    }
    const s = this.cur;
    if (s) {
      s.t += dt;
      if (s.phase === 'warn' && s.t >= (s.warn || SD.warn)) this.release(G, s);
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
      this.drawTarget(G, s);
      if (s.phase === 'warn') this.flicker(G, s, dt);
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

  // the telegraph: which light (and its links) this surge will hit. A pulsing teal ring + pillar on the lamp, its links
  // pulsing teal. Strong during the warning, faint while the wave rolls, gone once the lamp is out.
  drawTarget(G, s) {
    const o = s.target.obj;
    if (s.target.kind === 'hearth' || o.lit === false || (o.kind === 'planted' && !G.lamps.includes(o))) return;
    const fx = G.fx, warn = s.phase === 'warn', p = 0.5 + 0.5 * Math.sin(G.time * (warn ? 9 : 5));
    const a = warn ? 0.6 + 0.4 * p : 0.35 + 0.2 * p;
    const x = s.target.x, z = s.target.z, y = s.target.y || 3;
    fx.groundArc(x, z, 1.4 + 0.5 * p, G.time * 1.5, Math.PI, 0.3, 0.37, 0.95, 0.88, a, 10, 0.07);
    fx.groundArc(x, z, 2.6 + 0.6 * (1 - p), -G.time, Math.PI, 0.16, 0.37, 0.95, 0.88, a * 0.6, 16, 0.07);
    if (warn) fx.dashLine(x, 0.1, z, x, y + 3.5, z, 0.24, 0.45, 1, 0.92, a, 0.5, -G.time * 4, false);
    for (const L of G.chain.links) {
      if (!L[2] || (L[0].obj !== o && L[1].obj !== o)) continue;
      fx.dashLine(L[0].x, 0.065, L[0].z, L[1].x, 0.065, L[1].z, 0.28, 0.37, 0.95, 0.88, a * 0.9, 0.3, G.time * 3, true);
    }
  }

  // v8 staging: during the warning the lights flicker in a wave along the chain from its root toward the target lamp
  // (each light dips as the wave passes: chain.js flareOf reads dipAt). Host and co-op client both run it (the client has
  // the chain's BFS parents too).
  flicker(G, s, dt) {
    this.flickT -= dt;
    if (this.flickT > 0) return;
    const SD = DATA.surge;
    this.flickT = SD.flickerEvery;
    const o = s.target.obj, nodes = G.chain.nodes;
    let nd = nodes.find((n) => n.obj === o);
    if (!nd) return;
    const path = [];
    for (let k = 0; nd && k < 200; k++) { path.push(nd); if (nd.root || nd.parent < 0) break; nd = nodes[nd.parent]; }
    path.reverse();
    path.forEach((n, i) => { if (n.kind !== 'hearth' && n.kind !== 'beacon') n.obj.dipAt = G.time + i * SD.flickerHop; });
    G.surge.lastFlicker = { t: G.time, n: path.length };
  }

  // the gap until the next surge, shrunk by the anti-drag step
  gap(G) {
    const SD = DATA.surge, ev = this.night.surges.every;
    const base = ev[0] + G.rng() * (ev[1] - ev[0]);
    return this.drag ? Math.max(SD.dragMinGap, base / (1 + SD.dragFreq * this.drag)) : base;
  }

  pickTarget(G) {
    const fr = G.chain.frontier;
    if (!fr.length) return { obj: G.world.hearth, x: G.world.hearth.x, z: G.world.hearth.z, kind: 'hearth' };
    // one of the furthest few connected lamps, weighted toward the ones whose loss would cut off the most (thin lines pay)
    const SD = DATA.surge, k = Math.min(SD.targetPool, fr.length), w = {};
    for (let i = 0; i < k; i++) w[i] = 1 + SD.cutWeight * (fr[i].obj.cutValue || 0);
    const nd = fr[Number(G.rng.weighted(w))];
    return { obj: nd.obj, x: nd.x, z: nd.z, kind: nd.kind, y: nd.kind === 'street' ? 3.4 : 2.4 };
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
      if ((G.players || [G.player]).some((P) => Math.hypot(x - P.x, z - P.z) < 14)) continue;
      const score = ((x - tgt.x) * awayX + (z - tgt.z) * awayZ) / al / 40 + G.rng() * 0.6;
      if (score > bs) { bs = score; best = { x, z }; }
    }
    if (!best) { this.nextT = 20; return; }
    const dx = tgt.x - best.x, dz = tgt.z - best.z, len = Math.hypot(dx, dz) || 1;
    this.cur = { phase: 'warn', t: 0, warn: this.warnTime(G), ox: best.x, oz: best.z, dx: dx / len, dz: dz / len, len: Math.max(0, len - 7), front: 0, alpha: 0,
      target: tgt, foes: [], n: Math.round((this.night.surges.size + this.night.surges.grow * this.count) * (G.coopScale || 1) * (1 + SD.dragSize * this.drag)) };
    this.flickT = 0.4;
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
      const sw = { ...N.surges.weights }; if (sw.snuffer) sw.snuffer *= snufferScale(G); // v8.5 pacing
      const type = G.rng.weighted(sw);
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
    this.nextT = this.gap(G);
    // the valley after the peak: no roaming spawns for a while
    this.quietUntil = G.time + DATA.surge.quiet;
    if (G.phase === 'walk') { G.ui.caption(DATA.hints.surgeQuiet, 'cap:surgeQuiet'); G.audio.surgeSpent && G.audio.surgeSpent(); }
    if (G.tut) G.tut.surgeDone = true;
    for (const e of s.foes) if (!e.dead) { e.surge = null; e.goal = null; }
  }

  // co-op client: the host's surge (net.js fills this.cur from snapshots); only the telegraph, smog puffs and intensity
  viewUpdate(G, dt) {
    this.G = G;
    const s = this.cur;
    if (s && s.phase === 'warn') this.flicker(G, s, dt);
    if (s) {
      const fx = s.ox + s.dx * s.front, fz = s.oz + s.dz * s.front;
      if (G.fx.rng() < dt * 24 && s.alpha > 0.2) {
        const lat = (G.fx.rng() - 0.5) * 16;
        G.fx.puff(fx - s.dz * lat, G.fx.rng() * 3, fz + s.dx * lat, 1, 2.6, true, 0.6);
      }
      this.drawTarget(G, s);
    }
    let k = 0;
    if (s) {
      const fx = s.ox + s.dx * s.front, fz = s.oz + s.dz * s.front;
      k = Math.max(0, 1 - Math.hypot(fx - G.player.x, fz - G.player.z) / 45) * s.alpha;
      if (s.phase === 'warn') k = Math.max(k, 0.35 * s.alpha);
    }
    this.intensity += (k - this.intensity) * Math.min(1, dt * 2);
  }

  // marker for the UI: where it comes from, and whether it is still a warning
  marker() {
    const s = this.cur; if (!s) return null;
    const G = this.G, o = s.target.obj, alive = !(o.lit === false || (o.kind === 'planted' && G && !G.lamps.includes(o)));
    return { x: s.ox + s.dx * s.front, z: s.oz + s.dz * s.front, warn: s.phase === 'warn', t: Math.max(0, (s.warn || DATA.surge.warn) - s.t), tx: s.target.x, tz: s.target.z,
      targetKind: s.target.kind, targetAlive: alive, targetCut: o.cutValue || 0 };
  }

  sync(G) {
    const s = this.cur;
    if (!s || s.alpha < 0.01) { this.group.visible = false; return; }
    this.group.visible = true;
    const yaw = Math.atan2(s.dx, s.dz);
    const rise = s.phase === 'warn' ? 0.35 + 0.65 * Math.min(1, s.t / (s.warn || DATA.surge.warn)) : 1;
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
