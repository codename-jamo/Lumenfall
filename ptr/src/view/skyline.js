// Art pass (art3): depth. Three cheap meshes added to the district group (3 draw calls total):
//  1. skyline: merged silhouettes of the city beyond the district (tenements, chimney stacks, towers, gasholders, a
//     clock tower) in 2-3 depth layers, flat colours that fade toward the smog with distance, rare warm windows.
//  2. smog: a slow, posterised band of teal smog drifting between the skyline layers.
//  3. smoke: chimney plumes as GPU-animated points (no per-frame CPU work; driven by the shared uTime uniform).
// Purely visual: none of this is in world.buildings / solids / nav.
import * as THREE from 'three';
import { makeRng, hashSeed } from '../core/math.js';
import { place, merge } from './geom.js';
import { U, legacy } from './shaders.js';
import { flag } from '../core/flags.js';

const NOISE = /* glsl */`
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
float fb(vec2 p){ float s = 0.0, a = 0.5; for(int i=0;i<4;i++){ s += a*vn(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
`;

// PTR flag 'pbr': linear-light versions. One moon (U.uMoonDir, the direction the shadows fall from) lights the sky,
// the city beyond, the smog and the smoke; the horizon meets the game's fog colour so the skyline sinks into it.
const PBR_SKY = /* glsl */`
uniform vec3 uMoonDir, uMoonCol, uHemiSky, uHemiGnd; uniform float uExpo;
vec3 linC(vec3 c){ return pow(max(c, vec3(0.0)), vec3(2.2)); }
`;
const DOME_VERT = /* glsl */`
varying vec3 vD;
void main(){ vD = position; vec4 w = modelMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * viewMatrix * w; gl_Position.z = gl_Position.w * 0.99999; }`;
const DOME_FRAG = NOISE + PBR_SKY + /* glsl */`
uniform vec3 uFogCol; uniform float uTime;
varying vec3 vD;
void main(){
  vec3 d = normalize(vD);
  float y = d.y;
  vec3 horizon = linC(uFogCol);
  vec3 zenith = vec3(0.0035, 0.006, 0.010);
  vec3 col = mix(horizon, zenith, pow(smoothstep(-0.02, 0.85, y), 0.55));
  // the city's gaslight scattered in the low smog: a warm band just above the rooftops
  col += vec3(0.045, 0.024, 0.010) * exp(-max(y, 0.0) * 10.0);
  float md = dot(d, uMoonDir);
  // stars, only in the clear, high sky
  vec2 sq = d.xz / (y + 0.35) * 320.0;
  vec2 sg = floor(sq), sf = fract(sq) - vec2(h12(sg + 7.0), h12(sg + 11.0)) * 0.6 - 0.2;
  float st = step(0.985, h12(sg)) * smoothstep(0.14, 0.0, length(sf)) * smoothstep(0.2, 0.55, y);
  st *= 0.55 + 0.45 * sin(uTime * 1.7 + h12(sg + 3.0) * 40.0);
  col += vec3(0.55, 0.6, 0.7) * st * 0.6;
  // clouds drifting across a plane overhead, silver where the moon is behind them, dark undersides elsewhere
  vec2 cp = d.xz / max(y, 0.05) * 0.5 + uTime * vec2(0.006, 0.003);
  float cn = fb(cp * 1.2 + fb(cp * 0.6) * 0.8);
  float cl = smoothstep(0.42, 0.78, cn) * smoothstep(0.0, 0.18, y);
  float halo = pow(max(md, 0.0), 24.0);
  vec3 cloud = mix(horizon * 0.8 + vec3(0.006, 0.008, 0.010), uMoonCol * 0.22, halo) + vec3(0.03, 0.016, 0.006) * exp(-y * 6.0);
  // the moon: a bright disc (bloom catches it) with a soft halo in the haze
  float disc = smoothstep(0.99983, 0.99989, md);
  col += uMoonCol * (pow(max(md, 0.0), 800.0) * 0.5 + pow(max(md, 0.0), 40.0) * 0.06) * (1.0 - cl * 0.5);
  col = mix(col, cloud, cl * 0.92);
  col += vec3(2.6, 2.7, 2.9) * disc * (1.0 - cl * 0.65);   // the disc shines through thin cloud
  gl_FragColor = vec4(col, 1.0);
}`;
const SKYL_FRAG = NOISE + PBR_SKY + /* glsl */`
uniform vec3 uFogCol; uniform float uTime; uniform vec3 uCam;
varying vec3 vW; varying vec3 vN; varying float vLayer;
void main(){
  vec3 N = normalize(vN);
  vec3 alb = vec3(0.016, 0.015, 0.014);
  vec3 c = alb * (uMoonCol * max(dot(N, uMoonDir), 0.0) + mix(uHemiGnd, uHemiSky, 0.5 * N.y + 0.5)) / 3.14159 * uExpo;
  // rare lit windows in the city beyond: a grid on vertical faces, ~3% lit, a few flicker off
  if (abs(N.y) < 0.5 && vW.y > 3.0) {
    vec2 q = vec2((abs(N.x) > 0.5 ? vW.z : vW.x) / 2.3, vW.y / 3.1);
    vec2 id = floor(q), f = fract(q);
    float h = h12(id + vLayer * 13.0);
    float on = step(0.968, h) * step(0.3, f.x) * step(f.x, 0.7) * step(0.3, f.y) * step(f.y, 0.75);
    on *= step(0.08, fract(uTime * 0.02 + h * 9.0));
    c += linC(vec3(1.0, 0.68, 0.3)) * on * 1.4;
  }
  // aerial perspective: distance and the low smog swallow the city toward the fog colour
  float dist = length(vW - uCam);
  float f = clamp(1.0 - exp(-dist * 0.011), 0.0, 0.94);
  f = max(f, (1.0 - smoothstep(4.0, 24.0, vW.y)) * 0.6);
  c = mix(c, linC(uFogCol), f);
  gl_FragColor = vec4(c, 1.0);
}`;

// ---------------------------------------------------------------- 1. skyline silhouettes
const SKY_VERT = /* glsl */`
attribute float aLayer;
varying vec3 vW; varying vec3 vN; varying float vLayer;
void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normal; vLayer = aLayer; gl_Position = projectionMatrix * viewMatrix * w; }`;
const SKY_FRAG = NOISE + /* glsl */`
uniform vec3 uFogCol; uniform float uTime; uniform vec3 uCam;
varying vec3 vW; varying vec3 vN; varying float vLayer;
void main(){
  // near layer darkest; far layers lift toward the smog (aerial perspective, flat steps)
  vec3 near = vec3(0.022, 0.05, 0.056), far = vec3(0.075, 0.15, 0.155);
  vec3 col = mix(near, far, vLayer * 0.5);
  // the base sinks into ground smog, the tops keep a cold rim against the sky
  col = mix(col, uFogCol * 0.9, (1.0 - smoothstep(4.0, 22.0, vW.y)) * 0.55);
  col *= 0.9 + 0.12 * step(0.5, abs(vN.x));
  // rare warm windows (life in the city beyond): a grid on vertical faces, ~3% lit, a few flicker off
  if (abs(vN.y) < 0.5 && vW.y > 3.0) {
    vec2 q = vec2((abs(vN.x) > 0.5 ? vW.z : vW.x) / 2.3, vW.y / 3.1);
    vec2 id = floor(q), f = fract(q);
    float h = h12(id + vLayer * 13.0);
    float on = step(0.968, h) * step(0.3, f.x) * step(f.x, 0.7) * step(0.3, f.y) * step(f.y, 0.75);
    on *= step(0.08, fract(uTime * 0.02 + h * 9.0));
    col = mix(col, mix(vec3(1.0, 0.72, 0.32), vec3(0.45, 0.4, 0.3), vLayer * 0.4), on * (0.85 - vLayer * 0.25));
  }
  gl_FragColor = vec4(col, 1.0);
}`;

function bx(w, h, d) { return new THREE.BoxGeometry(w, h, d).toNonIndexed(); }
function gableGeo(w, d, rh) {
  const hw = w / 2, hd = d / 2;
  const v = [-hw, 0, -hd, -hw, 0, hd, -hw, rh, 0, hw, 0, hd, hw, 0, -hd, hw, rh, 0,
    -hw, 0, hd, hw, 0, hd, hw, rh, 0, -hw, 0, hd, hw, rh, 0, -hw, rh, 0,
    hw, 0, -hd, -hw, 0, -hd, -hw, rh, 0, hw, 0, -hd, -hw, rh, 0, hw, rh, 0];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((v.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}
function layered(g, layer) {
  const n = g.attributes.position.count, a = new Float32Array(n).fill(layer);
  g.setAttribute('aLayer', new THREE.BufferAttribute(a, 1));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

const PBR_U = () => ({ uMoonDir: U.uMoonDir, uMoonCol: U.uMoonCol, uHemiSky: U.uHemiSky, uHemiGnd: U.uHemiGnd, uExpo: U.uExpo });

export function buildSkyline(world) {
  const rng = makeRng(hashSeed('art3-skyline', world.seed, world.nightIndex));
  const E = world.E, cx = E / 2, cz = E / 2;
  const parts = [];
  const P = (g, layer, x, y, z, ry = 0) => { place(g, x, y, z, ry); parts.push(layered(g, layer)); };
  // a point on a square ring `off` metres outside the district, along side s at t in [0,1]
  const ringPt = (s, t, off) => {
    const a = -off, b = E + off, u = a + (b - a) * t;
    return s === 0 ? [u, a, 0] : s === 1 ? [u, b, Math.PI] : s === 2 ? [a, u, Math.PI / 2] : [b, u, -Math.PI / 2];
  };
  const sides = world.isHarbour ? [0, 2, 3] : [0, 1, 2, 3];
  const layers = [[22, 16, 30], [55, 24, 46], [95, 34, 64]];   // offset, min height, max height
  layers.forEach(([off, h0, h1], L) => {
    for (const s of sides) {
      let t = 0;
      while (t < 1) {
        const span = (rng.range(7, 16) + L * 4) / (E + 2 * off);
        const [x, z, ry] = ringPt(s, t + span / 2, off + rng.range(-5, 5));
        // on the harbour night keep the sea side open: drop the far ends of the east/west rows near the sea
        if (world.isHarbour && s !== 0 && z > E + 10) { t += span; continue; }
        const w = span * (E + 2 * off), d = rng.range(8, 14), h = rng.range(h0, h1) * (0.8 + 0.4 * rng());
        const kind = rng();
        if (kind < 0.07 && L > 0) {
          // gasholder: a squat drum with a frame of posts
          const R = rng.range(7, 11), gh = rng.range(9, 15);
          P(new THREE.CylinderGeometry(R, R, gh, 14, 1).toNonIndexed(), L, x, gh / 2, z);
          for (let i = 0; i < 8; i++) { const q = i * Math.PI / 4; P(bx(0.6, gh + 4, 0.6), L, x + Math.sin(q) * (R + 0.5), (gh + 4) / 2, z + Math.cos(q) * (R + 0.5)); }
        } else if (kind < 0.16) {
          // factory chimney stack: tall, thin, tapering, a collar near the top
          const sh = rng.range(h1 * 1.2, h1 * 1.9);
          P(new THREE.CylinderGeometry(0.9, 1.6, sh, 8).toNonIndexed(), L, x, sh / 2, z);
          P(new THREE.CylinderGeometry(1.15, 1.15, 0.8, 8).toNonIndexed(), L, x, sh - 0.8, z);
          P(bx(w * 0.8, h * 0.45, d), L, x, h * 0.225, z, ry);
          world._skyStacks = world._skyStacks || []; world._skyStacks.push({ x, y: sh + 0.3, z });
        } else if (kind < 0.22) {
          // a spire / clock tower
          const tw = rng.range(4, 6), th = rng.range(h1 * 1.0, h1 * 1.4);
          P(bx(tw, th, tw), L, x, th / 2, z, ry);
          P(bx(tw + 0.8, 1.2, tw + 0.8), L, x, th + 0.6, z, ry);
          P(new THREE.ConeGeometry(tw * 0.75, tw * 2.6, 4).toNonIndexed(), L, x, th + 1.2 + tw * 1.3, z, ry + Math.PI / 4);
        } else {
          // tenement: box + gable or flat with stacks
          P(bx(w, h, d), L, x, h / 2, z, ry);
          if (rng() < 0.6) P(gableGeo(w + 0.4, d + 0.6, rng.range(2.5, 5)), L, x, h, z, ry);
          const nc = rng.int(0, 3);
          for (let c = 0; c < nc; c++) {
            const lx = rng.range(-w / 2 + 1, w / 2 - 1), chh = rng.range(2.5, 5);
            const cs = Math.cos(ry), sn = Math.sin(ry);
            P(bx(1.1, chh, 1.1), L, x + lx * cs, h + chh / 2 + 1, z - lx * sn);
          }
        }
        t += span + rng.range(0, 0.01);
      }
    }
  });
  const geo = merge(parts).geometry;
  const pbr = flag('pbr');
  const mat = new THREE.ShaderMaterial({ uniforms: { uFogCol: U.uFogCol, uTime: U.uTime, uCam: U.uCam, ...(pbr ? PBR_U() : {}) },
    vertexShader: SKY_VERT, fragmentShader: pbr ? SKYL_FRAG : legacy(SKY_FRAG) });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -5;
  if (!pbr) return mesh;
  // PTR: the night sky dome round the camera (drawn behind everything)
  const dome = new THREE.Mesh(new THREE.SphereGeometry(200, 48, 24), new THREE.ShaderMaterial({
    uniforms: { uFogCol: U.uFogCol, uTime: U.uTime, ...PBR_U() }, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG,
    side: THREE.BackSide, depthWrite: false,
  }));
  dome.renderOrder = -10; dome.frustumCulled = false;
  dome.onBeforeRender = (r, sc, cam) => { dome.position.copy(cam.position); dome.updateMatrixWorld(); };
  const grp = new THREE.Group();
  grp.add(dome, mesh);
  return grp;
}

// ---------------------------------------------------------------- 2. smog band
const SMOG_VERT = /* glsl */`
varying vec2 vUv; varying vec3 vW;
void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const SMOG_FRAG = NOISE + /* glsl */`
uniform float uTime; uniform vec3 uFogCol; uniform float uK;
varying vec2 vUv; varying vec3 vW;
void main(){
  vec2 q = vec2(vUv.x * 18.0 + uTime * 0.012 * uK, vUv.y * 2.2);
  float n = fb(q + vec2(fb(q * 0.7 + uTime * 0.01), 0.0));
  // posterised: two flat tones of smog, ragged top edge, fades out at the base so it never shows a hard line
  float top = 0.45 + 0.35 * n;
  float a = step(vUv.y, top) * 0.42 + step(vUv.y, top - 0.22) * 0.22;
  a *= smoothstep(0.0, 0.18, vUv.y);
  vec3 col = mix(uFogCol * 1.15, vec3(0.13, 0.27, 0.27), step(vUv.y, top) - step(vUv.y, top - 0.04));
  gl_FragColor = vec4(col, a * 0.85);
}`;
// PTR: soft smog, lit from above by the moon, warmed from below by the city
const SMOG_FRAG_PBR = NOISE + PBR_SKY + /* glsl */`
uniform float uTime; uniform vec3 uFogCol; uniform float uK;
varying vec2 vUv; varying vec3 vW;
void main(){
  vec2 q = vec2(vUv.x * 18.0 + uTime * 0.012 * uK, vUv.y * 2.2);
  float n = fb(q + vec2(fb(q * 0.7 + uTime * 0.01), 0.0));
  float top = 0.45 + 0.35 * n;
  float a = smoothstep(top + 0.08, top - 0.25, vUv.y) * 0.4 * smoothstep(0.0, 0.2, vUv.y);
  vec3 col = linC(uFogCol) * 1.1 + uMoonCol * 0.018 * smoothstep(top - 0.3, top, vUv.y) + vec3(0.03, 0.016, 0.006) * (1.0 - vUv.y);
  gl_FragColor = vec4(col, a);
}`;
export function buildSmog(world) {
  const E = world.E;
  const grp = new THREE.Group();
  for (const [R, y0, h, k] of [[E * 0.5 + 40, 2, 26, 1], [E * 0.5 + 78, 6, 36, -0.7]]) {
    const g = new THREE.CylinderGeometry(R, R, h, 48, 1, true);
    const pbr = flag('pbr');
    const m = new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime, uFogCol: U.uFogCol, uK: { value: k }, ...(pbr ? PBR_U() : {}) }, vertexShader: SMOG_VERT, fragmentShader: pbr ? SMOG_FRAG_PBR : legacy(SMOG_FRAG),
      transparent: true, depthWrite: false, side: THREE.BackSide });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(E / 2, y0 + h / 2, E / 2);
    mesh.renderOrder = -4;
    grp.add(mesh);
  }
  return grp;
}

// ---------------------------------------------------------------- 3. chimney smoke
// one Points mesh: each chimney gets N particles on a loop; the vertex shader moves them up and downwind, grows and
// fades them. Plumes lean with one slow wind. A plume over light picks up a warm underside.
const SMOKE_VERT = /* glsl */`
attribute vec4 aP; // phase, speed, size, warm(home)
uniform float uTime; uniform float uPx; uniform vec2 uWind;
varying float vA; varying float vT; varying float vWarm; varying float vD;
void main(){
  float t = fract(uTime * aP.y + aP.x);
  float H = 12.0 * (0.6 + 0.4 * aP.z);
  vec3 p = position;
  p.y += t * H;
  p.xz += uWind * (t * t * H * 0.9) + vec2(sin(uTime * 0.7 + aP.x * 30.0), cos(uTime * 0.5 + aP.x * 17.0)) * t * 0.6;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float size = mix(0.9, 4.2, t) * (0.7 + 0.5 * aP.z);
  gl_PointSize = size * uPx / max(0.5, -mv.z);
  vA = smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(0.6, 1.0, t)); // disc radius share (shrinks at birth/death)
  vT = t; vWarm = aP.w; vD = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const SMOKE_FRAG = /* glsl */`
uniform vec3 uFogCol;
varying float vA; varying float vT; varying float vWarm; varying float vD;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  // opaque flat puffs: overlapping discs merge into one cartoon plume silhouette (no alpha build-up "bubbles");
  // the puff shrinks away at the end of its life instead of fading
  if (r > vA) discard;
  vec3 lite = vec3(0.13, 0.225, 0.22), body = vec3(0.085, 0.155, 0.16);
  // flat cel shade: the lower-right of each puff in shadow; overlapping puffs build a lumpy plume with one outline
  vec3 col = mix(lite, body, step(0.2 * vA, dot(d, vec2(0.7071))));
  col = mix(col, vec3(0.3, 0.19, 0.09), vWarm * (1.0 - smoothstep(0.0, 0.3, vT)) * 0.6);
  // older puffs thin toward the smog; distance fogs them too
  col = mix(col, uFogCol * 1.12, clamp(vT * 0.6 + vD / 180.0, 0.0, 0.75));
  gl_FragColor = vec4(col, 1.0);
}`;
// PTR: soft, round puffs that blend into one another, lit by the moon on their moon side (a sphere normal per puff),
// dark undersides, a warm glow over a lived-in home's chimney, thinning with age and distance
const SMOKE_VERT_PBR = SMOKE_VERT.replace('varying float vD;', 'varying float vD; varying vec3 vMoonV; uniform vec3 uMoonDir; varying float vSeed;')
  .replace('vT = t;', 'vMoonV = normalize((viewMatrix * vec4(uMoonDir, 0.0)).xyz); vSeed = aP.x; vT = t;');
const SMOKE_FRAG_PBR = NOISE + PBR_SKY + /* glsl */`
uniform vec3 uFogCol; uniform float uTime;
varying float vA; varying float vT; varying float vWarm; varying float vD; varying vec3 vMoonV; varying float vSeed;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  float edge = vn(d * 5.0 + vSeed * 31.0 + uTime * 0.2) * 0.35;
  float a = smoothstep(1.0, 0.35, r + edge) * smoothstep(0.0, 0.12, vT) * (1.0 - smoothstep(0.55, 1.0, vT)) * 0.42;
  if (a < 0.01) discard;
  vec3 n = normalize(vec3(d.x * 2.0, -d.y * 2.0, sqrt(max(0.0, 1.0 - r * r)) + 0.2));
  float wrap = max(0.0, dot(n, vMoonV) * 0.6 + 0.4);
  vec3 alb = vec3(0.16, 0.17, 0.18);
  vec3 col = alb * (uMoonCol * wrap + mix(uHemiGnd, uHemiSky, n.y * 0.5 + 0.5)) / 3.14159 * uExpo;
  col += linC(vec3(0.9, 0.5, 0.2)) * vWarm * (1.0 - smoothstep(0.0, 0.35, vT)) * 0.12 * (0.6 - n.y * 0.4);
  col = mix(col, linC(uFogCol), clamp(vD / 200.0 + vT * 0.25, 0.0, 0.8));
  gl_FragColor = vec4(col, a);
}`;
export function buildSmoke(world, anchors) {
  const rng = makeRng(hashSeed('art3-smoke', world.seed, world.nightIndex));
  // every home chimney smokes; other chimneys by weight; the distant factory stacks too
  const list = anchors.filter((a) => a.home || a.r < a.k);
  for (const s of world._skyStacks || []) list.push({ x: s.x, y: s.y, z: s.z, k: 1, home: false, big: true });
  const N = 10;
  const pos = new Float32Array(list.length * N * 3), prm = new Float32Array(list.length * N * 4);
  list.forEach((a, i) => {
    const speed = rng.range(0.05, 0.075) * (a.big ? 0.6 : 1), ph = rng();
    for (let k = 0; k < N; k++) {
      const j = i * N + k;
      pos.set([a.x, a.y, a.z], j * 3);
      prm.set([ph + k / N, speed, a.big ? 3.2 : rng.range(0.4, 1.0), a.home ? 1 : 0], j * 4);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aP', new THREE.BufferAttribute(prm, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uFogCol: U.uFogCol, uPx: { value: 400 }, uWind: { value: new THREE.Vector2(0.55, 0.3) }, ...(flag('pbr') ? PBR_U() : {}) },
    vertexShader: flag('pbr') ? SMOKE_VERT_PBR : SMOKE_VERT, fragmentShader: flag('pbr') ? SMOKE_FRAG_PBR : legacy(SMOKE_FRAG),
    ...(flag('pbr') ? { transparent: true, depthWrite: false } : {}),
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 3;
  const v = new THREE.Vector2();
  pts.onBeforeRender = (renderer, scene, camera) => { mat.uniforms.uPx.value = renderer.getDrawingBufferSize(v).y * 0.5 * camera.projectionMatrix.elements[5]; };
  return pts;
}
