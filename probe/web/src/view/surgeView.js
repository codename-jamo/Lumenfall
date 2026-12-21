// The surge's smog wall as drawn: five tide planes (view/shaders.js tideMaterial) that rise during the warning and roll
// with the front. sync(G) poses them from the rules state each rendered frame (G.surge.cur, rules/surge.js).
import * as THREE from 'three';
import { DATA } from '../core/data.js';
import { tideMaterial } from './shaders.js';

const LAYERS = [{ off: -0.6, op: 0.95 }, { off: 1.6, op: 0.95 }, { off: 4.5, op: 1.0 }, { off: 9, op: 1.0 }, { off: 16, op: 1.0 }];

export class SurgeView {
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
  }

  // a surge just began (co-op client): show the wall at once (sync keeps it in step from then on)
  show() { this.group.visible = true; }

  sync(G) {
    const s = G.surge.cur;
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
