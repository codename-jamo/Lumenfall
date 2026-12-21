// Co-op: the other lamplighters as you see them. A dark coated figure, a lantern in their colour, their beam,
// a name tag, and (guttering) lying low with a teal pulse. The local player has no avatar (first person).
import * as THREE from 'three';
import { DATA } from '../core/data.js';
import { radialTexture } from './geom.js';
import { gaugeMaterial, arcGeometry } from './shaders.js';
import { flag } from '../core/flags.js';
import { createAvatar, deriveAvatarState, drawClassGlyph, CLASS_LOOK } from './models/avatarModels.js';
import { sample } from '../rules/light.js';

function nameSprite(text, color, cls = null) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  const tx = cls ? 142 : 128;   // newModels: the class glyph sits left of the name
  if (cls) drawClassGlyph(g, cls, 26, 32, 26, color);
  g.font = 'bold 30px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(4,10,12,0.9)'; g.strokeText(text, tx, 32);
  g.fillStyle = color; g.fillText(text, tx, 32);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  s.scale.set(2.2, 0.55, 1); s.renderOrder = 20;
  return s;
}

export class Avatars {
  constructor(scene) { this.scene = scene; this.map = new Map(); }
  make(P) {
    const g = new THREE.Group();
    const col = new THREE.Color(P.color || '#ffcf7a');
    const dark = new THREE.MeshBasicMaterial({ color: 0x0b1416 });
    const body = new THREE.Group(); g.add(body);
    const coat = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.35, 10), dark); coat.position.y = 0.68; body.add(coat);
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 0.45, 10), dark); chest.position.y = 1.3; body.add(chest);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), dark); head.position.y = 1.66; body.add(head);
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.22, 10), dark); hat.position.y = 1.86; body.add(hat);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 12), dark); brim.position.y = 1.76; body.add(brim);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.17, 0.05, 10), new THREE.MeshBasicMaterial({ color: col })); band.position.y = 1.79; body.add(band);
    // the lantern, held out front-right, glowing in their colour
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ color: col.clone().lerp(new THREE.Color(1, 1, 1), 0.45) }));
    lamp.position.set(0.32, 1.0, -0.3); body.add(lamp);
    const haloMat = new THREE.SpriteMaterial({ map: radialTexture('rgba(255,230,180,1)', 'rgba(255,160,60,0)'), color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    const halo = new THREE.Sprite(haloMat); halo.scale.setScalar(1.1); lamp.add(halo);
    // the beam: an additive cone along -z from the lantern
    const L = 1, geo = new THREE.ConeGeometry(Math.tan(DATA.beam.halfAngleDeg * Math.PI / 180), L, 20, 1, true);
    geo.translate(0, -L / 2, 0); geo.rotateX(Math.PI / 2);
    const beamMat = new THREE.MeshBasicMaterial({ color: col.clone().lerp(new THREE.Color(1, 0.95, 0.8), 0.5), transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(geo, beamMat); beam.frustumCulled = false; beam.renderOrder = 6;
    const beamPivot = new THREE.Group(); beamPivot.position.copy(lamp.position); beamPivot.add(beam); body.add(beamPivot);
    const tag = nameSprite(P.name || 'Lamplighter', P.color || '#ffcf7a'); tag.position.y = 2.1; g.add(tag);
    this.scene.add(g);
    // v8: their oil, a slim arc over their head (empties right to left; ticks at one relight and at half), always facing you
    const arcMat = gaugeMaterial(col.getHex());
    const arc = new THREE.Mesh(arcGeometry(0.5, 0.6, Math.PI * 0.92, Math.PI * 0.08, 40), arcMat);
    arc.renderOrder = 21; arc.frustumCulled = false; this.scene.add(arc);
    const A = { g, body, lamp, halo, haloMat, beam, beamPivot, beamMat, tag, arc, arcMat, t: 0 };
    this.map.set(P.id, A);
    return A;
  }
  // v9 (flag newModels): one rigged figure per class (view/models/avatarModels.js), lit by its own lantern; its beam,
  // pool of light, halo and revive ring come with it. Name tag (class glyph + name) and oil arc in the class colour.
  make9(P) {
    const cls = P.cls || 'lamplighter', look = CLASS_LOOK[cls] || CLASS_LOOK.lamplighter;
    const av = createAvatar(cls);
    this.scene.add(av.root);
    const tag = nameSprite(P.name || look.name, look.color, cls); tag.position.y = 2.25; av.root.add(tag);
    const arcMat = gaugeMaterial(new THREE.Color(look.color).getHex());
    const arc = new THREE.Mesh(arcGeometry(0.5, 0.6, Math.PI * 0.92, Math.PI * 0.08, 40), arcMat);
    arc.renderOrder = 21; arc.frustumCulled = false; this.scene.add(arc);
    const A = { g: av.root, av, cls: P.cls, mem: {}, st: null, tag, arc, arcMat, t: 0 };
    this.map.set(P.id, A);
    return A;
  }
  drop(A) { this.scene.remove(A.g); this.scene.remove(A.arc); if (A.av) { A.av.dispose(); A.arcMat.dispose(); A.tag.material.map.dispose(); A.tag.material.dispose(); } }
  arcUpdate(G, P, A) {
    const max = (P.stats0 || G.stats0).maxOil, r = P.oilRate || 0, u = A.arcMat.uniforms;
    u.uFill.value = Math.max(0, Math.min(1, (P.oil || 0) / max));
    u.uTick.value.set(Math.min(1, DATA.streetLamps.relightCost / max), DATA.player.oilTrickleCap);
    u.uMode.value = (P.oil || 0) < DATA.player.lowOil ? 3 : r > 0.05 ? 1 : r < -0.05 ? 2 : 0;
    u.uAlpha.value = 0.95;
    A.arc.position.set(P.x, 2.42 + (P.y || 0), P.z);
    A.arc.rotation.set(0, G.player.yaw, 0);
  }
  update9(G, dt) {
    const live = new Set();
    const Ps = G.players || [];
    if (Ps.length > 1) for (const P of Ps) {
      if (P === G.player) continue;
      live.add(P.id);
      let A = this.map.get(P.id);
      if (A && (!A.av || A.cls !== P.cls)) { this.drop(A); this.map.delete(P.id); A = null; }   // class changed (lobby)
      A = A || this.make9(P);
      A.t += dt;
      const show = P.state !== 'out' && !P.gone && !!G.world;
      A.g.visible = show;
      A.arc.visible = show && P.state === 'up';
      if (!show) continue;
      if (A.arc.visible) this.arcUpdate(G, P, A);
      A.g.position.set(P.x, P.y || 0, P.z);
      A.g.rotation.y = P.yaw;
      A.st = deriveAvatarState(G, P, A.mem, A.st || undefined);
      A.st.lvl = G.lights ? sample(G, P.x, P.z, 0, P).level : 0;
      A.g.updateMatrixWorld();
      const out = A.av.update(A.st, dt, G.camera && G.camera.position);
      if (out.sparks && G.fx) G.fx.sparks(out.lampPos.x, out.lampPos.y, out.lampPos.z, out.sparks, true, 2);
      A.tag.position.y = A.st.down ? 1.1 : 2.25;
    }
    for (const [id, A] of this.map) if (!live.has(id)) { this.drop(A); this.map.delete(id); }
  }
  update(G, dt) {
    if (flag('newModels')) { this.update9(G, dt); return; }
    const live = new Set();
    const Ps = G.players || [];
    if (Ps.length > 1) for (const P of Ps) {
      if (P === G.player) continue;
      live.add(P.id);
      const A = this.map.get(P.id) || this.make(P);
      A.t += dt;
      const show = P.state !== 'out' && !P.gone && !!G.world;
      A.g.visible = show;
      A.arc.visible = show && P.state === 'up';
      if (!show) continue;
      if (A.arc.visible) {
        const max = (P.stats0 || G.stats0).maxOil, r = P.oilRate || 0, u = A.arcMat.uniforms;
        u.uFill.value = Math.max(0, Math.min(1, (P.oil || 0) / max));
        u.uTick.value.set(Math.min(1, DATA.streetLamps.relightCost / max), DATA.player.oilTrickleCap);
        u.uMode.value = (P.oil || 0) < DATA.player.lowOil ? 3 : r > 0.05 ? 1 : r < -0.05 ? 2 : 0;
        u.uAlpha.value = 0.95;
        A.arc.position.set(P.x, 2.42 + (P.y || 0), P.z);
        A.arc.rotation.set(0, G.player.yaw, 0);
      }
      A.g.position.set(P.x, P.y || 0, P.z);
      A.g.rotation.y = P.yaw;
      const down = P.state === 'down';
      A.body.rotation.x = down ? -1.35 : 0;
      A.body.position.y = down ? 0.25 : Math.abs(Math.sin(A.t * 9)) * 0.04 * Math.min(1, P.moving || 0);
      A.tag.position.y = down ? 1.1 : 2.1;
      const oilF = Math.max(0.15, Math.min(1, (P.oil || 0) / DATA.player.maxOil));
      A.halo.scale.setScalar(down ? 0.7 + 0.25 * Math.sin(A.t * 5) : 0.7 + 0.9 * oilF);
      A.haloMat.color.set(down ? '#5fd3c4' : P.color || '#ffcf7a');
      const on = P.beam && P.beam.on && !down;
      A.beamPivot.visible = !!on;
      if (on) {
        const st = P.stats0 || G.stats0, R = st.beamRange, rr = Math.tan(st.beamHalfAngle) / Math.tan(DATA.beam.halfAngleDeg * Math.PI / 180);
        A.beam.scale.set(R * rr, R * rr, R);
        A.beamPivot.rotation.x = P.pitch || 0;
        A.beamMat.opacity = 0.12 + 0.05 * Math.sin(A.t * 40);
      }
    }
    for (const [id, A] of this.map) if (!live.has(id)) { this.scene.remove(A.g); this.scene.remove(A.arc); this.map.delete(id); }
  }
  // QA: the partner arcs as drawn
  info() { return [...this.map].map(([id, A]) => ({ id, visible: A.arc.visible, fill: +A.arcMat.uniforms.uFill.value.toFixed(3), mode: A.arcMat.uniforms.uMode.value })); }
  clear() { for (const [, A] of this.map) this.drop(A); this.map.clear(); }
}
