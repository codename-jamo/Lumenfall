// Enemy view: the meshes of the Murk (flat soot-dark silhouettes with glowing weak points), built lazily the first
// time an enemy is drawn, posed each frame from its rules state (rules/enemies/), faded out while it dissolves, and
// dropped once it leaves G.enemies. enemyVisual is shared by the host, co-op client replicas (net.js) and the gallery.
import * as THREE from 'three';
import { DATA } from '../core/data.js';
import { enemyMaterial } from './shaders.js';
import { paint, merge, place } from './geom.js';
import { BLAZING } from '../rules/light.js';
import { tlv } from '../rules/cards.js';

const BODY = [0.07, 0.11, 0.12];
const GLOW = { wisp: 0x8ff7e4, gloam: 0xffb347, snuffer: 0x9be9ff, lampEater: 0x7fffe0 };
const geos = {};

function part(g, col, glow) { g = paint(g, 'color', col); return paint(g, 'aGlow', [glow ? 1 : 0]); }

function buildGeo(type) {
  const P = [];
  const B = BODY;
  if (type === 'wisp') {
    P.push(part(place(new THREE.SphereGeometry(0.28, 8, 6), 0, 0.05, 0), B));
    P.push(part(place(new THREE.ConeGeometry(0.22, 0.9, 6), 0, -0.45, 0, 0, 1, 1, 1, Math.PI), B));
    P.push(part(place(new THREE.SphereGeometry(0.075, 6, 4), -0.1, 0.1, 0.22), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.075, 6, 4), 0.1, 0.1, 0.22), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.12, 6, 4), 0, -0.05, 0), [1, 1, 1], true));
  } else if (type === 'gloam') {
    P.push(part(place(new THREE.SphereGeometry(0.75, 9, 7), 0, 1.35, 0, 0, 1.0, 0.95, 0.8), B));          // hunched torso
    P.push(part(place(new THREE.SphereGeometry(0.55, 8, 6), 0, 1.75, 0.25, 0, 1.4, 0.7, 0.9), B));         // shoulders
    P.push(part(place(new THREE.SphereGeometry(0.28, 7, 5), 0, 1.75, 0.75), B));                            // head, low and forward
    P.push(part(place(new THREE.CylinderGeometry(0.17, 0.26, 1.5, 6), -0.85, 1.05, 0.3, 0, 1, 1, 1, 0.25, 0.2), B)); // arms
    P.push(part(place(new THREE.CylinderGeometry(0.17, 0.26, 1.5, 6), 0.85, 1.05, 0.3, 0, 1, 1, 1, 0.25, -0.2), B));
    P.push(part(place(new THREE.CylinderGeometry(0.2, 0.16, 0.9, 6), -0.35, 0.45, 0), B));
    P.push(part(place(new THREE.CylinderGeometry(0.2, 0.16, 0.9, 6), 0.35, 0.45, 0), B));
    P.push(part(place(new THREE.SphereGeometry(0.06, 5, 4), -0.11, 1.8, 0.99), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.06, 5, 4), 0.11, 1.8, 0.99), [1, 1, 1], true));
    for (let i = 0; i < 3; i++) P.push(part(place(new THREE.BoxGeometry(0.42, 0.06, 0.05), 0.05, 1.25 + i * 0.16, 0.74, 0, 1, 1, 1, 0, -0.35), [1, 1, 1], true)); // ember slashes
  } else if (type === 'snuffer') {
    P.push(part(place(new THREE.ConeGeometry(0.5, 2.1, 7), 0, 1.05, 0), B));
    P.push(part(place(new THREE.SphereGeometry(0.24, 7, 5), 0, 2.1, 0.04), B));
    P.push(part(place(new THREE.ConeGeometry(0.27, 0.5, 7), 0, 2.38, -0.04, 0, 1, 1, 1, -0.35), B)); // hood point
    P.push(part(place(new THREE.CylinderGeometry(0.025, 0.025, 2.9, 4), 0.42, 1.6, 0.15, 0, 1, 1, 1, 0.1, -0.12), B)); // pole
    P.push(part(place(new THREE.ConeGeometry(0.16, 0.32, 6), 0.6, 3.1, 0.3, 0, 1, 1, 1, Math.PI + 0.1), B));         // snuffer bell
    P.push(part(place(new THREE.SphereGeometry(0.045, 5, 4), -0.08, 2.12, 0.24), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.045, 5, 4), 0.08, 2.12, 0.24), [1, 1, 1], true));
  } else if (type === 'lampEater') {
    P.push(part(place(new THREE.SphereGeometry(1.0, 10, 8), 0, 2.4, 0, 0, 1.5, 1.3, 1.1), B));
    P.push(part(place(new THREE.SphereGeometry(0.8, 9, 7), 0, 3.3, 0.3, 0, 2.0, 0.8, 1.0), B));
    P.push(part(place(new THREE.SphereGeometry(0.45, 8, 6), 0, 3.6, 1.1), B));
    P.push(part(place(new THREE.CylinderGeometry(0.3, 0.5, 2.8, 7), -1.8, 2.0, 0.6, 0, 1, 1, 1, 0.3, 0.25), B));
    P.push(part(place(new THREE.CylinderGeometry(0.3, 0.5, 2.8, 7), 1.8, 2.0, 0.6, 0, 1, 1, 1, 0.3, -0.25), B));
    P.push(part(place(new THREE.CylinderGeometry(0.4, 0.3, 1.4, 7), -0.7, 0.7, 0), B));
    P.push(part(place(new THREE.CylinderGeometry(0.4, 0.3, 1.4, 7), 0.7, 0.7, 0), B));
    P.push(part(place(new THREE.SphereGeometry(0.42, 8, 6), 0, 2.5, 1.18), [1, 1, 1], true)); // core
    P.push(part(place(new THREE.SphereGeometry(0.08, 5, 4), -0.18, 3.7, 1.5), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.08, 5, 4), 0.18, 3.7, 1.5), [1, 1, 1], true));
    P.push(part(place(new THREE.BoxGeometry(0.5, 0.06, 0.05), 0, 3.42, 1.52), [1, 1, 1], true)); // maw
  }
  return merge(P).geometry;
}

// the mesh for one enemy (made once, on first draw; was made at spawn in v8.7)
export function ensureEnemyMesh(G, e) {
  if (e.mesh) return e.mesh;
  const type = e.type;
  if (!geos[type]) geos[type] = buildGeo(type);
  const mat = enemyMaterial(GLOW[type]);
  const mesh = new THREE.Mesh(geos[type], mat);
  mesh.position.set(e.x, -2, e.z);
  mesh.rotation.order = 'YXZ'; // tilt (rear back / lunge) in the enemy's own frame, then yaw
  G.scene.add(mesh);
  e.mesh = mesh; e.mat = mat;
  shown(G).add(e);
  return mesh;
}

// enemies this view has a mesh for, per game (G)
const SHOWN = new WeakMap();
function shown(G) { let s = SHOWN.get(G); if (!s) SHOWN.set(G, s = new Set()); return s; }
function dropMesh(e) { if (e.mesh && e.mesh.parent) { e.mesh.parent.remove(e.mesh); e.mat.dispose(); } }

// once per rendered frame (main.js syncVisuals): drop meshes of enemies that left G.enemies, make missing ones, and
// (pose = true: host / solo) pose every enemy from its rules state. A co-op client passes pose = false: net.js
// poses its replicas from the snapshots (drawEnemy), this only tidies up after them.
export function drawEnemies(G, dt, pose = true) {
  const S = shown(G);
  if (S.size) {
    const live = new Set(G.enemies);
    for (const e of S) if (!live.has(e)) { dropMesh(e); S.delete(e); }
  }
  if (!pose) return;
  for (const e of G.enemies) {
    ensureEnemyMesh(G, e);
    if (e.dead) {
      // dissolving: fades and drifts up
      const a = 1 - e.deadT / DATA.enemies.dissolveTime;
      e.mat.uniforms.uAlpha.value = Math.max(0, a);
      e.mat.uniforms.uFlashE.value = Math.max(0, a) * 0.8;
      e.mesh.position.y = e.y + e.deadT * 0.6;
      continue;
    }
    if (e.guttering === undefined) continue;   // not simulated yet: stays where it was made (below ground)
    // core: amber when it is in Blazing (vulnerable), teal otherwise
    if (e.type === 'lampEater') e.mat.uniforms.uGlowCol.value.set(e.lvl === BLAZING ? 0xffd27a : 0x7fffe0);
    poseEnemy(G, e, e.mirrored, e.guttering);
  }
}

// the look of one enemy this frame (pose, squash, tell flashes, light level tint). Shared by the host's simulation and a
// co-op client's replicas (net.js), so both screens show the same tells.
// (fades the hit flash too: the host's rules do that themselves, then the view calls poseEnemy)
export function enemyVisual(G, e, dt, mirrored, guttering) {
  e.flash = Math.max(0, e.flash - dt * 4);
  poseEnemy(G, e, mirrored, guttering);
}

function poseEnemy(G, e, mirrored, guttering) {
  const D = e.D;
  // Hunter's Eye III: Snuffers drawn through buildings
  if (e.type === 'snuffer') { const see = tlv(G, 'hunters_eye') >= 3; if (e.mat.depthTest === see) { e.mat.depthTest = !see; e.mesh.renderOrder = see ? 8 : 0; } }
  // ---- visuals
  const m = e.mesh;
  const riseY = (1 - e.rise) * -2.2;
  let sy = 1, sxz = 1, tilt = 0, hot = 0, tellFlash = 0;
  if (e.state === 'windup') {
    const w = Math.min(1, Math.max(0, 1 - (e.windEnd - e.t) / D.windup));
    sy = 1 + 0.18 * w; sxz = 1 - 0.06 * w;
    if (e.type === 'gloam') {
      tilt = -0.55 * Math.sin(w * Math.PI / 2);                 // rears back, torso and arms raised
      hot = 0.5 + 3.5 * w * w + (w > 0.7 ? 1.2 * Math.max(0, Math.sin(G.time * 45)) : 0); // ember slashes flare
    } else hot = 1.5 * w;
  }
  if (e.type === 'gloam' && e.strikeT > 0) { tilt = 0.45 * (e.strikeT / 0.22); hot = 2 * (e.strikeT / 0.22); } // the swing: lurches forward
  if (e.type === 'wisp' && e.state === 'tell') {
    const f = 1 - Math.max(0, e.tellEnd - e.t) / D.tellTime;
    tellFlash = 0.35 + 0.5 * f; sxz = 1 + 0.35 * f; sy = 1 - 0.15 * f;       // swells and flares white
  }
  if (e.type === 'wisp' && e.state === 'lunge') { tellFlash = 0.4; sy = 1.5; sxz = 0.75; tilt = 1.1; }
  if (e.type === 'lampEater') {
    if (e.state === 'roar') { const f = Math.sin(G.time * 30) * 0.04; sy = 1.15 + f; sxz = 1.08 - f; tilt = -0.35; hot = 2.5; }
    else if (e.state === 'lampTell') { const f = 1 - Math.max(0, e.tellEnd - e.t) / e.tellDur; tilt = -0.35 * f; sy = 1 + 0.12 * f; hot = 2 * f * (0.6 + 0.4 * Math.sin(G.time * 25)); }
    else if (e.state === 'lampLunge') { tilt = 0.3; hot = 1; }
    else if (e.state === 'drink') hot = e.phase2 ? 1.5 : 0.8;
  }
  m.position.set(e.x, (e.type === 'wisp' ? e.y : 0) + riseY, e.z);
  m.rotation.set(tilt, e.yaw, 0);
  m.scale.set(sxz * e.scale, sy * e.scale, sxz * e.scale);
  e.mat.uniforms.uLvl.value = e.lvl;
  // watchers: mostly eyes (the body sinks further into the dark), with a slow blink
  const eye = e.state === 'watch' || e.state === 'scatter' ? 1 : 0;
  e.mat.uniforms.uEye.value = eye;
  if (eye && Math.sin(e.t * 1.3 + e.seed * 20) > 0.965) hot = -1.5;
  if (G.world) e.mat.uniforms.uRecl.value = reclaimedUnder(G, e.x, e.z);
  e.mat.uniforms.uFlashE.value = e.rise < 1 ? 0 : Math.min(0.9, e.flash + tellFlash + (e.beamed || mirrored ? 0.08 + 0.06 * Math.sin(G.time * 40) : 0) + (guttering ? 0.2 * Math.max(0, Math.sin(G.time * 18)) : 0));
  e.mat.uniforms.uHot.value = hot;
}

// reclaimed ground under (x, z)? (fog on the enemy's body follows the ground's)
function reclaimedUnder(G, x, z) {
  const R = G.chain && G.chain.reclaimedCells, nav = G.world && G.world.nav;
  if (!R || !nav) return 0;
  const i = Math.floor(x), j = Math.floor(z);
  return i >= 0 && j >= 0 && i < nav.n && j < nav.n && R[j * nav.n + i] ? 1 : 0;
}
