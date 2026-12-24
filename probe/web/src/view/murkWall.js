// v8.16 the First Round's walls of Murk (feedback #36): each wall the tutorial holds up across a street (G.fr.walls,
// rules/firstRound.js) is drawn as a short stretch of the surge's smog wall (shaders.js tideMaterial, three layers
// stacked into the closed side), with a low fog bank at its foot. A wall that lifts sinks and fades over ~1.5 s.
// View-only: reads G.fr, never changes gameplay state.
import * as THREE from 'three';
import { tideMaterial } from './shaders.js';

const LAYERS = [{ off: 0.0, op: 0.9 }, { off: 0.7, op: 0.95 }, { off: 1.6, op: 1.0 }];
const H = 11;   // plane height (the tide's ragged top sits at about half to nine-tenths of it)

export class MurkWallView {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    this.src = null;      // the G.fr.walls array the meshes were built for
    this.items = [];
  }

  build(walls) {
    for (const it of this.items) { for (const m of it.meshes) { m.geometry.dispose(); m.material.dispose(); } }
    this.group.clear();
    this.items = walls.map((w) => {
      const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0) + 1.2;
      const yaw = Math.atan2(w.x1 - w.x0, w.z1 - w.z0) + Math.PI / 2;   // the plane's width runs along the wall
      const meshes = LAYERS.map((L, i) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(len, H), tideMaterial(i, L.op));
        // into the closed side by L.off: the front layer stands on the wall's line
        m.position.set((w.x0 + w.x1) / 2 - w.nx * L.off, H / 2 - 0.4, (w.z0 + w.z1) / 2 - w.nz * L.off);
        m.rotation.set(0, yaw, 0);
        m.renderOrder = 3 + (LAYERS.length - i);
        this.group.add(m);
        return m;
      });
      return { w, meshes, a: w.active ? 1 : 0 };
    });
    this.src = walls;
  }

  sync(G, dt) {
    const walls = G.fr && G.fr.walls;
    if (!walls || !G.world || !G.world.authored) { this.group.visible = false; return; }
    if (walls !== this.src) this.build(walls);
    let any = false;
    for (const it of this.items) {
      const want = it.w.active ? 1 : 0;
      it.a += (want - it.a) * Math.min(1, dt * (want > it.a ? 4 : 1.6));
      if (Math.abs(it.a - want) < 0.003) it.a = want;
      const vis = it.a > 0.01;
      it.meshes.forEach((m, i) => {
        m.visible = vis;
        if (!vis) return;
        m.material.uniforms.uOpacity.value = LAYERS[i].op * it.a;
        m.position.y = H / 2 - 0.4 - (1 - it.a) * 4;   // a lifting wall sinks as it thins
      });
      any = any || vis;
    }
    this.group.visible = any;
  }
}
