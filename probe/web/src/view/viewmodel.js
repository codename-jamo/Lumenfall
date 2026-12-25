// The first-person viewmodel: the lantern held in the off hand (its glass brightness, flicker and sputter show oil),
// the heat needle, the curved oil gauge (gaugeState is read by the QA hooks), and the world-space beam cone.
// Moved out of rules/player.js (reorg step 2): drawing only, no rules state is written here.
import * as THREE from 'three';
import { DATA } from '../core/data.js';
import { beamMaterial, gaugeMaterial, gaugePlateMaterial, arcGeometry } from './shaders.js';
import { clamp, lerp } from '../core/math.js';
import { radialTexture } from './geom.js';
import { flag } from '../core/flags.js';
import { viewmodelLantern } from './models/avatarModels.js';
import { U } from './shaders.js';
import { levelAt } from '../rules/light.js';
import { VMK } from './models/vmPbr.js';
import { lowOilPulse } from './lowOilFx.js';

// ------------------------------------------------------------------ viewmodel lantern + beam cone
export class Viewmodel {
  constructor(camera, renderer) {
    this.scene = new THREE.Scene();
    this.mainCam = camera; this.renderer = renderer;
    this.cam = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
    const g = new THREE.Group();
    const M = (c) => new THREE.MeshBasicMaterial({ color: c });
    const brass = M(0x5a3c18), brassDark = M(0x2e1f0e), sleeve = M(0x120d0a), glove = M(0x241812);
    // forearm: drops out of the bottom edge (not across the screen), teal-black coat sleeve, brass cuff, gloved fist on the bail
    const dir = new THREE.Vector3(0.62, -0.42, 0.66).normalize();
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.04, 0.42, 10), M(0x141b1d));
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    arm.position.copy(dir.clone().multiplyScalar(0.23)); g.add(arm);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.0295, 0.0415, 0.40, 10, 1, true, Math.PI * 1.3, Math.PI * 0.5), M(0x7a4e22));
    rim.quaternion.copy(arm.quaternion); rim.position.copy(arm.position); g.add(rim);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.035, 10), M(0x6b4a22));
    cuff.quaternion.copy(arm.quaternion); cuff.position.copy(dir.clone().multiplyScalar(0.05)); g.add(cuff);
    this.cuff = cuff;
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.04, 0.05), M(0x2a1c12));
    hand.position.set(0.0, 0.008, 0.0); hand.rotation.z = 0.2; g.add(hand);
    this.armParts = [arm, rim, cuff, hand];   // replaced by the class's modelled fist, sleeve and cuff in setClass()
    // lantern hangs below the hand
    const L = new THREE.Group(); L.position.set(0, -0.06, 0); g.add(L);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.008, 6, 16, Math.PI), brassDark);
    handle.position.y = -0.02; L.add(handle);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.06, 8), brass); cap.position.y = -0.075; L.add(cap);
    const capRing = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.015, 8), brassDark); capRing.position.y = -0.11; L.add(capRing);
    this.glassMat = new THREE.MeshBasicMaterial({ color: 0xffe0a0 });
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.13, 6), this.glassMat); glass.position.y = -0.18; L.add(glass);
    this.flameMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), this.flameMat); flame.scale.set(1, 1.7, 1); flame.position.y = -0.18; L.add(flame);
    this.flame = flame;
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + Math.PI / 6;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.135, 0.008), brassDark);
      bar.position.set(Math.cos(a) * 0.063, -0.18, Math.sin(a) * 0.063); L.add(bar);
    }
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.04, 8), brass); base.position.y = -0.265; L.add(base);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.012, 8), brassDark); foot.position.y = -0.29; L.add(foot);
    // heat gauge on the side
    const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 16), M(0xe8d6a8));
    gauge.rotation.z = Math.PI / 2; gauge.position.set(-0.075, -0.255, 0.0); gauge.rotation.y = 0.0; L.add(gauge);
    const gaugeRim = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.005, 6, 16), brassDark); gaugeRim.rotation.y = Math.PI / 2; gaugeRim.position.copy(gauge.position); L.add(gaugeRim);
    this.needle = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.024, 0.003), M(0x200a04));
    this.needle.geometry.translate(0, 0.011, 0);
    const npivot = new THREE.Group(); npivot.position.set(-0.081, -0.255, 0); npivot.rotation.y = -Math.PI / 2; npivot.add(this.needle); L.add(npivot);
    // halo
    this.haloMat = new THREE.SpriteMaterial({ map: radialTexture('rgba(255,210,140,1)', 'rgba(255,150,50,0)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.halo = new THREE.Sprite(this.haloMat); this.halo.position.y = -0.18; this.halo.scale.setScalar(0.5); L.add(this.halo);
    this.L = L;
    this.root = g;
    // v8 READABLE OIL: a slim curved gauge hugging the lantern's glass (left side, bottom = empty, top = full), with ticks
    // at one relight's cost and at half (where light stops trickling oil back). Shows while draining, refilling or below
    // 60%; fades out when full and steady. It always faces the camera.
    this.gaugeMat = gaugeMaterial(0xffc35a);
    this.gauge = new THREE.Mesh(arcGeometry(0.11, 0.142, Math.PI * 1.2, Math.PI * 0.58, 48), this.gaugeMat);
    this.gauge.position.set(0.005, -0.215, 0); this.gauge.renderOrder = 30; this.gauge.frustumCulled = false;
    g.add(this.gauge);
    // v8.16 (#36): a dark plate behind it, so it never melts into bright Blazing ground
    this.gaugePlate = new THREE.Mesh(arcGeometry(0.092, 0.161, Math.PI * 1.2 + 0.06, Math.PI * 0.58 - 0.06, 48), gaugePlateMaterial());
    this.gaugePlate.renderOrder = 29; this.gaugePlate.frustumCulled = false;
    this.gauge.add(this.gaugePlate);
    this.gaugeState = { alpha: 0, fill: 1, mode: 'steady', visible: false, ticks: [0, 0] };
    this.steadyT = 0; this.sputT = 0; this.sputNext = 0;
    this.scene.add(g);
    g.scale.setScalar(0.6);
    this.base = new THREE.Vector3(0.22, -0.04, -0.62);
    g.position.copy(this.base);
    g.rotation.set(0.15, -0.35, 0.05);

    // world-space beam cone, child of the main camera
    const range = 1;
    const geo = new THREE.CylinderGeometry(Math.tan(THREE.MathUtils.degToRad(DATA.beam.halfAngleDeg)), 0.003, range, 24, 1, true);
    geo.translate(0, range / 2, 0);
    geo.rotateX(-Math.PI / 2);
    this.beamMat = beamMaterial();
    this.beam = new THREE.Mesh(geo, this.beamMat);
    this.beam.frustumCulled = false;
    this.beam.renderOrder = 6;
    this.beam.position.set(0.26, -0.3, -0.45);
    camera.add(this.beam);
    // white-hot inner core: same cone at 0.45x the radius
    this.beamInner = new THREE.Mesh(geo, beamMaterial());
    this.beamInner.material.uniforms.uInner.value = 1;
    this.beamInner.frustumCulled = false; this.beamInner.renderOrder = 7;
    this.beamInner.scale.set(0.45, 0.45, 1);
    this.beam.add(this.beamInner);
    // PTR (flag pbr): light for the realistic lantern sets: the moon and sky turned into the viewmodel camera's frame,
    // the light around you (the world's band fill at your feet) and a small night environment for the metal
    if (flag('pbr')) {
      this.moon = new THREE.DirectionalLight(0xffffff, 1); this.scene.add(this.moon, this.moon.target);
      this.hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1); this.scene.add(this.hemi);
      this.fill = new THREE.AmbientLight(0xffffff, 0); this.scene.add(this.fill);
      if (renderer) this.scene.environment = vmEnv(renderer);
      if (typeof window !== 'undefined') window.__vm = { K: VMK, vm: this };
    }
    this.t = 0;
    this.swayX = 0; this.swayY = 0; this.raise = 0;
  }
  resize(aspect) {
    this.cam.aspect = aspect; this.cam.updateProjectionMatrix();
    // keep the lantern in the bottom-right on tall phone screens
    const portrait = aspect < 1;
    this.base.set(portrait ? 0.075 : 0.22, portrait ? -0.17 : -0.04, portrait ? -0.7 : -0.62);
    // v8.9.1: the modelled lanterns are drawn a fifth larger (they carry the detail now)
    this.root.scale.setScalar((portrait ? 0.5 : 0.6) * (flag('newModels') ? 1.2 : 1));
    this.portrait = portrait;
  }
  // v9 (flag newModels): the lantern, gloved fist, sleeve and cuff of your class (view/models/avatarModels.js
  // viewmodelLantern, modelled in Blender), rebuilt when the class changes (the lobby). The halo, oil gauge and beam stay.
  setClass(cls) {
    if (this.vmCls === cls) return;
    this.vmCls = cls;
    const V = viewmodelLantern(cls);
    const disposeAll = (o) => o.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); } });
    for (const c of [...this.L.children]) if (c !== this.halo) { this.L.remove(c); disposeAll(c); }
    for (const c of [...V.L.children]) this.L.add(c);
    for (const m of this.armParts) { this.root.remove(m); disposeAll(m); }
    this.root.add(V.arm); this.armParts = [V.arm];
    this.glassMat = V.glassMat; this.flameMat = V.flameMat; this.flame = V.flame; this.needle = V.needle;
    this.halo.position.y = V.haloY;
    this.L.rotation.y = V.yaw;   // the lantern turned in the hand (heat gauge toward you)
    this.vmx = V; this.vmMem = {};
  }
  // the moment one of your abilities was cast (a cooldown jumped up): the Tinkerer's crank flicks
  castT(G, P) {
    const M = this.vmMem, cd = P.cd || {};
    for (const id in cd) {
      const left = Math.max(0, cd[id] - G.time), prev = M[id];
      if (prev !== undefined && left > prev + 0.5) M.castAt = G.time;
      M[id] = left;
    }
    return M.castAt !== undefined ? G.time - M.castAt : 99;
  }
  update(G, dt, input) {
    const P = G.player, st = G.stats0;
    this.t += dt;
    if (flag('newModels')) { this.setClass(P.cls || G.cls || 'lamplighter'); this.vmx.update(this.t, { castT: this.castT(G, P), beam: P.beamOn }); }
    if (this.moon) this.updateLights(G, P);
    const oilF = clamp(P.oil / DATA.player.maxOil, 0, 1.3);
    // v8 sputter: from half oil the flame catches and gutters, more often and harder toward empty (v8.9: silent; low oil
    // is heard as audio.js's heartbeat instead of pops)
    const spk = P.alive && G.phase !== 'title' && oilF < 0.5 ? (0.5 - oilF) / 0.5 : 0;
    this.sputT = Math.max(0, this.sputT - dt);
    if (spk > 0 && dt > 0) {
      this.sputNext -= dt;
      if (this.sputNext <= 0) {
        this.sputT = 0.12 + 0.22 * spk; this.sputK = spk;
        this.sputNext = (2.6 - 2.15 * spk) * (0.6 + 0.8 * Math.random());
      }
    } else this.sputNext = 0.4;
    const sputDip = this.sputT > 0 ? (0.35 + 0.5 * (this.sputK || 0)) * (0.6 + 0.4 * Math.sin(this.t * 60)) : 0;
    // flicker grows as oil falls
    const n = Math.sin(this.t * 23) * 0.5 + Math.sin(this.t * 37.7 + 1) * 0.3 + Math.sin(this.t * 7.3) * 0.2;
    const fl = 1 - Math.max(0, n) * (1 - Math.min(1, oilF)) * 0.9 - (oilF < 0.25 && Math.sin(this.t * 3.1) > 0.85 ? 0.5 : 0) - sputDip;
    const b = clamp((0.25 + 0.75 * Math.min(1, oilF)) * fl, 0.05, 1.2);
    const hot = P.lock > 0 ? 1 : P.heat;
    const c = this.glassMat.color;
    c.setRGB(lerp(0.35, 1.0, b), lerp(0.13, 0.86, b * b), lerp(0.03, 0.55, b * b * b));
    if (P.beamOn) c.setRGB(1, Math.min(1, c.g + 0.1), Math.min(1, c.b + 0.15));
    if (hot > 0.7) c.lerp(new THREE.Color(1, 0.35, 0.15), (hot - 0.7) / 0.3 * 0.6);
    if (!P.alive) c.setRGB(0.06, 0.05, 0.04);
    this.flameMat.color.setRGB(1, lerp(0.6, 1, b), lerp(0.3, 0.9, b));
    this.flame.scale.set(0.6 + 0.6 * b, (0.8 + 1.4 * b) * (0.9 + 0.1 * n), 0.6 + 0.6 * b);
    this.flame.visible = P.alive;
    this.halo.scale.setScalar((P.alive ? 0.12 + 0.55 * b : 0) * (P.beamOn ? 1.3 : 1) * (this.vmx && this.vmx.pbr ? VMK.halo * (this.vmx.haloK || 1) : 1));
    this.haloMat.opacity = 0.5 + 0.4 * b;
    this.needle.rotation.z = lerp(1.2, -1.2, hot) + (P.lock > 0 ? Math.sin(this.t * 50) * 0.08 : 0);
    if (this.sputT > 0) this.flame.scale.multiplyScalar(0.55);
    this.updateGauge(G, P, dt);

    // sway + bob + raise when beaming
    this.swayX += (input.lookX * 3 - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (input.lookY * 3 - this.swayY) * Math.min(1, dt * 10);
    this.raise += ((P.beamOn ? 1 : 0) - this.raise) * Math.min(1, dt * 10);
    const bob = Math.sin(P.bob * 2) * 0.012 * Math.min(1, P.moving), bob2 = Math.abs(Math.cos(P.bob)) * 0.01 * Math.min(1, P.moving);
    const hurt = Math.max(0, P.hurtT) * 0.1;
    const vib = P.beamOn ? Math.sin(this.t * 70) * 0.002 : 0;
    this.root.position.set(this.base.x + this.swayX * 0.05 + bob - this.raise * 0.08 + vib, this.base.y + bob2 - this.swayY * 0.05 + this.raise * 0.06 - hurt, this.base.z + this.raise * 0.08);
    this.root.rotation.set(0.15 + this.raise * 0.25, -0.35 + this.raise * 0.25, 0.05 + Math.sin(this.t * 1.3) * 0.02);
    this.L.rotation.z = Math.sin(P.bob) * 0.08 * Math.min(1, P.moving) - this.swayX * 0.3;
    this.L.rotation.x = -this.swayY * 0.2;
    if (!P.alive) { this.root.position.y -= Math.min(0.4, (G.phaseT || 0) * 0.3); }

    // beam cone
    const range = st.beamRange;
    const rr = Math.tan(st.beamHalfAngle) / Math.tan(THREE.MathUtils.degToRad(DATA.beam.halfAngleDeg));
    this.beam.scale.set(range * rr, range * rr, range);
    this.beam.position.set(this.portrait ? 0.12 : 0.26, -0.3 + this.raise * 0.05, -0.45);
    this.beam.rotation.set(0.025, 0.02, 0);
    const on = P.beamOn ? 1 : 0;
    this.beamMat.uniforms.uOn.value += (on - this.beamMat.uniforms.uOn.value) * Math.min(1, dt * 20);
    this.beamMat.uniforms.uHeat.value = P.heat;
    const im = this.beamInner.material.uniforms;
    im.uOn.value = this.beamMat.uniforms.uOn.value; im.uHeat.value = P.heat;
    this.beam.visible = this.beamMat.uniforms.uOn.value > 0.01;
    this.gauge.quaternion.copy(this.root.quaternion).invert();
  }
  updateLights(G, P) {
    const k = Math.PI * U.uExpo.value * VMK.amb, inv = this.mainCam.matrixWorldInverse;
    this._v = this._v || new THREE.Vector3();
    this.moon.position.copy(this._v.copy(U.uMoonDir.value).transformDirection(inv));
    this.moon.color.setRGB(U.uMoonCol.value.x, U.uMoonCol.value.y, U.uMoonCol.value.z); this.moon.intensity = k * VMK.moon;
    this.hemi.position.copy(this._v.set(0, 1, 0).transformDirection(inv));
    this.hemi.color.setRGB(U.uHemiSky.value.x, U.uHemiSky.value.y, U.uHemiSky.value.z);
    this.hemi.groundColor.setRGB(U.uHemiGnd.value.x, U.uHemiGnd.value.y, U.uHemiGnd.value.z); this.hemi.intensity = k;
    const lvl = G.world ? levelAt(G, P.x, P.z) : 0, F = U.uFill.value;
    const f = lvl < 1 ? 0 : lvl < 2 ? F.x : lvl < 3 ? F.y : F.z;
    this.fill.color.setRGB(U.uFillCol.value.x, U.uFillCol.value.y, U.uFillCol.value.z); this.fill.intensity = k * f * VMK.fillK;
    if (this.scene.environment) this.scene.environmentIntensity = VMK.env * U.uExpo.value * 0.2;
  }
  updateGauge(G, P, dt) {
    const max = (P.stats0 || G.stats0).maxOil, f = clamp(P.oil / max, 0, 1), r = P.oilRate || 0;
    const playing = ['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase) && P.alive;
    const mode = P.oil < DATA.player.lowOil ? 'low' : r > 0.05 ? 'refill' : r < -0.05 ? 'drain' : 'steady';
    const flash = playing && !!(G.fr && G.fr.gauge);   // v8.10 the First Round's oil beat: the gauge pulses to be noticed
    const want = playing && (mode !== 'steady' || f < 0.6 || flash);
    this.steadyT = want ? 0 : this.steadyT + dt;
    // testers wanted the gauge on screen all the time: when full and steady it dims instead of fading out
    const rest = playing ? DATA.player.gaugeRestAlpha : 0;
    const target = want ? 1 : this.steadyT > 1.2 ? rest : Math.max(rest, this.gaugeState.alpha);
    const a = this.gaugeState.alpha + (target - this.gaugeState.alpha) * Math.min(1, dt * (target > this.gaugeState.alpha ? 6 : 1.8));
    const U2 = this.gaugeMat.uniforms;
    U2.uFill.value = f; U2.uAlpha.value = a; this.gaugePlate.material.uniforms.uAlpha.value = a;
    U2.uTick.value.set(clamp(DATA.streetLamps.relightCost / max, 0, 1), DATA.player.oilTrickleCap);
    U2.uMode.value = mode === 'low' ? 3 : mode === 'drain' ? 2 : mode === 'refill' ? 1 : 0;
    // v8.13 under 10 oil the gauge beats red with the heartbeat (a small swell, no flashing of the screen)
    const LP = playing ? lowOilPulse(G) : { crit: 0, pulse: 0 };
    U2.uPulse.value = LP.crit > 0 ? (0.3 + 0.7 * LP.pulse) * (0.55 + 0.45 * LP.crit) : 0;
    this.gauge.visible = a > 0.01;
    this.gauge.scale.setScalar(flash ? 1 + 0.12 * (0.5 + 0.5 * Math.sin(G.time * 9)) : 1 + 0.09 * LP.crit * LP.pulse);
    Object.assign(this.gaugeState, { alpha: +a.toFixed(3), fill: +f.toFixed(3), mode, pulse: +U2.uPulse.value.toFixed(3), visible: a > 0.05, ticks: [+U2.uTick.value.x.toFixed(3), +U2.uTick.value.y.toFixed(3)] });
  }
}

// a small night environment for the lantern's metal and glass: teal-black sky, a cool moon patch, warm street glow below
function vmEnv(renderer) {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 vD; void main(){ float y = vD.y; vec3 c = mix(vec3(0.020,0.026,0.030), vec3(0.05,0.065,0.075), smoothstep(-0.1,0.8,y)); c = mix(vec3(0.06,0.035,0.016), c, smoothstep(-0.35,0.05,y)); gl_FragColor = vec4(c,1.0); }',
  })));
  const panel = (w, h, col, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  panel(3, 2, new THREE.Color(0.45, 0.55, 0.66), -4, 6, 3);
  panel(8, 2, new THREE.Color(0.55, 0.32, 0.14), 0, -2.5, -6);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.02);
  pm.dispose();
  return rt.texture;
}
