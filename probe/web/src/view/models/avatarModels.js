// v9 teammate avatars: four class lamplighters, each ONE rigged draw (rig.js) lit by its own lantern, with a class-colour
// rim, a visible lit lantern, a third-person beam (class tint) and a pool of light where the beam meets the ground.
// Poses are procedural, from a small state object you can derive from the existing player snapshot (deriveAvatarState).
//
//   const av = createAvatar('keeper');  scene.add(av.root);
//   each frame: av.root.position.set(P.x, P.y, P.z); av.root.rotation.y = P.yaw;
//               const out = av.update(state, dt, camera.position);   // out.lampPos (world), out.sparks (n to emit), ...
//
// Also: viewmodelLantern(cls) — the per-class first-person lantern head + cuff (MeshBasicMaterial, like player.js).
import * as THREE from 'three';
import { DATA } from '../../core/data.js';
import { allyMaterial, allyBeamMaterial, decalMaterial } from '../shaders.js';
import { RigBuilder, Pose, clamp01, smooth01, approach } from './rig.js';
import { radialTexture } from '../geom.js';

// ---------------------------------------------------------------------------------------------- looks
export const CLASS_LOOK = {
  keeper:      { name: 'Keeper',      color: '#ff9f6b', glow2: '#ffc27a', glyph: 'flask' },
  lamplighter: { name: 'Lamplighter', color: '#ffd76b', glow2: '#fff1c4', glyph: 'flame' },
  arcwright:   { name: 'Arc-wright',  color: '#8fd8ff', glow2: '#eef8ff', glyph: 'bolt' },  // ice-blue-white, never green
  tinkerer:    { name: 'Tinkerer',    color: '#d9603b', glow2: '#ff9a4a', glyph: 'cog' },
};
export const AVATAR_CLASSES = Object.keys(CLASS_LOOK);

const COAT = 0x1d1611, COAT2 = 0x2a2018, LEATHER = 0x140e0a, BOOT = 0x0e0a08, TROUSER = 0x17120f, SKIN = 0x4a3426;
const GLOVE = 0x241812, BRASS = 0x6a4a20, BRASSD = 0x34230f, IRON = 0x1c1b1a, COPPER = 0x7a3a1c;
const TRIM = 2, GLASS = 1, GLOW2 = 3, TENDRIL = 4;

// lantern centre in rest space (on the 'lamp' bone, which hangs from the right hand at HAND)
const HAND = [0.27, 0.86, 0.02];
const LAMP_C = [0.27, 0.69, 0.02];

// ---------------------------------------------------------------------------------------------- geometry
function baseBody(R, cls) {
  const root = R.bone('root', null, [0, 0, 0]);
  const hips = R.bone('hips', root, [0, 0.95, 0]);
  const chest = R.bone('chest', hips, [0, 1.02, 0]);
  const head = R.bone('head', chest, [0, 1.5, 0]);
  const armR = R.bone('armR', chest, [0.235, 1.4, 0]);
  const foreR = R.bone('foreR', armR, [0.255, 1.12, 0]);
  const armL = R.bone('armL', chest, [-0.235, 1.4, 0]);
  const legL = R.bone('legL', hips, [-0.1, 0.9, 0]);
  const shinL = R.bone('shinL', legL, [-0.1, 0.49, 0]);
  const legR = R.bone('legR', hips, [0.1, 0.9, 0]);
  const shinR = R.bone('shinR', legR, [0.1, 0.49, 0]);
  const tailL = R.bone('tailL', hips, [-0.09, 0.92, -0.16]);
  const tailR = R.bone('tailR', hips, [0.09, 0.92, -0.16]);
  const lamp = R.bone('lamp', null, HAND);       // posed absolutely (pendulum / beam aim / dropped on the ground)
  R.bone('tendril', null, [0, 0, 0]);             // the Murk's tendrils while guttering (ground frame)
  // (bone 15 'gear' is added per class)
  const hunch = cls === 'tinkerer';
  // legs + boots
  for (const [s, leg, shin] of [[-1, legL, shinL], [1, legR, shinR]]) {
    R.add(R.cyl(0.078, 0.066, 0.44, 6, true), { bone: leg, at: [0.1 * s, 0.69, 0], col: TROUSER });
    R.add(R.cyl(0.064, 0.052, 0.42, 6, true), { bone: shin, at: [0.1 * s, 0.28, 0], col: TROUSER });
    R.add(R.box(0.12, 0.13, 0.25), { bone: shin, at: [0.1 * s, 0.065, 0.04], col: BOOT });
    R.add(R.cyl(0.07, 0.07, 0.07, 6, true), { bone: shin, at: [0.1 * s, 0.17, 0], col: LEATHER });
  }
  // coat skirt: open at the back, where two split tails hang (they swing with the walk)
  R.add(R.lathe([[0.3, 0.5], [0.26, 0.7], [0.215, 0.9], [0.2, 0.99]], 9, -1.95, 3.9), { bone: hips, col: COAT });
  for (const [s, tail] of [[-1, tailL], [1, tailR]]) {
    R.add(R.ribbon(0.5, 0.2, 0.17, 3, -0.06), { bone: tail, at: [0.095 * s, 0.93, -0.19], rot: [0.12, 0.18 * s, 0], col: COAT,
      wob: (v) => clamp01((0.93 - v.y) / 0.5) * 0.35 });
  }
  // belt + buckle (class trim) + torso + collar
  R.add(R.cyl(0.212, 0.212, 0.06, 9, true), { bone: hips, at: [0, 0.97, 0], col: LEATHER });
  R.add(R.box(0.06, 0.045, 0.02), { bone: hips, at: [0, 0.97, 0.215], col: 0xffffff, glow: TRIM });
  R.add(R.lathe([[0.2, 0.96], [0.225, 1.12], [0.245, 1.3], [0.225, 1.42], [0.11, 1.49]], 9), { bone: chest, col: COAT });
  R.add(R.lathe([[0.12, 1.42], [0.125, 1.5], [0.14, 1.58]], 9, -2.4, 4.8), { bone: chest, col: COAT2 });
  // lapels + 3 brass buttons in the class colour
  R.add(R.box(0.12, 0.32, 0.02), { bone: chest, at: [0.0, 1.27, 0.235], rot: [-0.08, 0, 0], col: COAT2 });
  for (let i = 0; i < 3; i++) R.add(R.box(0.025, 0.025, 0.02), { bone: chest, at: [0.0, 1.16 + i * 0.09, 0.25], col: 0xffffff, glow: TRIM });
  // head (a dim face lit by the lantern) + neck
  R.add(R.ball(0.11, 7, 5), { bone: head, at: [0, 1.6, 0.01], s: [1, 1.12, 1.02], col: SKIN });
  // right arm: upper, forearm, cuff (trim), glove
  R.add(R.cyl(0.058, 0.05, 0.3, 6, true), { bone: armR, at: [0.245, 1.26, 0], col: COAT });
  R.add(R.cyl(0.052, 0.046, 0.27, 6, true), { bone: foreR, at: [0.26, 0.99, 0], col: COAT });
  R.add(R.cyl(0.056, 0.056, 0.035, 6), { bone: foreR, at: [0.262, 0.93, 0], col: 0xffffff, glow: TRIM });
  R.add(R.box(0.075, 0.085, 0.07), { bone: foreR, at: [0.265, 0.86, 0.01], col: GLOVE });
  // left arm: one bone
  R.add(R.cyl(0.058, 0.05, 0.3, 6, true), { bone: armL, at: [-0.245, 1.26, 0], col: COAT });
  R.add(R.cyl(0.052, 0.046, 0.27, 6, true), { bone: armL, at: [-0.26, 0.99, 0], col: COAT });
  R.add(R.box(0.075, 0.085, 0.07), { bone: armL, at: [-0.265, 0.86, 0.01], col: GLOVE });
  // tendrils (guttering): five teal-black smoke ribbons that rise from the ground around the body
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2 + 0.4, r = 0.45 + 0.2 * (i % 2);
    const L = 0.7 + 0.25 * (i % 3);
    R.add(R.ribbon(L, 0.13, 0.01, 4, 0.12, 1.2), { bone: 'tendril', at: [Math.sin(a) * r, 0.0, Math.cos(a) * r - 0.3], rot: [Math.PI, a, 0],
      col: 0x0a1e20, glow: TENDRIL, wob: (v) => clamp01(v.y / L) * 1.4, p: (v) => clamp01(v.y / L) });
  }
  void hunch;
  return { root, hips, chest, head, armR, foreR, armL, lamp };
}

function lanternBail(R, lamp) {
  R.add(R.torus(0.05, 0.007, 3, 8, Math.PI), { bone: lamp, at: [HAND[0], HAND[1] - 0.06, HAND[2]], col: BRASSD });
}

// eyes: every class shows two small lit lenses on the face (reads as eyes at 20 m in the dark)
function spectacles(R, B, { y = 1.615, r = 0.028, gap = 0.048, rim = 0.008, col, z = 0.118, seg = 6, rims = true, arms = true } = {}) {
  for (const s of [-1, 1]) {
    if (rims) R.add(R.cyl(r + rim, r + rim, 0.012, seg), { bone: B.head, at: [gap * s, y, z - 0.004], rot: [Math.PI / 2, 0, 0], col });
    R.add(R.cyl(r, r, 0.014, seg), { bone: B.head, at: [gap * s, y, z], rot: [Math.PI / 2, 0, 0], col: 0xffffff, glow: TRIM });
    if (arms) R.add(R.box(0.006, 0.006, 0.09), { bone: B.head, at: [(gap + r + rim) * s, y + 0.004, z - 0.05], col });   // arms to the ears
  }
  R.add(R.box(gap * 2 - 2 * r, 0.007, 0.007), { bone: B.head, at: [0, y + 0.006, z], col });                    // bridge
}

const BUILD = {
  keeper(R, B) {
    // rounded hood (open at the face) + a bell cape, wide at 1.1 m: a round silhouette at 30 m
    R.add(R.lathe([[0.14, 1.5], [0.158, 1.6], [0.148, 1.7], [0.1, 1.77], [0.02, 1.8]], 9, 0.75, Math.PI * 2 - 1.5), { bone: B.head, col: COAT2 });
    R.add(R.torus(0.13, 0.014, 3, 10, Math.PI * 2 - 1.5), { bone: B.head, at: [0, 1.62, 0.0], rot: [0, 0, 0], col: 0xffffff, glow: TRIM, s: [1, 1, 1] });
    R.add(R.lathe([[0.5, 1.08], [0.43, 1.2], [0.31, 1.36], [0.16, 1.47]], 11, -2.6, 5.2), { bone: B.chest, col: COAT });
    spectacles(R, B, { r: 0.026, gap: 0.045, col: BRASS, rims: false, arms: false }) // hood hides the arms; keeps the Keeper under 1.2k tris;   // round wire-rim spectacles: the medic's eyes in the hood
    // satchel + 3 glowing flask vials at the belt, a scarf tail in a dyed class colour
    R.add(R.box(0.18, 0.17, 0.09), { bone: B.hips, at: [-0.27, 0.86, 0.05], col: LEATHER });
    R.add(R.box(0.19, 0.05, 0.1), { bone: B.hips, at: [-0.27, 0.95, 0.05], col: COAT2 });
    for (let i = 0; i < 3; i++) R.add(R.cyl(0.021, 0.021, 0.075, 5), { bone: B.hips, at: [0.09 + i * 0.055, 0.995, 0.2 - i * 0.03], rot: [0, 0, 0], col: 0xffffff, glow: GLOW2 });
    const scarf = new THREE.Color(CLASS_LOOK.keeper.color).multiplyScalar(0.38);
    R.add(R.ribbon(0.55, 0.11, 0.06, 4, -0.1, 0.3), { bone: B.chest, at: [-0.1, 1.5, -0.13], rot: [0.25, -0.3, 0.1], col: [scarf.r, scarf.g, scarf.b],
      wob: (v) => clamp01((1.5 - v.y) / 0.55) * 0.8 });
    // the hearth globe: squat round glass, brass cap and foot, two bands
    lanternBail(R, B.lamp);
    R.add(R.ball(0.115, 8, 6), { bone: B.lamp, at: LAMP_C, s: [1, 0.86, 1], col: 0xffffff, glow: GLASS });
    R.add(R.cyl(0.055, 0.085, 0.05, 8), { bone: B.lamp, at: [LAMP_C[0], LAMP_C[1] + 0.11, LAMP_C[2]], col: BRASS });
    R.add(R.cyl(0.085, 0.06, 0.05, 8), { bone: B.lamp, at: [LAMP_C[0], LAMP_C[1] - 0.11, LAMP_C[2]], col: BRASS });
    R.add(R.torus(0.117, 0.009, 3, 10), { bone: B.lamp, at: LAMP_C, rot: [0, 0, Math.PI / 2], col: BRASSD });
    // gear: a flask in the left hand, shown while casting (Oil Flask)
    const g = R.bone('gear', B.armL, [-0.265, 0.84, 0.05]);
    R.add(R.cyl(0.035, 0.04, 0.11, 6), { bone: g, at: [-0.265, 0.8, 0.07], col: 0xffffff, glow: GLOW2 });
    R.add(R.cyl(0.015, 0.015, 0.04, 4), { bone: g, at: [-0.265, 0.875, 0.07], col: BRASS });
  },
  lamplighter(R, B) {
    // stovepipe hat with a class-colour band
    R.add(R.cyl(0.21, 0.21, 0.02, 10), { bone: B.head, at: [0, 1.705, 0.0], col: LEATHER });
    R.add(R.cyl(0.125, 0.135, 0.32, 8), { bone: B.head, at: [0, 1.875, 0], col: LEATHER });
    R.add(R.cyl(0.137, 0.139, 0.04, 8), { bone: B.head, at: [0, 1.74, 0], col: 0xffffff, glow: TRIM });
    spectacles(R, B, { r: 0.031, gap: 0.05, rim: 0.01, col: BRASSD, y: 1.62 });   // brass driving goggles under the brim
    // oil can on the belt
    R.add(R.cyl(0.05, 0.055, 0.12, 6), { bone: B.hips, at: [0.22, 0.86, -0.1], col: BRASS });
    R.add(R.cone(0.012, 0.12, 4), { bone: B.hips, at: [0.25, 0.95, -0.07], rot: [0.5, 0, -0.6], col: BRASSD });
    // the 6-pane lantern (matches the viewmodel)
    lanternBail(R, B.lamp);
    const [x, y, z] = LAMP_C;
    R.add(R.cyl(0.062, 0.062, 0.13, 6), { bone: B.lamp, at: [x, y, z], col: 0xffffff, glow: GLASS });
    R.add(R.cone(0.08, 0.06, 6), { bone: B.lamp, at: [x, y + 0.095, z], col: BRASS });
    R.add(R.cyl(0.072, 0.082, 0.04, 6), { bone: B.lamp, at: [x, y - 0.085, z], col: BRASS });
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + Math.PI / 6; R.add(R.box(0.01, 0.13, 0.01), { bone: B.lamp, at: [x + Math.cos(a) * 0.062, y, z + Math.sin(a) * 0.062], col: BRASSD }); }
    // the 2.3 m lighting pole over the left shoulder (gear bone in the left hand): ladder hook + a wick flame at the tip
    const g = R.bone('gear', B.armL, [-0.265, 0.84, 0.03]);
    const tilt = 0.376, dy = Math.cos(tilt), dz = Math.sin(tilt), hx = -0.265, hy = 0.84, hz = 0.03;
    const along = (t) => [hx, hy + dy * t, hz + dz * t];
    R.add(R.cyl(0.014, 0.018, 2.3, 4), { bone: g, at: along(1.0), rot: [tilt, 0, 0], col: IRON });
    R.add(R.cyl(0.026, 0.026, 0.1, 5), { bone: g, at: along(2.06), rot: [tilt, 0, 0], col: BRASS });
    R.add(R.box(0.012, 0.16, 0.012), { bone: g, at: along(2.0), rot: [tilt - 0.9, 0, 0], col: BRASSD });   // ladder hook
    R.add(R.cone(0.024, 0.1, 4), { bone: g, at: along(2.2), rot: [tilt, 0, 0], col: 0xffffff, glow: GLOW2 });  // wick flame
  },
  arcwright(R, B) {
    // flat cap with a peak; goggles with two glowing lenses (class colour) on the cap front
    R.add(R.cyl(0.13, 0.128, 0.07, 8), { bone: B.head, at: [0, 1.715, -0.005], col: LEATHER });
    R.add(R.box(0.2, 0.015, 0.1), { bone: B.head, at: [0, 1.685, 0.13], rot: [0.12, 0, 0], col: LEATHER });
    R.add(R.torus(0.128, 0.012, 3, 8), { bone: B.head, at: [0, 1.665, 0], rot: [Math.PI / 2, 0, 0], col: IRON });
    for (const s of [-1, 1]) R.add(R.cyl(0.034, 0.034, 0.025, 6), { bone: B.head, at: [0.052 * s, 1.67, 0.112], rot: [Math.PI / 2, 0, 0], col: 0xffffff, glow: TRIM });
    // one big pauldron on the right (rides the arm)
    R.add(new THREE.SphereGeometry(0.14, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2), { bone: B.armR, at: [0.26, 1.385, 0], s: [1.05, 0.9, 1.1], rot: [0, 0, -0.35], col: BRASSD });
    R.add(R.torus(0.135, 0.012, 3, 7), { bone: B.armR, at: [0.27, 1.38, 0], rot: [Math.PI / 2, 0, -0.35], col: BRASS });
    // twin battery cylinders on the back, an arc crackling between them
    for (const s of [-1, 1]) {
      R.add(R.cyl(0.062, 0.062, 0.42, 6), { bone: B.chest, at: [0.095 * s, 1.24, -0.27], col: COPPER });
      R.add(R.cyl(0.05, 0.05, 0.05, 6, true), { bone: B.chest, at: [0.095 * s, 1.475, -0.27], col: BRASS });
      R.add(R.cyl(0.007, 0.007, 0.06, 3), { bone: B.chest, at: [0.095 * s, 1.53, -0.27], col: IRON });
    }
    for (let i = 0; i < 3; i++) R.add(R.box(0.075, 0.014, 0.014), { bone: B.chest, at: [-0.06 + i * 0.06, 1.56 + (i % 2) * 0.02, -0.27], rot: [0, 0, i % 2 ? 0.5 : -0.5], col: 0xffffff, glow: GLOW2 });
    // the arc lamp: a copper coil cage around a white-blue core, a spark, a reflector dish behind
    lanternBail(R, B.lamp);
    const [x, y, z] = LAMP_C;
    R.add(R.ball(0.05, 6, 5), { bone: B.lamp, at: [x, y, z], col: 0xffffff, glow: GLASS });
    for (let i = 0; i < 3; i++) R.add(R.torus(0.07, 0.008, 3, 6), { bone: B.lamp, at: [x, y - 0.05 + i * 0.05, z], rot: [Math.PI / 2, 0, 0], col: COPPER });
    for (let i = 0; i < 2; i++) { const a = i * Math.PI; R.add(R.box(0.012, 0.16, 0.012), { bone: B.lamp, at: [x + Math.cos(a) * 0.07, y, z + Math.sin(a) * 0.07], col: BRASSD }); }
    R.add(R.oct(0.025), { bone: B.lamp, at: [x, y + 0.075, z + 0.02], col: 0xffffff, glow: GLOW2 });
    R.add(R.lathe([[0.03, 0.0], [0.1, 0.03], [0.15, 0.08]], 8), { bone: B.lamp, at: [x, y, z - 0.1], rot: [Math.PI / 2, 0, 0], col: BRASSD });
    R.add(R.cyl(0.05, 0.05, 0.04, 6), { bone: B.lamp, at: [x, y + 0.1, z], col: BRASS });
    R.bone('gear', B.chest, [0, 1.3, 0]);
  },
  tinkerer(R, B) {
    // bare head, welding goggles pushed up on the brow, a tuft of hair
    R.add(R.box(0.2, 0.07, 0.2), { bone: B.head, at: [0, 1.71, -0.02], rot: [0.1, 0.2, 0], col: 0x1a120c });
    R.add(R.torus(0.115, 0.012, 3, 8), { bone: B.head, at: [0, 1.67, 0], rot: [Math.PI / 2 - 0.25, 0, 0], col: LEATHER });
    for (const s of [-1, 1]) {
      R.add(R.cyl(0.04, 0.04, 0.03, 6, true), { bone: B.head, at: [0.055 * s, 1.695, 0.1], rot: [Math.PI / 2 - 0.5, 0, 0], col: COPPER });
      R.add(R.cyl(0.03, 0.03, 0.033, 6), { bone: B.head, at: [0.055 * s, 1.697, 0.102], rot: [Math.PI / 2 - 0.5, 0, 0], col: 0x3a1a0a });
    }
    // backpack frame: rails, a wire spool (torus r 0.24), a whip antenna with a copper bead light
    for (const s of [-1, 1]) R.add(R.box(0.03, 0.62, 0.03), { bone: B.chest, at: [0.16 * s, 1.3, -0.3], col: IRON });
    for (const yy of [1.02, 1.58]) R.add(R.box(0.35, 0.03, 0.03), { bone: B.chest, at: [0, yy, -0.3], col: IRON });
    R.add(R.torus(0.2, 0.06, 3, 10), { bone: B.chest, at: [0, 1.32, -0.37], rot: [0, Math.PI / 2, 0], col: COPPER });
    R.add(R.cyl(0.09, 0.09, 0.16, 6), { bone: B.chest, at: [0, 1.32, -0.37], rot: [0, 0, Math.PI / 2], col: BRASSD });
    R.add(R.cyl(0.006, 0.011, 0.62, 3), { bone: B.chest, at: [0.15, 1.9, -0.3], col: IRON, wob: (v) => clamp01((v.y - 1.6) / 0.6) * 1.0 });
    R.add(R.ball(0.03, 5, 4), { bone: B.chest, at: [0.15, 2.22, -0.3], col: 0xffffff, glow: GLOW2, wob: 1.0 });
    // grabber arm folded over the right shoulder, ending in a two-finger claw
    R.add(R.box(0.03, 0.03, 0.32), { bone: B.chest, at: [0.17, 1.62, -0.12], rot: [-0.4, 0, 0], col: BRASSD });
    R.add(R.box(0.03, 0.03, 0.24), { bone: B.chest, at: [0.19, 1.6, 0.1], rot: [0.5, 0, 0], col: BRASSD });
    for (const s of [-1, 1]) R.add(R.cone(0.016, 0.08, 3), { bone: B.chest, at: [0.19 + 0.018 * s, 1.5, 0.17], rot: [Math.PI - 0.3, 0, 0.3 * s], col: BRASS });
    // tool belt: three pouches and a hanging wrench
    for (let i = 0; i < 3; i++) { const a = -0.8 + i * 0.8; R.add(R.box(0.09, 0.1, 0.06), { bone: B.hips, at: [Math.sin(a) * 0.23, 0.9, Math.cos(a) * 0.23], rot: [0, a, 0], col: LEATHER }); }
    R.add(R.box(0.025, 0.2, 0.015), { bone: B.hips, at: [-0.23, 0.83, -0.05], rot: [0, 0, 0.15], col: IRON });
    // the copper-caged lantern with a gear on its side
    lanternBail(R, B.lamp);
    const [x, y, z] = LAMP_C;
    R.add(R.box(0.085, 0.11, 0.085), { bone: B.lamp, at: [x, y, z], col: 0xffffff, glow: GLASS });
    R.add(R.box(0.12, 0.025, 0.12), { bone: B.lamp, at: [x, y + 0.07, z], col: COPPER });
    R.add(R.box(0.12, 0.03, 0.12), { bone: B.lamp, at: [x, y - 0.07, z], col: COPPER });
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + Math.PI / 4; R.add(R.box(0.012, 0.12, 0.012), { bone: B.lamp, at: [x + Math.cos(a) * 0.07, y, z + Math.sin(a) * 0.07], col: COPPER }); }
    R.add(R.cyl(0.045, 0.045, 0.015, 6), { bone: B.lamp, at: [x + 0.065, y, z], rot: [0, 0, Math.PI / 2], col: BRASS });
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; R.add(R.box(0.016, 0.02, 0.016), { bone: B.lamp, at: [x + 0.065, y + Math.cos(a) * 0.05, z + Math.sin(a) * 0.05], rot: [a, 0, 0], col: BRASS }); }
    // gear: the crank on the left of the pack (spins on casts)
    const g = R.bone('gear', B.chest, [-0.2, 1.32, -0.37]);
    R.add(R.box(0.03, 0.2, 0.03), { bone: g, at: [-0.21, 1.4, -0.37], col: BRASS });
    R.add(R.cyl(0.018, 0.018, 0.09, 5), { bone: g, at: [-0.25, 1.49, -0.37], rot: [0, 0, Math.PI / 2], col: LEATHER });
  },
};

const rigCache = {};
export function avatarRig(cls) {
  if (rigCache[cls]) return rigCache[cls];
  const R = new RigBuilder();
  const B = baseBody(R, cls);
  (BUILD[cls] || BUILD.lamplighter)(R, B);
  return (rigCache[cls] = R.build());
}

// ---------------------------------------------------------------------------------------------- state
// The pose input. Every field can be derived from the existing co-op snapshot row (see deriveAvatarState).
export function defaultAvatarState(cls = 'lamplighter') {
  return {
    cls, speed: 0, y: 0, pitch: 0, beam: false, shut: false, over: false, heat: 0, oil: 1,
    interact: null, progress: 0, plantT: 99, castT: 99, castSlot: 0,
    down: false, downF: 0, revive: 0, out: false, lvl: 1, recl: 0, flash: 0,
    beamRange: DATA.beam.range || 15, beamHalf: (DATA.beam.halfAngleDeg || 16) * Math.PI / 180,
  };
}

// P: a lamplighter object (G.players entry; on a co-op client a replica filled by net.js). mem: a per-avatar scratch
// object you keep (detects plants and casts from changes). Returns a state for avatar.update().
export function deriveAvatarState(G, P, mem, out = defaultAvatarState(P.cls)) {
  const st = P.stats0 || G.stats0 || {};
  const maxOil = st.maxOil || DATA.player.maxOil;
  out.cls = P.cls || 'lamplighter';
  out.speed = (P.moving || 0) * (st.moveSpeed || 4.4);
  out.y = P.y || 0;
  out.pitch = P.pitch || 0;
  out.beam = !!(P.beamOn || (P.beam && P.beam.on)) && P.state === 'up';
  out.shut = P.shutT > G.time;
  out.over = P.overT > G.time;
  out.heat = P.lock > 0 ? 1 : P.heat || 0;
  out.oil = Math.max(0, (P.oil || 0) / maxOil);
  const I = P.interact, t = I && I.target;
  out.interact = t ? t.kind : null; out.progress = t ? I.progress || 0 : 0;
  // planting: the lamp count dropped
  if (mem.lamps !== undefined && P.lamps < mem.lamps) mem.plantAt = G.time;
  mem.lamps = P.lamps;
  out.plantT = mem.plantAt !== undefined ? G.time - mem.plantAt : 99;
  // casting: a slot's cooldown-left jumped from ~0 to near its max
  const cd = P.cd || {}, ids = Object.keys(cd);
  for (const id of ids) {
    const left = Math.max(0, cd[id] - G.time), prev = mem.cd && mem.cd[id];
    if (prev !== undefined && left > prev + 0.5) { mem.castAt = G.time; mem.castSlot = id; }
    (mem.cd || (mem.cd = {}))[id] = left;
  }
  out.castT = mem.castAt !== undefined ? G.time - mem.castAt : 99;
  out.down = P.state === 'down'; out.out = P.state === 'out';
  out.downF = out.down ? clamp01(1 - (P.downT || 0) / DATA.coop.downTime) : 0;
  out.revive = out.down ? P.reviveP || 0 : 0;
  out.beamRange = st.beamRange || 15; out.beamHalf = st.beamHalfAngle || out.beamHalf;
  return out;
}

// ---------------------------------------------------------------------------------------------- the avatar
const _v = new THREE.Vector3(), _w = new THREE.Vector3();
let haloTex = null;

export function createAvatar(cls, opts = {}) {
  const look = CLASS_LOOK[cls] || CLASS_LOOK.lamplighter;
  const col = new THREE.Color(look.color);
  const rig = avatarRig(cls);
  const pose = new Pose(rig);
  const mat = allyMaterial(look.color, pose.mats);
  mat.uniforms.uGlow2.value.set(look.glow2);
  const body = new THREE.Mesh(rig.geometry, mat);
  body.frustumCulled = false;
  body.scale.x = -1;          // built with the lantern on +x; mirrored so it is carried in the right hand (as the viewmodel)
  const root = new THREE.Group();
  const inner = new THREE.Group(); inner.rotation.y = Math.PI; root.add(inner);   // built facing +z; the game's yaw faces -z
  inner.add(body);
  // beam: the viewmodel's cone shape (apex at the lantern, along +z in the inner frame), class tint
  const bgeo = new THREE.CylinderGeometry(1, 0.004, 1, 20, 1, true);
  bgeo.translate(0, 0.5, 0); bgeo.rotateX(Math.PI / 2);
  const beamMat = allyBeamMaterial(look.color);
  const beam = new THREE.Mesh(bgeo, beamMat); beam.frustumCulled = false; beam.renderOrder = 6; beam.visible = false;
  inner.add(beam);
  // pool of light where the beam meets the ground, and the revive ring (both flat additive decals)
  const poolMat = decalMaterial(look.color, 0);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), poolMat); pool.rotation.x = -Math.PI / 2; pool.renderOrder = 5; pool.visible = false;
  const ringMat = decalMaterial(look.color, 1);
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.renderOrder = 5; ring.visible = false;
  inner.add(pool, ring);
  // halo: a sprite here (opts.halo === false: draw it through fx.halos instead, from out.halo)
  haloTex = haloTex || radialTexture('rgba(255,235,200,1)', 'rgba(255,170,80,0)');
  const haloMat = new THREE.SpriteMaterial({ map: haloTex, color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  const halo = new THREE.Sprite(haloMat); halo.renderOrder = 7; halo.visible = opts.halo !== false;
  inner.add(halo);

  const S = { phase: 0, wBeam: 0, wDown: 0, downAge: 0, wInt: 0, intKind: null, wAir: 0, swing: 0, swingV: 0, side: 0, sideV: 0,
    lastSpeed: 0, t: Math.random() * 10, sput: 0, sputNext: 1, lampG: new THREE.Vector3(), wLow: 0, sparkAcc: 0 };
  const out = { lampPos: new THREE.Vector3(), beamDir: new THREE.Vector3(), poolPos: new THREE.Vector3(), sparks: 0, halo: { x: 0, y: 0, z: 0, size: 1, r: col.r, g: col.g, b: col.b, a: 0.8 }, tris: rig.tris };
  const glassBase = col.clone().lerp(new THREE.Color(1, 1, 1), 0.5);
  const handRest = new THREE.Vector3(...HAND), lampRest = new THREE.Vector3(...LAMP_C);

  function update(s, dt, camPos) {
    S.t += dt;
    const t = S.t, k = Math.min(1, dt * 8);
    // ---- blend weights
    const downAimed = s.down || s.out;
    S.wDown = approach(S.wDown, downAimed ? 1 : 0, downAimed ? 3 : 4, dt);
    S.downAge = downAimed ? S.downAge + dt : 0;
    S.wBeam = approach(S.wBeam, s.beam && !downAimed ? 1 : 0, 10, dt);
    const ik = !downAimed && s.interact ? s.interact : null;
    if (ik) S.intKind = ik;
    S.wInt = approach(S.wInt, ik ? 1 : 0, 7, dt);
    S.wAir = approach(S.wAir, clamp01((s.y || 0) / 0.25), 12, dt);
    S.wLow = approach(S.wLow, s.oil < 0.3 ? (0.3 - s.oil) / 0.3 : 0, 3, dt);
    const sp = Math.min(7, s.speed || 0), mv = clamp01(sp / 4.4) * (1 - S.wDown);
    S.phase += dt * Math.PI * 2 * (0.6 + 0.36 * sp);
    const ph = S.phase, a = 0.5 * Math.min(1.2, sp / 4.4);
    // ---- pose
    pose.reset();
    // idle breathing + stance
    const breath = Math.sin(t * 1.6) * 0.025;
    pose.rot('chest', breath + (cls === 'tinkerer' ? 0.2 : 0.03), 0, 0);
    pose.rot('armR', -0.22, 0, 0.1); pose.rot('foreR', -0.55 + S.wLow * 0.25, 0, 0);
    pose.rot('armL', -0.05, 0, -0.1);
    // walk: legs, knees, coat tails, arm counter-swing, a little bob and lean
    pose.rot('legL', -Math.sin(ph) * a, 0, 0); pose.rot('legR', Math.sin(ph) * a, 0, 0);
    pose.rot('shinL', Math.max(0, Math.sin(ph + 1.3)) * a * 1.3, 0, 0); pose.rot('shinR', Math.max(0, Math.sin(ph + Math.PI + 1.3)) * a * 1.3, 0, 0);
    pose.rot('tailL', 0.2 * mv + Math.sin(ph) * 0.18 * mv, 0, 0); pose.rot('tailR', 0.2 * mv - Math.sin(ph) * 0.18 * mv, 0, 0);
    pose.rot('armL', Math.sin(ph) * 0.45 * a, 0, 0);
    pose.rot('hips', 0.04 * mv, Math.sin(ph) * 0.06 * mv, 0); pose.rot('chest', 0.06 * mv, -Math.sin(ph) * 0.05 * mv, 0);
    pose.off('root', 0, Math.abs(Math.cos(ph)) * 0.04 * mv - 0.015 * mv, 0);
    // jump: tuck, lantern arm lifts
    if (S.wAir > 0.01) {
      const w = S.wAir;
      pose.rot('legL', -0.7 * w, 0, 0); pose.rot('shinL', 1.1 * w, 0, 0);
      pose.rot('legR', -0.3 * w, 0, 0); pose.rot('shinR', 0.6 * w, 0, 0);
      pose.rot('armR', -0.35 * w, 0, 0.15 * w); pose.rot('armL', -0.4 * w, 0, -0.35 * w);
      pose.rot('tailL', -0.4 * w, 0, 0); pose.rot('tailR', -0.4 * w, 0, 0);
    }
    // head follows pitch (the rest goes into the lantern arm when beaming)
    const pitch = Math.max(-1.0, Math.min(1.0, s.pitch || 0));
    pose.rot('head', -pitch * 0.5, 0, 0);
    // beam: arm straight out, lantern raised to ~1.25 m, the arm follows pitch (+-0.6)
    if (S.wBeam > 0.01) {
      const w = S.wBeam, ap = Math.max(-0.6, Math.min(0.6, pitch));
      pose.rot('armR', (-1.32 + 0.22 - ap) * w, 0, -0.1 * w); pose.rot('foreR', (0.55 - S.wLow * 0.25) * w, 0, 0);
      pose.rot('chest', -0.03 * w, 0.12 * w, 0);
      if (s.over) pose.off('foreR', Math.sin(t * 60) * 0.004, Math.sin(t * 47) * 0.004, 0);
    }
    // interact (hold E)
    if (S.wInt > 0.01) {
      const w = S.wInt, kind = S.intKind, prog = s.progress || 0;
      if (kind === 'revive' || kind === 'pickup') {
        // kneel: right knee down, lantern held low over the target
        pose.off('root', 0, -0.36 * w, 0);
        pose.rot('legL', -1.25 * w, 0, 0); pose.rot('shinL', 1.3 * w, 0, 0);
        pose.rot('legR', 0.2 * w, 0, 0); pose.rot('shinR', 1.7 * w, 0, 0);
        pose.rot('tailL', 0.5 * w, 0, 0); pose.rot('tailR', 0.5 * w, 0, 0);
        pose.rot('chest', 0.35 * w, 0, 0);
        pose.rot('armR', -0.9 * w, 0, 0); pose.rot('foreR', 0.3 * w, 0, 0);
        if (kind === 'pickup') pose.rot('armL', -0.9 * w, 0, 0.1 * w);
      } else if (kind === 'street' && cls === 'lamplighter') {
        // the Lamplighter raises the pole to the lamp head
        // arm forward-up, the pole swung from over the shoulder to up-and-forward at the lamp head
        pose.rot('armL', -1.9 * w, 0, -0.15 * w); pose.rot('gear', 1.98 * w + Math.sin(t * 9) * 0.03 * w, 0, 0);
        pose.rot('head', -0.5 * w, 0, 0); pose.rot('chest', -0.1 * w, -0.1 * w, 0);
      } else {
        // the others hold the lantern up high
        pose.rot('armR', -2.4 * w, 0, -0.15 * w); pose.rot('foreR', 0.25 * w, 0, 0);
        pose.rot('head', -0.45 * w, 0, 0); pose.rot('chest', -0.08 * w, 0, 0);
        if (kind === 'house' || kind === 'beacon') pose.rot('armL', -0.6 * w, 0, -0.2 * w);
      }
      void prog;
    }
    // planting: a 0.45 s crouch-and-set
    if (s.plantT < 0.5) {
      const w = Math.sin(Math.PI * clamp01(s.plantT / 0.45));
      pose.off('root', 0, -0.3 * w, 0); pose.rot('legL', -0.9 * w, 0, 0); pose.rot('shinL', 1.2 * w, 0, 0);
      pose.rot('legR', -0.3 * w, 0, 0); pose.rot('shinR', 1.0 * w, 0, 0);
      pose.rot('chest', 0.45 * w, 0, 0); pose.rot('armL', -1.0 * w, 0, 0.15 * w);
    }
    // ability cast: a class gesture (0.8 s)
    if (s.castT < 0.85) {
      const c = clamp01(s.castT / 0.8), w = Math.sin(Math.PI * c);
      if (cls === 'keeper') { pose.rot('armL', -2.0 * w, 0, 0.25 * w); pose.rot('head', -0.25 * w, 0, 0); }
      else if (cls === 'lamplighter') {
        const sw = c < 0.4 ? -c / 0.4 : -1 + (c - 0.4) / 0.6 * 3.0;   // back, then over the top and forward
        pose.rot('armL', (0.9 * sw - 0.9) * w + (sw > 0 ? -1.4 * w : 0), 0, -0.1 * w); pose.rot('chest', 0.15 * w * sw, -0.35 * w, 0);
      } else if (cls === 'arcwright') { const th = c < 0.3 ? c / 0.3 : 1 - (c - 0.3) / 0.7; pose.rot('armR', -1.3 * th, 0, 0); pose.rot('foreR', 0.5 * th, 0, 0); pose.rot('chest', 0.15 * th, 0.15 * th, 0); }
      else if (cls === 'tinkerer') { pose.rot('gear', -c * Math.PI * 6, 0, 0); pose.rot('armL', -0.5 * w, 0, -0.5 * w); }
    }
    if (cls === 'keeper') { const show = s.castT < 0.85 ? 1 : 0; pose.scl('gear', show, show, show); }
    if (cls === 'lamplighter') pose.rot('armL', -0.9 * (1 - (S.intKind === 'street' ? S.wInt : 0)), 0, 0.05);  // the pole rests on the shoulder
    // guttering: down on one knee, then onto the side; the lantern stays on the ground with a dying flame
    if (S.wDown > 0.01) {
      const w = S.wDown, side = smooth01((S.downAge - 0.5) / 0.9) * (s.out ? 1 : 1);
      const kneel = w * (1 - side);
      pose.off('root', 0, -0.38 * kneel, 0);
      pose.rot('legL', -1.2 * kneel, 0, 0); pose.rot('shinL', 1.3 * kneel, 0, 0); pose.rot('legR', 0.1 * kneel, 0, 0); pose.rot('shinR', 1.8 * kneel, 0, 0);
      pose.rot('chest', 0.5 * kneel, 0, 0); pose.rot('head', 0.4 * w, 0, 0);
      // on the side, curled
      pose.rot('root', 0, 0, -1.45 * side); pose.off('root', 0.0, 0.18 * side, 0);
      pose.rot('legL', -0.9 * side, 0, 0); pose.rot('shinL', 1.2 * side, 0, 0); pose.rot('legR', -0.5 * side, 0, 0); pose.rot('shinR', 1.0 * side, 0, 0);
      pose.rot('chest', 0.35 * side, 0, 0); pose.rot('armR', -0.9 * side, 0, 0.4 * side); pose.rot('armL', -0.7 * side, 0, 0);
      // being revived: they stir
      if (s.revive > 0.02) { pose.rot('chest', -0.25 * s.revive, 0, 0); pose.rot('head', -0.4 * s.revive, 0, 0); pose.rot('root', 0, 0, 0.5 * s.revive * side); }
      const tl = s.out ? 1 : smooth01(0.15 + s.downF * 0.85);
      pose.scl('tendril', 1, tl, 1);
    } else pose.scl('tendril', 1, 0.001, 1);
    pose.compute();

    // ---- the lantern: hangs from the hand like a pendulum (lags the walk), aimed when beaming, set down when guttering
    const hand = pose.point('foreR', handRest.x, handRest.y, handRest.z, _v);
    const accel = (sp - S.lastSpeed) / Math.max(dt, 1e-3); S.lastSpeed = sp;
    // damped spring pendulum: forward/back from acceleration + walk sway; sideways from the stride
    const target = -0.08 * mv + Math.sin(ph - 0.7) * 0.18 * mv;
    S.swingV += ((target - S.swing) * 40 - S.swingV * 6 + accel * 0.05) * dt; S.swing += S.swingV * dt;
    S.side = approach(S.side, Math.sin(ph * 0.5) * 0.1 * mv, 6, dt);
    const ground = new THREE.Vector3(0.45, 0.13 - (s.y || 0), 0.3);
    const lw = S.wDown;
    const lx = hand.x + (ground.x - hand.x) * lw, ly = hand.y + (ground.y + 0.17 - hand.y) * lw, lz = hand.z + (ground.z - hand.z) * lw;
    pose.off('lamp', lx - handRest.x, ly - handRest.y, lz - handRest.z);
    const aimTilt = S.wBeam * (-(pitch * 0.4));
    pose.rot('lamp', (S.swing * (1 - S.wBeam) + aimTilt) * (1 - lw) + 0.25 * lw, 0, S.side * (1 - S.wBeam) * (1 - lw) + 0.3 * lw);
    pose.compute();
    const lampL = pose.point('lamp', lampRest.x, lampRest.y, lampRest.z, _w);   // lantern centre, body-local

    // ---- lantern light: oil flicker, sputter at low oil, shuttered dark, overcharged white-hot
    S.sputNext -= dt;
    if (S.wLow > 0.05 && S.sputNext <= 0) { S.sput = 0.15 + 0.2 * S.wLow; S.sputNext = (2.4 - 1.8 * S.wLow) * (0.6 + 0.8 * Math.random()); }
    S.sput = Math.max(0, S.sput - dt);
    const n = Math.sin(t * 23) * 0.5 + Math.sin(t * 37.7 + 1) * 0.3 + Math.sin(t * 7.3) * 0.2;
    let b = (0.45 + 0.55 * Math.min(1, s.oil)) * (1 - Math.max(0, n) * S.wLow * 0.6) - (S.sput > 0 ? 0.45 : 0);
    if (cls === 'keeper') b = 0.82 + 0.18 * Math.min(1, s.oil);                     // the hearth globe burns steady
    if (cls === 'tinkerer' && Math.sin(t * 13.1) * Math.sin(t * 5.3) > 0.82) b *= 0.7; // the copper cage sputters sparks
    b *= 1 - 0.55 * S.wDown; if (S.wDown > 0.5) b *= 0.65 + 0.35 * Math.sin(t * 4.1) * Math.sin(t * 2.3);
    if (s.out) b = 0.08;
    if (s.shut) b = 0;
    b = Math.max(0, b);
    const U = mat.uniforms;
    const gl = U.uGlass.value;
    if (s.shut) gl.setRGB(0.09, 0.06, 0.035);
    else {
      gl.copy(glassBase).multiplyScalar(0.45 + 0.75 * b);
      if (S.wBeam > 0.5) gl.lerp(new THREE.Color(1, 0.97, 0.9), 0.3);
      if (s.over) gl.lerp(new THREE.Color(1, 1, 1), 0.4 + 0.3 * Math.sin(t * 30));
      if (s.heat > 0.7) gl.lerp(new THREE.Color(1, 0.4, 0.2), (s.heat - 0.7) / 0.3 * 0.5);
    }
    U.uLampK.value = b * (1 + 0.35 * S.wBeam);
    body.updateMatrixWorld(true);
    U.uLampPos.value.copy(lampL).applyMatrix4(body.matrixWorld);
    out.lampPos.copy(U.uLampPos.value);
    U.uLvl.value = s.lvl ?? 1; U.uRecl.value = s.recl || 0;
    U.uFlashE.value = Math.max(0, Math.min(1, s.flash || 0));
    U.uDown.value = s.out ? 0.9 : S.wDown * (0.35 + 0.65 * s.downF);
    // second glow: per class (vials breathe, wick flame flickers, battery arc crackles, antenna bead blinks)
    const g2 = U.uGlow2.value.set(look.glow2);
    if (cls === 'keeper') g2.multiplyScalar(0.75 + 0.25 * Math.sin(t * 2));
    else if (cls === 'lamplighter') g2.multiplyScalar(0.85 + 0.15 * Math.sin(t * 17) * Math.sin(t * 5));
    else if (cls === 'arcwright') g2.multiplyScalar(Math.sin(t * 31) * Math.sin(t * 7.7) > 0.1 || s.over ? 1.1 : 0.25);
    else if (cls === 'tinkerer') g2.multiplyScalar(Math.sin(t * 3) > 0.3 ? 1 : 0.35);
    if (S.wDown > 0.5) g2.multiplyScalar(0.4);
    // LOD: no smoke/tail wobble past 35 m
    const dist = camPos ? camPos.distanceTo(root.getWorldPosition(_v)) : 10;
    U.uWob.value = dist > 35 ? 0 : 1;

    // ---- halo
    const hs = s.shut || s.out ? 0 : (0.45 + 0.75 * b) * (1 + 0.3 * S.wBeam) * (cls === 'arcwright' ? 0.9 : 1);
    halo.position.copy(lampL).applyMatrix4(body.matrix);
    halo.scale.setScalar(Math.max(0.001, hs));
    haloMat.opacity = 0.75;
    out.halo.x = out.lampPos.x; out.halo.y = out.lampPos.y; out.halo.z = out.lampPos.z; out.halo.size = hs; out.halo.a = hs > 0 ? 0.75 : 0;

    // ---- beam (inner frame: body local == inner local, the body mesh has no transform)
    const on = s.beam && !s.shut && !downAimed;
    beamMat.uniforms.uOn.value = approach(beamMat.uniforms.uOn.value, on ? 1 : 0, 14, dt);
    beam.visible = beamMat.uniforms.uOn.value > 0.01;
    const R = s.beamRange || 15, rr = Math.tan(s.beamHalf || 0.28);
    if (beam.visible) {
      beam.position.copy(lampL).applyMatrix4(body.matrix).add(_v.set(0, 0, 0.06));
      beam.rotation.set(-pitch, 0, 0);
      beam.scale.set(R * rr, R * rr, R);
    }
    out.beamDir.set(0, Math.sin(pitch), Math.cos(pitch));
    // ---- the pool of light where the beam's centre line meets the ground (or at the range end)
    const bOn = beamMat.uniforms.uOn.value;
    pool.visible = bOn > 0.02;
    if (pool.visible) {
      const h = lampL.y + (s.y || 0), dy = Math.sin(pitch), dz = Math.cos(pitch);
      let dist2, a2 = 1;
      if (dy < -0.04) { dist2 = Math.min(R, h / -dy); if (h / -dy > R) a2 = 0.5; }
      else { dist2 = R * 0.85; a2 = 0.35; }
      const grazing = Math.max(0.2, Math.min(1, -dy * 1.4 + 0.15));
      const wdt = Math.max(0.6, 2 * dist2 * rr * 0.9);
      pool.position.set(-lampL.x, 0.03 - (s.y || 0), lampL.z + dz * dist2);
      pool.scale.set(wdt, Math.min(wdt / grazing, wdt * 3.2), 1);
      poolMat.uniforms.uA.value = bOn * a2 * (0.9 - 0.3 * clamp01(dist2 / R));
      out.poolPos.copy(pool.position).applyMatrix4(inner.matrixWorld);
    }
    // ---- revive ring (guttering): class colour, the revive progress as an arc
    ring.visible = S.wDown > 0.3 && !s.out;
    if (ring.visible) { ringMat.uniforms.uProg.value = s.revive || 0; ringMat.uniforms.uA.value = 0.8 * S.wDown; ring.position.set(0, 0.03 - (s.y || 0), 0.3); }
    // ---- sparks to emit at out.lampPos (overcharged; the Tinkerer's lantern sputters a few)
    S.sparkAcc += dt * ((s.over ? 14 : 0) + (cls === 'tinkerer' && !s.shut && !downAimed ? 1.2 : 0));
    out.sparks = Math.floor(S.sparkAcc); S.sparkAcc -= out.sparks;
    return out;
  }
  function dispose() { mat.dispose(); beamMat.dispose(); poolMat.dispose(); ringMat.dispose(); haloMat.dispose(); bgeo.dispose(); }
  return { cls, root, inner, body, mat, beam, beamMat, pool, ring, halo, pose, rig, update, dispose, out };
}

// ---------------------------------------------------------------------------------------------- class glyphs (name tags)
// draw a small class glyph centred at (x, y), size s, on a 2D canvas context (for avatars.js nameSprite)
export function drawClassGlyph(g, cls, x, y, s, color) {
  g.save(); g.translate(x, y); g.scale(s / 20, s / 20);
  g.fillStyle = color; g.strokeStyle = 'rgba(4,10,12,0.9)'; g.lineWidth = 3; g.lineJoin = 'round';
  g.beginPath();
  const k = (CLASS_LOOK[cls] || CLASS_LOOK.lamplighter).glyph;
  if (k === 'flask') { g.moveTo(-3, -9); g.lineTo(3, -9); g.lineTo(3, -3); g.lineTo(8, 7); g.lineTo(-8, 7); g.lineTo(-3, -3); g.closePath(); }
  else if (k === 'flame') { g.moveTo(0, -10); g.bezierCurveTo(7, -2, 8, 4, 0, 9); g.bezierCurveTo(-8, 4, -7, -2, 0, -10); }
  else if (k === 'bolt') { g.moveTo(3, -10); g.lineTo(-6, 1); g.lineTo(0, 1); g.lineTo(-3, 10); g.lineTo(6, -2); g.lineTo(0, -2); g.closePath(); }
  else { for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, r = i % 2 ? 6.5 : 9; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.moveTo(3, 0); g.arc(0, 0, 3, 0, Math.PI * 2, true); }
  g.stroke(); g.fill('evenodd');
  g.restore();
}

// ---------------------------------------------------------------------------------------------- first-person lanterns
// The per-class viewmodel lantern head and cuff, built like player.js's Viewmodel (MeshBasicMaterial). Origin: the hand
// (the Viewmodel's `L` group sits at (0, -0.06, 0) under the root; this returns a replacement for L's contents).
// Returns { L, cuff, glassMat, flameMat, flame, haloY, needle, npivot, update(t, state) }.
export function viewmodelLantern(cls) {
  const M = (c) => new THREE.MeshBasicMaterial({ color: c });
  const brass = M(0x5a3c18), brassDark = M(0x2e1f0e), copper = M(0x7a3a1c), iron = M(0x1c1b1a);
  const L = new THREE.Group(), cuff = new THREE.Group();
  const glassMat = new THREE.MeshBasicMaterial({ color: 0xffe0a0 }), flameMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const add = (parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m; };
  add(L, new THREE.TorusGeometry(0.045, 0.008, 6, 16, Math.PI), brassDark, 0, -0.02, 0);
  let flame, haloY = -0.18, spin = null, spark = null;
  if (cls === 'keeper') {
    add(L, new THREE.CylinderGeometry(0.045, 0.07, 0.04, 10), brass, 0, -0.07, 0);
    add(L, new THREE.SphereGeometry(0.085, 14, 10), glassMat, 0, -0.165, 0).scale.set(1, 0.85, 1);
    add(L, new THREE.TorusGeometry(0.086, 0.006, 6, 20), brassDark, 0, -0.165, 0, 0, 0, Math.PI / 2);
    add(L, new THREE.CylinderGeometry(0.07, 0.05, 0.04, 10), brass, 0, -0.255, 0);
    flame = add(L, new THREE.SphereGeometry(0.026, 8, 6), flameMat, 0, -0.17, 0); flame.scale.set(1, 1.3, 1); haloY = -0.165;
    // bandage cuff: wrapped strips
    for (let i = 0; i < 3; i++) add(cuff, new THREE.CylinderGeometry(0.043, 0.043, 0.016, 10), M(i % 2 ? 0x6e6250 : 0x8a7c66), 0, 0.02 + i * 0.018, 0, 0, 0, 0.18 * (i - 1));
  } else if (cls === 'arcwright') {
    add(L, new THREE.CylinderGeometry(0.05, 0.05, 0.03, 8), brass, 0, -0.07, 0);
    for (let i = 0; i < 4; i++) add(L, new THREE.TorusGeometry(0.06, 0.006, 6, 16), copper, 0, -0.11 - i * 0.04, 0, Math.PI / 2, 0, 0);
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2; add(L, new THREE.BoxGeometry(0.008, 0.16, 0.008), brassDark, Math.cos(a) * 0.06, -0.17, Math.sin(a) * 0.06); }
    add(L, new THREE.SphereGeometry(0.035, 10, 8), glassMat, 0, -0.17, 0);
    flame = add(L, new THREE.SphereGeometry(0.016, 8, 6), flameMat, 0, -0.17, 0);
    spark = add(L, new THREE.OctahedronGeometry(0.014), new THREE.MeshBasicMaterial({ color: 0xeef8ff }), 0.0, -0.105, 0.0);
    add(L, new THREE.CylinderGeometry(0.06, 0.07, 0.03, 8), brass, 0, -0.265, 0);
    add(cuff, new THREE.CylinderGeometry(0.045, 0.045, 0.04, 10), copper, 0, 0.02, 0);
    add(cuff, new THREE.TorusGeometry(0.045, 0.006, 4, 12), M(0x8fd8ff), 0, 0.045, 0, Math.PI / 2, 0, 0);
  } else if (cls === 'tinkerer') {
    add(L, new THREE.BoxGeometry(0.12, 0.022, 0.12), copper, 0, -0.08, 0);
    add(L, new THREE.BoxGeometry(0.085, 0.13, 0.085), glassMat, 0, -0.165, 0);
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + Math.PI / 4; add(L, new THREE.BoxGeometry(0.01, 0.14, 0.01), copper, Math.cos(a) * 0.066, -0.165, Math.sin(a) * 0.066); }
    add(L, new THREE.BoxGeometry(0.13, 0.03, 0.13), copper, 0, -0.245, 0);
    flame = add(L, new THREE.SphereGeometry(0.022, 8, 6), flameMat, 0, -0.17, 0); flame.scale.set(1, 1.6, 1);
    spin = new THREE.Group(); spin.position.set(-0.07, -0.165, 0); L.add(spin);
    add(spin, new THREE.CylinderGeometry(0.04, 0.04, 0.012, 12), brass, 0, 0, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; add(spin, new THREE.BoxGeometry(0.012, 0.016, 0.014), brass, 0, Math.cos(a) * 0.045, Math.sin(a) * 0.045, a, 0, 0); }
    add(cuff, new THREE.CylinderGeometry(0.045, 0.045, 0.035, 10), M(0x3a2a1a), 0, 0.02, 0);
    add(cuff, new THREE.BoxGeometry(0.03, 0.03, 0.02), copper, 0.04, 0.02, 0);
  } else {
    // lamplighter: the current lantern
    add(L, new THREE.ConeGeometry(0.075, 0.06, 8), brass, 0, -0.075, 0);
    add(L, new THREE.CylinderGeometry(0.078, 0.078, 0.015, 8), brassDark, 0, -0.11, 0);
    add(L, new THREE.CylinderGeometry(0.062, 0.062, 0.13, 6), glassMat, 0, -0.18, 0);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + Math.PI / 6; add(L, new THREE.BoxGeometry(0.008, 0.135, 0.008), brassDark, Math.cos(a) * 0.063, -0.18, Math.sin(a) * 0.063); }
    add(L, new THREE.CylinderGeometry(0.07, 0.08, 0.04, 8), brass, 0, -0.265, 0);
    flame = add(L, new THREE.SphereGeometry(0.022, 8, 6), flameMat, 0, -0.18, 0); flame.scale.set(1, 1.7, 1);
    add(cuff, new THREE.CylinderGeometry(0.04, 0.04, 0.035, 10), M(0x6b4a22), 0, 0.02, 0);
  }
  // the heat gauge (all classes keep it: it is a gameplay readout)
  const gy = -0.255;
  add(L, new THREE.CylinderGeometry(0.03, 0.03, 0.01, 16), M(0xe8d6a8), -0.085, gy, 0, 0, 0, Math.PI / 2);
  add(L, new THREE.TorusGeometry(0.031, 0.005, 6, 16), brassDark, -0.085, gy, 0, 0, Math.PI / 2, 0);
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.024, 0.003), M(0x200a04)); needle.geometry.translate(0, 0.011, 0);
  const npivot = new THREE.Group(); npivot.position.set(-0.091, gy, 0); npivot.rotation.y = -Math.PI / 2; npivot.add(needle); L.add(npivot);
  void iron;
  // per-frame extras: the Tinkerer's gear turns (a crank flick on ability), the Arc-wright's spark jumps
  function update(t, s = {}) {
    if (spin) spin.rotation.x = t * 1.5 + (s.castT !== undefined && s.castT < 0.6 ? s.castT * 30 : 0);
    if (spark) { const on = Math.sin(t * 37) * Math.sin(t * 11) > 0; spark.visible = on || s.beam; spark.position.x = Math.sin(t * 53) * 0.02; }
  }
  return { L, cuff, glassMat, flameMat, flame, haloY, needle, npivot, update };
}
