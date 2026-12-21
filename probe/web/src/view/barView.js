// The ember bar's embers as drawn in the world (drawBar): a hot core and a soft halo per ember, two Points meshes.
// Reads G.barEmbers (rules/bar.js); on a co-op client it also eases each ember toward its snapshot target.
import * as THREE from 'three';
import { pointsMaterial } from './shaders.js';

// ---- drawing (host and client): a hot core and a soft halo per ember
let pts = null, halo = null;
function ensureDraw(G) {
  if (pts) return;
  const mk = (n) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
    const m = pointsMaterial(true, true);
    m.uniforms.uScale = G.fx.glow.mat.uniforms.uScale;   // follows the renderer's point scale
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 6;
    G.scene.add(p); return p;
  };
  pts = mk(96); halo = mk(96);
}
export function drawBar(G) {
  if (!G.scene || !G.fx) return;
  ensureDraw(G);
  const list = G.world ? G.barEmbers || [] : [];
  const n = Math.min(96, list.length);
  for (const [P, core] of [[pts, true], [halo, false]]) {
    const a = P.geometry.attributes, pos = a.position.array, col = a.aColor.array, sz = a.aSize.array;
    for (let i = 0; i < 96; i++) {
      if (i >= n) { sz[i] = 0; continue; }
      const e = list[i];
      if (G.netRole === 'client' && e.tx !== undefined) { e.x += (e.tx - e.x) * 0.25; e.z += (e.tz - e.z) * 0.25; }
      const tw = 0.75 + 0.25 * Math.sin(G.time * 7 + (e.seed || i) * 3);
      pos[i * 3] = e.x; pos[i * 3 + 1] = 1.05 + Math.sin(G.time * 2.2 + (e.seed || i)) * 0.18; pos[i * 3 + 2] = e.z;
      if (core) { col.set([1, 0.82, 0.45, 0.95 * tw], i * 4); sz[i] = 0.32; } else { col.set([1, 0.5, 0.15, 0.35 * tw], i * 4); sz[i] = 1.5; }
    }
    a.position.needsUpdate = true; a.aColor.needsUpdate = true; a.aSize.needsUpdate = true;
  }
  // a faint spark trail now and then (purely visual)
  for (const e of list) if (Math.random() < 0.04) G.fx.ember(e.x, 1.05, e.z, 0, 0.6, 0, 0.4, true);
}
