// v9 Murk models: Wisp ("the drowned flame"), Gloam ("the coal-sack brute"), Snuffer ("the verger"), Lamp-Eater ("the
// quilled glutton"). Each is ONE rigged draw (rig.js) with the enemy rim/fog look (shaders.js rigEnemyMaterial):
// bone-driven tells, rise / death animations, Dark / Lit / Blazing looks, an elite tier (bone-white mask), a watcher eye
// column, and a "pinned" pose (the Tinkerer's traps).
//
//   const m = createEnemyModel('gloam', { tier: 0 });  scene.add(m.mesh);
//   each frame: const events = m.update(state, dt, camera.position);   // state: see enemyState(); events: fx/audio cues
//
// The state mirrors the co-op enemy snapshot row (net.js m.E), so host and clients draw the same thing.
import * as THREE from 'three';
import { rigEnemyMaterial } from '../shaders.js';
import { RigBuilder, Pose, clamp01, smooth01, approach } from './rig.js';
import { streetLampModel } from '../props.js';

export const ENEMY_TYPES = ['wisp', 'gloam', 'snuffer', 'lampEater'];
export const GLOW = { wisp: 0x8ff7e4, gloam: 0xffb347, snuffer: 0x9be9ff, lampEater: 0x7fffe0 };
// seconds of death animation before the model is gone (enemies.js removes the mesh after this; was dissolveTime 0.6)
export const DEATH_TIME = { wisp: 0.6, gloam: 1.0, snuffer: 1.15, lampEater: 2.6 };
// snapshot flag bits (net.js m.E row[9]); PINNED is new (the Tinkerer's Snap Trap)
export const F = { BEAMED: 1, SURGE: 2, DEAD: 4, PHASE2: 8, GUTTER: 16, STRIKE: 32, PINNED: 64, ELITE: 128 };

const BODY = [0.07, 0.11, 0.12];
const BODY2 = [0.05, 0.08, 0.09];                 // a darker second tone (talons, inner robe)
const MASK = [0.74, 0.7, 0.6];                    // elite: cracked bone-white mask
const GLOWC = 1, SLOT = (k) => 3 + k, CRAWL = 11, EYE = (k) => 2 + k / 10;

// ---------------------------------------------------------------------------------------------- state
// One enemy's look this frame. type/state/sp/hp/lvl/rise/flags/scale are the snapshot row fields; tier is new.
export function enemyState(type = 'wisp') {
  return {
    type, state: 'approach', sp: 0, hp: 1, lvl: 0, rise: 1, flags: 0, scale: 1, tier: 0,
    x: 0, y: 0, z: 0, yaw: 0, flash: 0, deadT: 0,
    // snuffer: the light it is going for (world x, z), street lamp (high) or not, snuff progress 0..1, its colour
    snuffX: null, snuffZ: null, snuffHigh: false, snuffF: 0, snuffCol: 0xffc070,
    // lamp-eater: the lamp it tells / lunges / drinks at (world x, z) (row[12], row[13])
    lampX: null, lampZ: null,
    speed: null,          // m/s if known (else estimated from position change)
  };
}

// ---------------------------------------------------------------------------------------------- geometry
function wisp(R, tier) {
  const root = R.bone('root', null, [0, 0, 0]);
  const head = R.bone('head', root, [0, 0, 0]);
  const ribs = [R.bone('rib0', root, [-0.11, 0.02, -0.16]), R.bone('rib1', root, [0.11, 0.02, -0.16]), R.bone('rib2', root, [0, 0.08, -0.2])];
  const eyeL = R.bone('eyeL', head, [-0.1, 0.07, 0.29]), eyeR = R.bone('eyeR', head, [0.1, 0.07, 0.29]);
  const slit = R.bone('slit', head, [0, 0.07, 0.31]);
  // a teardrop head: the round end is the face, the point trails up and back
  R.add(R.lathe([[0.0, -0.3], [0.19, -0.23], [0.27, -0.06], [0.24, 0.12], [0.15, 0.3], [0.05, 0.47], [0, 0.56]], 9), { bone: head, rot: [-1.2, 0, 0], at: [0, 0.02, 0.02], col: BODY });
  // the face: a skull of dim bone-light (glow slot 0) with hollow black sockets, a pinprick of the drowned flame deep in
  // each, and a nose cavity. No mouth: nothing that can read as a grin.
  R.add(R.ball(0.17, 8, 6), { bone: head, at: [0, 0.035, 0.255], s: [1.1, 1.1, 0.5], col: BODY, glow: SLOT(0) });       // the skull face, one piece, proud of the head
  for (const sx of [-1, 1]) R.add(R.ball(0.052, 7, 5), { bone: head, at: [0.072 * sx, 0.065, 0.322], rot: [0, 0, 0.35 * sx], s: [1.15, 0.95, 0.55], col: [0, 0, 0] });
  for (const sx of [-1, 1]) R.add(R.ball(0.04, 6, 4), { bone: head, at: [0.125 * sx, -0.075, 0.31], rot: [0, 0, -0.6 * sx], s: [0.7, 1.5, 0.5], col: BODY2 });   // hollow cheeks: the face tapers to a jaw
  R.add(R.cone(0.026, 0.055, 3), { bone: head, at: [0, -0.025, 0.33], s: [1, 1, 0.45], col: [0, 0, 0] });               // nose cavity, point up
  for (const [b, x] of [[eyeL, -0.072], [eyeR, 0.072]]) R.add(R.ball(0.014, 4, 3), { bone: b, at: [x, 0.06, 0.342], col: [1, 1, 1], glow: GLOWC });
  R.add(R.box(0.26, 0.045, 0.03), { bone: slit, at: [0, 0.07, 0.35], col: [1, 1, 1], glow: GLOWC });
  // watcher eye column (lit only while watching)
  [[0.19, 0.045], [-0.03, 0.04], [0.28, 0.035]].forEach(([y, r], k) => { for (const s of [-1, 1]) R.add(R.oct(r), { bone: head, at: [(0.2 + 0.015 * k) * s, y, 0.14 - Math.abs(y - 0.07) * 0.4], col: BODY, glow: EYE(k) }); });
  // three ragged smoke ribbons: the tail
  ribs.forEach((b, i) => {
    const L = 0.95 - i * 0.12, pv = R.bones[b].pivot;
    R.add(R.ribbon(L, 0.17, 0.015, 5, -0.1, i === 2 ? 0.9 : (i ? 1 : -1) * 0.6), { bone: b, at: [pv.x, pv.y, pv.z], rot: [0.75, (i - 1) * 0.35, 0], col: BODY,
      wob: (v) => clamp01((pv.y - v.y) / L + 0.15) * 1.3 });
  });
  if (tier) maskParts(R, head, [0, 0.07, 0.25], 0.2, 0.16);
}

function gloam(R, tier) {
  const root = R.bone('root', null, [0, 0, 0]);
  const pelvis = R.bone('pelvis', root, [0, 0.95, -0.1]);
  const torso = R.bone('torso', pelvis, [0, 1.1, -0.05]);
  const head = R.bone('head', torso, [0, 1.62, 0.5]);
  const sh = [[-1, 'armL', 'foreL'], [1, 'armR', 'foreR']];
  for (const [s, a, f] of sh) { R.bone(a, torso, [0.62 * s, 1.68, 0.25]); R.bone(f, a, [0.76 * s, 1.02, 0.42]); }
  const legL = R.bone('legL', pelvis, [-0.32, 0.9, -0.15]), legR = R.bone('legR', pelvis, [0.32, 0.9, -0.15]);
  // the coal sack: torso, hunched shoulders, a low head
  R.add(R.ball(0.74, 10, 7), { bone: torso, at: [0, 1.32, 0], s: [1.0, 0.95, 0.82], col: BODY });
  R.add(R.ball(0.56, 9, 6), { bone: torso, at: [0, 1.74, 0.12], s: [1.45, 0.68, 0.95], col: BODY });
  R.add(R.ball(0.27, 8, 6), { bone: head, at: [0, 1.6, 0.74], s: [1, 0.9, 1.05], col: BODY });
  R.add(R.box(0.36, 0.08, 0.16), { bone: head, at: [0, 1.73, 0.86], rot: [0.3, 0, 0], col: BODY2 });          // brow ridge
  R.add(R.box(0.3, 0.1, 0.2), { bone: head, at: [0, 1.44, 0.85], rot: [-0.2, 0, 0], col: BODY2 });           // underbite
  for (const s of [-1, 1]) R.add(R.ball(0.058, 5, 4), { bone: head, at: [0.1 * s, 1.655, tier ? 1.0 : 0.975], s: [1.2, 0.8, 1], col: [1, 1, 1], glow: GLOWC });
  [[1.8, 0.042], [1.52, 0.04], [1.9, 0.036]].forEach(([y, r], k) => { for (const s of [-1, 1]) R.add(R.oct(r), { bone: head, at: [(0.12 + 0.04 * k) * s, y, 0.92 - Math.abs(y - 1.66) * 0.6], col: BODY, glow: EYE(k) }); });
  // the cracked furnace grille in its chest (it swallows light): a glowing disc behind iron bars, cracks radiating
  R.add(R.cyl(0.3, 0.3, 0.05, 9), { bone: torso, at: [0, 1.24, 0.585], rot: [Math.PI / 2, 0, 0], col: [1, 1, 1], glow: GLOWC });
  for (let i = 0; i < 5; i++) R.add(R.box(0.055, 0.58 - Math.abs(i - 2) * 0.12, 0.07), { bone: torso, at: [(i - 2) * 0.12, 1.24, 0.625], col: BODY2 });
  R.add(R.torus(0.31, 0.04, 3, 10), { bone: torso, at: [0, 1.24, 0.6], col: BODY2 });
  [[0.42, 1.42, 0.55, 0.6], [-0.44, 1.38, 0.55, -0.5], [0.36, 1.0, 0.56, -0.7], [-0.3, 0.98, 0.58, 0.9], [0.05, 1.58, 0.56, 1.45]].forEach(([x, y, z, a]) =>
    R.add(R.box(0.34, 0.035, 0.035), { bone: torso, at: [x, y, z], rot: [0, -x * 0.9, a], col: [1, 1, 1], glow: GLOWC }));
  // 1.5 m arms ending in three talons (knuckle-walker)
  for (const [s, a, f] of sh) {
    R.add(R.limb([0.62 * s, 1.68, 0.25], [0.76 * s, 1.02, 0.42], 0.19, 0.15, 6), { bone: a, col: BODY });
    R.add(R.limb([0.76 * s, 1.02, 0.42], [0.8 * s, 0.24, 0.56], 0.16, 0.22, 6), { bone: f, col: BODY });
    R.add(R.box(0.3, 0.16, 0.26), { bone: f, at: [0.8 * s, 0.16, 0.6], col: BODY });
    for (let i = 0; i < 3; i++) R.add(R.cone(0.045, 0.32, 4), { bone: f, at: [(0.8 + (i - 1) * 0.1) * s, 0.1, 0.84], rot: [Math.PI / 2 + 0.35, 0, 0], col: BODY2 });
  }
  // short thick legs
  for (const [s, b] of [[-1, legL], [1, legR]]) {
    R.add(R.limb([0.32 * s, 0.95, -0.15], [0.36 * s, 0.1, -0.1], 0.2, 0.16, 6), { bone: b, col: BODY });
    R.add(R.box(0.28, 0.12, 0.38), { bone: b, at: [0.36 * s, 0.06, 0.0], col: BODY2 });
  }
  if (tier) maskParts(R, head, [0, 1.64, 0.95], 0.28, 0.22);
}

function snuffer(R, tier) {
  const root = R.bone('root', null, [0, 0, 0]);
  const body = R.bone('body', root, [0, 0.2, 0]);
  const chest = R.bone('chest', body, [0, 1.5, 0]);
  const hood = R.bone('hood', chest, [0, 2.02, 0.02]);
  const armL = R.bone('armL', chest, [-0.21, 1.86, 0.04]), armR = R.bone('armR', chest, [0.21, 1.86, 0.04]);
  const pole = R.bone('pole', chest, POLE.grip);
  const bell = R.bone('bell', pole, POLE.top);
  // a gaunt robe (two pieces so the chest can bend) whose hem frays into five smoke ribbons; no feet
  R.add(R.lathe([[0.46, 0.42], [0.4, 0.75], [0.3, 1.15], [0.24, 1.52]], 8), { bone: body, col: BODY });
  R.add(R.lathe([[0.24, 1.5], [0.275, 1.8], [0.21, 1.96], [0.1, 2.04]], 8), { bone: chest, col: BODY });
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2 + 0.3;
    R.add(R.ribbon(0.62, 0.42, 0.02, 4, 0.05, 0.4), { bone: body, at: [Math.sin(a) * 0.42, 0.45, Math.cos(a) * 0.42], rot: [0.12, a + Math.PI / 2, 0], col: BODY,
      wob: (v) => clamp01((0.45 - v.y) / 0.62) * 1.5 });
  }
  // the hood: a peaked cowl, open at the face; a dark void that glows as it feeds, two pale eyes
  R.add(R.lathe([[0.2, 1.9], [0.245, 2.04], [0.21, 2.22], [0.12, 2.4], [0.02, 2.56]], 8, 0.8, Math.PI * 2 - 1.6), { bone: hood, rot: [-0.25, 0, 0], at: [0, 0.065, 0.52], col: BODY });
  R.add(R.cyl(0.13, 0.13, 0.03, 7), { bone: hood, at: [0, 2.12, 0.13], rot: [Math.PI / 2 - 0.1, 0, 0], col: [0.01, 0.015, 0.02], glow: SLOT(1) });
  for (const s of [-1, 1]) R.add(R.oct(0.045), { bone: hood, at: [0.07 * s, 2.15, tier ? 0.2 : 0.18], s: [1.2, 0.8, 1], col: [1, 1, 1], glow: GLOWC });
  // long arms: upper arm (aimed at the elbow each frame), forearm + long-fingered hand ride the pole
  for (const [s, b, el, hd] of [[-1, armL, POLE.elbowL, POLE.handL], [1, armR, POLE.elbowR, POLE.handR]]) {
    R.add(R.limb([0.21 * s, 1.86, 0.04], el, 0.055, 0.045, 5), { bone: b, col: BODY });
    R.add(R.limb(el, hd, 0.045, 0.032, 5), { bone: pole, col: BODY });
    for (let i = 0; i < 3; i++) R.add(R.cone(0.014, 0.17, 3), { bone: pole, at: [hd[0] + (i - 1) * 0.02, hd[1] - 0.02, hd[2] + 0.06], rot: [-Math.PI / 2 + 0.6, 0, (i - 1) * 0.3], col: BODY2 });
  }
  // the pole: the light it drinks crawls up it from the bell (crawl glow, param 0 at the top .. 1 at the lower hand)
  const len = POLE.len;
  R.add(R.limb(POLE.bottom, POLE.top, 0.024, 0.02, 4), { bone: pole, col: BODY, glow: CRAWL,
    p: (v) => { const t = (v.y - POLE.bottom[1]) / (POLE.top[1] - POLE.bottom[1]); return (1 - t) * len / (len * 0.68); } });
  // the bell, hanging from the top hook: interior fills with the victim light's colour, a slow glint on the rim
  const T = POLE.top;
  R.add(R.box(0.04, 0.12, 0.04), { bone: bell, at: [T[0], T[1] - 0.04, T[2]], col: BODY2 });
  R.add(R.lathe([[0.17, -0.42], [0.15, -0.36], [0.1, -0.22], [0.045, -0.13], [0.0, -0.1]], 8), { bone: bell, at: [T[0], T[1], T[2]], col: BODY });
  R.add(R.cone(0.13, 0.26, 7), { bone: bell, at: [T[0], T[1] - 0.29, T[2]], rot: [Math.PI, 0, 0], col: BODY2, glow: SLOT(0) });
  R.add(R.torus(0.165, 0.014, 3, 9), { bone: bell, at: [T[0], T[1] - 0.41, T[2]], rot: [Math.PI / 2, 0, 0], col: BODY2, glow: SLOT(2) });
  if (tier) maskParts(R, hood, [0, 2.14, 0.15], 0.15, 0.14);
}
// the Snuffer's pole in rest space: held diagonally in front, bell hook at the top (3.1 m)
const POLE = (() => {
  const bottom = [0.1, 0.62, 0.22], top = [0.44, 3.12, 0.52];
  const at = (t) => bottom.map((b, i) => b + (top[i] - b) * t);
  const len = Math.hypot(top[0] - bottom[0], top[1] - bottom[1], top[2] - bottom[2]);
  const handL = at(0.3), handR = at(0.45);
  return { bottom, top, len, handL, handR, grip: at(0.375), elbowL: [-0.17, 1.42, 0.26], elbowR: [0.4, 1.56, 0.14] };
})();

function lampEater(R, tier) {
  void tier;
  const root = R.bone('root', null, [0, 0, 0]);
  const pelvis = R.bone('pelvis', root, [0, 1.4, -0.25]);
  const torso = R.bone('torso', pelvis, [0, 1.9, 0]);
  const head = R.bone('head', torso, [0, 3.15, 0.95]);
  const jawL = R.bone('jawL', head, [-0.05, 3.2, 1.25]), jawR = R.bone('jawR', head, [0.05, 3.2, 1.25]);
  for (const s of [-1, 1]) {
    const a = R.bone(s < 0 ? 'armL' : 'armR', torso, [1.3 * s, 3.05, 0.5]);
    void a;
  }
  const legL = R.bone('legL', pelvis, [-0.72, 1.45, -0.3]), legR = R.bone('legR', pelvis, [0.72, 1.45, -0.3]);
  // the mass: hunched torso, a hump, a sagging belly
  R.add(R.ball(1.1, 12, 8), { bone: torso, at: [0, 2.45, 0], s: [1.4, 1.12, 1.1], col: BODY });
  R.add(R.ball(0.9, 10, 7), { bone: torso, at: [0, 3.25, -0.15], s: [1.7, 0.85, 1.05], col: BODY });
  R.add(R.ball(0.8, 9, 6), { bone: torso, at: [0, 1.85, 0.45], s: [1.25, 0.9, 1.0], col: BODY2 });
  // the core in its chest behind cage ribs (amber when it stands in Blazing: vulnerable)
  R.add(R.ball(0.42, 8, 6), { bone: torso, at: [0, 2.45, 1.12], s: [1, 1, 0.7], col: [1, 1, 1], glow: GLOWC });
  for (let i = 0; i < 4; i++) R.add(R.torus(0.5, 0.05, 3, 8, Math.PI * 0.85), { bone: torso, at: [0, 2.05 + i * 0.26, 1.08 - Math.abs(i - 1.5) * 0.06], rot: [0, 0, Math.PI * 0.075 + Math.PI], s: [1, 0.55, 1], col: BODY2 });
  // the head: low and forward, a heavy brow, small eyes, the vertical split jaw (two halves that swing open sideways)
  R.add(R.ball(0.55, 9, 7), { bone: head, at: [0, 3.4, 1.2], s: [1.15, 0.85, 1.05], col: BODY });
  R.add(R.box(1.0, 0.16, 0.35), { bone: head, at: [0, 3.66, 1.55], rot: [0.35, 0, 0], col: BODY2 });
  for (const s of [-1, 1]) R.add(R.ball(0.075, 5, 4), { bone: head, at: [0.26 * s, 3.55, 1.72], s: [1.3, 0.8, 1], col: [1, 1, 1], glow: GLOWC });
  R.add(R.ball(0.3, 7, 5), { bone: head, at: [0, 3.05, 1.45], col: [1, 1, 1], glow: SLOT(6) });   // the maw's glow, seen when it gapes
  for (const [s, b] of [[-1, jawL], [1, jawR]]) {
    R.add(new THREE.SphereGeometry(0.5, 7, 6, s < 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI), { bone: b, at: [0.03 * s, 3.02, 1.55], s: [0.62, 1.25, 1.0], col: BODY });
    for (let i = 0; i < 4; i++) R.add(R.cone(0.045, 0.2, 3), { bone: b, at: [0.04 * s, 2.6 + i * 0.22, 1.98 - Math.abs(i - 1.5) * 0.12], rot: [0, 0, s * Math.PI / 2], col: [0.36, 0.38, 0.34] });
  }
  // massive forelimbs on the knuckles, short legs
  for (const s of [-1, 1]) {
    const a = s < 0 ? 'armL' : 'armR';
    R.add(R.limb([1.3 * s, 3.05, 0.5], [1.75 * s, 1.75, 0.95], 0.45, 0.36, 7), { bone: a, col: BODY });
    R.add(R.limb([1.75 * s, 1.75, 0.95], [1.72 * s, 0.32, 1.25], 0.36, 0.5, 7), { bone: a, col: BODY });
    R.add(R.box(0.7, 0.3, 0.55), { bone: a, at: [1.72 * s, 0.2, 1.35], col: BODY2 });
    for (let i = 0; i < 3; i++) R.add(R.cone(0.07, 0.5, 4), { bone: a, at: [(1.72 + (i - 1) * 0.2) * s, 0.12, 1.75], rot: [Math.PI / 2 + 0.3, 0, 0], col: BODY2 });
  }
  for (const [s, b] of [[-1, legL], [1, legR]]) {
    R.add(R.limb([0.72 * s, 1.5, -0.3], [0.8 * s, 0.12, -0.2], 0.45, 0.34, 7), { bone: b, col: BODY });
    R.add(R.box(0.6, 0.2, 0.75), { bone: b, at: [0.8 * s, 0.1, 0.0], col: BODY2 });
  }
  // the quills: six crooked, swallowed street-lamp posts on its spine (props.js streetLampModel at 0.6); the glass heads
  // are its health and phase readout (glow slots 0..5)
  QUILLS.forEach((q, k) => {
    const b = R.bone('quill' + k, torso, q.base);
    const parts = []; const glass = streetLampModel({ x: 0, z: 0, id: k * 3 + 1, kind: 'x' }, parts);
    const keep = parts.slice(3);                                           // the foot sits inside the body
    const M = new THREE.Matrix4().compose(new THREE.Vector3(...q.base), new THREE.Quaternion().setFromEuler(new THREE.Euler(q.rx, q.ry, q.rz, 'YXZ')), new THREE.Vector3(QS, QS, QS));
    M.multiply(new THREE.Matrix4().makeTranslation(0, -0.9, 0));            // sink the lower post into the hump
    for (const g of keep) { g.applyMatrix4(M); R.add(g, { bone: b, col: BODY2 }); }
    glass.applyMatrix4(M); R.add(glass, { bone: b, col: BODY2, glow: SLOT(k) });
  });
}
const QS = 0.7;   // quill scale (street lamp posts)
const QUILLS = [
  { base: [-0.55, 3.75, 0.55], rx: 0.2, ry: 0, rz: 0.55 }, { base: [0.5, 3.85, 0.35], rx: 0.05, ry: 0, rz: -0.45 },
  { base: [-0.35, 3.95, -0.2], rx: -0.25, ry: 0, rz: 0.3 }, { base: [0.4, 3.9, -0.4], rx: -0.4, ry: 0, rz: -0.25 },
  { base: [-0.2, 3.6, -0.85], rx: -0.75, ry: 0, rz: 0.2 }, { base: [0.3, 3.45, -0.95], rx: -0.95, ry: 0, rz: -0.35 },
];

// elite: a cracked bone-white mask over the face (the glowing eyes sit just in front of it)
function maskParts(R, bone, at, w, h) {
  R.add(new THREE.SphereGeometry(1, 7, 5, Math.PI * 0.08, Math.PI * 0.84, Math.PI * 0.2, Math.PI * 0.62), { bone, at: [at[0], at[1], at[2] - w * 0.55], s: [w, h, w * 0.8], col: MASK });
  R.add(R.box(w * 0.08, h * 1.1, 0.02), { bone, at: [at[0] + w * 0.25, at[1] - h * 0.1, at[2] + w * 0.78], rot: [0, 0, 0.35], col: BODY2 });
  R.add(R.box(w * 0.5, w * 0.06, 0.02), { bone, at: [at[0] - w * 0.3, at[1] + h * 0.3, at[2] + w * 0.75], rot: [0, 0, -0.5], col: BODY2 });
}

const BUILD = { wisp, gloam, snuffer, lampEater };
const rigs = {};
export function enemyRig(type, tier = 0) {
  const key = type + ':' + (tier ? 1 : 0);
  if (rigs[key]) return rigs[key];
  const R = new RigBuilder();
  BUILD[type](R, tier ? 1 : 0);
  return (rigs[key] = R.build());
}

// ---------------------------------------------------------------------------------------------- the model
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Color();
const TEALW = new THREE.Color(0.72, 1.0, 0.92), HOTQ = new THREE.Color(1.0, 0.72, 0.35), DEADQ = new THREE.Color(0.18, 0.22, 0.22);

export function createEnemyModel(type, opts = {}) {
  const tier = opts.tier ? 1 : 0;
  const rig = enemyRig(type, tier);
  const pose = new Pose(rig);
  const mat = rigEnemyMaterial(GLOW[type], pose.mats);
  const mesh = new THREE.Mesh(rig.geometry, mat);
  mesh.frustumCulled = false;
  const U = mat.uniforms;
  const S = { t: Math.random() * 10, phase: Math.random() * 6, prevState: 'approach', slam: 0, wTell: 0, wWind: 0, wSnuff: 0, wEye: 0, wPin: 0,
    wRoar: 0, wDrink: 0, wLT: 0, wLunge: 0, wWatch: 0, wScat: 0, erode: 0, lx: null, lz: null, sp: 0, deadT: 0, wasDead: false, popped: 0, bellRung: false,
    ember: 0, hot: 0, jit: 0, poleAim: 0 };
  const events = [];
  const ev = (k, x, y, z, n = 1) => { events.push({ k, x, y, z, n }); };
  const local = (x, y, z, out = _v) => out.set(x, y, z).applyMatrix4(mesh.matrixWorld);

  function update(s, dt, camPos) {
    events.length = 0;
    S.t += dt;
    const t = S.t, st = s.state, fl = s.flags || 0;
    const dead = !!(fl & F.DEAD) || s.deadT > 0;
    const pinned = !!(fl & F.PINNED) && type !== 'lampEater';
    const gutter = !!(fl & F.GUTTER);
    const scale = (s.scale || 1) * (tier ? 1.15 : 1);
    // speed from position change (snapshot rows have no velocity)
    if (S.lx !== null && dt > 0) S.sp = approach(S.sp, Math.hypot(s.x - S.lx, s.z - S.lz) / dt, 8, dt);
    S.lx = s.x; S.lz = s.z;
    const speed = s.speed ?? S.sp;
    const mv = clamp01(speed / (type === 'wisp' ? 5 : type === 'lampEater' ? 2 : 2.5)) * (pinned ? 0 : 1);
    S.phase += dt * (type === 'wisp' ? 3 : 1.2 + speed * (type === 'lampEater' ? 0.5 : 0.9)) * Math.PI;
    const ph = S.phase;
    // strike / slam onset: the snapshot's strike flag, or the wind-up just ended
    if ((fl & F.STRIKE && S.slam <= 0 && S.prevState === 'windup') || (S.prevState === 'windup' && st !== 'windup' && !dead)) {
      S.slam = 0.32;
      if (type === 'gloam') { const h = local(0, 0.1, 0.9); ev('slam', h.x, 0.05, h.z, 1); }
      if (type === 'lampEater') { const h = local(0, 0.1, 1.8); ev('slam', h.x, 0.05, h.z, 2); }
    }
    S.slam = Math.max(0, S.slam - dt);
    S.prevState = st;
    // blend weights
    const sp = clamp01(s.sp || 0);
    S.wTell = approach(S.wTell, st === 'tell' ? 1 : 0, 14, dt);
    S.wWind = approach(S.wWind, st === 'windup' ? 1 : 0, 12, dt);
    S.wWatch = approach(S.wWatch, st === 'watch' ? 1 : 0, 4, dt);
    S.wScat = approach(S.wScat, st === 'scatter' ? 1 : 0, 8, dt);
    S.wEye = approach(S.wEye, st === 'watch' ? 1 : 0, st === 'scatter' ? 30 : 4, dt);
    S.wPin = approach(S.wPin, pinned ? 1 : 0, 12, dt);
    S.wRoar = approach(S.wRoar, st === 'roar' ? 1 : 0, 8, dt);
    S.wDrink = approach(S.wDrink, st === 'drink' ? 1 : 0, 6, dt);
    S.wLT = approach(S.wLT, st === 'lampTell' ? 1 : 0, 6, dt);
    S.wLunge = approach(S.wLunge, st === 'lunge' || st === 'lampLunge' ? 1 : 0, 14, dt);
    S.erode = approach(S.erode, s.lvl >= 3 && !dead ? (type === 'wisp' ? 0.42 : 0.3) : 0, 3, dt);
    if (dead && !S.wasDead) { S.deadT = 0; S.popped = 0; S.bellRung = false; }
    S.wasDead = dead;
    if (dead) S.deadT = s.deadT > 0 ? s.deadT : S.deadT + dt;
    const dT = S.deadT, DT = DEATH_TIME[type];
    let hot = 0, tellFlash = 0, alpha = 1, wob = 1, cool = 0;
    let rootY = 0, sx = 1, sy = 1, sz = 1;

    pose.reset();
    // =========================================================================== WISP
    if (type === 'wisp') {
      const sway = Math.sin(t * 2.3) * 0.08;
      pose.rot('head', Math.sin(t * 3.1) * 0.06, sway, 0);
      for (let i = 0; i < 3; i++) pose.rot('rib' + i, Math.sin(t * 2.6 + i * 2) * 0.12 - mv * 0.35, 0, Math.sin(t * 1.9 + i) * 0.1);
      pose.scl('slit', 0.001, 1, 1);
      U.uSlot.value[0].set(0.55, 0.85, 0.8, 0.38 + 0.5 * S.wTell + 0.3 * S.wLunge);   // the skull's bone-light
      // tell: ribbons fan into a crown ring behind the head, the eyes merge into one bright slit, it pulls back 0.3 m
      if (S.wTell > 0.01) {
        const w = S.wTell * (0.35 + 0.65 * smooth01(sp * 1.4 + 0.2));
        const fan = [-0.95, 0.95, 0];
        for (let i = 0; i < 3; i++) pose.rot('rib' + i, 0.4 * w, 0, (Math.PI - fan[i] * 0.85) * w).scl('rib' + i, 1, 1 + 0.25 * w, 1);
        pose.off('eyeL', 0.09 * w, 0, 0).scl('eyeL', 1 - 0.85 * w); pose.off('eyeR', -0.09 * w, 0, 0).scl('eyeR', 1 - 0.85 * w);
        pose.scl('slit', Math.max(0.001, w), 1 + w * 0.4, 1);
        pose.off('root', 0, 0.05 * w, -0.3 * w); pose.rot('head', -0.25 * w, 0, 0);
        sx *= 1 + 0.25 * w; sy *= 1 - 0.1 * w;
        tellFlash = 0.25 + 0.45 * w * sp;
      }
      // lunge: a 1.6 m spear, the ribbons streaming straight back
      if (S.wLunge > 0.01) {
        const w = S.wLunge;
        for (let i = 0; i < 3; i++) pose.rot('rib' + i, 0.85 * w, 0, 0);
        pose.scl('root', 1 - 0.3 * w, 1 - 0.3 * w, 1 + 1.0 * w); pose.scl('slit', Math.max(0.001, w), 1, 1);
        pose.scl('eyeL', 1 - 0.8 * w); pose.scl('eyeR', 1 - 0.8 * w);
        tellFlash = Math.max(tellFlash, 0.35 * w);
      }
      if (st === 'retreat') { pose.rot('head', -0.3, 0, 0); for (let i = 0; i < 3; i++) pose.rot('rib' + i, -0.4, 0, 0); }
      // watching: hangs 40% lower, the eye column lit
      if (S.wWatch > 0.01) { pose.off('root', 0, -0.32 * S.wWatch, 0); }
      if (S.wScat > 0.01) { sx *= 1 + 0.9 * S.wScat; alpha = Math.min(alpha, 1 - 0.4 * S.wScat); for (let i = 0; i < 3; i++) pose.rot('rib' + i, 0, 0, (i - 1) * 0.8 * S.wScat); }
      // pinned: ribbons dragged straight down, the head jerks
      if (S.wPin > 0.01) {
        const w = S.wPin, j = Math.sin(t * 37) * Math.sin(t * 23);
        for (let i = 0; i < 3; i++) pose.rot('rib' + i, -0.75 * w, 0, (i - 1) * 0.15 * w);
        pose.rot('head', j * 0.25 * w, Math.sin(t * 29) * 0.3 * w, 0); pose.off('root', 0, -0.25 * w, 0);
        wob = 1 + 2 * w; hot = 1.2 * w * (0.5 + 0.5 * Math.sin(t * 20));
      }
      if (dead) {
        // ribbons unravel, it pops into sparks
        const k = clamp01(dT / DT);
        wob = 1 + 5 * k; for (let i = 0; i < 3; i++) pose.scl('rib' + i, 1 + k, 1 + 1.5 * k, 1);
        pose.scl('head', 1 + 0.3 * k - 0.9 * k * k); alpha = 1 - k;
        if (!S.popped) { S.popped = 1; const p = local(0, 0, 0.1); ev('sparks', p.x, p.y, p.z, 6); }
      }
      if (s.rise < 1) { const r = smooth01(s.rise); pose.scl('root', 0.3 + 0.7 * r); alpha = Math.min(alpha, 0.2 + 0.8 * r); rootY -= (1 - r) * 0.8; wob = 1 + 2 * (1 - r); }
    }
    // =========================================================================== GLOAM
    if (type === 'gloam') {
      // knuckle-walk: arms and legs alternate, the torso rolls
      const a = 0.42 * mv;
      pose.rot('legL', -Math.sin(ph) * a * 0.8, 0, 0); pose.rot('legR', Math.sin(ph) * a * 0.8, 0, 0);
      pose.rot('armL', Math.sin(ph) * a, 0, 0); pose.rot('armR', -Math.sin(ph) * a, 0, 0);
      pose.rot('torso', 0.05 * mv + Math.sin(t * 1.4) * 0.025, Math.sin(ph) * 0.08 * mv, Math.sin(ph) * 0.05 * mv);
      pose.off('pelvis', 0, Math.abs(Math.cos(ph)) * 0.06 * mv, 0);
      pose.rot('head', Math.sin(t * 1.1) * 0.05, Math.sin(t * 0.7) * 0.15, 0);
      // wind-up: both arms rise overhead, it rears back, the grille flares (the ground wedge is drawn by enemies.js)
      if (S.wWind > 0.01) {
        const w = smooth01(sp) * S.wWind;
        pose.rot('armL', -2.75 * w, 0, 0.25 * w); pose.rot('armR', -2.75 * w, 0, -0.25 * w);
        pose.rot('foreL', -0.6 * w, 0, 0); pose.rot('foreR', -0.6 * w, 0, 0);
        pose.rot('torso', -0.5 * w, 0, 0); pose.rot('head', -0.3 * w, 0, 0);
        pose.off('pelvis', 0, 0.1 * w, -0.1 * w);
        hot = 0.5 + 3.5 * w * w + (w > 0.7 ? 1.2 * Math.max(0, Math.sin(t * 45)) : 0);
        sy *= 1 + 0.06 * w;
      }
      // strike: the arms slam down to the ground in front, it lurches forward
      if (S.slam > 0) {
        const k = S.slam / 0.32, w = k > 0.75 ? (1 - k) / 0.25 : 1;
        pose.rot('armL', -1.0 * w, 0, 0.1 * w); pose.rot('armR', -1.0 * w, 0, -0.1 * w);
        pose.rot('torso', 0.45 * w, 0, 0); pose.rot('head', 0.2 * w, 0, 0); pose.off('pelvis', 0, -0.1 * w, 0.1 * w);
        hot = Math.max(hot, 2 * k);
      }
      // watching: crouched 40% lower, arms tucked
      if (S.wWatch > 0.01) {
        const w = S.wWatch;
        pose.off('pelvis', 0, -0.38 * w, 0); pose.rot('legL', -0.9 * w, 0, 0); pose.rot('legR', -0.9 * w, 0, 0);
        pose.rot('torso', 0.45 * w, 0, 0); pose.rot('head', -0.4 * w, 0, 0); pose.rot('armL', 0.35 * w, 0, 0); pose.rot('armR', 0.35 * w, 0, 0);
      }
      if (S.wScat > 0.01) { sx *= 1 + 0.6 * S.wScat; alpha = Math.min(alpha, 1 - 0.35 * S.wScat); }
      // pinned: legs locked, arms thrash
      if (S.wPin > 0.01) {
        const w = S.wPin;
        pose.rot('legL', 0.25 * w, 0, -0.15 * w); pose.rot('legR', 0.25 * w, 0, 0.15 * w); pose.off('pelvis', 0, -0.15 * w, 0);
        pose.rot('armL', (-1.6 + Math.sin(t * 11) * 0.9) * w, 0, (0.4 + Math.sin(t * 7) * 0.3) * w);
        pose.rot('armR', (-1.6 + Math.sin(t * 11 + 2.2) * 0.9) * w, 0, -(0.4 + Math.sin(t * 8) * 0.3) * w);
        pose.rot('torso', (-0.2 + Math.sin(t * 17) * 0.05) * w, Math.sin(t * 13) * 0.15 * w, 0);
        pose.rot('head', -0.4 * w, Math.sin(t * 19) * 0.3 * w, 0);
        hot = Math.max(hot, 0.8 * w);
      }
      if (gutter) { pose.rot('torso', 0.25, 0, 0.1); pose.rot('head', 0.3, 0, 0); }
      if (dead) {
        // the grille cools from amber to grey; it collapses forward into a smoke puff
        const k = clamp01(dT / DT), c = smooth01(k / 0.6);
        cool = c;
        pose.rot('torso', 0.7 * c, 0, 0.15 * c); pose.off('pelvis', 0, -0.6 * c, 0.2 * c);
        pose.rot('legL', -1.2 * c, 0, 0); pose.rot('legR', -1.1 * c, 0, 0);
        pose.rot('armL', -0.6 * c, 0, 0.7 * c); pose.rot('armR', -0.5 * c, 0, -0.7 * c); pose.rot('head', 0.5 * c, 0, 0);
        alpha = 1 - smooth01((k - 0.55) / 0.45);
        if (!S.popped && k > 0.5) { S.popped = 1; const p = local(0, 0.8, 0.3); ev('puff', p.x, p.y, p.z, 6); }
      }
      if (s.rise < 1) {
        // claws its way up out of the ground, arms first
        const r = smooth01(s.rise);
        pose.rot('armL', -2.4 * (1 - r), 0, 0.3 * (1 - r)); pose.rot('armR', -2.4 * (1 - r), 0, -0.3 * (1 - r)); pose.rot('torso', -0.3 * (1 - r), 0, 0);
        rootY -= (1 - s.rise) * 2.2; alpha = Math.min(alpha, 0.3 + 0.7 * r);
      }
    }
    // =========================================================================== SNUFFER
    let snuffF = 0;
    if (type === 'snuffer') {
      // glide: robe sways, a slow bob
      pose.rot('body', 0.06 * mv + Math.sin(ph * 0.5) * 0.03, 0, Math.sin(ph * 0.5) * 0.04);
      pose.off('body', 0, Math.sin(t * 1.7) * 0.04, 0);
      pose.rot('hood', Math.sin(t * 0.9) * 0.05, Math.sin(t * 0.6) * 0.2, 0);
      pose.rot('bell', Math.sin(t * 1.3) * 0.1 + 0.05 * mv, 0, Math.sin(t * 1.1) * 0.06);
      // snuffing: the bell lowers over the light; that light crawls up the pole into the hood
      const has = s.snuffX !== null && s.snuffX !== undefined;
      let tgt = null;
      if (has) {
        // target in the mesh's rest space (yaw + scale undone)
        const dx = s.snuffX - s.x, dz = s.snuffZ - s.z, c = Math.cos(-s.yaw), si = Math.sin(-s.yaw);
        const lx = (dx * c + dz * si) / scale, lz = (-dx * si + dz * c) / scale;
        if (Math.hypot(lx, lz) < 2.2) tgt = new THREE.Vector3(lx, ((s.snuffHigh ? 3.45 : 2.42) + 0.33) / scale, lz);
      }
      S.wSnuff = approach(S.wSnuff, tgt ? 1 : 0, 3, dt);
      snuffF = tgt ? clamp01(s.snuffF || 0) : snuffF;
      if (S.wSnuff > 0.01) { pose.rot('chest', 0.18 * S.wSnuff, 0, 0); pose.rot('hood', 0.2 * S.wSnuff, 0, 0); }
      if (fl & F.BEAMED) { pose.rot('body', 0, 0, Math.sin(t * 26) * 0.07); pose.rot('chest', Math.sin(t * 21) * 0.05, 0, 0); hot = 0.4; }
      if (S.wPin > 0.01) { pose.rot('chest', 0.35 * S.wPin, Math.sin(t * 15) * 0.2 * S.wPin, 0); pose.off('body', 0, -0.25 * S.wPin, 0); pose.rot('hood', -0.3 * S.wPin, 0, 0); }
      if (dead) {
        const k = clamp01(dT / DT);
        pose.scl('body', 1, 1 - 0.6 * smooth01(k), 1); pose.rot('chest', 0.4 * k, 0, 0);
        alpha = 1 - smooth01((k - 0.45) / 0.55);
      }
      if (s.rise < 1) { const r = smooth01(s.rise); rootY -= (1 - s.rise) * 2.6; alpha = Math.min(alpha, 0.3 + 0.7 * r); }
      pose.compute();
      // pole: rest, aimed at the light (bell hook over it), or dropped when dead
      if (S.wSnuff > 0.01 && tgt && !dead) {
        pose.aim('pole', POLE.top, _w.lerpVectors(new THREE.Vector3(...POLE.top), tgt, S.wSnuff), true);
      }
      if (dead) {
        const k = smooth01(clamp01(dT / (DT * 0.7)));
        pose.rot('pole', -0.35 * k, 0, -1.3 * k); pose.off('pole', 0.4 * k, -1.1 * k, -0.2 * k);
        if (k > 0.85 && !S.bellRung) { S.bellRung = true; mesh.updateMatrixWorld(); const p = local(...POLE.top); ev('bell', p.x, 0.2, p.z, 1); }
        pose.compute();
      }
      // the bell hangs plumb-ish from the hook whatever the pole does
      const pm = pose.mats[pose.idx('pole')];
      _c.set(0, 0, 0);
      const e = new THREE.Euler().setFromRotationMatrix(pm, 'YXZ');
      pose.rot('bell', -e.x * 0.85, 0, -e.z * 0.85);
      pose.compute();
      // upper arms reach the elbows that ride the pole
      for (const [arm, el] of [['armL', POLE.elbowL], ['armR', POLE.elbowR]]) pose.aim(arm, el, pose.point('pole', ...el, _w));
      // glows: bell interior (victim light), hood void, bell rim glint at 1 Hz
      const vc = _c.set(s.snuffCol ?? 0xffc070);
      U.uSlot.value[0].set(vc.r, vc.g, vc.b, smooth01(snuffF * 3) * 1.4);
      U.uSlot.value[1].set(vc.r, vc.g, vc.b, smooth01((snuffF - 0.6) / 0.4) * 1.3);
      const gl = Math.pow(Math.max(0, Math.sin(t * Math.PI * 2)), 12);
      U.uSlot.value[2].set(0.75, 0.95, 1.0, 0.25 + 0.75 * gl);
      U.uCrawl.value.set(clamp01((snuffF - 0.12) / 0.55) * 1.02 - 0.01, vc.r, vc.g, vc.b);
    }
    // =========================================================================== LAMP-EATER
    if (type === 'lampEater') {
      const a = 0.22 * mv;
      pose.rot('legL', -Math.sin(ph) * a, 0, 0); pose.rot('legR', Math.sin(ph) * a, 0, 0);
      pose.rot('armL', Math.sin(ph) * a * 1.2, 0, 0); pose.rot('armR', -Math.sin(ph) * a * 1.2, 0, 0);
      pose.rot('torso', 0.04 * mv + Math.sin(t * 0.9) * 0.02, Math.sin(ph) * 0.05 * mv, Math.sin(ph) * 0.04 * mv);
      pose.off('pelvis', 0, Math.abs(Math.cos(ph)) * 0.08 * mv, 0);
      pose.rot('head', Math.sin(t * 0.8) * 0.04, Math.sin(t * 0.5) * 0.1, 0);
      let jaw = 0.06 + 0.04 * Math.sin(t * 1.3), quillLean = 0, rattle = 0, drink = 0;
      for (let k = 0; k < 6; k++) pose.rot('quill' + k, Math.sin(ph + k) * 0.03 * mv, 0, Math.sin(t * 0.7 + k * 1.7) * 0.03);
      if (S.wWind > 0.01) {           // the slam: arms overhead
        const w = smooth01(sp) * S.wWind;
        pose.rot('armL', -2.5 * w, 0, 0.3 * w); pose.rot('armR', -2.5 * w, 0, -0.3 * w); pose.rot('torso', -0.35 * w, 0, 0); jaw = Math.max(jaw, 0.4 * w);
        hot = 1.5 * w;
      }
      if (S.slam > 0) { const k = S.slam / 0.32, w = k > 0.75 ? (1 - k) / 0.25 : 1; pose.rot('armL', -0.8 * w, 0, 0); pose.rot('armR', -0.8 * w, 0, 0); pose.rot('torso', 0.35 * w, 0, 0); }
      if (S.wLT > 0.01) {             // lamp tell: head drops, jaw gapes, every quill leans toward the lamp
        const w = S.wLT * (0.4 + 0.6 * sp);
        pose.rot('head', 0.45 * w, 0, 0); pose.rot('torso', 0.12 * w, 0, 0); jaw = Math.max(jaw, 0.75 * w); quillLean = 0.55 * w;
        hot = 2 * w * (0.6 + 0.4 * Math.sin(t * 25));
      }
      if (S.wLunge > 0.01) { const w = S.wLunge; pose.rot('torso', 0.3 * w, 0, 0); pose.rot('armL', -0.9 * w, 0, 0); pose.rot('armR', -0.9 * w, 0, 0); jaw = Math.max(jaw, 0.6 * w); quillLean = Math.max(quillLean, 0.4 * w); hot = Math.max(hot, w); }
      if (S.wDrink > 0.01) {          // drink: the jaw clamps over the lamp head, quills pulse as the light pours in
        const w = S.wDrink;
        pose.rot('head', 0.55 * w, 0, 0); pose.rot('torso', 0.25 * w, 0, 0); jaw = jaw * (1 - w) + 0.05 * w; drink = w; hot = Math.max(hot, (fl & F.PHASE2 ? 1.5 : 0.8) * w);
      }
      if (S.wRoar > 0.01) {           // roar: head up, jaw wide, the quills rattle
        const w = S.wRoar;
        pose.rot('head', -0.6 * w, 0, 0); pose.rot('torso', -0.3 * w, 0, 0); jaw = Math.max(jaw, 0.95 * w); rattle = w; hot = Math.max(hot, 2.5 * w);
        sy *= 1 + 0.08 * w + Math.sin(t * 30) * 0.02 * w;
      }
      pose.rot('jawL', 0, -jaw, -jaw * 0.25); pose.rot('jawR', 0, jaw, jaw * 0.25);
      // quills: health readout (one goes dark per 1/6 of HP), teal-white; phase 2 burns hot and sheds sparks
      const lit = Math.ceil(clamp01(s.hp) * 6 - 1e-3), p2 = !!(fl & F.PHASE2);
      for (let k = 0; k < 6; k++) {
        const on = k < lit && !(dead && S.popped > k);
        pose.rot('quill' + k, quillLean + rattle * Math.sin(t * 41 + k * 2) * 0.12, 0, rattle * Math.sin(t * 37 + k) * 0.12);
        const Q = U.uSlot.value[k];
        if (on) {
          const c = p2 ? HOTQ : TEALW, pulse = drink ? 0.25 * Math.sin(t * 12 + k) : 0;
          Q.set(c.r, c.g, c.b, (p2 ? 1.25 + 0.2 * Math.sin(t * 17 + k * 3) : 0.95) + pulse + drink * 0.4);
        } else Q.set(DEADQ.r, DEADQ.g, DEADQ.b, 0.35);
      }
      U.uSlot.value[6].set(0.6, 1, 0.9, 0.4 + jaw * 1.4 + drink);
      if (p2 && !dead) { S.ember += dt * 5; while (S.ember > 1) { S.ember--; const k = Math.floor(Math.random() * Math.max(1, lit)); pose.compute(); mesh.updateMatrixWorld(); const tip = quillTip(k); ev('sparks', tip.x, tip.y, tip.z, 2); } }
      if (dead) {
        // the quills fall out one by one, each popping as a mini burst, then the mass slumps
        const k = clamp01(dT / DT);
        for (let q = 0; q < 6; q++) {
          const tq = 0.12 + q * 0.22, f = clamp01((dT - tq) / 0.5);
          if (dT >= tq && S.popped <= q) { S.popped = q + 1; pose.compute(); mesh.updateMatrixWorld(); const tip = quillTip(q); ev('quill', tip.x, tip.y, tip.z, 12); }
          if (f > 0) { const sd = QUILLS[q].rz > 0 ? 1 : -1; pose.rot('quill' + q, -0.4 * f, 0, sd * 1.4 * f); pose.off('quill' + q, sd * 0.8 * f, -2.2 * f * f, -0.3 * f); pose.scl('quill' + q, 1 - 0.9 * smooth01((f - 0.5) / 0.5)); }
        }
        const c = smooth01((k - 0.45) / 0.4);
        pose.off('pelvis', 0, -0.9 * c, 0); pose.rot('torso', 0.5 * c, 0, 0); pose.rot('head', 0.4 * c, 0, 0); pose.rot('armL', -0.4 * c, 0, 0.5 * c); pose.rot('armR', -0.4 * c, 0, -0.5 * c);
        cool = c; alpha = 1 - smooth01((k - 0.8) / 0.2);
      }
      if (s.rise < 1) { const r = smooth01(s.rise); rootY -= (1 - s.rise) * 2.2 * 2; alpha = Math.min(alpha, 0.3 + 0.7 * r); }
      U.uGlowCol.value.set(s.lvl >= 3 ? 0xffd27a : GLOW.lampEater);
    }
    if (type !== 'snuffer') pose.compute();

    // ---- transform (whole-body squash in mesh scale, like enemies.js enemyVisual)
    mesh.position.set(s.x, (s.y || 0) + rootY * scale, s.z);
    mesh.rotation.set(0, s.yaw || 0, 0);
    mesh.scale.set(sx * scale, sy * scale, sz * scale);
    // ---- uniforms (mirrors enemyVisual: tells flash, beamed shimmer, gutter flicker, watcher eyes and blink)
    U.uLvl.value = s.lvl || 0;
    const eye = S.wEye;
    U.uEye.value = eye;
    if (eye > 0.5 && Math.sin(t * 1.3 + U.uSeedR.value * 20) > 0.965) hot = -1.5;
    U.uFlashE.value = s.rise < 1 && !dead ? 0 : Math.min(0.9, (s.flash || 0) + tellFlash + (fl & F.BEAMED ? 0.08 + 0.06 * Math.sin(t * 40) : 0) + (gutter ? 0.2 * Math.max(0, Math.sin(t * 18)) : 0) + (dead ? 0.5 * (1 - clamp01(dT / DT)) : 0));
    U.uHot.value = hot;
    U.uAlpha.value = Math.max(0, alpha);
    U.uErode.value = S.erode;
    U.uCool.value = cool;
    const dist = camPos ? camPos.distanceTo(mesh.position) : 10;
    U.uWob.value = dist > 35 ? 0 : wob;
    // elites shed embers
    if (tier && !dead && s.rise >= 1) { S.ember += dt * 6; while (S.ember > 1) { S.ember--; mesh.updateMatrixWorld(); const p = local((Math.random() - 0.5) * 0.4, type === 'wisp' ? 0 : 1.2, -0.2); ev('ember', p.x, p.y, p.z, 1); } }
    return events;
  }
  function quillTip(k) {
    const q = QUILLS[k];
    // the glass head of quill k (0.6 x 3.45 up the post, minus the sink), through its bone
    const M = new THREE.Matrix4().compose(new THREE.Vector3(...q.base), new THREE.Quaternion().setFromEuler(new THREE.Euler(q.rx, q.ry, q.rz, 'YXZ')), new THREE.Vector3(QS, QS, QS));
    const p = new THREE.Vector3(0, 3.45 - 0.9, 0).applyMatrix4(M);
    pose.point('quill' + k, p.x, p.y, p.z, p);
    return p.applyMatrix4(mesh.matrixWorld);
  }
  function dispose() { mat.dispose(); }
  return { type, tier, mesh, mat, pose, rig, update, dispose, deathTime: DEATH_TIME[type], tris: rig.tris };
}

// Map a co-op snapshot row (net.js m.E) onto a state. ETYPES/ESTATES are net.js's tables. Extra row fields:
// gloam windup [12] windYaw; snuffer [12..15] target x, z, street, progress; lamp-eater [12..13] lamp x, z.
// Proposed (WP7): the row layout stays as is; two new flag bits: 64 = pinned (Snuffer held by a beam / Flare), 128 = elite
// (tier 1). Flags avoid a variable-length row: the extras differ per type, so an appended field has no fixed index.
export function stateFromRow(r, ETYPES, ESTATES, out = enemyState()) {
  out.type = ETYPES[r[1]] || 'wisp'; out.x = r[2]; out.z = r[3]; out.yaw = r[4]; out.hp = r[5];
  out.state = ESTATES[r[6]] || 'approach'; out.lvl = r[7]; out.rise = r[8]; out.flags = r[9]; out.sp = r[10]; out.scale = r[11];
  out.tier = r[9] & F.ELITE ? 1 : 0;
  out.snuffX = null; out.lampX = null;
  if (out.type === 'snuffer' && r.length > 15) { out.snuffX = r[12]; out.snuffZ = r[13]; out.snuffHigh = !!r[14]; out.snuffF = r[15]; }
  else if (out.type === 'lampEater' && r.length > 13) { out.lampX = r[12]; out.lampZ = r[13]; }
  return out;
}
