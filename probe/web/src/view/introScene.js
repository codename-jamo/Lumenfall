// The opening scene (flag `intro`, story: docs/LORE.md): a small world of its own, drawn in place of the game's.
// Everything on screen is a function of the clock, pose(t), so any moment can be drawn on its own (tests, screenshots).
// It reads nothing from the rules and writes nothing to them. Captions, sound and skipping: ui/intro.js.
//   1 harbour   the bright years: the city from the water at midnight, white-teal and shadowless
//   2 square    crowds and cranes under a clock at twelve
//   3 return    the Engine cracks; the lights go out street by street toward us, the Murk behind them
//   4 hearth    black, then one amber flame
//   5 lantern   your own hand and lantern (the class you picked) take the flame, and you turn to the dark street
import * as THREE from 'three';
import { viewmodelLantern } from './models/avatarModels.js';
import { radialTexture } from './geom.js';

export const SHOT = { harbour: 0, square: 6.4, ret: 11.2, hearth: 19.4, lantern: 23.8, end: 30 };
export const CRACK = 12.7, OUT0 = 13.3, OUT_DUR = 4.6, CATCH = 25.4;   // the crack, the first street out, how long until the last, your wick catches

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (a, b, t) => { const k = clamp01((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const mix = (a, b, k) => a + (b - a) * k;
const rgb = (hex) => new THREE.Vector3((hex >> 16 & 255) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255);
function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

const COMMON = /* glsl */`
uniform float uT, uOut0, uOutDur, uFogK; uniform vec3 uFog;
float h1(float n) { return fract(sin(n * 91.345) * 47453.5453); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { return vn(p) * 0.5 + vn(p * 2.1 + 7.3) * 0.28 + vn(p * 4.3 + 1.7) * 0.15 + vn(p * 8.7) * 0.07; }
// is the light at depth z still burning? The far streets go first; each one gutters for a moment before it dies.
float power(float z, float h) {
  float o = uOut0 + clamp((z + 430.0) / 430.0, 0.0, 1.0) * uOutDur + h * 0.2;
  float dying = step(o - 0.45, uT) * step(uT, o);
  return step(uT, o) * (1.0 - dying * 0.6 * step(0.5, h1(floor(uT * 12.0) + h * 13.0)));
}
vec3 fogged(vec3 c, float d) { return mix(uFog, c, exp(-d * uFogK)); }`;

const BUILD_V = /* glsl */`
attribute float aSeed;
varying vec3 vN, vL; flat varying float vSeed; varying float vZ, vD, vY;
void main() {
  vec3 s = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vL = position * s; vN = normal; vSeed = aSeed; vZ = instanceMatrix[3].z;
  vec4 w = instanceMatrix * vec4(position, 1.0); vY = w.y;
  vec4 v = modelViewMatrix * w; vD = -v.z; gl_Position = projectionMatrix * v;
}`;
const BUILD_F = COMMON + /* glsl */`
uniform float uRoof;
varying vec3 vN, vL; flat varying float vSeed; varying float vZ, vD, vY;
void main() {
  float p = power(vZ, vSeed);
  float side = abs(vN.x) > 0.5 ? 0.9 : vN.y > 0.5 ? 1.05 : 1.0;           // almost shadowless
  vec3 day = mix(vec3(0.40, 0.56, 0.57), vec3(0.52, 0.66, 0.65), vSeed) * side;
  vec3 dark = vec3(0.020, 0.045, 0.050) * (0.8 + 0.5 * vSeed);
  vec3 c = mix(dark, day, p);
  if (uRoof > 0.5) c *= 0.72;
  else if (abs(vN.y) < 0.5) {
    vec2 q = vec2(abs(vN.x) > 0.5 ? vL.z : vL.x, vY) / vec2(2.6, 3.6);
    vec2 id = floor(q), f = fract(q);
    float pane = smoothstep(0.24, 0.29, f.x) * smoothstep(0.76, 0.71, f.x) * smoothstep(0.22, 0.27, f.y) * smoothstep(0.82, 0.77, f.y);
    float on = step(0.25, h2(id + vSeed * 57.0));
    vec3 glass = mix(vec3(0.010, 0.028, 0.032), mix(vec3(0.30, 0.44, 0.46), vec3(0.80, 0.98, 1.0), on), p);
    c = mix(c, glass, pane);
    c *= mix(1.0, 0.92, step(0.94, f.y));                                   // a string course under each floor
  }
  gl_FragColor = vec4(fogged(c, vD), 1.0);
}`;

const FLAT_V = /* glsl */`
varying vec2 vUv; varying vec3 vW; varying float vD;
void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 v = viewMatrix * w; vD = -v.z; gl_Position = projectionMatrix * v; }`;
const GROUND_F = COMMON + /* glsl */`
varying vec3 vW; varying float vD; varying vec2 vUv;
void main() {
  float row = floor(vW.z / 22.0), p = power(row * 22.0 + 11.0, h1(row));
  vec3 day = vec3(0.50, 0.65, 0.65) + 0.05 * (vn(vW.xz * 0.5) - 0.5);
  float lamp = exp(-pow(abs(abs(vW.x) - 7.0), 2.0) * 0.10) * exp(-pow(abs(fract(vW.z / 22.0) - 0.5) * 22.0, 2.0) * 0.03);
  day += vec3(0.16, 0.20, 0.20) * lamp;
  vec2 b = vec2(vW.x * 0.9 + 0.5 * mod(floor(vW.z * 1.4), 2.0), vW.z * 1.4), f = fract(b);
  float seam = smoothstep(0.0, 0.08, f.x) * smoothstep(0.0, 0.1, f.y);
  day *= mix(0.90, 1.0, mix(1.0, seam, exp(-vD * 0.03)));
  gl_FragColor = vec4(fogged(mix(vec3(0.014, 0.034, 0.038), day, p), vD), 1.0);
}`;
const WATER_F = COMMON + /* glsl */`
varying vec3 vW; varying float vD; varying vec2 vUv;
void main() {
  // long broken reflections of the bright waterfront
  float r = fbm(vec2(vW.x * 0.10, vW.z * 0.9 - uT * 0.35)), s = vn(vec2(vW.x * 0.22, vW.z * 0.018));
  vec3 c = mix(vec3(0.20, 0.36, 0.39), vec3(0.62, 0.82, 0.84), smoothstep(0.38, 0.72, r * 0.62 + s * 0.42) * exp(-max(vW.z, 0.0) * 0.007));
  gl_FragColor = vec4(fogged(c, vD * 0.7), 1.0);
}`;
const SKY_F = COMMON + /* glsl */`
uniform float uSky;
varying vec3 vW; varying float vD; varying vec2 vUv;
void main() {
  float y = clamp((vW.y + 10.0) / 330.0, 0.0, 1.0);
  float n = fbm(vec2(vW.x * 0.006 + uT * 0.01, vW.y * 0.014));
  vec3 day = mix(vec3(0.66, 0.80, 0.80), vec3(0.34, 0.52, 0.55), pow(y, 0.6)) + 0.05 * (n - 0.5);
  vec3 night = mix(vec3(0.030, 0.075, 0.080), vec3(0.010, 0.024, 0.028), y) * (0.7 + 0.6 * n);
  gl_FragColor = vec4(mix(night, day, uSky), 1.0);
}`;
const MURK_F = COMMON + /* glsl */`
uniform float uSeed, uA;
varying vec3 vW; varying float vD; varying vec2 vUv;
void main() {
  vec2 q = vec2(vW.x * 0.028 + uSeed * 9.0, vW.y * 0.034 - uT * 0.42);
  float n = fbm(q + 0.8 * fbm(q * 1.7 + uT * 0.18));
  float top = 0.40 + 0.55 * n - 0.20 * smoothstep(0.0, 160.0, abs(vW.x)) * 0.5;
  float a = smoothstep(top + 0.05, top - 0.16, vUv.y);
  float rim = smoothstep(0.0, 0.5, a) * smoothstep(1.0, 0.45, a);
  vec3 c = mix(vec3(0.012, 0.032, 0.036), vec3(0.055, 0.150, 0.150), n * n * 1.3) + vec3(0.03, 0.16, 0.15) * rim * 0.6;
  gl_FragColor = vec4(c, a * uA);
}`;
const FLAME_F = COMMON + /* glsl */`
uniform float uA;
varying vec3 vW; varying float vD; varying vec2 vUv;
void main() {
  float y = vUv.y, n = fbm(vec2(vUv.x * 3.2, y * 2.6 - uT * 1.9)), m = vn(vec2(vUv.x * 6.0 + 3.0, y * 5.0 - uT * 3.4));
  float x = (vUv.x - 0.5) * 2.0 + (n - 0.5) * 1.1 * y + (m - 0.5) * 0.35 * y;
  float w = 0.60 * pow(max(0.0, 1.0 - y), 0.8) * smoothstep(-0.05, 0.22, y) + 0.001;
  float d = 1.0 - abs(x) / w, a = smoothstep(0.0, 0.28, d);
  float core = smoothstep(0.15, 0.95, d) * (1.0 - y * 0.8);
  vec3 c = mix(vec3(0.86, 0.30, 0.06), vec3(1.0, 0.62, 0.18), smoothstep(0.0, 0.45, d));
  c = mix(c, vec3(1.0, 0.90, 0.62), core);
  gl_FragColor = vec4(c, a * uA);
}`;
// the Hearth's square: lit only by the flame (and then by your lantern), with the game's dashed ring round your light
const SQUARE_F = COMMON + /* glsl */`
uniform float uFlame, uLamp, uRing; uniform vec3 uCamP; uniform float uKind;
varying vec3 vW; varying float vD; varying vec2 vUv;
void main() {
  float fl = 0.93 + 0.07 * vn(vec2(uT * 6.0, 1.0));
  float dF = length(vW - vec3(0.0, 1.6, 0.0)), dL = length(vW - (uCamP + vec3(0.0, -0.3, 0.0)));
  float lit = uFlame * fl * 1.25 * exp(-dF * 0.30) + uLamp * 1.25 * exp(-dL * 0.15);
  vec3 c;
  if (uKind < 0.5) {
    vec2 b = vec2(vW.x * 1.5 + 0.5 * mod(floor(vW.z * 2.4), 2.0), vW.z * 2.4), f = fract(b);
    float stone = 0.72 + 0.36 * h2(floor(b)), seam = smoothstep(0.0, 0.10, f.x) * smoothstep(0.0, 0.14, f.y);
    c = vec3(0.86, 0.50, 0.20) * stone * mix(0.55, 1.0, seam);
  } else {
    vec2 q = vec2(uKind < 1.5 ? vW.x : vW.z, vW.y) / vec2(1.9, 2.7), f = fract(q);
    float pane = smoothstep(0.26, 0.30, f.x) * smoothstep(0.74, 0.70, f.x) * smoothstep(0.26, 0.30, f.y) * smoothstep(0.82, 0.78, f.y);
    float course = 0.84 + 0.16 * step(0.06, fract(vW.y * 2.4));
    c = mix(vec3(0.60, 0.40, 0.22) * course, vec3(0.05, 0.09, 0.09), pane);
  }
  c = c * lit + vec3(0.008, 0.022, 0.025) * (uKind < 0.5 ? 1.0 : 1.5);
  if (uKind < 0.5 && uRing > 0.0) {
    vec2 r = vW.xz - uCamP.xz; float d = length(r), a = atan(r.y, r.x) / 6.28318 * 44.0;
    float w = 0.05 + d * 0.004;
    c += vec3(1.0, 0.70, 0.28) * smoothstep(w, w * 0.5, abs(d - uRing)) * step(0.4, fract(a + uT * 0.12)) * uLamp;
  }
  gl_FragColor = vec4(c, 1.0);
}`;

// a gable roof 1 wide, 1 high, 1 deep, sitting on y = 0 with its ridge front to back
function gable() {
  const A = [-0.5, 0, 0.5], B = [0.5, 0, 0.5], T = [0, 1, 0.5], a = [-0.5, 0, -0.5], b = [0.5, 0, -0.5], t = [0, 1, -0.5];
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([A, B, T, b, a, t, B, b, t, B, t, T, a, A, T, a, T, t].flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(36).fill(0), 2)); g.computeVertexNormals(); return g;
}
const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t; };

function clockTexture() {
  return canvasTex(512, 512, (g) => {
    g.translate(256, 256);
    g.fillStyle = '#16282b'; g.beginPath(); g.arc(0, 0, 252, 0, 7); g.fill();
    g.fillStyle = '#e4f6f5'; g.beginPath(); g.arc(0, 0, 228, 0, 7); g.fill();
    g.fillStyle = '#16282b'; g.font = '700 46px Cinzel, Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => { const a = i / 12 * Math.PI * 2; g.save(); g.rotate(a); g.fillText(n, 0, -176); g.restore(); });
    for (let i = 0; i < 60; i++) { g.save(); g.rotate(i / 60 * Math.PI * 2); g.fillRect(-2, -222, 4, i % 5 ? 10 : 18); g.restore(); }
    g.lineCap = 'round'; g.strokeStyle = '#16282b';
    g.lineWidth = 16; g.beginPath(); g.moveTo(0, 26); g.lineTo(0, -104); g.stroke();   // both hands on twelve
    g.lineWidth = 8; g.beginPath(); g.moveTo(0, 36); g.lineTo(0, -156); g.stroke();
    g.beginPath(); g.arc(0, 0, 15, 0, 7); g.fill();
  });
}
// a row of people from behind: hats, bonnets, a few raised arms, a child on somebody's shoulders
function crowdTexture(seed, col) {
  const r = rng(seed);
  return canvasTex(1024, 256, (g) => {
    g.fillStyle = col; g.strokeStyle = col; g.lineCap = 'round';
    for (let x = 24; x < 1010; x += 42 + r() * 26) {
      const h = 128 + r() * 44, y = 256 - h, w = 19 + r() * 6;
      g.beginPath(); g.moveTo(x - w - 5, 256); g.quadraticCurveTo(x - w - 3, y + 34, x - 9, y + 25); g.lineTo(x + 9, y + 25); g.quadraticCurveTo(x + w + 3, y + 34, x + w + 5, 256); g.fill();
      g.beginPath(); g.arc(x, y + 12, 12, 0, 7); g.fill();
      const k = r();
      if (k < 0.36) { g.fillRect(x - 10, y - 22, 20, 26); g.fillRect(x - 17, y + 1, 34, 5); }                 // top hat
      else if (k < 0.62) { g.beginPath(); g.ellipse(x, y + 4, 17, 8, 0, 0, 7); g.fill(); g.fillRect(x - 11, y - 6, 22, 10); }   // cap
      else if (k < 0.8) { g.beginPath(); g.arc(x, y + 9, 17, Math.PI, 0); g.fill(); }                          // bonnet
      else if (k < 0.88) { g.beginPath(); g.arc(x, y - 30, 9, 0, 7); g.fill(); g.fillRect(x - 9, y - 22, 18, 26); }              // a child up high
      if (r() < 0.2) { g.lineWidth = 9; const s = r() < 0.5 ? -1 : 1; g.beginPath(); g.moveTo(x + s * w * 0.8, y + 40); g.lineTo(x + s * (w + 12), y - 10 - r() * 16); g.stroke(); }
    }
  });
}

export class IntroScene {
  constructor(cls) {
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(58, 1, 0.1, 1200); this.cam.rotation.order = 'YXZ';
    this.U = { uT: { value: 0 }, uOut0: { value: OUT0 }, uOutDur: { value: OUT_DUR }, uFogK: { value: 0.002 }, uFog: { value: new THREE.Vector3() },
      uSky: { value: 1 }, uFlame: { value: 0 }, uLamp: { value: 0 }, uRing: { value: 0 }, uCamP: { value: new THREE.Vector3() } };
    this.city = new THREE.Group(); this.square = new THREE.Group(); this.hearth = new THREE.Group();
    this.scene.add(this.city, this.square, this.hearth);
    this.glow = radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)', 128);
    this._city(); this._square(); this._hearth(); this._hand(cls);
    this.pose(0);
  }
  mat(fragmentShader, extra = {}, opts = {}) {
    return new THREE.ShaderMaterial({ vertexShader: opts.vertexShader || FLAT_V, fragmentShader, uniforms: { ...this.U, ...extra }, ...opts });
  }
  solid(r, g, b) { return new THREE.ShaderMaterial({ vertexShader: FLAT_V, uniforms: { ...this.U, uC: { value: new THREE.Vector3(r, g, b) } }, fragmentShader: COMMON + 'uniform vec3 uC; varying float vD; varying vec3 vW; varying vec2 vUv; void main() { float p = power(vW.z, 0.5); gl_FragColor = vec4(fogged(uC * mix(0.07, 1.0, p), vD), 1.0); }' }); }
  sprite(hex, size, additive = true) {
    const m = new THREE.ShaderMaterial({ uniforms: { uMap: { value: this.glow }, uC: { value: rgb(hex) }, uA: { value: 1 } }, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); vec2 s = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz)); c.xy += position.xy * s; gl_Position = projectionMatrix * c; }',
      fragmentShader: 'uniform sampler2D uMap; uniform vec3 uC; uniform float uA; varying vec2 vUv; void main() { float a = texture2D(uMap, vUv).a; gl_FragColor = vec4(uC, a * a * uA); }' });
    const s = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m); s.scale.set(size, size, 1); s.frustumCulled = false; s.renderOrder = 5;
    return s;
  }

  _city() {
    const C = this.city, r = rng(41), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), this.mat(SKY_F, {}, { side: THREE.BackSide, depthWrite: false })); sky.renderOrder = -10; C.add(sky);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 520), this.mat(GROUND_F)); ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0, -258); C.add(ground);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(1400, 500), this.mat(WATER_F)); water.rotation.x = -Math.PI / 2; water.position.set(0, -3, 250); C.add(water);
    const quay = new THREE.Mesh(new THREE.BoxGeometry(900, 4, 3), this.solid(0.36, 0.50, 0.51)); quay.position.set(0, -1.6, 1); C.add(quay);
    // streets of houses either side of one long avenue that runs from the quay to the Engine
    const list = [];
    for (let row = 0; row < 19; row++) for (const s of [-1, 1]) {
      let x = 11 + r() * 1.5;
      while (x < 230) {
        const w = 9 + r() * 9, h = 9 + r() * 11 + row * 0.55 + (r() < 0.08 ? 14 : 0);
        list.push([s * (x + w / 2), h, -14 - row * 22 - r() * 2, w, 12 + r() * 2, r(), r() < 0.72]);
        x += w + (r() < 0.16 ? 6 : 0.4);
      }
    }
    const seed = new Float32Array(list.map((b) => b[5]));
    const inst = (geo, roof, rows) => {
      geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(rows.map ? new Float32Array(rows.map((b) => b[5])) : seed, 1));
      const m = new THREE.InstancedMesh(geo, this.mat(BUILD_F, { uRoof: { value: roof } }, { vertexShader: BUILD_V }), rows.length);
      m.frustumCulled = false; C.add(m); return m;
    };
    const body = inst(new THREE.BoxGeometry(1, 1, 1), 0, list);
    list.forEach((b, i) => body.setMatrixAt(i, M.compose(P.set(b[0], b[1] / 2, b[2]), Q.identity(), S.set(b[3], b[1], b[4]))));
    const gabled = list.filter((b) => b[6]);
    const prism = gable();
    const roof = inst(prism, 1, gabled);
    gabled.forEach((b, i) => roof.setMatrixAt(i, M.compose(P.set(b[0], b[1], b[2]), Q.identity(), S.set(b[3] * 1.04, 3 + b[5] * 2.5, b[4] * 1.06))));
    const ch = list.filter((b, i) => i % 2 === 0), chim = inst(new THREE.BoxGeometry(1, 1, 1), 1, ch);
    ch.forEach((b, i) => chim.setMatrixAt(i, M.compose(P.set(b[0] + b[3] * 0.28, b[1] + 2.6, b[2]), Q.identity(), S.set(1.3, 6, 1.3))));
    // the avenue's lamps: posts, and one draw of round glows whose power follows the same clock
    const lamps = []; for (let z = -11; z > -420; z -= 11) for (const s of [-1, 1]) lamps.push([s * 7, 5.4, z]);
    const post = inst(new THREE.CylinderGeometry(0.5, 0.7, 1, 6), 1, lamps.map((l) => [0, 0, 0, 0, 0, 0.3]));
    lamps.forEach((l, i) => post.setMatrixAt(i, M.compose(P.set(l[0], 2.6, l[2]), Q.identity(), S.set(0.22, 5.2, 0.22))));
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flat(), 3));
    this.lampU = { uScale: { value: 800 } };
    const pts = new THREE.Points(pg, new THREE.ShaderMaterial({ uniforms: { ...this.U, ...this.lampU }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: COMMON + 'uniform float uScale; varying float vP; void main() { float row = floor(position.z / 22.0); vP = power(position.z, h1(row)); vec4 v = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = min(160.0, 3.4 * uScale / -v.z); }',
      fragmentShader: 'varying float vP; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, d); gl_FragColor = vec4(vec3(0.62, 0.92, 0.96) * vP, a * a * 0.55 + smoothstep(0.24, 0.16, d)); }' }));
    pts.frustumCulled = false; pts.renderOrder = 4; C.add(pts);
    // the Aether Engine at the head of the avenue: a ribbed dome between two stacks, a column of light standing on it
    const E = this.engine = new THREE.Group(); E.position.set(0, 0, -452); C.add(E);
    const iron = this.solid(0.30, 0.44, 0.46), iron2 = this.solid(0.22, 0.34, 0.36);
    const add = (g, m, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); E.add(o); return o; };
    add(new THREE.CylinderGeometry(62, 68, 34, 24), iron2, 0, 17, 0);
    add(new THREE.SphereGeometry(58, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), iron, 0, 34, 0);
    for (let i = 0; i < 9; i++) { const rib = add(new THREE.TorusGeometry(58.6, 1.3, 5, 24, Math.PI), iron2, 0, 34, 0); rib.rotation.y = i / 9 * Math.PI; }
    add(new THREE.CylinderGeometry(13, 17, 16, 16), iron2, 0, 96, 0);
    for (const s of [-1, 1]) { add(new THREE.CylinderGeometry(7, 10, 130, 12), iron2, s * 88, 65, 10); add(new THREE.CylinderGeometry(8.6, 8.6, 6, 12), iron, s * 88, 122, 10); }
    this.column = add(new THREE.PlaneGeometry(46, 420), new THREE.ShaderMaterial({ uniforms: { ...this.U, uA: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: FLAT_V,
      fragmentShader: COMMON + 'uniform float uA; varying vec2 vUv; void main() { float x = abs(vUv.x - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - x), 2.2) * (1.0 - vUv.y * 0.7) + smoothstep(0.16, 0.06, x) * 0.6 * (1.0 - vUv.y); a *= 0.85 + 0.15 * vn(vec2(vUv.x * 6.0, vUv.y * 14.0 - uT * 3.0)); gl_FragColor = vec4(0.62, 0.95, 1.0, a * uA); }' }), 0, 300, 4);
    // the crack: a jagged split down the dome, and the flash through it
    const pt = [[0, 101], [-5, 88], [4, 78], [-7, 66], [2, 57], [-10, 44], [-3, 34], [-9, 20], [-1, 6]], v = [];
    for (let i = 0; i < pt.length - 1; i++) { const a = pt[i], b = pt[i + 1], wa = 0.6 + i * 0.35, wb = 0.6 + (i + 1) * 0.35; v.push(a[0] - wa, a[1], 0, b[0] - wb, b[1], 0, a[0] + wa, a[1], 0, a[0] + wa, a[1], 0, b[0] - wb, b[1], 0, b[0] + wb, b[1], 0); }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    this.crack = add(cg, new THREE.ShaderMaterial({ uniforms: { uK: { value: 0 }, uA: { value: 1 } }, side: THREE.DoubleSide, transparent: true, depthTest: false, vertexShader: 'varying float vY; void main() { vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uK, uA; varying float vY; void main() { if (vY < 101.0 - uK * 96.0) discard; gl_FragColor = vec4(0.92, 1.0, 1.0, uA); }' }), 0, 0, 70);
    this.crack.renderOrder = 3; this.crack.frustumCulled = false;
    this.flash = this.sprite(0xbff4f6, 420); this.flash.position.set(-3, 62, 72); E.add(this.flash);
    // the Murk that comes after the dark
    this.murk = []; for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(520, 130), this.mat(MURK_F, { uSeed: { value: i * 0.37 }, uA: { value: 0 } }, { transparent: true, depthWrite: false }));
      m.renderOrder = 10 - i; m.frustumCulled = false; C.add(m); this.murk.push(m);
    }
    // the waterfront: cranes that never stop, and ships at the quay
    this.cranes = [];
    const crane = (x, z, h, s, parent) => {
      const g = new THREE.Group(), m = this.solid(0.17, 0.28, 0.30), bar = (l, w, X, Y, rz, p) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, l, w), m); o.position.set(X, Y, 0); o.rotation.z = rz; p.add(o); };
      bar(h, 0.9, -2.4, h / 2, -0.05, g); bar(h, 0.9, 2.4, h / 2, 0.05, g); for (let y = 5; y < h; y += 6) bar(6.4, 0.45, 0, y, y % 12 < 6 ? 0.7 : -0.7, g);
      const jib = new THREE.Group(); jib.position.y = h; bar(h * 0.95, 0.8, h * 0.36, h * 0.24, -0.98, jib); bar(h * 0.5, 0.35, h * 0.16, h * 0.30, -0.3, jib); bar(5, 3.4, -3, 0.5, 1.57, jib);
      const rope = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1, 0.18), m); jib.add(rope); const load = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 3), m); jib.add(load);
      g.add(jib); g.position.set(x, 0, z); g.scale.setScalar(s); parent.add(g); this.cranes.push({ jib, rope, load, h, k: r() * 6 }); return g;
    };
    this.quayside = new THREE.Group(); C.add(this.quayside);
    crane(-62, -3, 26, 1, this.quayside); crane(-34, -3, 22, 1, this.quayside); crane(48, -3, 27, 1, this.quayside); crane(96, -3, 23, 1, this.quayside);
    this.ships = []; const hull = this.solid(0.13, 0.23, 0.25), sup = this.solid(0.42, 0.57, 0.58);
    for (const [x, z, s, f] of [[-86, 17, 1, 1], [20, 21, 0.85, -1], [78, 44, 1.15, 1]]) {
      const g = new THREE.Group(), put = (geo, m, X, Y, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(X, Y, 0); o.rotation.z = rz; g.add(o); };
      put(new THREE.BoxGeometry(40, 6, 8), hull, 0, 0); put(new THREE.CylinderGeometry(4.2, 2.2, 14, 4), hull, 21, 0.4, -1.57); put(new THREE.BoxGeometry(14, 4, 6), sup, -8, 5);
      put(new THREE.CylinderGeometry(1.5, 1.7, 11, 10), hull, -8, 11); put(new THREE.CylinderGeometry(0.25, 0.35, 22, 6), hull, 9, 13); put(new THREE.CylinderGeometry(0.2, 0.3, 17, 6), hull, -17, 11);
      g.position.set(x, -1, z); g.scale.set(s * f, s, s); this.quayside.add(g); this.ships.push([g, x]);
    }
    this.mkCrane = crane;
  }

  // shot 2: the clock tower stands across the avenue only here
  _square() {
    const S = this.square, stone = this.solid(0.47, 0.61, 0.61), trim = this.solid(0.33, 0.46, 0.47);
    const add = (g, m, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); S.add(o); return o; };
    add(new THREE.BoxGeometry(13, 46, 13), stone, 0, 23, -74); add(new THREE.BoxGeometry(15, 1.6, 15), trim, 0, 24, -74); add(new THREE.BoxGeometry(15.4, 2, 15.4), trim, 0, 46, -74);
    add(new THREE.ConeGeometry(10.6, 17, 4), trim, 0, 55.4, -74).rotation.y = Math.PI / 4; add(new THREE.CylinderGeometry(0.2, 0.3, 8, 6), trim, 0, 67, -74);
    for (const s of [-1, 1]) for (const y of [8, 16]) add(new THREE.BoxGeometry(1.8, 5, 0.4), trim, s * 3.2, y, -67.4);
    add(new THREE.CircleGeometry(5.6, 48), new THREE.MeshBasicMaterial({ map: clockTexture(), color: 0xc4cccc, toneMapped: false }), 0, 35, -67.3);
    this.face = this.sprite(0xa8eef0, 24); this.face.material.uniforms.uA.value = 0.16; this.face.position.set(0, 35, -66.5); S.add(this.face);
    this.mkCrane(-27, -82, 44, 1, S); this.mkCrane(31, -88, 40, 1, S).rotation.y = Math.PI;
    // bunting over the avenue: forty years of holidays
    const tri = []; for (const [z, y] of [[-26, 15], [-42, 18], [-58, 20]]) for (let i = 0; i < 22; i++) { const x = -11 + i, d = 0.028 * (x * x - 121); tri.push(x, y + d, z, x + 0.8, y + d, z, x + 0.4, y + d - 1.2, z); }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(tri.length / 3 * 2).fill(0), 2));
    const bm = this.solid(0.24, 0.40, 0.42); bm.side = THREE.DoubleSide; S.add(new THREE.Mesh(bg, bm));
    this.crowd = []; [['#142a2e', -9.5, 1.95], ['#1e3a3e', -13, 2.0], ['#2b4b4f', -18, 2.05], ['#3a5e61', -25, 2.1], ['#4c7274', -34, 2.15]].forEach(([c, z, h], i) => {
      const w = h * 4.4;
      for (let k = -3; k <= 3; k++) { const m = add(new THREE.PlaneGeometry(w, h * 1.1), new THREE.MeshBasicMaterial({ map: crowdTexture(11 + i * 17 + (k + 3) * 5, c), transparent: true, depthWrite: false, toneMapped: false }), k * w * 0.96 + i * 0.7, h * 0.55, z); m.renderOrder = 6 - i * 0.5; this.crowd.push([m, h * 0.55, i * 1.7 + k * 2.3]); }
    });
  }

  _hearth() {
    const H = this.hearth; H.visible = false;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), this.mat(SKY_F, { uSky: { value: 0 } }, { side: THREE.BackSide, depthWrite: false })); sky.renderOrder = -10; H.add(sky);
    const sq = (kind) => this.mat(SQUARE_F, { uKind: { value: kind } });
    const g0 = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), sq(0)); g0.rotation.x = -Math.PI / 2; H.add(g0);
    // houses round the square, all dark, with one street running off to the right and a dead lamp at its mouth
    const house = (x, z, w, h, d) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [sq(2), sq(2), sq(0), sq(0), sq(1), sq(1)]); b.position.set(x, h / 2, z); H.add(b);
      const g = new THREE.Mesh(gable(), sq(3)); g.scale.set(w * 1.04, w * 0.42, d * 1.04); g.position.set(x, h, z); H.add(g);
    };
    for (const [x, z, w, h, d] of [[-13, -12, 9, 9, 7], [-3.5, -13, 9, 11, 7], [6, -12.5, 8, 8.5, 7], [15.5, -11, 9, 10.5, 9], [16, 9, 9, 9.5, 11], [28, -9.5, 13, 9, 8], [28, 9.5, 13, 11, 10], [44, -9.5, 16, 12, 8], [44, 9.5, 16, 9, 10], [-16, 0, 7, 10, 9]]) house(x, z, w, h, d);
    const iron = this.mat(SQUARE_F.replace('vec3 c;', 'vec3 c; if (uKind > 8.0) { gl_FragColor = vec4(vec3(0.42, 0.24, 0.11) * (uFlame * fl * 0.55 * exp(-dF * 0.22) + uLamp * 0.6 * exp(-dL * 0.24)) * (0.65 + 0.5 * smoothstep(0.7, 1.4, vW.y)) + vec3(0.010, 0.016, 0.016), 1.0); return; }'), { uKind: { value: 9 } }, { side: THREE.DoubleSide });
    const put = (g, x, y, z) => { const o = new THREE.Mesh(g, iron); o.position.set(x, y, z); H.add(o); return o; };
    put(new THREE.CylinderGeometry(1.25, 1.4, 0.22, 8), 0, 0.11, 0); put(new THREE.CylinderGeometry(0.95, 1.05, 0.2, 8), 0, 0.32, 0);
    put(new THREE.CylinderGeometry(0.13, 0.22, 0.75, 10), 0, 0.78, 0);
    put(new THREE.LatheGeometry([[0.05, 0], [0.3, 0.03], [0.52, 0.16], [0.62, 0.34], [0.66, 0.36], [0.66, 0.41], [0.58, 0.41]].map((p) => new THREE.Vector2(p[0], p[1])), 20), 0, 1.12, 0);
    for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2, s = put(new THREE.ConeGeometry(0.035, 0.26, 5), Math.cos(a) * 0.63, 1.6, Math.sin(a) * 0.63); s.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25); }
    // the dead street lamp you will light first
    put(new THREE.CylinderGeometry(0.06, 0.11, 3.2, 8), 13.2, 1.6, -4.2); put(new THREE.CylinderGeometry(0.2, 0.14, 0.42, 6), 13.2, 3.4, -4.2); put(new THREE.ConeGeometry(0.28, 0.26, 6), 13.2, 3.74, -4.2);
    this.flameU = { uA: { value: 0 } };
    this.flame = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.75), this.mat(FLAME_F, this.flameU, { transparent: true, depthWrite: false })); this.flame.position.set(0, 2.2, 0); this.flame.renderOrder = 7; H.add(this.flame);
    this.fglow = this.sprite(0xff9a3c, 5.2); this.fglow.position.set(0, 2.05, 0); H.add(this.fglow);
    this.sparks = []; const r = rng(5); for (let i = 0; i < 16; i++) { const s = this.sprite(0xffb050, 0.05); H.add(s); this.sparks.push([s, r(), r(), r()]); }
  }

  // your own hand and lantern, as the game draws them (view/viewmodel.js), but with the wick still cold
  _hand(cls) {
    this.vm = new THREE.Scene(); this.vmCam = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
    const V = this.V = viewmodelLantern(cls), g = this.hand = new THREE.Group(), L = new THREE.Group();
    L.position.set(0, -0.06, 0); L.rotation.y = V.yaw; for (const c of [...V.L.children]) L.add(c);
    this.vmGlow = this.sprite(0xffb050, 0.7); this.vmGlow.position.y = V.haloY; L.add(this.vmGlow);
    g.add(V.arm, L); this.vm.add(g);
    this.lit = { glass: V.glassMat.color.clone(), flame: V.flameMat.color.clone() };
    this.flameS = V.flame.scale.clone();
    this.sparkOff = V.L.children.length ? [] : L.children.filter((m) => m.isMesh && m !== V.flame && m.material !== V.glassMat && m.material.isMeshBasicMaterial);   // the Arc-wright's arc: off until it catches
  }

  resize(w, h, pr = 1) {
    const a = w / h; this.aspect = a;
    this.cam.aspect = a; this.vmCam.aspect = a; this.vmCam.fov = a < 1 ? 70 : 55; this.vmCam.updateProjectionMatrix();
    this.lampU.uScale.value = h * pr / (2 * Math.tan(29 * Math.PI / 180));
  }

  look(x, y, z, tx, ty, tz, fov = 58) {
    const c = this.cam; c.position.set(x, y, z); c.lookAt(tx, ty, tz);
    const f = this.aspect < 1 ? fov * 1.25 : fov; if (c.fov !== f || this.fovA !== this.aspect) { c.fov = f; this.fovA = this.aspect; c.updateProjectionMatrix(); }
  }

  // draw state for the moment t (seconds). Past the end only the flames keep moving.
  pose(t) {
    const U = this.U, T = Math.min(t, SHOT.end), hearth = T >= SHOT.hearth, sq = T >= SHOT.square && T < SHOT.ret;
    U.uT.value = t; this.t = t;
    this.city.visible = !hearth; this.square.visible = sq; this.hearth.visible = hearth; this.quayside.visible = T < SHOT.square; this.engine.visible = !sq;
    if (!hearth) {
      const k = clamp01((T - OUT0) / OUT_DUR), gone = ease(OUT0 - 0.4, OUT0 + OUT_DUR * 0.8, T);
      U.uSky.value = 1 - gone;
      U.uFogK.value = mix(sq ? 0.0045 : 0.0019, 0.0034, gone);
      U.uFog.value.set(mix(0.62, 0.022, gone), mix(0.77, 0.058, gone), mix(0.77, 0.062, gone));
      for (const c of this.cranes) { const s = Math.sin(t * 0.45 + c.k); c.jib.rotation.y = s * 0.7; const X = c.h * 0.74, l = c.h * (0.5 + 0.22 * Math.sin(t * 0.6 + c.k * 2)); c.rope.position.set(X, c.h * 0.5 - l / 2, 0); c.rope.scale.y = l; c.load.position.set(X, c.h * 0.5 - l, 0); }
      for (const [g, x] of this.ships) { g.position.x = x + t * 0.35; g.position.y = -1 + Math.sin(t * 0.8 + x) * 0.18; }
      const cr = clamp01((T - CRACK) / 0.35), dead = 1 - ease(OUT0, OUT0 + 0.9, T);
      this.column.material.uniforms.uA.value = T < CRACK ? 0.62 : dead * (0.35 + 0.6 * Math.abs(Math.sin(T * 23)));
      this.crack.material.uniforms.uK.value = cr; this.crack.material.uniforms.uA.value = mix(0.12, 1, dead); this.crack.visible = T >= CRACK;
      this.flash.material.uniforms.uA.value = T < CRACK ? 0 : 0.95 * Math.exp(-(T - CRACK) * 2.1); this.flash.scale.setScalar(260 + 500 * cr);
      const front = -455 + 470 * k;
      this.murk.forEach((m, i) => { m.position.set(i % 2 ? 26 : -26, 52, front - 22 - i * 17); m.material.uniforms.uA.value = ease(OUT0, OUT0 + 0.8, T) * 0.96; });
      if (T < SHOT.square) { const e = T / SHOT.square; this.look(mix(-58, -30, e), mix(58, 47, e), mix(150, 112, e), mix(6, 4, e), mix(14, 20, e), -150, 52); }
      else if (sq) { const e = (T - SHOT.square) / (SHOT.ret - SHOT.square); this.look(mix(-2.6, -1.4, e), mix(2.7, 3.3, e), mix(-1.5, -3, e), 0.6, mix(15, 18.5, e), -70, 64);
        for (const [m, y, p] of this.crowd) m.position.y = y + Math.max(0, Math.sin(t * 3.1 + p)) * 0.055; }
      else { const e = ease(SHOT.ret, SHOT.hearth, T), sh = Math.exp(-Math.max(0, T - CRACK) * 1.6) * (T >= CRACK ? 0.35 : 0); this.look(sh * Math.sin(t * 61), mix(13, 8.5, e) + sh * Math.sin(t * 73), mix(2, 9, e), 0, mix(30, 17, e), -300, mix(46, 52, e)); }
      return;
    }
    // 4 and 5: the Hearth
    const born = ease(SHOT.hearth + 0.5, SHOT.hearth + 2.0, T), c = ease(CATCH, CATCH + 0.5, T), turn = ease(CATCH + 0.7, SHOT.end - 0.9, T);
    U.uFlame.value = born; U.uLamp.value = c * (0.95 + 0.05 * Math.sin(t * 9)); U.uRing.value = c * mix(0.4, 5.2, ease(CATCH, CATCH + 1.8, T));
    this.flameU.uA.value = born; const fs = mix(0.35, 1, born); this.flame.scale.set(fs, fs, 1); this.flame.position.y = 1.42 + 0.8 * fs;
    this.fglow.material.uniforms.uA.value = born * (0.42 + 0.05 * Math.sin(t * 11) + 0.04 * Math.sin(t * 17.3));
    for (const [s, a, b, d] of this.sparks) { const l = (t * (0.28 + a * 0.25) + b) % 1; s.position.set((a - 0.5) * 0.6 + Math.sin(t * 2 + d * 9) * 0.18 * l, 1.9 + l * 2.6, (d - 0.5) * 0.4); s.material.uniforms.uA.value = born * (1 - l) * 0.9; }
    const e = ease(SHOT.hearth, SHOT.lantern + 0.8, T), px = mix(-0.3, 0.1, e), pz = mix(5.6, 2.75, e);
    // past the flame, turn right to the street with the dead lamp
    const ax = mix(0, 1, turn), yaw = mix(Math.atan2(px, pz), -1.33, turn);
    this.look(px + ax * 1.2, 1.68, pz + ax * -0.4, 0, 1.68, 0, mix(50, 62, turn));
    this.cam.rotation.set(mix(0.05, 0.03, turn), yaw, 0); U.uCamP.value.copy(this.cam.position);
    this.flame.rotation.y = yaw;
    // the lantern comes up from the right, leans into the flame, catches, and settles where you carry it in the game
    const up = ease(SHOT.lantern, SHOT.lantern + 1.0, T), back = ease(CATCH + 0.35, CATCH + 1.5, T), reach = ease(SHOT.lantern + 0.6, CATCH, T) * (1 - back), por = this.aspect < 1;
    const bx = por ? 0.075 : 0.22, by = por ? -0.17 : -0.04, bz = por ? -0.7 : -0.62;
    this.hand.scale.setScalar((por ? 0.5 : 0.6) * 1.2);
    this.hand.position.set(mix(bx + 0.12, bx, up) - reach * (bx - 0.055), by - (1 - up) * 0.5 + reach * 0.085 + Math.sin(t * 1.6) * 0.003, bz - reach * 0.2);
    this.hand.rotation.set(0.15, -0.35 + reach * 0.2, 0.05 + reach * 0.1);
    const fl = c * (0.94 + 0.06 * Math.sin(t * 13) * Math.sin(t * 7.1));
    this.V.glassMat.color.copy(this.lit.glass).multiplyScalar(0.10 + 0.90 * fl);
    this.V.flameMat.color.copy(this.lit.flame).multiplyScalar(Math.max(0.03, fl)); this.V.flame.scale.copy(this.flameS).multiplyScalar(Math.max(0.05, c));
    this.vmGlow.material.uniforms.uA.value = 0.55 * fl;
    this.V.update(t); if (c < 0.5) for (const m of this.sparkOff) m.visible = false;
  }

  render(renderer) {
    renderer.clear(); renderer.render(this.scene, this.cam);
    if (this.t >= SHOT.lantern) { renderer.clearDepth(); renderer.render(this.vm, this.vmCam); }
  }
  dispose() {
    for (const s of [this.scene, this.vm]) s.traverse((o) => { if (!o.isMesh && !o.isPoints) return; o.geometry.dispose(); for (const m of [].concat(o.material)) { if (m.map) m.map.dispose(); m.dispose(); } if (o.isInstancedMesh) o.dispose(); });
    this.glow.dispose();
  }
}
