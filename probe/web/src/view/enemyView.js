// Enemy view: the meshes of the Murk (flat soot-dark silhouettes with glowing weak points), built lazily the first
// time an enemy is drawn, posed each frame from its rules state (rules/enemies/), faded out while it dissolves, and
// dropped once it leaves G.enemies. enemyVisual is shared by the host, co-op client replicas (net.js) and the gallery.
import * as THREE from 'three';
import { DATA } from '../core/data.js';
import { enemyMaterial } from './shaders.js';
import { paint, merge, place } from './geom.js';
import { BLAZING } from '../rules/light.js';
import { tlv, snuffSlow } from '../rules/cards.js';
import { flag } from '../core/flags.js';
import { createEnemyModel, enemyState, F } from './models/enemyModels.js';
import { drawAiDebug } from './aiDebug.js';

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
  if (flag('newModels') && !G.oldModels) return ensureModel(G, e);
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
    for (const e of S) if (!live.has(e)) { if (!keepCorpse(G, e)) dropMesh(e); S.delete(e); }
  }
  playCorpses(G, dt);
  if (!pose) return;
  if (flag('aidebug')) drawAiDebug(G);   // v8.11: labels + steering lines over the Murk (#flags=aidebug)
  for (const e of G.enemies) {
    ensureEnemyMesh(G, e);
    if (MODEL.has(e)) {   // v9 models (flag newModels): the model plays tells, pins and its own death
      if (e.dead) poseModel(G, e, dt, false, false, null);
      else if (e.guttering !== undefined) poseModel(G, e, dt, e.mirrored, e.guttering, null);
      continue;
    }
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
// row: a co-op client's latest snapshot row for this enemy (the v9 models read the snuff / lamp targets from it)
export function enemyVisual(G, e, dt, mirrored, guttering, row = null) {
  e.flash = Math.max(0, e.flash - dt * 4);
  if (MODEL.has(e)) { poseModel(G, e, dt, mirrored, guttering, row); return; }
  poseEnemy(G, e, mirrored, guttering);
}

// a co-op client's dissolving replica, once per frame (e.deadT already advanced). True when the replica is done and
// leaves the client's list: same timing either way; the v9 model then plays out the rest of its death as a corpse.
export function enemyDissolve(G, e, dt) {
  const a = 1 - e.deadT / DATA.enemies.dissolveTime;
  if (MODEL.has(e)) { poseModel(G, e, dt, false, false, null); return a <= 0; }
  e.mat.uniforms.uAlpha.value = Math.max(0, a);
  e.mat.uniforms.uFlashE.value = Math.max(0, a) * 0.8;
  e.mesh.position.y = e.y + e.deadT * 0.6;
  if (a <= 0) { G.scene.remove(e.mesh); e.mat.dispose(); }
  return a <= 0;
}

// ---------------------------------------------------------------------------------------------- v9 models (newModels)
// One rigged draw per creature (view/models/enemyModels.js). The model state is view-only and kept here, keyed by the
// rules enemy; the rules state is only read.
const MODEL = new WeakMap();   // e -> { model, st }
function ensureModel(G, e) {
  const model = createEnemyModel(e.type, { tier: e.tier ? 1 : 0 });
  const mesh = model.mesh;
  // frustum culling with a padded sphere (bones move parts beyond the rest pose: lunges, raised arms, quills)
  const geo = mesh.geometry;
  if (!geo.userData.cullPad) { geo.computeBoundingSphere(); geo.boundingSphere.radius = geo.boundingSphere.radius * 1.6 + 0.5; geo.userData.cullPad = true; }
  mesh.frustumCulled = true;
  mesh.position.set(e.x, -2, e.z);
  G.scene.add(mesh);
  e.mesh = mesh; e.mat = model.mat;
  MODEL.set(e, { model, st: enemyState(e.type), acc: 0, skip: 0 });
  shown(G).add(e);
  return mesh;
}
function poseModel(G, e, dt, mirrored, guttering, row) {
  const V = MODEL.get(e), s = V.st, D = e.D;
  // off screen: pose at a quarter rate (the mesh is culled anyway; 100+ Murk on late nights)
  V.acc += dt;
  if (!e.dead && !onScreen(G, e) && (V.skip++ & 3)) { e.mesh.position.set(e.x, e.type === 'wisp' ? e.y : 0, e.z); return; }
  if (e.type === 'snuffer') { const see = tlv(G, 'hunters_eye') >= 3; if (e.mat.depthTest === see) { e.mat.depthTest = !see; e.mesh.renderOrder = see ? 8 : 0; } }
  s.state = e.state; s.x = e.x; s.z = e.z; s.y = e.type === 'wisp' ? e.y : 0; s.yaw = e.yaw;
  s.hp = Math.max(0, e.hp) / e.maxHp; s.lvl = e.lvl || 0; s.rise = e.rise; s.scale = e.scale || 1; s.flash = e.flash;
  s.sp = e.state === 'windup' ? 1 - Math.max(0, e.windEnd - e.t) / D.windup
    : e.state === 'tell' ? 1 - Math.max(0, e.tellEnd - e.t) / D.tellTime
      : e.state === 'lampTell' ? 1 - Math.max(0, e.tellEnd - e.t) / e.tellDur : 0;
  if (!(s.sp >= 0)) s.sp = 0;
  s.flags = (e.beamed || mirrored ? F.BEAMED : 0) | (e.surge ? F.SURGE : 0) | (e.dead ? F.DEAD : 0) | (e.phase2 ? F.PHASE2 : 0)
    | (guttering ? F.GUTTER : 0) | ((e.strikeT || 0) > 0 ? F.STRIKE : 0) | (e.pinUntil > G.time ? F.PINNED : 0) | (e.tier ? F.ELITE : 0);
  s.deadT = e.dead ? Math.max(1e-3, e.deadT) : 0;
  s.snuffX = null; s.lampX = null;
  if (row) {
    if (e.type === 'snuffer' && row.length > 15) { s.snuffX = row[12]; s.snuffZ = row[13]; s.snuffHigh = !!row[14]; s.snuffF = row[15]; }
    else if (e.type === 'lampEater' && row.length > 13) { s.lampX = row[12]; s.lampZ = row[13]; }
  } else if (e.type === 'snuffer' && e.target && e.rise >= 1 && !e.dead) {
    const o = e.target.obj, k = e.target.kind;
    if (o) {
      const need = (k === 'house' ? D.snuffTimeHouse : D.snuffTimeLamp) * snuffSlow(G, k === 'house' ? 'house' : 'lamp');
      s.snuffX = k === 'house' ? (o.lanternX ?? o.x) : o.x; s.snuffZ = k === 'house' ? (o.lanternZ ?? o.z) : o.z;
      s.snuffHigh = k === 'street'; s.snuffF = Math.min(1, (e.snuffT || 0) / need);
    }
  } else if (e.type === 'lampEater' && (e.state === 'lampTell' || e.state === 'lampLunge' || e.state === 'drink')) {
    const l = e.state === 'drink' ? e.drinkLamp : e.lungeLamp;
    if (l) { s.lampX = l.x; s.lampZ = l.z; }
  }
  if (G.world) e.mat.uniforms.uRecl.value = reclaimedUnder(G, e.x, e.z);
  modelEvents(G, V.model.update(s, V.acc, G.camera && G.camera.position));
  V.acc = 0;
}
const _frus = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sph = new THREE.Sphere();
let _frusCam = null, _frusAt = -1;
function onScreen(G, e) {
  const cam = G.camera;
  if (!cam) return true;
  if (_frusCam !== cam || _frusAt !== G.renderer?.info.render.frame) {   // once per rendered frame
    _frusCam = cam; _frusAt = G.renderer?.info.render.frame;
    _frus.setFromProjectionMatrix(_pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  }
  _sph.center.set(e.x, 1.5 * (e.scale || 1), e.z); _sph.radius = (e.type === 'lampEater' ? 5 : 2.5) * (e.scale || 1);
  return _frus.intersectsSphere(_sph);
}
// one-shot cues from the models: visual only (the rules already play the gameplay sounds)
function modelEvents(G, evs) {
  const fx = G.fx;
  if (!fx || !evs.length) return;
  for (const v of evs) {
    if (v.k === 'slam') fx.puff(v.x, 0.2, v.z, 3 * v.n, 1.1, true, 0.5);
    else if (v.k === 'puff') fx.puff(v.x, v.y, v.z, 5, 1.3, true, 0.8);
    else if (v.k === 'quill') fx.sparks(v.x, v.y, v.z, 8, false, 3);
    else if (v.k === 'sparks') fx.sparks(v.x, v.y, v.z, v.n * 3, v.n < 3, 2.5);
    else if (v.k === 'ember') fx.sparks(v.x, v.y, v.z, 1, true, 1);
  }
}
// enemies the rules have already dropped, still playing out a v9 death (deaths last 0.6-2.6 s, the rules keep 0.6 s)
const CORPSES = new WeakMap();
function corpses(G) { let c = CORPSES.get(G); if (!c) CORPSES.set(G, c = []); return c; }
function keepCorpse(G, e) {
  const V = MODEL.get(e);
  if (!V || !e.dead || !e.mesh || !e.mesh.parent || e.deadT >= V.model.deathTime) return false;
  corpses(G).push({ e, V, t: e.deadT, world: G.world });
  return true;
}
function playCorpses(G, dt) {
  const C = CORPSES.get(G);
  if (!C || !C.length) return;
  for (let i = C.length - 1; i >= 0; i--) {
    const c = C[i];
    c.t += dt;
    if (c.t >= c.V.model.deathTime || c.world !== G.world) { dropMesh(c.e); C.splice(i, 1); continue; }
    c.V.st.deadT = c.t; c.V.st.flags |= F.DEAD;
    modelEvents(G, c.V.model.update(c.V.st, dt, G.camera && G.camera.position));
  }
}
// QA: how many v9 enemy models are drawn (live + playing out a death)
export function enemyModelCount(G) { let n = 0; for (const e of shown(G)) if (MODEL.has(e)) n++; return n + (CORPSES.get(G) || []).length; }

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
