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

const NOISE = /* glsl */`
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
float fb(vec2 p){ float s = 0.0, a = 0.5; for(int i=0;i<4;i++){ s += a*vn(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
`;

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
  const mat = new THREE.ShaderMaterial({ uniforms: { uFogCol: U.uFogCol, uTime: U.uTime, uCam: U.uCam }, vertexShader: SKY_VERT, fragmentShader: legacy(SKY_FRAG) });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -5;
  return mesh;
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
export function buildSmog(world) {
  const E = world.E;
  const grp = new THREE.Group();
  for (const [R, y0, h, k] of [[E * 0.5 + 40, 2, 26, 1], [E * 0.5 + 78, 6, 36, -0.7]]) {
    const g = new THREE.CylinderGeometry(R, R, h, 48, 1, true);
    const m = new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime, uFogCol: U.uFogCol, uK: { value: k } }, vertexShader: SMOG_VERT, fragmentShader: legacy(SMOG_FRAG),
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
    uniforms: { uTime: U.uTime, uFogCol: U.uFogCol, uPx: { value: 400 }, uWind: { value: new THREE.Vector2(0.55, 0.3) } },
    vertexShader: SMOKE_VERT, fragmentShader: legacy(SMOKE_FRAG),
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 3;
  const v = new THREE.Vector2();
  pts.onBeforeRender = (renderer, scene, camera) => { mat.uniforms.uPx.value = renderer.getDrawingBufferSize(v).y * 0.5 * camera.projectionMatrix.elements[5]; };
  return pts;
}
