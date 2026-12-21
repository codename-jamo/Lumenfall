// v9 model gallery: every reworked model (and the v8.6 ones, "old") on a lit street patch, with poses, light levels,
// distances, fog and old-vs-new. Uses the game's own shaders (U uniforms), fx.js and props.js. Not part of the game.
// window.__gallery: { set(opts), state, measure(), ready } for tools (Playwright shots).
import * as THREE from 'three';
import { DATA } from '../core/data.js';
import { U, MAXL, groundMaterial, wallMaterial, glassMaterial } from './shaders.js';
import { makeRng } from '../core/math.js';
import { paint, merge, place } from './geom.js';
import { FX } from './fx.js';
import { streetLampModel } from './props.js';
import { gable } from './houseModels.js';
import { createAvatar, defaultAvatarState, AVATAR_CLASSES, CLASS_LOOK, viewmodelLantern } from './models/avatarModels.js';
import { createEnemyModel, enemyState, ENEMY_TYPES, DEATH_TIME, F } from './models/enemyModels.js';
import { Avatars } from './avatars.js';
import { spawnEnemy } from '../rules/enemies/index.js';
import { enemyVisual, ensureEnemyMesh } from './enemyView.js';
import { createPost } from './post.js';
import { flag } from '../core/flags.js';
import { createArcBeacon } from './arcBeacon.js';

// ------------------------------------------------------------------ renderer / scene (as main.js)
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.autoClear = false;
renderer.info.autoReset = false;
const post = createPost(renderer);   // the game's bloom + grade (main.js), so the models look as they do in play
const scene = new THREE.Scene();
scene.background = new THREE.Color(DATA.palette.fog);
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 260);
const fx = new FX(scene);

// ------------------------------------------------------------------ the street patch
const street = new THREE.Group(); scene.add(street);
{
  const g = new THREE.PlaneGeometry(160, 160); g.rotateX(-Math.PI / 2);
  street.add(new THREE.Mesh(g, groundMaterial()));
  const walls = [], glass = [];
  const rng = makeRng(42);
  // two rows of houses along the street (x = +-10), backs to the camera's flanks
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) {
    const w = 5 + rng() * 2.5, h = 5 + rng() * 4, d = 7, z = -40 + i * 8.5, x = s * (10 + d / 2);
    walls.push(place(new THREE.BoxGeometry(d, h, w - 0.3).toNonIndexed(), x, h / 2, z));
    walls.push(place(gable(w - 0.3, d, 2.2), x, h, z, Math.PI / 2));
    for (let k = 0; k < 2; k++) for (let f = 0; f < Math.floor(h / 3); f++) {
      const win = new THREE.PlaneGeometry(0.9, 1.3).toNonIndexed();
      place(win, x - s * (d / 2 + 0.02), 1.9 + f * 2.8, z - 1.2 + k * 2.4, -s * Math.PI / 2);
      paint(win, 'aState', [rng() < 0.25 ? 1 : rng() < 0.5 ? 0 : 3]); paint(win, 'aSeed', [rng()]);
      const uv = win.attributes.uv; for (let q = 0; q < uv.count; q++) uv.setX(q, uv.getX(q) + 1 + k);
      glass.push(win);
    }
  }
  // street lamps: one behind the line-up (the Lit/Blazing light), two further back, one near the camera side
  const lampAt = [[-3.2, -3.5], [4.2, -3.5], [-7.5, -22], [7.5, -34]];
  lampAt.forEach(([x, z], i) => {
    const head = streetLampModel({ x, z, id: i * 5 + 2, kind: i < 2 ? 'plaza' : 'x' }, walls);
    paint(head, 'aState', [4]); paint(head, 'aSeed', [i * 0.37]);
    glass.push(head);
  });
  const cleaned = walls.map((w) => { const q = w.index ? w.toNonIndexed() : w; for (const k of Object.keys(q.attributes)) if (!['position', 'normal'].includes(k)) q.deleteAttribute(k); return q; });
  street.add(new THREE.Mesh(merge(cleaned).geometry, wallMaterial()));
  const gl = glass.map((w) => { for (const k of Object.keys(w.attributes)) if (!['position', 'normal', 'uv', 'aState', 'aSeed'].includes(k)) w.deleteAttribute(k); return w; });
  street.add(new THREE.Mesh(merge(gl).geometry, glassMaterial()));
}
const LAMPS = [[-3.2, -3.5], [4.2, -3.5], [-7.5, -22], [7.5, -34]];

// ------------------------------------------------------------------ models
const ENEMY_X = { wisp: -5.0, gloam: -2.5, snuffer: 0.7, lampEater: 5.2 };
const AV_X = (i) => (i - 1.5) * 1.7;
const models = { avatars: {}, enemies: {}, elites: {}, oldAvatars: {}, oldEnemies: {} };
for (const c of AVATAR_CLASSES) { const a = createAvatar(c); scene.add(a.root); models.avatars[c] = a; }
for (const t of ENEMY_TYPES) {
  const m = createEnemyModel(t, { tier: 0 }); scene.add(m.mesh); models.enemies[t] = m;
  if (t !== 'lampEater') { const e = createEnemyModel(t, { tier: 1 }); scene.add(e.mesh); models.elites[t] = e; }
}
// the v8.6 models, built by the game's own code
const oldAv = new Avatars(scene);
AVATAR_CLASSES.forEach((c, i) => {
  const A = oldAv.make({ id: i + 1, name: CLASS_LOOK[c].name, color: DATA.coop.colors[i] });
  A.arc.visible = false; models.oldAvatars[c] = A;
});
const fakeG = { scene, rng: makeRng(9), fx: { puff() {}, sparks() {} }, enemies: [], time: 0, players: [{ cards: [] }], world: null };
// the Arc Beacon quality test: Blender model, baked PBR maps, three.js standard lighting (not the game's shaders)
const beacon = createArcBeacon(renderer); scene.add(beacon.root);
for (const t of ENEMY_TYPES) { const e = spawnEnemy(fakeG, t, ENEMY_X[t], 0); ensureEnemyMesh(fakeG, e); e.rise = 1; models.oldEnemies[t] = e; }

// ------------------------------------------------------------------ view state
const VIEWS = ['avatars', 'enemies', 'focus', 'coop', 'viewmodel', 'beacon'];
const FOCUS = [...AVATAR_CLASSES, ...ENEMY_TYPES];
const AV_POSES = ['idle', 'walk', 'run', 'jump', 'aim up', 'beam', 'beam down', 'relight', 'hold E', 'revive', 'pickup', 'plant', 'cast', 'low oil', 'shuttered', 'overcharged', 'downed', 'being revived'];
const EN_POSES = ['idle', 'walk', 'tell', 'attack', 'watch', 'scatter', 'pinned', 'gutter', 'beamed', 'death', 'rise', 'boss: drink', 'boss: roar', 'boss: phase 2'];
const LIGHTS = ['Dark', 'Dim', 'Lit', 'Blazing'];
const DISTS = [5, 20, 35, 2.2, 9];
const S = { view: 'avatars', focus: 0, avPose: 0, enPose: 0, light: 0, dist: 0, fog: true, old: false, elite: false, hp: 1, paused: false, loopT: null, ui: true, camYaw: 0, rings: true };
const label = document.getElementById('label');

// ------------------------------------------------------------------ poses -> states
function avatarStateFor(cls, pose, t, i) {
  const s = defaultAvatarState(cls);
  s.beamRange = 12; s.beamHalf = 16 * Math.PI / 180; s.lvl = [0, 1, 2, 3][S.light];
  const loop = (p) => (t % p) / p;
  switch (pose) {
    case 'walk': s.speed = 2.6; break;
    case 'run': s.speed = 6.2; break;
    case 'jump': { const k = loop(1.1); s.y = Math.max(0, Math.sin(k * Math.PI)) * 0.9; s.speed = 2; break; }
    case 'aim up': s.pitch = 0.5; s.beam = true; break;
    case 'beam': s.beam = true; s.pitch = -0.12; break;
    case 'beam down': s.beam = true; s.pitch = -0.35; s.speed = 2.2; break;
    case 'relight': s.interact = 'street'; s.progress = loop(2); break;
    case 'hold E': s.interact = 'house'; s.progress = loop(2); break;
    case 'revive': s.interact = 'revive'; s.progress = loop(2); break;
    case 'pickup': s.interact = 'pickup'; s.progress = loop(1.5); break;
    case 'plant': s.plantT = (t % 1.4); break;
    case 'cast': s.castT = (t % 1.6); s.over = cls === 'arcwright' && (t % 1.6) < 0.8; break;
    case 'low oil': s.oil = 0.12; s.speed = 1.4; break;
    case 'shuttered': s.shut = true; break;
    case 'overcharged': s.over = true; s.beam = true; s.pitch = -0.1; break;
    case 'downed': s.down = true; s.downF = 0.55; break;
    case 'being revived': s.down = true; s.downF = 0.4; s.revive = loop(3); break;
    default: break;
  }
  void i;
  return s;
}
function enemyStateFor(type, pose, t, out) {
  const s = Object.assign(out, enemyState(type));
  s.lvl = S.light; s.hp = type === 'lampEater' ? S.hp : 1; s.yaw = 0; s.speed = 0;
  const loop = (p) => (t % p) / p;
  const D = DATA.enemies[type];
  switch (pose) {
    case 'walk': s.speed = type === 'wisp' ? 5 : type === 'lampEater' ? 2 : 2.4; break;
    case 'tell': {
      if (type === 'wisp') { s.state = 'tell'; s.sp = Math.min(1, loop(1.2) * 1.6); }
      else if (type === 'gloam') { s.state = 'windup'; s.sp = Math.min(1, loop(1.4) * 1.5); }
      else if (type === 'snuffer') { s.snuffX = 0; s.snuffZ = 1.25; s.snuffHigh = false; s.snuffF = loop(3.2); }
      else { s.state = 'lampTell'; s.sp = Math.min(1, loop(1.6) * 1.4); s.lampX = 0; s.lampZ = 6; }
      break;
    }
    case 'attack': {
      const k = t % 2.2;
      if (type === 'wisp') { s.state = k < 0.5 ? 'tell' : k < 0.85 ? 'lunge' : 'retreat'; s.sp = Math.min(1, k / 0.35); }
      else if (type === 'gloam' || type === 'lampEater') { const w = type === 'gloam' ? D.windup : D.windup; s.state = k > 0.6 && k < 0.6 + w ? 'windup' : 'approach'; s.sp = (k - 0.6) / w; if (k > 0.6 + w && k < 0.6 + w + 0.22) s.flags |= F.STRIKE; }
      else { s.snuffX = 0; s.snuffZ = 1.25; s.snuffHigh = true; s.snuffF = Math.min(1, loop(3.2) * 1.2); }
      break;
    }
    case 'watch': if (type === 'wisp' || type === 'gloam') s.state = 'watch'; break;
    case 'scatter': if (type === 'wisp' || type === 'gloam') { s.state = (t % 2) < 0.3 ? 'watch' : 'scatter'; s.speed = 3; } break;
    case 'pinned': s.flags |= F.PINNED; break;
    case 'gutter': s.flags |= F.GUTTER; break;
    case 'beamed': s.flags |= F.BEAMED; s.flash = 0.15; break;
    case 'death': { const P = DEATH_TIME[type] + 0.8, k = t % P; if (k > 0.5) { s.flags |= F.DEAD; s.deadT = k - 0.5; } break; }
    case 'rise': s.rise = Math.min(1, (t % 2.0) / 1.2); break;
    case 'boss: drink': if (type === 'lampEater') { s.state = 'drink'; s.lampX = 0; s.lampZ = 2.5; } break;
    case 'boss: roar': if (type === 'lampEater') { s.state = 'roar'; s.flags |= F.PHASE2; } break;
    case 'boss: phase 2': if (type === 'lampEater') { s.flags |= F.PHASE2; s.hp = Math.min(S.hp, 0.45); s.speed = 2; } break;
    default: break;
  }
  if (type === 'wisp') s.y = 1.1 + Math.sin(t * 5) * 0.12 + (s.state === 'tell' ? 0.25 : 0) - (s.state === 'watch' ? 0.15 : 0);
  return s;
}

// ------------------------------------------------------------------ layout per view
function placeAll(t, dt) {
  const view = S.view, fpose = view === 'focus';
  const showAv = view === 'avatars' || view === 'coop' || (fpose && S.focus < 4) || view === 'viewmodel';
  const showEn = view === 'enemies' || (fpose && S.focus >= 4);
  const avPose = AV_POSES[S.avPose], enPose = EN_POSES[S.enPose];
  const lights = [];
  beacon.root.visible = view === 'beacon';
  if (view === 'beacon') beacon.update(t, camera.position);
  // --- avatars
  AVATAR_CLASSES.forEach((c, i) => {
    const A = models.avatars[c], O = models.oldAvatars[c];
    let vis = showAv && (view !== 'focus' || FOCUS[S.focus] === c) && view !== 'viewmodel';
    let x = AV_X(i), z = 0, yaw = Math.PI, st = avatarStateFor(c, avPose, t, i);
    if (view === 'focus') x = 0;
    if (view === 'coop') {
      // four lamplighters spread over a street patch at ~20 m, beams sweeping the dark
      const P = [[-5.5, -6, 0.75, -0.2], [-2, 3.5, 2.3, -0.2], [3.5, -4, -0.65, -0.17], [7, 2.5, -2.4, -0.2]][i];
      x = P[0]; z = P[1]; yaw = P[2] + Math.sin(t * 0.6 + i) * 0.25;
      st = defaultAvatarState(c); st.beam = true; st.pitch = P[3]; st.speed = i === 1 ? 2.2 : 0; st.lvl = S.light;
      if (i === 3) { st.beam = false; st.interact = 'revive'; st.progress = 0.5; }
      vis = true;
    }
    const useOld = S.old;
    A.root.visible = vis && !useOld;
    O.g.visible = vis && useOld;
    if (vis && !useOld) {
      A.root.position.set(x, st.y || 0, z); A.root.rotation.y = yaw;
      const out = A.update(st, dt, camera.position);
      if (out.sparks) fx.sparks(out.lampPos.x, out.lampPos.y, out.lampPos.z, out.sparks, true, 1.5);
      if (S.rings && !st.down) { const r = DATA.player.glowMaxRadius * (0.35 + 0.65 * Math.min(1, st.oil)); lights.push([x, z, st.shut ? 0 : r * DATA.player.litShare, st.shut ? 0 : r, 0]); }
      if (st.down) lights.push([x, z, 0, DATA.coop.downGlow, -1]);
    }
    if (vis && useOld) {
      O.g.position.set(x, st.y || 0, z); O.g.rotation.y = yaw;
      const down = st.down;
      O.body.rotation.x = down ? -1.35 : 0; O.body.position.y = down ? 0.25 : Math.abs(Math.sin(t * 9)) * 0.04 * Math.min(1, st.speed / 4.4);
      O.halo.scale.setScalar(down ? 0.7 + 0.25 * Math.sin(t * 5) : 0.7 + 0.9 * st.oil);
      O.haloMat.color.set(down ? '#5fd3c4' : DATA.coop.colors[i]);
      O.tag.visible = false;
      const on = st.beam && !down; O.beamPivot.visible = on;
      if (on) { O.beam.scale.set(12 * Math.tan(16 * Math.PI / 180) / Math.tan(DATA.beam.halfAngleDeg * Math.PI / 180), 12 * Math.tan(16 * Math.PI / 180) / Math.tan(DATA.beam.halfAngleDeg * Math.PI / 180), 12); O.beamPivot.rotation.x = st.pitch; O.beamMat.opacity = 0.12 + 0.05 * Math.sin(t * 40); }
      if (S.rings && !down) lights.push([x, z, 3.85, 7, 0]);
    }
  });
  // --- enemies
  for (const tp of ENEMY_TYPES) {
    const N = models.enemies[tp], E = models.elites[tp], O = models.oldEnemies[tp];
    const vis = showEn && (view !== 'focus' || FOCUS[S.focus] === tp);
    const x = view === 'focus' ? 0 : ENEMY_X[tp];
    const useElite = S.elite && E;
    N.mesh.visible = vis && !S.old && !useElite; if (E) E.mesh.visible = vis && !S.old && !!useElite;
    O.mesh.visible = vis && S.old;
    if (!vis) continue;
    const st = enemyStateFor(tp, enPose, t + (S.loopT !== null ? 0 : tp.length * 0.37), N._s || (N._s = enemyState(tp)));
    st.x = x; st.z = 0;
    if (st.snuffX !== null) { st.snuffX += x; }
    if (!S.old) {
      const M = useElite ? E : N;
      const evs = M.update(st, dt, camera.position);
      for (const e of evs) {
        if (e.k === 'sparks') fx.sparks(e.x, e.y, e.z, e.n, true, 2.5);
        else if (e.k === 'quill') { fx.sparks(e.x, e.y, e.z, e.n, true, 4); fx.glow.emit(e.x, e.y, e.z, 0, 0, 0, 0.3, 0.7, 1, 0.9, 1, 1.6, 2.4, 0); }
        else if (e.k === 'puff') fx.puff(e.x, e.y, e.z, e.n, 1.3, true, 1.2);
        else if (e.k === 'slam') { fx.puff(e.x, 0.2, e.z, 5 * e.n, 1.2 * e.n, true, 0.5); fx.groundArc(e.x, e.z, 0.9 * e.n, 0, Math.PI, 0.08, 1, 0.5, 0.2, 0.8, 7); }
        else if (e.k === 'ember') fx.ember(e.x, e.y, e.z, 0, 0.6, 0, 0.5, true);
        else if (e.k === 'bell') fx.sparks(e.x, e.y, e.z, 8, false, 2);
      }
      // the snuffer's target light: a stand-in planted lamp glow
      if (tp === 'snuffer' && st.snuffX !== null) fxHalo.push({ x: st.snuffX, y: st.snuffHigh ? 3.45 : 2.42, z: st.snuffZ, size: 1.6 * (1 - 0.7 * st.snuffF), r: 1, g: 0.75, b: 0.4, a: 0.7 });
    } else {
      // the v8.6 look, through enemies.js enemyVisual
      const e = O; e.t = t; e.x = x; e.z = 0; e.yaw = 0; e.lvl = st.lvl; e.state = st.state; e.beamed = !!(st.flags & F.BEAMED);
      e.rise = st.rise; e.y = tp === 'wisp' ? st.y : 0; e.scale = 1; e.hp = st.hp * e.maxHp;
      if (st.state === 'tell') e.tellEnd = e.t + (1 - st.sp) * e.D.tellTime;
      if (st.state === 'windup') e.windEnd = e.t + (1 - st.sp) * e.D.windup;
      if (st.state === 'lampTell') { e.tellDur = e.D.lungeTell; e.tellEnd = e.t + (1 - st.sp) * e.tellDur; }
      e.strikeT = st.flags & F.STRIKE ? 0.2 : 0;
      fakeG.time = t;
      enemyVisual(fakeG, e, dt, false, !!(st.flags & F.GUTTER));
      if (st.flags & F.DEAD) { const a = 1 - st.deadT / DATA.enemies.dissolveTime; e.mat.uniforms.uAlpha.value = Math.max(0, a); e.mat.uniforms.uFlashE.value = Math.max(0, a) * 0.8; e.mesh.position.y = e.y + st.deadT * 0.6; }
      else e.mat.uniforms.uAlpha.value = 1;
      if (tp === 'lampEater') e.mat.uniforms.uGlowCol.value.set(st.lvl === 3 ? 0xffd27a : 0x7fffe0);
    }
  }
  return lights;
}

// ------------------------------------------------------------------ the light rule uniforms for the preset
function setLights(extra) {
  const arr = U.uL.value, con = U.uLC.value;
  let n = 0;
  const push = (x, z, lit, dim, lc) => { if (n >= MAXL) return; arr[n * 4] = x; arr[n * 4 + 1] = z; arr[n * 4 + 2] = lit; arr[n * 4 + 3] = dim; con[n] = lc; n++; };
  // [0]: "your" glow, around the camera (as in the game: the viewer always carries a lantern)
  const cp = camera.position;
  push(cp.x, cp.z, S.view === 'viewmodel' ? 3.85 : 2.0, S.view === 'viewmodel' ? 7 : 3.2, 0);
  const L = S.light, wide = S.view === 'enemies' || (S.view === 'focus' && FOCUS[S.focus] === 'lampEater') ? 1.5 : 1;
  if (S.view === 'beacon' && L < 2) push(0, 0, 4.5, 8.5, 12);   // the beacon's own pool on the street (Lit+ already has the plaza lamps)
  if (L === 1) push(0, -6, 0, 10 * wide, 3);
  if (L >= 2) push(LAMPS[0][0], LAMPS[0][1], 9 * wide, 11 * wide, 12);
  if (L >= 3) push(LAMPS[1][0], LAMPS[1][1], 9 * wide, 11 * wide, 12);
  if (L < 2 || S.view === 'coop') for (const e of extra) push(...e);
  else for (const e of extra) if (e[4] === 0) push(e[0], e[1], 0, 0, 0);
  U.uLN.value = n;
}

// ------------------------------------------------------------------ camera
function placeCamera() {
  const d = DISTS[S.dist];
  let cx = 0, ty = 1.1, cz = 0;
  if (S.view === 'enemies') { cx = 0; ty = 1.5; }
  if (S.view === 'focus') { const f = FOCUS[S.focus]; ty = f === 'lampEater' ? 2.6 : f === 'snuffer' ? 1.6 : f === 'gloam' ? 1.2 : f === 'wisp' ? 1.0 : 1.0; }
  if (S.view === 'coop') { ty = 0.8; }
  if (S.view === 'beacon') ty = S.dist === 3 ? 2.2 : 1.55;
  const a = S.camYaw + (S.view === 'beacon' ? beaconYaw : 0);
  if (S.view === 'viewmodel') { camera.position.set(0, DATA.player.eyeHeight, 3.5); camera.lookAt(0, 1.1, -10); return; }
  camera.position.set(cx + Math.sin(a) * d, DATA.player.eyeHeight + (S.view === 'coop' ? 2.5 : 0) + (S.view === 'beacon' && S.dist === 3 ? 0.6 : 0), cz + Math.cos(a) * d);
  camera.lookAt(cx, ty, cz);
}

// ------------------------------------------------------------------ first-person lanterns (viewmodel view)
const vmScene = new THREE.Scene();
const vmCam = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
const vms = AVATAR_CLASSES.map((c, i) => {
  const V = viewmodelLantern(c);
  const g = new THREE.Group(); g.add(V.L); V.L.position.set(0, -0.06, 0);
  g.add(V.arm);   // the class's gloved fist, sleeve and cuff (the game's viewmodel uses the same)
  g.scale.setScalar(0.6); g.position.set(-0.36 + i * 0.24, -0.02, -0.62); g.rotation.set(0.15, -0.35, 0.05);
  vmScene.add(g);
  V.glassMat.color.set(new THREE.Color(CLASS_LOOK[c].color).lerp(new THREE.Color(1, 1, 1), 0.55));
  return V;
});

// ------------------------------------------------------------------ UI
function buttons(id, items, cur, onPick) {
  const el = document.getElementById(id); el.innerHTML = '';
  items.forEach((it, i) => { const b = document.createElement('button'); b.textContent = it; if (i === cur) b.className = 'on'; b.onclick = () => { onPick(i); refreshUI(); }; el.appendChild(b); });
}
function refreshUI() {
  buttons('v-view', VIEWS, VIEWS.indexOf(S.view), (i) => { S.view = VIEWS[i]; });
  buttons('v-model', FOCUS.map((f) => CLASS_LOOK[f] ? CLASS_LOOK[f].name : f), S.focus, (i) => { S.focus = i; S.view = 'focus'; });
  const enemyish = S.view === 'enemies' || (S.view === 'focus' && S.focus >= 4);
  buttons('v-pose', enemyish ? EN_POSES : AV_POSES, enemyish ? S.enPose : S.avPose, (i) => { if (enemyish) S.enPose = i; else S.avPose = i; });
  buttons('v-light', LIGHTS, S.light, (i) => { S.light = i; });
  buttons('v-dist', DISTS.map((d) => d + ' m'), S.dist, (i) => { S.dist = i; });
  const opts = document.getElementById('v-opts'); opts.innerHTML = '';
  for (const [k, lbl] of [['fog', 'Fog'], ['old', 'Old (v8.6)'], ['elite', 'Elite'], ['rings', 'Glow rings'], ['paused', 'Pause']]) {
    const b = document.createElement('button'); b.textContent = lbl; if (S[k]) b.className = 'on'; b.onclick = () => { S[k] = !S[k]; refreshUI(); }; opts.appendChild(b);
  }
  const hb = document.createElement('button'); hb.textContent = `Boss HP ${Math.round(S.hp * 100)}%`; hb.onclick = () => { S.hp = S.hp <= 0.2 ? 1 : +(S.hp - 1 / 6).toFixed(3); refreshUI(); }; opts.appendChild(hb);
  document.getElementById('ui').className = S.ui ? '' : 'hide';
  const pose = enemyish ? EN_POSES[S.enPose] : AV_POSES[S.avPose];
  label.textContent = `${S.old ? 'OLD v8.6' : 'NEW v9'} · ${S.view === 'focus' ? (CLASS_LOOK[FOCUS[S.focus]] ? CLASS_LOOK[FOCUS[S.focus]].name : FOCUS[S.focus]) : S.view} · ${S.view === 'coop' ? 'beams' : pose} · ${LIGHTS[S.light]} · ${S.view === 'viewmodel' ? 'first person' : DISTS[S.dist] + ' m'}${S.fog ? '' : ' · no fog'}${S.elite ? ' · elite' : ''}`;
}
window.addEventListener('keydown', (ev) => {
  const k = ev.key, enemyish = S.view === 'enemies' || (S.view === 'focus' && S.focus >= 4);
  if (k >= '1' && k <= '6') S.view = VIEWS[+k - 1];
  else if (k === 'ArrowRight') { S.focus = (S.focus + 1) % FOCUS.length; S.view = 'focus'; }
  else if (k === 'ArrowLeft') { S.focus = (S.focus + FOCUS.length - 1) % FOCUS.length; S.view = 'focus'; }
  else if (k === 'ArrowDown' || k === 'ArrowUp') { const d = k === 'ArrowDown' ? 1 : -1; if (enemyish) S.enPose = (S.enPose + d + EN_POSES.length) % EN_POSES.length; else S.avPose = (S.avPose + d + AV_POSES.length) % AV_POSES.length; }
  else if (k === 'l' || k === 'L') S.light = (S.light + 1) % LIGHTS.length;
  else if (k === 'd' || k === 'D') S.dist = (S.dist + 1) % DISTS.length;
  else if (k === 'f' || k === 'F') S.fog = !S.fog;
  else if (k === 'o' || k === 'O') S.old = !S.old;
  else if (k === 'e' || k === 'E') S.elite = !S.elite;
  else if (k === 'h' || k === 'H') S.hp = S.hp <= 0.2 ? 1 : +(S.hp - 1 / 6).toFixed(3);
  else if (k === 'u' || k === 'U') S.ui = !S.ui;
  else if (k === ' ') S.paused = !S.paused;
  else return;
  ev.preventDefault(); refreshUI();
});

// ------------------------------------------------------------------ loop
let t = 0, last = performance.now(), beaconYaw = 0.5;
const fxHalo = [];
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); post.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); vmCam.aspect = w / h; vmCam.updateProjectionMatrix();
  fx.setScale(h * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)));
}
window.addEventListener('resize', resize); resize();
function frame(dt) {
  if (!S.paused) { t += dt; if (S.view === 'beacon' && S.loopT === null) beaconYaw += dt * 0.18; }
  const tt = S.loopT !== null ? S.loopT : t;
  U.uTime.value = tt;
  placeCamera();
  U.uCam.value.copy(camera.position);
  U.uFogDen.value = S.fog ? DATA.fog.density + (DATA.fog.murkDensity - DATA.fog.density) * (S.light === 0 ? 1 : 0) : 0;
  U.uFogK.value.z = S.fog ? DATA.fog.darkMax : 0;
  U.uBeamB.value.z = 0;
  fxHalo.length = 0;
  const extra = placeAll(tt, S.paused || S.loopT !== null ? 1 / 60 : dt);
  setLights(extra);
  // halos: street lamps (lit from Lit up; the far ones always), the snuffer's target
  LAMPS.forEach(([x, z], i) => { if (i >= 2 || S.light >= 2) fxHalo.push({ x, y: 3.45, z, size: 2.2, r: 1, g: 0.72, b: 0.35, a: 0.55 }); });
  fx.setHalos(fxHalo);
  fx.update(S.paused ? 0 : dt);
  vms.forEach((V) => V.update(tt, { castT: tt % 1.5, beam: false }));
  renderer.info.reset();
  const pp = flag('post');
  if (pp) post.begin();
  renderer.clear();
  renderer.render(scene, camera);
  if (S.view === 'viewmodel') { renderer.clearDepth(); renderer.render(vmScene, vmCam); }
  if (pp) post.end();
}
function loop() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  frame(dt);
  requestAnimationFrame(loop);
}
refreshUI();
requestAnimationFrame(loop);

// ------------------------------------------------------------------ tools
function allMeshes() { const out = []; scene.traverse((o) => { if (o.isMesh || o.isSprite || o.isPoints) out.push(o); }); return out; }
// render one model alone and read the draw/triangle counters
function measureOne(objs) {
  const all = allMeshes(), was = all.map((o) => o.visible);
  const keep = new Set(); for (const r of objs) r.traverse((o) => keep.add(o));
  all.forEach((o) => { if (!keep.has(o)) o.visible = false; });
  for (const r of objs) r.traverse((o) => { if (o.isMesh || o.isSprite) o.visible = true; });
  renderer.info.reset(); renderer.clear(); renderer.render(scene, camera);
  const r = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
  all.forEach((o, i) => { o.visible = was[i]; });
  return r;
}
window.__gallery = {
  S, ready: true, beacon,
  set(o) { Object.assign(S, o); refreshUI(); for (let i = 0; i < (o.warm ?? 30); i++) frame(1 / 60); return label.textContent; },
  frames(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) frame(dt); },
  measure() {
    const rows = [];
    // body only (one draw) and full (body + beam + pool + halo) for avatars; enemies are one mesh
    S.view = 'avatars'; S.avPose = AV_POSES.indexOf('beam down'); frame(1 / 60);
    for (const c of AVATAR_CLASSES) {
      const A = models.avatars[c];
      rows.push({ model: 'avatar ' + c, rigTris: A.rig.tris, body: measureOne([A.body]), withBeam: measureOne([A.root]) });
      const O = models.oldAvatars[c]; O.g.visible = true; O.beamPivot.visible = true;
      rows.push({ model: 'OLD avatar', body: measureOne([O.body]), withBeam: measureOne([O.g]) }); O.g.visible = false;
    }
    for (const t of ENEMY_TYPES) {
      const M = models.enemies[t]; rows.push({ model: 'enemy ' + t, rigTris: M.rig.tris, full: measureOne([M.mesh]) });
      if (models.elites[t]) rows.push({ model: 'elite ' + t, rigTris: models.elites[t].rig.tris, full: measureOne([models.elites[t].mesh]) });
      const O = models.oldEnemies[t]; rows.push({ model: 'OLD ' + t, tris: O.mesh.geometry.attributes.position.count / 3, full: measureOne([O.mesh]) });
    }
    rows.push({ model: 'viewmodel lanterns', tris: vms.map((V) => { let n = 0; V.L.traverse((o) => { if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); V.arm.traverse((o) => { if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); return n; }), meshes: vms.map((V) => { let n = 0; V.L.traverse((o) => { if (o.isMesh) n++; }); V.arm.traverse((o) => { if (o.isMesh) n++; }); return n; }) });
    rows.push({ model: 'arc beacon (baked PBR test)', tris: beacon.tris });
    return rows;
  },
};

// ------------------------------------------------------------------ feedback: a pre-filled GitHub issue (like the game's)
const fb = document.getElementById('fb');
fb.addEventListener('click', () => {
  const looking = label.textContent || '';
  const body = [
    `**Looking at:** ${looking}`, '',
    '**What looks good?**', '', '', '',
    '**What looks odd, silly or wrong? (which model, which pose)**', '', '', '',
    '**Can you tell the four classes apart at a glance, and from far away?**', '', '', '',
    '**Do the Murk creatures look creepy enough? Which one is best, which one is weakest?**', '', '', '',
    '<details><summary>Gallery info (added automatically)</summary>', '', '```',
    `Page: model gallery`, `View: ${looking}`, `Screen: ${innerWidth}x${innerHeight}`, `User agent: ${navigator.userAgent}`,
    '```', '</details>',
  ].join('\n');
  const q = new URLSearchParams({ labels: 'feedback,ptr', title: `PTR model gallery feedback: ${looking.split(' · ')[1] || 'models'}`, body });
  fb.href = 'https://github.com/codename-jamo/Lumenfall/issues/new?' + q.toString();
});
