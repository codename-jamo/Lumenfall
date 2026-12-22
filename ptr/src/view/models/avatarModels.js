// v9 teammate avatars: four class lamplighters, each ONE rigged draw (rig.js) lit by its own lantern, with a class-colour
// rim, a visible lit lantern, a third-person beam (class tint) and a pool of light where the beam meets the ground.
// Poses are procedural, from a small state object you can derive from the existing player snapshot (deriveAvatarState).
//
//   const av = createAvatar('keeper');  scene.add(av.root);
//   each frame: av.root.position.set(P.x, P.y, P.z); av.root.rotation.y = P.yaw;
//               const out = av.update(state, dt, camera.position);   // out.lampPos (world), out.sparks (n to emit), ...
//
// Also: viewmodelLantern(cls) — the per-class first-person lantern, gloved fist, sleeve and cuff (MeshBasicMaterial, like player.js).
import * as THREE from 'three';
import { DATA } from '../../core/data.js';
import { allyMaterial, allyBeamMaterial, decalMaterial, legacy } from '../shaders.js';
import { RigBuilder, Pose, clamp01, smooth01, approach } from './rig.js';
import { radialTexture } from '../geom.js';
import AVATAR_MESH from './avatarMesh.js';
import VM_MESH from './viewmodelMesh.js';
import { flag } from '../../core/flags.js';
import { hasPbrViewmodel, pbrViewmodelLantern } from './vmPbr.js';

// ---------------------------------------------------------------------------------------------- looks
export const CLASS_LOOK = {
  keeper:      { name: 'Keeper',      color: '#ff9f6b', glow2: '#ffc27a', glyph: 'flask' },
  lamplighter: { name: 'Lamplighter', color: '#ffd76b', glow2: '#fff1c4', glyph: 'flame' },
  arcwright:   { name: 'Arc-wright',  color: '#8fd8ff', glow2: '#eef8ff', glyph: 'bolt' },  // ice-blue-white, never green
  tinkerer:    { name: 'Tinkerer',    color: '#d9603b', glow2: '#ff9a4a', glyph: 'cog' },
};
export const AVATAR_CLASSES = Object.keys(CLASS_LOOK);

const TENDRIL = 4;   // aGlow codes in the baked bodies: 1 lantern glass, 2 class trim, 3 second glow (flasks, wick, spark)

// lantern centre in rest space (on the 'lamp' bone, which hangs from the right hand at HAND); avatars.py uses the same two
const HAND = [0.27, 0.86, 0.02];
const LAMP_C = [0.27, 0.69, 0.02];

// ---------------------------------------------------------------------------------------------- geometry
function baseBody(R) {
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
  // (bone 15 'gear' is added per class, see GEAR)
  // the body, the class's silhouette, gear and lantern: modelled in Blender (probe/tools/models/blender/avatars.py), baked
  // per class into avatarMesh.js and added in avatarRig() once the gear bone exists. Only the tendrils stay here.
  // tendrils (guttering): five teal-black smoke ribbons that rise from the ground around the body
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2 + 0.4, r = 0.45 + 0.2 * (i % 2);
    const L = 0.7 + 0.25 * (i % 3);
    R.add(R.ribbon(L, 0.13, 0.01, 4, 0.12, 1.2), { bone: 'tendril', at: [Math.sin(a) * r, 0.0, Math.cos(a) * r - 0.3], rot: [Math.PI, a, 0],
      col: 0x0a1e20, glow: TENDRIL, wob: (v) => clamp01(v.y / L) * 1.4, p: (v) => clamp01(v.y / L) });
  }
  return { root, hips, chest, head, armR, foreR, armL, lamp };
}

// the gear bone per class: [parent, pivot] (Keeper's flask and the Lamplighter's pole in the left hand, the Tinkerer's crank)
const GEAR = {
  keeper:      ['armL', [-0.265, 0.84, 0.05]],
  lamplighter: ['armL', [-0.265, 0.84, 0.03]],
  arcwright:   ['chest', [0, 1.3, 0]],
  tinkerer:    ['chest', [-0.2, 1.32, -0.37]],
};

const rigCache = {};
export function avatarRig(cls) {
  if (rigCache[cls]) return rigCache[cls];
  const R = new RigBuilder();
  const B = baseBody(R);
  const c = GEAR[cls] ? cls : 'lamplighter';
  R.bone('gear', B[GEAR[c][0]], GEAR[c][1]);
  R.baked(AVATAR_MESH[c]);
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
  if (flag('pbr') && hasPbrViewmodel(cls)) return pbrViewmodelLantern(cls);   // PTR: the realistic Blender-baked set
  // modelled in Blender (probe/tools/models/blender/viewmodel.py), shading baked into vertex colours (unlit, like player.js)
  const D = VM_MESH[cls] || VM_MESH.lamplighter;
  const L = new THREE.Group(), arm = new THREE.Group();
  const mesh = (part, mat, at) => { const m = new THREE.Mesh(vmGeometry(part), mat); if (at) m.position.set(...at); return m; };
  // metal, fist and sleeve: baked colours plus a live warm rim from the flame (tracks the oil level through the glass colour)
  const rims = [vmRimMaterial(0.55), vmRimMaterial(1.8)];
  L.add(mesh(D.body, rims[0]));
  // the panes: additive over the lit interior and the flame, tinted each frame by the oil level (viewmodel.js)
  const glassMat = new THREE.MeshBasicMaterial({ color: 0xffe0a0, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const glass = mesh(D.glass, glassMat); glass.renderOrder = 1; L.add(glass);
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true });
  const flame = mesh(D.flame, flameMat, D.flameAt); L.add(flame);
  let spin = null, spark = null;
  if (D.gear) { spin = new THREE.Group(); spin.position.set(...D.gearAt); spin.add(mesh(D.gear, rims[0])); L.add(spin); }
  if (D.spark) { spark = mesh(D.spark, new THREE.MeshBasicMaterial({ color: 0xeef8ff, vertexColors: true }), D.sparkAt); L.add(spark); }
  arm.add(mesh(D.arm, rims[1]));
  // the heat needle (a gameplay readout) over the baked gauge face at (-0.085, -0.255, 0)
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.024, 0.003), new THREE.MeshBasicMaterial({ color: 0x200a04 })); needle.geometry.translate(0, 0.011, 0);
  const npivot = new THREE.Group(); npivot.position.set(-0.0925, -0.255, 0); npivot.rotation.y = -Math.PI / 2; npivot.add(needle); L.add(npivot);
  // per-frame extras: the Tinkerer's gear turns (a crank flick on ability), the Arc-wright's spark jumps
  const lampW = new THREE.Vector3();
  function update(t, s = {}) {
    // the rim light comes from the flame, coloured and dimmed like the glass (viewmodel.js sets glassMat each frame)
    flame.getWorldPosition(lampW);
    for (const m of rims) { m.uniforms.uLamp.value.copy(lampW); m.uniforms.uRim.value.copy(glassMat.color); }
    if (spin) spin.rotation.x = t * 1.5 + (s.castT !== undefined && s.castT < 0.6 ? s.castT * 30 : 0);
    if (spark) { const on = Math.sin(t * 37) * Math.sin(t * 11) > 0; spark.visible = on || s.beam; spark.position.x = Math.sin(t * 53) * 0.02; }
  }
  // yaw: the lantern is turned a quarter in the hand (grip pointing away, heat gauge toward you): set it on the group L's children go in
  L.rotation.y = D.yaw || 0;
  return { L, arm, glassMat, flameMat, flame, haloY: D.haloY, yaw: D.yaw || 0, needle, npivot, update };
}

// MeshBasic-like (unlit, vertex colours) plus a warm light from the lantern: faces turned toward the flame catch it, and
// edges turned toward it catch it most (the rim that makes the dark fist and sleeve read as shapes, as in the mock-up).
// k: strength (the arm takes it fully, the brass half). Works in world space, so any camera (game or gallery) is fine.
function vmRimMaterial(k) {
  return new THREE.ShaderMaterial({
    vertexColors: true,
    uniforms: { uLamp: { value: new THREE.Vector3() }, uRim: { value: new THREE.Color(0, 0, 0) }, uK: { value: k } },
    vertexShader: /* glsl */`
      varying vec3 vC; varying vec3 vN; varying vec3 vP;
      void main() {
        vC = color;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: legacy(/* glsl */`
      uniform vec3 uLamp; uniform vec3 uRim; uniform float uK;
      varying vec3 vC; varying vec3 vN; varying vec3 vP;
      void main() {
        vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
        vec3 toL = uLamp - vP; float d = length(toL); vec3 l = toL / max(d, 1e-4);
        float face = max(dot(n, l), 0.0);
        float fres = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.5);
        float att = 1.0 / (1.0 + d * d * 30.0);
        vec3 warm = uRim * vec3(1.0, 0.78, 0.5);
        gl_FragColor = vec4(vC + warm * uK * att * (face * 0.45 + face * fres * 1.6), 1.0);
      }`),
  });
}

const vmGeoCache = new Map();
function vmGeometry(part) {
  if (vmGeoCache.has(part)) return vmGeoCache.get(part).clone();
  const raw = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  const p = new Int16Array(raw(part.pos).buffer), c = raw(part.col);
  const pos = new Float32Array(p.length), col = new Float32Array(c.length);
  for (let i = 0; i < p.length; i++) pos[i] = p[i] / 10000;
  for (let i = 0; i < c.length; i++) col[i] = c[i] / 255;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (part.nrm) {
    const n8 = new Int8Array(raw(part.nrm).buffer), nrm = new Float32Array(n8.length);
    for (let i = 0; i < n8.length; i++) nrm[i] = n8[i] / 127;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  }
  g.computeBoundingSphere();
  vmGeoCache.set(part, g);
  return g.clone();
}
