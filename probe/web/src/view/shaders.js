import * as THREE from 'three';
import { DATA } from '../core/data.js';
import { hexVec3 } from './geom.js';
import { flag } from '../core/flags.js';

export const MAXL = DATA.light.maxShaderLights;

// PTR flag 'pbr': the frame is linear light, encoded to sRGB in post.js. These stylised shaders were authored as
// display colours, so under pbr their output is turned back into linear (x^2.2) and they look as before.
export function legacy(frag) {
  if (!flag('pbr')) return frag;
  const re = /void\s+main\s*\(\s*\)\s*\{/;
  if (!re.test(frag)) return frag;
  return frag.replace(re, 'void main_lf() {') + '\nvoid main(){ main_lf(); gl_FragColor.rgb = pow(max(gl_FragColor.rgb, vec3(0.0)), vec3(2.2)); }\n';
}
const P = DATA.palette;

// Shared uniforms: one object, referenced by every world material, updated once per frame.
export const U = {
  uL: { value: new Float32Array(MAXL * 4) },   // x, z, litRadius, dimRadius. [0] = player glow
  uLN: { value: 0 },
  uBeamA: { value: new THREE.Vector4() },       // ox, oz, dx, dz
  uBeamB: { value: new THREE.Vector4(15, 0.96, 0, 0) }, // range, cosHalf, on, -
  uLC: { value: new Float32Array(MAXL) },      // per light: > 0 connected (value = reclaimed halo radius), -1 cut off, 0 player
  uFlash: { value: new Float32Array(16) },      // 4 x (x, z, radius, alpha)
  uStand: { value: new THREE.Vector4(0, 0, 0, 0) }, // beacon stand ring: x, z, radius, strength (0 = hidden)
  uTime: { value: 0 },
  uCam: { value: new THREE.Vector3() },
  uFogCol: { value: hexVec3(P.fog) },
  uFogDen: { value: DATA.fog.density },
  uOilLow: { value: 0 },
  // v8 short-sight fog over Dark ground: x start m, y density, z max opacity, w Dim share
  uFogK: { value: new THREE.Vector4(DATA.fog.darkStart, DATA.fog.darkDensity, DATA.fog.darkMax, DATA.fog.dimShare) },
  uFogDark: { value: hexVec3(P.fogDark) },
  cDark0: { value: hexVec3(P.dark0) }, cDark1: { value: hexVec3(P.dark1) }, cDeep: { value: hexVec3(P.deep) },
  cDim: { value: hexVec3(P.dim) }, cLit: { value: hexVec3(P.lit) }, cBlaze: { value: hexVec3(P.blazing) },
  cLitStone: { value: hexVec3(P.litStone) }, cDimStone: { value: hexVec3(P.dimStone) },
  cRing: { value: hexVec3(P.ring) }, cRingB: { value: hexVec3(P.ringBlaze) },
  cWall: { value: hexVec3(P.wall) }, cRoof: { value: hexVec3(P.roof) },
  cWallDim: { value: hexVec3(P.wallDim) }, cWallLit: { value: hexVec3(P.wallLit) }, cWallBlaze: { value: hexVec3(P.wallBlazing) },
  cWin: { value: hexVec3(P.windowLit) },
  cRecl: { value: hexVec3(P.reclaimed) }, cCut: { value: hexVec3(P.cutRing) },
  // PTR flag 'pbr': the shared light rig (set by pbrWorld.js syncPbr), used by the world, glass and Murk shaders alike
  uPbrK: { value: new THREE.Vector3() }, uPbrH: { value: new THREE.Vector2() },
  uLampCol: { value: new THREE.Vector3() }, uLanternCol: { value: new THREE.Vector3() }, uCutCol: { value: new THREE.Vector3() },
  uFill: { value: new THREE.Vector3() }, uFillCol: { value: new THREE.Vector3() }, uExpo: { value: 1 },
  uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonCol: { value: new THREE.Vector3() },
  uHemiSky: { value: new THREE.Vector3() }, uHemiGnd: { value: new THREE.Vector3() }, uEnvK: { value: 0 },
};

export const COMMON = /* glsl */`
#define MAXL ${MAXL}
uniform vec4 uL[MAXL];
uniform int uLN;
uniform vec4 uBeamA;
uniform vec4 uBeamB;
uniform float uLC[MAXL];
uniform vec4 uFlash[4];
uniform vec4 uStand;
uniform float uTime;
uniform vec3 uCam;
uniform vec3 uFogCol;
uniform float uFogDen;
uniform float uOilLow;
uniform vec4 uFogK;
uniform vec3 uFogDark;
uniform vec3 cDark0, cDark1, cDeep, cDim, cLit, cBlaze, cRing, cRingB, cLitStone, cDimStone;
uniform vec3 cWall, cRoof, cWallDim, cWallLit, cWallBlaze, cWin, cRecl, cCut;

float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for(int i=0;i<4;i++){ s += a*vnoise(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }

bool inBeamG(vec2 p){
  if (uBeamB.z < 0.5) return false;
  vec2 d = p - uBeamA.xy; float l = length(d);
  if (l > uBeamB.x) return false;
  if (l < 0.3) return true;
  return dot(d / l, uBeamA.zw) >= uBeamB.y;
}

// THE light rule (mirror of light.js / BlazingRule.cs). h = height above ground for walls.
// ring = dashed ring mask at band edges (ground only).
// recl = 1 inside a connected source's reclaimed halo (the chain's ground); ringCut = the ring belongs to a cut-off light
float lightField(vec2 p, float h, bool rings, float aa, out float ring, out float ringPlayer, out float recl, out float ringCut){
  int worldLit = 0; bool playerLit = false; bool glowLit = false; float highest = 0.0;
  ring = 0.0; ringPlayer = 0.0; recl = 0.0; ringCut = 0.0;
  for (int i = 0; i < MAXL; i++){
    if (i >= uLN) break;
    vec4 L = uL[i];
    vec2 dp = p - L.xy;
    float d = length(dp);
    if (h > 0.0) d = sqrt(d*d + h*h);
    float lc = uLC[i];
    // lc == 0: a lantern (any player's glow); > 0 connected placed light; -1 cut-off placed light (or a downed player)
    if (d <= L.z && L.z > 0.0){ highest = 2.0; if (i == 0 || lc == 0.0) { playerLit = true; glowLit = true; } else worldLit++; }
    else if (d <= L.w){ highest = max(highest, 1.0); }
    if (lc > 0.0 && d <= lc) recl = 1.0;
    if (rings){
      float e1 = abs(d - L.z), e2 = abs(d - L.w);
      float w = (i == 0 ? 0.075 : 0.055) + aa * 0.6;
      if (min(e1, e2) < w + aa){
        float a = atan(dp.y, dp.x) * 0.15915494 + 0.5;
        float spin = (i == 0) ? uTime * 0.015 : 0.0;
        float n1 = max(6.0, floor(6.2831853 * L.z / 0.95 + 0.5));
        float n2 = max(6.0, floor(6.2831853 * L.w / 0.95 + 0.5));
        float r1 = (1.0 - smoothstep(w, w + aa, e1)) * step(0.42, fract(a * n1 + spin));
        float r2 = (1.0 - smoothstep(w, w + aa, e2)) * step(0.5, fract(a * n2 - spin)) * 0.8;
        float r = max(r1, r2);
        if (i == 0) ringPlayer = max(ringPlayer, r);
        if (lc < 0.0 && r > ring) ringCut = 1.0; else if (r > ring) ringCut = 0.0;
        ring = max(ring, r);
      }
    }
  }
  if (inBeamG(p)) { highest = max(highest, 2.0); playerLit = true; }
  // v8.8: Blazing = the Lit cores of 2+ placed lights overlap, or a lantern's Lit core (a glow, not the beam) overlaps one
  return (highest >= 2.0 && (worldLit >= 2 || (worldLit >= 1 && glowLit))) ? 3.0 : highest;
}

// v8.9.4 light pools: 0 at the edge of every light's Lit core, rising to 1 at its centre (the lamp's foot, your own
// feet). The ground warms from stone to amber toward it, so light reads as pools round its sources, not flat yellow.
float poolGlow(vec2 p){
  float g = 0.0;
  for (int i = 0; i < MAXL; i++){
    if (i >= uLN) break;
    vec4 L = uL[i];
    if (L.z <= 0.0) continue;
    float t = 1.0 - length(p - L.xy) / L.z;
    if (t > 0.0) g = max(g, t);
  }
  return g;
}

// v8 THE DARK IS DARK: fog by the pixel's own light level. Reclaimed / connected / Lit ground keeps the light base fog;
// Dim ground (not reclaimed) gets some short-sight fog, Dark ground (not reclaimed) a lot, in a cooler, darker tone.
float murkFog(vec3 wp, float lvl, float recl){
  float d = length(wp - uCam);
  float murk = (lvl < 0.5 ? 1.0 : (lvl < 1.5 ? uFogK.w : 0.0)) * (1.0 - recl);
  float dd = max(0.0, d - uFogK.x) * uFogK.y;
  return murk * uFogK.z * (1.0 - exp(-dd * dd));
}
vec3 applyFogR(vec3 col, vec3 wp, float lvl, float recl){
  float d = length(wp - uCam);
  float den = uFogDen * (lvl >= 2.0 ? 0.55 : 1.0);
  float f = 1.0 - exp(-d * d * den * den);
  col = mix(col, uFogCol, clamp(f, 0.0, 1.0));
  return mix(col, uFogDark, clamp(murkFog(wp, lvl, recl), 0.0, 1.0));
}
vec3 applyFog(vec3 col, vec3 wp, float lvl){ return applyFogR(col, wp, lvl, 0.0); }
`;

// PTR flag 'pbr': physically based shading in world space with the game's own light list, for the custom shaders
// (glass, the Murk). Same lights, exposure, moon, sky and band fill as the ground and walls (pbrWorld.js), so a lamp
// lights a window frame, a Snuffer and the cobbles under it alike.
export const PBRL = /* glsl */`
uniform vec3 uPbrK; uniform vec2 uPbrH; uniform vec3 uLampCol, uLanternCol, uCutCol; uniform vec3 uFill, uFillCol; uniform float uExpo;
uniform vec3 uMoonDir, uMoonCol, uHemiSky, uHemiGnd; uniform float uEnvK;
vec3 linC(vec3 c){ return pow(max(c, vec3(0.0)), vec3(2.2)); }
float lfAtten(float d, float cut){ float f = 1.0 / max(d * d, 0.01); float r = clamp(1.0 - pow(d / cut, 4.0), 0.0, 1.0); return f * r * r; }
vec3 lfBrdf(vec3 N, vec3 V, vec3 L, vec3 alb, float rough, float metal){
  float nl = dot(N, L); if (nl <= 0.0) return vec3(0.0);
  vec3 H = normalize(L + V);
  float nv = max(dot(N, V), 1e-3), nh = max(dot(N, H), 0.0), vh = max(dot(V, H), 0.0);
  vec3 F0 = mix(vec3(0.04), alb, metal); vec3 F = F0 + (1.0 - F0) * pow(1.0 - vh, 5.0);
  float a = max(rough * rough, 0.002), a2 = a * a; float dd = nh * nh * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159 * dd * dd);
  float k = a * 0.5; float Vis = 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  return ((1.0 - F) * (1.0 - metal) * alb / 3.14159 + F * D * Vis) * nl;
}
float lfFill(float lvl){ return lvl < 0.5 ? 0.0 : (lvl < 1.5 ? uFill.x : (lvl < 2.5 ? uFill.y : uFill.z)); }
// lit colour (linear, before exposure) of a surface at world P, normal N
vec3 lfShade(vec3 P, vec3 N, vec3 alb, float rough, float metal, float lvl){
  vec3 V = normalize(uCam - P);
  vec3 c = vec3(0.0);
  for (int i = 0; i < MAXL; i++){
    if (i >= uLN) break;
    vec4 L = uL[i];
    if (L.w <= 0.0) continue;
    float lc = uLC[i]; bool lantern = (i == 0 || lc == 0.0);
    vec3 dv = vec3(L.x, lantern ? uPbrH.y : uPbrH.x, L.y) - P; float d = length(dv);
    float k = lantern ? uPbrK.y : (lc < 0.0 ? uPbrK.z : uPbrK.x);
    float s = L.z > 0.0 ? L.z / 5.0 : 0.45 * L.w / 6.2;
    c += lfBrdf(N, V, dv / max(d, 1e-4), alb, rough, metal) * (lantern ? uLanternCol : (lc < 0.0 ? uCutCol : uLampCol)) * k * s * s * lfAtten(d, L.w * 1.3);
  }
  c += lfBrdf(N, V, uMoonDir, alb, rough, metal) * uMoonCol;
  vec3 amb = mix(uHemiGnd, uHemiSky, 0.5 * N.y + 0.5) + uFillCol * lfFill(lvl);
  c += amb * alb * (1.0 - metal) / 3.14159;
  // a cheap sky reflection for smooth things (glass, wet skin)
  vec3 F0 = mix(vec3(0.04), alb, metal);
  float fr = pow(1.0 - max(dot(N, V), 0.0), 5.0);
  c += (F0 + (1.0 - F0) * fr) * mix(uHemiGnd, uHemiSky, clamp(reflect(-V, N).y * 0.5 + 0.5, 0.0, 1.0)) * uEnvK * pow(1.0 - rough, 3.0);
  return c;
}
// exposure + a filmic shoulder (highlights roll off toward 1.4, bloom still picks them up)
vec3 lfTone(vec3 c){ return mix(c, 0.7 + 0.7 * (1.0 - exp(-(c - 0.7) / 0.7)), step(0.7, c)); }
// the game's fog (thinner on Lit) and the Murk's short-sight fog, in linear colour
vec3 lfFog(vec3 col, vec3 wp, float lvl, float recl){
  float d = length(wp - uCam);
  float den = uFogDen * (lvl >= 2.0 ? 0.55 : 1.0);
  col = mix(col, linC(uFogCol), clamp(1.0 - exp(-d * d * den * den), 0.0, 1.0));
  return mix(col, linC(uFogDark), clamp(murkFog(wp, lvl, recl), 0.0, 1.0));
}
`;

const WORLD_VERT = /* glsl */`
varying vec3 vW; varying vec3 vN; varying vec2 vUv;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const GROUND_FRAG = COMMON + /* glsl */`
varying vec3 vW; varying vec3 vN; varying vec2 vUv;
float cobble(vec2 p, float aa, out float tone){
  vec2 q = p * vec2(1.45, 2.1);
  float row = floor(q.y);
  q.x += row * 0.5 + hash12(vec2(row, 3.0)) * 0.35;
  vec2 id = floor(q); vec2 f = fract(q);
  tone = hash12(id);
  float e = min(min(f.x, 1.0 - f.x) / 1.45, min(f.y, 1.0 - f.y) / 2.1);
  return smoothstep(0.015, 0.045 + aa, e);
}
void main(){
  vec2 p = vW.xz;
  float aa = length(fwidth(p));
  float ring, ringP, recl, ringCut;
  float lvl = lightField(p, 0.0, true, aa, ring, ringP, recl, ringCut);

  // the Murk's ground: teal smog, posterised, crawling, with darker tendrils.
  // Reclaimed ground (inside the chain's light halo): warm, still dark, no smog.
  float n = fbm(p * 0.11 + vec2(uTime * 0.035, -uTime * 0.025));
  float n2 = fbm(p * 0.3 - vec2(uTime * 0.06, uTime * 0.02));
  vec3 dark = mix(cDark0, cDark1, step(0.53, n + n2 * 0.15));
  float tendril = step(0.62, fbm(p * 0.18 + vec2(-uTime * 0.05, uTime * 0.04) + n2));
  dark = mix(dark, cDeep, tendril * 0.6 * (1.0 - recl));
  dark = mix(dark, cRecl * (0.92 + 0.16 * step(0.5, n)) + vec3(0.03, 0.018, 0.0) * step(0.6, vnoise(p * 0.07)), recl);

  // v8.9.4: Lit and Dim ground are warm stone, glowing amber only toward each light (the mock-up's pools of light);
  // the bands stay apart by brightness, and their dashed rings still mark the edges
  float pool = poolGlow(p);
  vec3 litCol = mix(cLitStone, cLit, smoothstep(0.0, 0.85, pool));
  vec3 dimCol = mix(cDimStone, cDim, 0.35);
  vec3 col = lvl < 0.5 ? dark : (lvl < 1.5 ? dimCol : (lvl < 2.5 ? litCol : cBlaze));
  // slight painterly variation inside bands
  col *= 0.95 + 0.1 * vnoise(p * 0.5);

  float tone;
  float c = cobble(p, aa, tone);
  float cobAmt = (lvl < 0.5 ? mix(0.25, 0.55, recl) : (lvl < 1.5 ? 0.42 : 0.5)) * (1.0 - smoothstep(0.08, 0.3, aa));
  if (lvl > 2.5) col = mix(col, vec3(1.0, 0.97, 0.88), (1.0 - c) * 0.8 * (1.0 - smoothstep(0.08, 0.3, aa)));
  else col *= mix(1.0, mix(0.55, 1.0, c) * (0.92 + 0.12 * tone), cobAmt);

  // dashed rings at band edges (the player's own ring reads as health)
  vec3 rc = ringCut > 0.5 ? cCut * (0.7 + 0.3 * sin(uTime * 12.0)) : (lvl >= 2.5 ? cRingB : cRing);
  float rp = ringP * (1.0 - uOilLow * 0.6 * step(0.5, fract(uTime * 4.0)));
  col = mix(col, rc * (lvl < 0.5 ? 0.8 : 1.15), max(ring * 0.85, rp));

  // the beacon stand ring: a wide double dashed line, marching, so you know where to stand
  if (uStand.w > 0.0) {
    vec2 sd = p - uStand.xy; float d = length(sd);
    float ang = atan(sd.y, sd.x);
    float dash = step(0.45, fract(ang * uStand.z * 0.5 / 3.14159 - uTime * 0.25));
    float l1 = 1.0 - smoothstep(0.08, 0.16 + aa, abs(d - uStand.z));
    float l2 = 1.0 - smoothstep(0.04, 0.08 + aa, abs(d - uStand.z + 0.45));
    col = mix(col, vec3(1.0, 0.86, 0.55), uStand.w * max(l1 * dash, l2 * 0.7));
  }

  // Blazing burst flashes
  for (int i = 0; i < 4; i++){
    vec4 F = uFlash[i];
    if (F.w <= 0.0) continue;
    float d = length(p - F.xy);
    float disc = 1.0 - smoothstep(F.z * 0.85, F.z, d);
    float edge = 1.0 - smoothstep(0.0, 0.25 + aa, abs(d - F.z));
    col = mix(col, vec3(1.0, 0.97, 0.85), F.w * max(disc * 0.7, edge));
  }

  col = applyFogR(col, vW, lvl, recl);
  gl_FragColor = vec4(col, 1.0);
}`;

const WALL_FRAG = COMMON + /* glsl */`
varying vec3 vW; varying vec3 vN; varying vec2 vUv;
void main(){
  float h = max(0.0, vW.y - 0.4) * 1.6;
  float ring, ringP, recl, ringCut;
  float lvl = lightField(vW.xz, h, false, 0.0, ring, ringP, recl, ringCut);
  vec3 base = vN.y > 0.5 ? cRoof : cWall * (0.82 + 0.25 * abs(vN.x));
  // painted plank / timber hint
  base *= 0.92 + 0.08 * step(0.5, fract(vW.y * 0.37 + floor(vW.x * 0.25 + vW.z * 0.25) * 0.5));
  float shade = (0.82 + 0.25 * abs(vN.x)) * (0.92 + 0.08 * step(0.5, fract(vW.y * 0.37 + floor(vW.x * 0.25 + vW.z * 0.25) * 0.5)));
  vec3 col = lvl < 0.5 ? base : (lvl < 1.5 ? cWallDim : (lvl < 2.5 ? cWallLit : cWallBlaze)) * (lvl < 0.5 ? 1.0 : shade);
  if (lvl > 0.5 && vN.y > 0.5) col = mix(col, base, 0.5);
  // walls on the Murk's ground sink into the smog; reclaimed walls warm a touch
  if (lvl < 0.5) col = mix(col, recl > 0.5 ? cRecl * 1.3 : cDeep, recl > 0.5 ? 0.25 : 0.35);
  col = applyFogR(col, vW, lvl, recl);
  // silhouettes in the dark fog: roofs and upper walls keep a faint cold edge against the sky
  if (recl < 0.5 && lvl < 1.5) col += vec3(0.010, 0.026, 0.028) * smoothstep(3.0, 9.0, vW.y) * murkFog(vW, lvl, recl);
  gl_FragColor = vec4(col, 1.0);
}`;

const GLASS_VERT = /* glsl */`
attribute float aState; attribute float aSeed;
varying vec3 vW; varying vec2 vUv; varying float vState; varying float vSeed;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vUv = uv; vState = aState; vSeed = aSeed;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
// states: 0 dark (savable), 1 lit (saved), 2 lost, 3 boarded/background, 4 lamp lit, 5 lamp dead, 6 door,
// 7 street lamp DIM-ONLY (relit from embers: a small cool flame), 8 street lamp EMBERS (burned out, glowing coals)
const GLASS_FRAG = COMMON + /* glsl */`
varying vec3 vW; varying vec2 vUv; varying float vState; varying float vSeed;
void main(){
  float s = floor(vState + 0.5);
  vec2 u = fract(vUv);            // art3: windows carry a pane id as an integer offset on uv.x
  float pane = floor(vUv.x);
  float hp = hash12(vec2(pane * 1.7 + 0.3, vSeed * 97.0));
  float frame = step(u.x, 0.08) + step(0.92, u.x) + step(u.y, 0.07) + step(0.93, u.y);
  float mull = step(abs(u.x - 0.5), 0.035) + step(abs(u.y - 0.55), 0.03);
  float bars = clamp(frame + mull, 0.0, 1.0);
  vec3 col;
  float glow = 0.0;
  if (s < 0.5 && pane > 0.5 && hp < 0.75){ // art3: a savable house, someone still home: faint warm light behind curtains
    float fl = 0.88 + 0.12 * sin(uTime * (1.1 + hp * 3.0) + pane * 7.0);
    col = mix(vec3(0.16, 0.08, 0.03), vec3(0.62, 0.36, 0.12) * fl, smoothstep(0.75, 0.0, length((u - vec2(0.5, 0.3)) * vec2(1.3, 1.0))));
    col *= mix(0.5, 1.0, step(abs(u.x - 0.5), 0.3));      // drawn curtains at the sides
    col = mix(col, vec3(0.045, 0.028, 0.016), bars);
    glow = 0.5;
  } else if (s < 0.5){ // dark window, a cold glint so it reads as "dark, waiting"
    col = mix(vec3(0.03, 0.07, 0.08), vec3(0.09, 0.19, 0.2), smoothstep(0.2, 1.0, u.y + u.x * 0.3));
    col = mix(col, vec3(0.02, 0.03, 0.035), bars);
  } else if (s < 1.5){
    float fl = (0.9 + 0.1 * sin(uTime * (3.0 + vSeed * 4.0) + vSeed * 40.0 + pane)) * (0.82 + 0.3 * hp); // art3: per-pane warmth
    col = mix(cWin * fl, vec3(1.0, 0.93, 0.7), smoothstep(0.6, 0.0, length(u - vec2(0.5, 0.35))) * 0.6);
    col = mix(col, vec3(0.16, 0.08, 0.03), bars);
    glow = 1.0;
  } else if (s < 2.5){ // lost: murk-filled
    col = mix(vec3(0.0, 0.02, 0.025), vec3(0.03, 0.12, 0.11), fbm(u * 3.0 + uTime * 0.3));
    col = mix(col, vec3(0.0), bars);
  } else if (s < 3.5){
    col = mix(vec3(0.035, 0.06, 0.065), vec3(0.02, 0.035, 0.04), bars);
    col *= 0.8 + 0.4 * step(0.5, fract(u.y * 4.0));
  } else if (s < 4.5){
    col = mix(vec3(1.0, 0.85, 0.5), vec3(1.0, 0.98, 0.9), smoothstep(0.7, 0.0, abs(u.y - 0.5) * 2.0));
    col = mix(col, vec3(0.2, 0.12, 0.05), frame * 0.8);
    glow = 1.0;
  } else if (s < 5.5){
    col = mix(vec3(0.05, 0.09, 0.1), vec3(0.1, 0.17, 0.18), u.y);
    col = mix(col, vec3(0.02), frame);
  } else if (s > 7.5){ // embers: dark glass, a low red glow of coals in the bottom that breathes
    float br = 0.6 + 0.4 * sin(uTime * (1.6 + vSeed) + vSeed * 30.0);
    col = mix(vec3(0.05, 0.07, 0.075), vec3(0.08, 0.1, 0.1), u.y);
    col = mix(col, vec3(0.85, 0.22, 0.05) * br, smoothstep(0.45, 0.0, u.y) * 0.85);
    col = mix(col, vec3(0.02), frame);
    glow = 0.6;
  } else if (s > 6.5){ // dim-only: a small, cool, pale flame (no Lit core)
    float fl = 0.85 + 0.15 * sin(uTime * 9.0 + vSeed * 20.0);
    col = mix(vec3(0.12, 0.2, 0.24), vec3(0.62, 0.82, 0.92) * fl, smoothstep(0.42, 0.0, length((u - vec2(0.5, 0.38)) * vec2(1.6, 1.0))));
    col = mix(col, vec3(0.05, 0.07, 0.08), frame * 0.8);
    glow = 1.0;
  } else {
    col = vec3(0.07, 0.045, 0.03) * (0.8 + 0.3 * step(0.5, fract(u.x * 3.0)));
    float ring, ringP, recl, ringCut;
    float lvl = lightField(vW.xz, max(0.0, vW.y - 0.4), false, 0.0, ring, ringP, recl, ringCut);
    if (lvl > 0.5) col *= 1.0 + lvl * 0.9;
  }
  // lit glass reads through the fog (landmarks); a savable dark window keeps a cold glint at half fog
  float lvlFog = glow > 0.25 ? 2.5 : 0.0; // art3: faint warm windows are landmarks too
  col = applyFogR(col, vW, lvlFog, s < 0.5 ? 0.5 : 0.0);
  gl_FragColor = vec4(col, 1.0);
}`;

// PTR flag 'pbr': the same states as GLASS_FRAG, but real glass. Panes are smooth and dark, so the game's lights glint
// in them and the sky reflects at grazing angles; frames, bars, boards and doors are painted timber lit like the walls;
// lit panes, flames and embers are emissive (HDR, so bloom picks them up) on top.
const GLASS_VERT_PBR = /* glsl */`
attribute float aState; attribute float aSeed;
varying vec3 vW; varying vec3 vN; varying vec2 vUv; varying float vState; varying float vSeed;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv; vState = aState; vSeed = aSeed;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const GLASS_FRAG_PBR = COMMON + PBRL + /* glsl */`
varying vec3 vW; varying vec3 vN; varying vec2 vUv; varying float vState; varying float vSeed;
void main(){
  float s = floor(vState + 0.5);
  vec2 u = fract(vUv);
  float pane = floor(vUv.x);
  float hp = hash12(vec2(pane * 1.7 + 0.3, vSeed * 97.0));
  float frame = step(u.x, 0.08) + step(0.92, u.x) + step(u.y, 0.07) + step(0.93, u.y);
  float mull = step(abs(u.x - 0.5), 0.035) + step(abs(u.y - 0.55), 0.03);
  float bars = clamp(frame + mull, 0.0, 1.0);
  vec3 N = normalize(vN); if (dot(N, uCam - vW) < 0.0) N = -N;
  float ring, ringP, recl, ringCut;
  float lvl = lightField(vW.xz, max(0.0, vW.y - 0.4) * 1.6, false, 0.0, ring, ringP, recl, ringCut);
  // surface: x albedo (linear), rough, how much is pane (smooth glass) vs timber
  vec3 wood = linC(vec3(0.16, 0.10, 0.06));
  vec3 glassAlb = vec3(0.015, 0.02, 0.022);
  vec3 alb = glassAlb; float rough = 0.06; float metal = 0.0;
  vec3 emit = vec3(0.0);
  float wn = 0.85 + 0.3 * hash12(floor(vW.xz * 3.0) + pane); // timber tone variation
  if (s < 0.5 && pane > 0.5 && hp < 0.75){            // savable house, someone home: warm light behind drawn curtains
    float fl = 0.88 + 0.12 * sin(uTime * (1.1 + hp * 3.0) + pane * 7.0);
    float glow = smoothstep(0.75, 0.0, length((u - vec2(0.5, 0.3)) * vec2(1.3, 1.0))) * mix(0.45, 1.0, step(abs(u.x - 0.5), 0.3));
    emit = linC(vec3(0.62, 0.36, 0.12)) * fl * (0.15 + 1.1 * glow);
  } else if (s < 0.5){                                 // dark, waiting: black glass with a faint cold depth
    emit = linC(vec3(0.03, 0.07, 0.08)) * 0.4;
  } else if (s < 1.5){                                 // saved: a warm lit room
    float fl = (0.9 + 0.1 * sin(uTime * (3.0 + vSeed * 4.0) + vSeed * 40.0 + pane)) * (0.82 + 0.3 * hp);
    vec3 c = mix(cWin * fl, vec3(1.0, 0.93, 0.7), smoothstep(0.6, 0.0, length(u - vec2(0.5, 0.35))) * 0.6);
    // a room behind the glass: brighter toward the lamp-lit middle, falling off to the sill and the corners
    float room = mix(0.45, 1.0, smoothstep(0.75, 0.05, length((u - vec2(0.5, 0.42)) * vec2(1.2, 1.0))));
    emit = linC(c) * 1.35 * room;
  } else if (s < 2.5){                                 // lost: murk swirling behind the glass
    emit = linC(mix(vec3(0.0, 0.02, 0.025), vec3(0.03, 0.12, 0.11), fbm(u * 3.0 + uTime * 0.3))) * 1.5;
  } else if (s < 3.5){                                 // boarded: planks over the window
    alb = wood * 0.8 * (0.8 + 0.4 * step(0.5, fract(u.y * 4.0))); rough = 0.8; bars = 0.0;
  } else if (s < 4.5){                                 // a lit lamp
    emit = linC(mix(vec3(1.0, 0.85, 0.5), vec3(1.0, 0.98, 0.9), smoothstep(0.7, 0.0, abs(u.y - 0.5) * 2.0))) * 4.0;
    bars = frame * 0.8;
  } else if (s < 5.5){                                 // a dead lamp: cold glass
    bars = frame;
  } else if (s > 7.5){                                 // embers glowing in the bottom of a burned-out lamp
    float br = 0.6 + 0.4 * sin(uTime * (1.6 + vSeed) + vSeed * 30.0);
    emit = linC(vec3(0.85, 0.22, 0.05)) * br * smoothstep(0.45, 0.0, u.y) * 2.5;
    bars = frame;
  } else if (s > 6.5){                                 // dim-only: a small cool flame
    float fl = 0.85 + 0.15 * sin(uTime * 9.0 + vSeed * 20.0);
    emit = linC(vec3(0.62, 0.82, 0.92)) * fl * smoothstep(0.42, 0.0, length((u - vec2(0.5, 0.38)) * vec2(1.6, 1.0))) * 2.5;
    bars = frame * 0.8;
  } else {                                             // a door: painted timber planks
    alb = linC(vec3(0.09, 0.055, 0.035)) * (0.8 + 0.3 * step(0.5, fract(u.x * 3.0))); rough = 0.7; bars = 0.0;
  }
  // frames and glazing bars are timber, and cover the pane's light
  alb = mix(alb, wood * wn, bars); rough = mix(rough, 0.75, bars); emit *= 1.0 - bars;
  vec3 col = lfTone(lfShade(vW, N, alb, rough, metal, lvl) * uExpo + emit);
  // lit glass reads through the fog (landmarks); a savable dark window keeps a cold glint at half fog
  float lvlFog = max(max(emit.r, emit.g), emit.b) > 0.2 ? 2.5 : lvl;
  col = lfFog(col, vW, lvlFog, s < 0.5 ? 0.5 : recl);
  gl_FragColor = vec4(col, 1.0);
}`;

// PTR flag 'pbr': a Murk body lit by the real lights (soot-dark, a little sheen), with the readability cues kept as
// rim light: cold teal in Dark / Dim so silhouettes read against the smog, amber in Lit, white-hot in Blazing.
const MURK_BODY_PBR = /* glsl */`
vec3 murkBody(vec3 P, vec3 N, vec3 vcol, float lvl, float recl, float eye, out float rim){
  vec3 V = normalize(uCam - P);
  if (dot(N, V) < 0.0) N = -N;
  rim = 1.0 - abs(dot(N, V));
  vec3 alb = linC(vcol * 0.45) * (1.0 - 0.75 * eye);   // soot-dark albedo
  vec3 col = lfShade(P, N, alb, 0.7, 0.0, lvl) * uExpo;
  float r1 = smoothstep(0.55, 0.8, rim);
  if (lvl > 2.5) col += linC(cBlaze) * smoothstep(0.5, 0.7, rim) * 0.9;
  else if (lvl > 1.5) col += linC(cLit * 0.7) * r1 * 0.45;
  else col += linC(vec3(0.184, 0.431, 0.4)) * smoothstep(0.65, 0.85, rim) * 0.55 * (1.0 - eye);
  col = lfTone(col);
  return mix(col, lfFog(col, P, lvl, recl), 0.92);
}
`;
const ENEMY_FRAG_PBR = COMMON + PBRL + MURK_BODY_PBR + /* glsl */`
uniform vec3 uGlowCol; uniform float uFlashE; uniform float uLvl; uniform float uAlpha; uniform float uHot; uniform float uRecl; uniform float uEye;
varying vec3 vW; varying vec3 vC; varying float vG; varying vec3 vN;
void main(){
  float rim;
  vec3 body = murkBody(vW, normalize(vN), vC, uLvl, uRecl, uEye, rim);
  vec3 glowC = linC(uGlowCol) * (1.0 + uHot + uEye * 0.6) * 1.8;
  glowC = mix(glowC, lfFog(glowC, vW, uLvl, 0.0), 0.12);
  vec3 col = mix(body, glowC, vG);
  col = mix(col, vec3(2.2, 2.0, 1.6), uFlashE * max(step(0.55, rim), vG));
  if (uAlpha < 1.0 && hash12(gl_FragCoord.xy) > uAlpha) discard;
  gl_FragColor = vec4(col, 1.0);
}`;

const ENEMY_VERT = /* glsl */`
attribute float aGlow;
varying vec3 vW; varying vec3 vC; varying float vG; varying vec3 vN;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vC = color; vG = aGlow; vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const ENEMY_FRAG = COMMON + /* glsl */`
uniform vec3 uGlowCol; uniform float uFlashE; uniform float uLvl; uniform float uAlpha; uniform float uHot; uniform float uRecl; uniform float uEye;
varying vec3 vW; varying vec3 vC; varying float vG; varying vec3 vN;
void main(){
  vec3 body = vC * (0.6 + 0.3 * uLvl) * (1.0 - 0.75 * uEye);
  // amber rim when standing in light: flat cut-out look
  float rim = 1.0 - abs(dot(vN, normalize(uCam - vW)));
  if (uLvl > 1.5) body = mix(body, cLit * 0.7, step(0.62, rim) * 0.8);
  if (uLvl > 2.5) body = mix(body, cBlaze, step(0.55, rim));
  // cold teal rim in Dark/Dim so silhouettes read against the smog
  if (uLvl < 1.5) body = mix(body, vec3(0.184, 0.431, 0.4), step(0.7, rim) * 0.6 * (1.0 - uEye));
  // v8: the body sinks into the fog like the ground; glowing parts (eyes, weak points, wind-up slashes) and attack
  // tells (the hit/tell flash) are drawn over it, so telegraphs always read
  body = mix(body, applyFogR(body, vW, uLvl, uRecl), 0.92);
  vec3 glowC = uGlowCol * (1.0 + uHot + uEye * 0.6);
  glowC = mix(glowC, applyFog(glowC, vW, uLvl), 0.12);
  vec3 col = mix(body, glowC, vG);
  // hit flash only on the rim and glow parts: the body stays a dark cut-out
  col = mix(col, vec3(1.0, 0.95, 0.8), uFlashE * max(step(0.55, rim), vG));
  if (uAlpha < 1.0 && hash12(gl_FragCoord.xy) > uAlpha) discard;
  gl_FragColor = vec4(col, 1.0);
}`;

const TIDE_VERT = /* glsl */`
varying vec2 vUv; varying vec3 vW;
void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const TIDE_FRAG = COMMON + /* glsl */`
uniform float uLayer; uniform float uOpacity;
varying vec2 vUv; varying vec3 vW;
void main(){
  vec2 u = vUv;
  float t = uTime * (0.9 + uLayer * 0.25);
  vec2 q = vec2(u.x * 5.0 + uLayer * 3.1, u.y * 2.2 - t * 0.22);
  float w = fbm(q + vec2(t * 0.05, 0.0));
  float n = fbm(q * 1.3 + w * 2.2 + vec2(-t * 0.08, t * 0.1));
  float top = 0.55 + 0.4 * n - uLayer * 0.04;
  float a = smoothstep(top + 0.02, top - 0.12, u.y);
  a *= smoothstep(0.0, 0.08, u.x) * smoothstep(1.0, 0.92, u.x);
  float n2 = fbm(q * 2.7 - w * 1.4 + vec2(t * 0.12, -t * 0.05));
  float tone = floor((n * 0.75 + n2 * 0.5 + (1.0 - u.y) * 0.15) * 4.0) / 4.0;
  vec3 col = mix(vec3(0.006, 0.02, 0.024), vec3(0.05, 0.15, 0.15), clamp(tone - 0.25, 0.0, 1.0));
  // billow edges catch a sickly teal: flat graphic lobes
  float lobe = smoothstep(0.05, 0.0, abs(fract((n * 0.75 + n2 * 0.5) * 4.0) - 0.02));
  col = mix(col, vec3(0.12, 0.32, 0.3), lobe * 0.6 * (1.0 - u.y * 0.5));
  col = mix(col, vec3(0.22, 0.52, 0.47), smoothstep(0.06, 0.0, abs(u.y - top + 0.03)) * 0.75);
  // eyes: rare pairs of cold points that blink, deep inside the wall (front layers only)
  if (uLayer < 2.5 && a > 0.8) {
    vec2 cell = vec2(u.x * 14.0, u.y * 6.0 + uLayer * 0.37);
    vec2 id = floor(cell);
    float h = hash12(id + uLayer * 17.0);
    if (h > 0.93) {
      vec2 p = (fract(cell) - 0.5) * vec2(4.0, 3.0) - vec2((h - 0.965) * 20.0, 0.0);
      float d = min(length(p - vec2(-0.26, 0.0)), length(p - vec2(0.26, 0.0)));
      float open = step(0.15, fract(uTime * 0.3 + h * 7.0));
      col = mix(col, vec3(0.56, 0.97, 0.89), step(d, 0.13) * open);
    }
  }
  float d = length(vW - uCam);
  col = mix(col, uFogCol * 0.5, clamp(d * 0.006, 0.0, 0.4));
  gl_FragColor = vec4(col, a * uOpacity);
}`;

const POINTS_VERT = /* glsl */`
attribute float aSize; attribute vec4 aColor;
varying vec4 vC;
uniform float uScale;
void main(){
  vC = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.2, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const POINTS_FRAG = /* glsl */`
varying vec4 vC; uniform float uSoft;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  float a = uSoft > 0.5 ? pow(max(0.0, 1.0 - r), 1.6) : (1.0 - smoothstep(0.75, 1.0, r));
  if (a <= 0.01) discard;
  gl_FragColor = vec4(vC.rgb, vC.a * a);
}`;

const BEAM_VERT = /* glsl */`
varying vec2 vUv; varying vec3 vNv; varying vec3 vPv;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vPv = mv.xyz; vNv = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`;
const BEAM_FRAG = /* glsl */`
uniform float uOn; uniform float uTimeB; uniform float uHeat; uniform float uInner;
varying vec2 vUv; varying vec3 vNv; varying vec3 vPv;
void main(){
  float along = 1.0 - vUv.y; // 1 at lantern, 0 at far end
  // (guarded: at the cone's tip vPv can be zero and along can dip below 0, and NaN there blacked out the screen under bloom)
  float face = abs(dot(normalize(vNv + 1e-6), normalize(-vPv + 1e-6)));
  // visible from the apex too (seen from inside the cone the faces are edge-on)
  float a = pow(clamp(along, 0.0, 1.0), 1.5) * mix(0.25, 1.0, face) * smoothstep(1.0, 0.85, along);
  float streak = 0.75 + 0.25 * sin(vUv.x * 60.0 + uTimeB * 9.0);
  vec3 col = uInner > 0.5 ? vec3(1.0, 0.957, 0.839) : mix(vec3(1.0, 0.62, 0.22), vec3(1.0, 0.95, 0.78), along);
  col = mix(col, vec3(1.0, 0.478, 0.227), uHeat * uHeat * 0.75);
  gl_FragColor = vec4(col * streak, a * (uInner > 0.5 ? 0.6 : 0.4) * uOn);
}`;

export function groundMaterial() {
  return new THREE.ShaderMaterial({ uniforms: U, vertexShader: WORLD_VERT, fragmentShader: legacy(GROUND_FRAG) });
}
export function wallMaterial() {
  return new THREE.ShaderMaterial({ uniforms: U, vertexShader: WORLD_VERT, fragmentShader: legacy(WALL_FRAG) });
}
export function glassMaterial() {
  if (flag('pbr')) return new THREE.ShaderMaterial({ uniforms: U, vertexShader: GLASS_VERT_PBR, fragmentShader: GLASS_FRAG_PBR });
  return new THREE.ShaderMaterial({ uniforms: U, vertexShader: GLASS_VERT, fragmentShader: legacy(GLASS_FRAG) });
}
export function enemyMaterial(glowHex) {
  const own = {
    uGlowCol: { value: new THREE.Color(glowHex) }, uFlashE: { value: 0 }, uLvl: { value: 0 }, uAlpha: { value: 1 }, uHot: { value: 0 },
    uRecl: { value: 0 }, uEye: { value: 0 },
  };
  return new THREE.ShaderMaterial({ uniforms: { ...U, ...own }, vertexShader: ENEMY_VERT, fragmentShader: flag('pbr') ? ENEMY_FRAG_PBR : legacy(ENEMY_FRAG), vertexColors: true });
}
export function tideMaterial(layer, opacity) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uLayer: { value: layer }, uOpacity: { value: opacity } },
    vertexShader: TIDE_VERT, fragmentShader: legacy(TIDE_FRAG), transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}
export function pointsMaterial(additive, soft = true) {
  return new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 300 }, uSoft: { value: soft ? 1 : 0 } },
    vertexShader: POINTS_VERT, fragmentShader: legacy(POINTS_FRAG), transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}
export function beamMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uOn: { value: 0 }, uTimeB: U.uTime, uHeat: { value: 0 }, uInner: { value: 0 } },
    vertexShader: BEAM_VERT, fragmentShader: legacy(BEAM_FRAG), transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

// v8 READABLE OIL: a slim curved gauge (the viewmodel lantern's, and the arc over a teammate's head). A flat ring sector
// in the mesh's xy plane; uv.x runs along the arc (0 = empty end .. 1 = full end), uv.y across it.
// uFill: oil share; uTick: two tick positions (relight cost, light-refill cap); uMode: 0 steady, 1 refilling, 2 draining,
// 3 low; uAlpha: fade; uCol: fill colour.
const GAUGE_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const GAUGE_FRAG = /* glsl */`
uniform float uFill; uniform vec2 uTick; uniform float uMode; uniform float uAlpha; uniform vec3 uCol; uniform float uT; uniform float uPulse;
varying vec2 vUv;
void main(){
  float x = vUv.x, y = vUv.y;
  float edge = smoothstep(0.0, 0.04, y) * smoothstep(1.0, 0.96, y);   // v8.16: a crisper edge (it sits on a dark plate now)
  float rim = 1.0 - smoothstep(0.0, 0.22, min(y, 1.0 - y));          // a dark outline so it reads on bright ground
  vec3 track = vec3(0.05, 0.035, 0.02);
  float on = step(x, uFill);
  // v8.16: a deeper, more saturated fill (uCol squared: amber -> orange amber) with a pale core line, so it doesn't match
  // pale Blazing ground (teammates' arcs keep their class colour the same way)
  vec3 c = mix(uCol * uCol * 1.05, mix(uCol, vec3(1.0), 0.55), smoothstep(0.32, 0.0, abs(y - 0.5)));
  if (uMode > 2.5) c = mix(vec3(1.0, 0.25, 0.08), vec3(1.0, 0.7, 0.4), 0.5 + 0.5 * sin(uT * 10.0));   // low: hot, pulsing
  else if (uMode > 1.5) c = mix(c, vec3(0.6, 0.95, 0.88), 0.2 + 0.12 * sin(uT * 6.0));              // draining: cooled
  // refilling: a bright band climbing toward the fill line
  float band = uMode > 0.5 && uMode < 1.5 ? smoothstep(0.08, 0.0, abs(fract(x * 3.0 - uT * 1.2) - 0.5) - 0.38) : 0.0;
  c += vec3(0.5, 0.4, 0.25) * band * on;
  float lead = smoothstep(0.025, 0.0, abs(x - uFill)) * (uMode > 1.5 ? 1.0 : 0.6);
  // v8.13 critical oil (uPulse, beating with the heartbeat): the empty track glows ember red and the fill burns red-white
  track = mix(track, vec3(0.5, 0.04, 0.0), uPulse * 0.85);
  c = mix(c, vec3(1.0, 0.18 + 0.5 * uPulse, 0.06 + 0.3 * uPulse), uPulse > 0.0 ? 0.7 : 0.0);
  vec3 col = mix(track, c, on);
  col = mix(col, vec3(1.0, 0.97, 0.88), lead * 0.85);
  col = mix(col, vec3(0.02, 0.012, 0.0), rim * 0.85);
  float tick = max(smoothstep(0.014, 0.0, abs(x - uTick.x)), smoothstep(0.014, 0.0, abs(x - uTick.y)));
  col = mix(col, vec3(1.0, 0.96, 0.86), tick * 0.95);
  float a = (mix(0.9, 1.0, on) * edge + tick * 0.7 * (1.0 - edge)) * uAlpha;   // v8.16: the empty track 0.72 -> 0.9
  gl_FragColor = vec4(col, a);
}`;
export function gaugeMaterial(col = 0xffc35a) {
  return new THREE.ShaderMaterial({
    uniforms: { uFill: { value: 1 }, uTick: { value: new THREE.Vector2(0.2, 0.5) }, uMode: { value: 0 }, uAlpha: { value: 0 }, uPulse: { value: 0 },
      uCol: { value: new THREE.Color(col) }, uT: U.uTime },
    vertexShader: GAUGE_VERT, fragmentShader: legacy(GAUGE_FRAG), transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
}
// v8.16 (#36: "the oil bar blends in with the Blazing light on the ground"): a dark plate behind the gauge, a little wider
// than it with soft ends, so the gauge reads on bright Blazing ground as well as in the dark. uAlpha follows the gauge's.
const GAUGE_PLATE_FRAG = /* glsl */`
uniform float uAlpha;
varying vec2 vUv;
void main(){
  float e = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y) * smoothstep(0.0, 0.04, vUv.x) * smoothstep(1.0, 0.96, vUv.x);
  gl_FragColor = vec4(0.03, 0.018, 0.01, 0.9 * e * min(1.0, uAlpha * 1.25));
}`;
export function gaugePlateMaterial() {
  return new THREE.ShaderMaterial({ uniforms: { uAlpha: { value: 0 } }, vertexShader: GAUGE_VERT, fragmentShader: GAUGE_PLATE_FRAG,
    transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
}
// a ring sector a0..a1 (radians, counter-clockwise in xy) between radii r0 and r1, uv.x along the arc from a0 to a1
export function arcGeometry(r0, r1, a0, a1, seg = 40) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, a = a0 + (a1 - a0) * t, c = Math.cos(a), s = Math.sin(a);
    pos.push(c * r0, s * r0, 0, c * r1, s * r1, 0); uv.push(t, 0, t, 1);
    if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// ================================================================================================================
// v9 MODELS (rig.js, avatarModels.js, enemyModels.js): a rigid "bone id" rig without skinning. Every vertex carries
// aRig = (bone index, smoke wobble weight, free parameter). The vertex shader multiplies it by uBones[bone] (a pose
// built on the CPU, hierarchy included), so one creature or one avatar body stays ONE draw. Nothing above changes.
// aGlow codes (enemies): 0 body, 1 glow (uGlowCol), 2.0-2.9 watcher eye pair k (lit by uEye, blinks staggered),
// 3..10 glow slot k-3 (uSlot[k-3]: rgb, strength), 11 "crawl" glow (lit where the aRig.z param < uCrawl.x).
// aGlow codes (allies): 0 body (lit by its own lantern), 1 lantern glass/flame (uGlass), 2 class trim (unfogged),
// 3 second glow (uGlow2), 4 Murk tendril (teal-black smoke, shown by uDown).
// ================================================================================================================
export const RIG_BONES = 16;
const RIG_VERT = /* glsl */`
#define NB ${RIG_BONES}
attribute float aGlow; attribute vec3 aRig;
uniform mat4 uBones[NB];
uniform float uWob; uniform float uTime; uniform float uSeedR;
varying vec3 vW; varying vec3 vC; varying float vG; varying vec3 vN; varying vec3 vL; varying float vP;
void main(){
  mat4 B = uBones[int(aRig.x + 0.5)];
  vec3 p = position;
  if (aRig.y > 0.0) { // smoke ribbons / tails: a slow noisy wave, stronger toward the tip (weight in aRig.y)
    float ph = uTime * 3.1 + position.y * 3.7 + position.x * 2.3 + position.z * 1.9 + uSeedR * 6.28;
    float a = aRig.y * uWob;
    p += vec3(sin(ph) * 0.07, sin(ph * 1.3 + 0.7) * 0.025, cos(ph * 0.83 + 1.7) * 0.07) * a;
  }
  vec4 w = modelMatrix * (B * vec4(p, 1.0));
  vW = w.xyz; vC = color; vG = aGlow; vL = position; vP = aRig.z;
  vN = normalize(mat3(modelMatrix) * (mat3(B) * normal));
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const RIG_ENEMY_FRAG = COMMON + /* glsl */`
uniform vec3 uGlowCol; uniform float uFlashE; uniform float uLvl; uniform float uAlpha; uniform float uHot; uniform float uRecl; uniform float uEye;
uniform vec4 uSlot[8]; uniform vec4 uCrawl; uniform float uErode; uniform float uSeedR; uniform float uCool;
varying vec3 vW; varying vec3 vC; varying float vG; varying vec3 vN; varying vec3 vL; varying float vP;
void main(){
  vec3 N = normalize(vN);
  float rim = 1.0 - abs(dot(N, normalize(uCam - vW)));
  vec3 body = vC * (0.6 + 0.3 * uLvl) * (1.0 - 0.75 * uEye);
  if (uLvl > 1.5) body = mix(body, cLit * 0.7, step(0.62, rim) * 0.8);
  if (uLvl > 2.5) body = mix(body, cBlaze, step(0.55, rim));
  if (uLvl < 1.5) body = mix(body, vec3(0.184, 0.431, 0.4), step(0.7, rim) * 0.6 * (1.0 - uEye));
  body = mix(body, applyFogR(body, vW, uLvl, uRecl), 0.92);
  // which glow, how strong
  float g = 0.0; vec3 gc = uGlowCol * (1.0 + uHot + uEye * 0.6);
  float code = vG;
  if (code > 0.5 && code < 1.5) g = 1.0;
  else if (code >= 1.5 && code < 2.95) {
    float k = (code - 2.0) * 10.0;
    float blink = step(0.94, sin(uTime * (0.55 + 0.17 * k) + k * 2.3 + uSeedR * 20.0));
    g = clamp(uEye, 0.0, 1.0) * (1.0 - blink); gc = uGlowCol * (1.2 + 0.2 * k);
  } else if (code >= 2.95 && code < 10.95) {
    vec4 S = uSlot[int(code - 3.0 + 0.5)];
    gc = S.rgb * max(1.0, S.a); g = clamp(S.a, 0.0, 1.0);
  } else if (code >= 10.95) {
    float e = uCrawl.x;
    g = 1.0 - smoothstep(e - 0.03, e + 0.03, vP);
    gc = uCrawl.yzw * (1.0 + 1.6 * (1.0 - smoothstep(0.0, 0.1, abs(vP - e))));
  }
  gc = mix(gc, vec3(0.32, 0.3, 0.28) * (0.6 + 0.3 * uLvl), uCool * step(code, 1.5)); // death: the main glow cools to ash
  gc = mix(gc, applyFog(gc, vW, uLvl), 0.12);
  vec3 col = mix(body, gc, g);
  // Blazing: the body's edges erode and smoke off (noise discard with a hot edge)
  if (uErode > 0.0 && g < 0.5) {
    float n = vnoise(vL.xy * 7.0 + vec2(uTime * 1.7, -uTime * 2.3) + uSeedR * 13.0) * 0.6 + vnoise(vL.zy * 13.0 - uTime * 2.0) * 0.4;
    float th = uErode * (0.2 + 0.8 * rim);
    if (n < th) discard;
    if (n < th + 0.07) col = cBlaze;
  }
  col = mix(col, vec3(1.0, 0.95, 0.8), uFlashE * max(step(0.55, rim), g));
  if (uAlpha < 1.0 && hash12(gl_FragCoord.xy) > uAlpha) discard;
  gl_FragColor = vec4(col, 1.0);
}`;
const RIG_ENEMY_FRAG_PBR = COMMON + PBRL + MURK_BODY_PBR + /* glsl */`
uniform vec3 uGlowCol; uniform float uFlashE; uniform float uLvl; uniform float uAlpha; uniform float uHot; uniform float uRecl; uniform float uEye;
uniform vec4 uSlot[8]; uniform vec4 uCrawl; uniform float uErode; uniform float uSeedR; uniform float uCool;
varying vec3 vW; varying vec3 vC; varying float vG; varying vec3 vN; varying vec3 vL; varying float vP;
void main(){
  float rim;
  vec3 body = murkBody(vW, normalize(vN), vC, uLvl, uRecl, uEye, rim);
  float g = 0.0; vec3 gc = uGlowCol * (1.0 + uHot + uEye * 0.6);
  float code = vG;
  if (code > 0.5 && code < 1.5) g = 1.0;
  else if (code >= 1.5 && code < 2.95) {
    float k = (code - 2.0) * 10.0;
    float blink = step(0.94, sin(uTime * (0.55 + 0.17 * k) + k * 2.3 + uSeedR * 20.0));
    g = clamp(uEye, 0.0, 1.0) * (1.0 - blink); gc = uGlowCol * (1.2 + 0.2 * k);
  } else if (code >= 2.95 && code < 10.95) {
    vec4 S = uSlot[int(code - 3.0 + 0.5)];
    gc = S.rgb * max(1.0, S.a); g = clamp(S.a, 0.0, 1.0);
  } else if (code >= 10.95) {
    float e = uCrawl.x;
    g = 1.0 - smoothstep(e - 0.03, e + 0.03, vP);
    gc = uCrawl.yzw * (1.0 + 1.6 * (1.0 - smoothstep(0.0, 0.1, abs(vP - e))));
  }
  gc = mix(gc, vec3(0.32, 0.3, 0.28) * (0.6 + 0.3 * uLvl), uCool * step(code, 1.5));
  gc = linC(gc) * 1.8;                                  // glowing parts are emissive: bloom picks them up
  gc = mix(gc, lfFog(gc, vW, uLvl, 0.0), 0.12);
  vec3 col = mix(body, gc, g);
  if (uErode > 0.0 && g < 0.5) {
    float n = vnoise(vL.xy * 7.0 + vec2(uTime * 1.7, -uTime * 2.3) + uSeedR * 13.0) * 0.6 + vnoise(vL.zy * 13.0 - uTime * 2.0) * 0.4;
    float th = uErode * (0.2 + 0.8 * rim);
    if (n < th) discard;
    if (n < th + 0.07) col = linC(cBlaze) * 2.5;
  }
  col = mix(col, vec3(2.2, 2.0, 1.6), uFlashE * max(step(0.55, rim), g));
  if (uAlpha < 1.0 && hash12(gl_FragCoord.xy) > uAlpha) discard;
  gl_FragColor = vec4(col, 1.0);
}`;
const ALLY_FRAG = COMMON + /* glsl */`
uniform vec3 uClassCol; uniform vec3 uLampPos; uniform float uLampK; uniform vec3 uGlass; uniform vec3 uGlow2;
uniform float uLvl; uniform float uRecl; uniform float uFlashE; uniform float uAlpha; uniform float uDown;
varying vec3 vW; varying vec3 vC; varying float vG; varying vec3 vN; varying vec3 vL; varying float vP;
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(uCam - vW);
  if (dot(N, V) < 0.0) N = -N;                       // double-sided parts (coat tails, cape) light from the seen side
  float rim = 1.0 - dot(N, V);
  // lit by its own lantern: a fake point light, posterised into flat bands like the ground
  vec3 Ld = uLampPos - vW; float d = length(Ld);
  float att = clamp(1.0 - d / 2.6, 0.0, 1.0); att *= att;
  float ndl = max(0.0, dot(N, Ld / max(d, 1e-3))) * 0.75 + 0.25;
  float lamp = floor(att * ndl * uLampK * 4.0 + 0.35) / 4.0;
  vec3 col = vC * (0.62 + 0.3 * uLvl);
  col += vC * uClassCol * lamp * 2.6 + uClassCol * lamp * 0.1;
  if (uLvl > 1.5) col += vC * cLit * 0.55 * step(0.35, N.y);  // world light from above when standing in Lit
  if (uLvl > 2.5) col = mix(col, cBlaze * 0.8, step(0.6, rim) * 0.6);
  // a warm rim in the class colour: reads against the teal smog (never teal itself)
  col = mix(col, uClassCol * 0.8, step(0.8, rim) * 0.7);
  col = mix(col, applyFogR(col, vW, max(uLvl, 1.0), uRecl), 0.8);
  float code = vG;
  if (code > 0.5 && code < 1.5) col = mix(uGlass, applyFog(uGlass, vW, 2.5), 0.08);
  else if (code > 1.5 && code < 2.5) col = mix(uClassCol * 0.95, applyFog(uClassCol * 0.95, vW, 2.0), 0.3);
  else if (code > 2.5 && code < 3.5) col = mix(uGlow2, applyFog(uGlow2, vW, 2.5), 0.1);
  else if (code > 3.5) {
    vec3 t = mix(vec3(0.015, 0.045, 0.05), vec3(0.17, 0.42, 0.39), step(0.55, rim));
    col = applyFogR(t, vW, 0.0, 0.0);
    if (hash12(gl_FragCoord.xy + 3.1) > uDown * (1.0 - smoothstep(0.6, 1.0, vP))) discard;
  }
  col = mix(col, vec3(1.0, 0.45, 0.25), uFlashE * step(0.5, rim));
  if (uAlpha < 1.0 && hash12(gl_FragCoord.xy) > uAlpha) discard;
  gl_FragColor = vec4(col, 1.0);
}`;
function boneArray() { const a = []; for (let i = 0; i < RIG_BONES; i++) a.push(new THREE.Matrix4()); return a; }
// a rigged Murk body: the enemy look (soot cut-out, teal rim in Dark, amber in Lit, eroding in Blazing) + glow slots
export function rigEnemyMaterial(glowHex, bones = boneArray()) {
  const own = {
    uGlowCol: { value: new THREE.Color(glowHex) }, uFlashE: { value: 0 }, uLvl: { value: 0 }, uAlpha: { value: 1 }, uHot: { value: 0 },
    uRecl: { value: 0 }, uEye: { value: 0 }, uBones: { value: bones }, uWob: { value: 1 }, uSeedR: { value: Math.random() },
    uSlot: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) }, uCrawl: { value: new THREE.Vector4(0, 1, 1, 1) },
    uErode: { value: 0 }, uCool: { value: 0 },
  };
  return new THREE.ShaderMaterial({ uniforms: { ...U, ...own }, vertexShader: RIG_VERT, fragmentShader: flag('pbr') ? RIG_ENEMY_FRAG_PBR : legacy(RIG_ENEMY_FRAG), vertexColors: true, side: THREE.DoubleSide });
}
// a rigged lamplighter body: lit by its own lantern (uLampPos, world space), class-colour rim, fogs like the world
export function allyMaterial(classHex, bones = boneArray()) {
  const c = new THREE.Color(classHex);
  const own = {
    uClassCol: { value: c }, uLampPos: { value: new THREE.Vector3() }, uLampK: { value: 1 }, uGlass: { value: c.clone() },
    uGlow2: { value: c.clone() }, uLvl: { value: 0 }, uRecl: { value: 0 }, uFlashE: { value: 0 }, uAlpha: { value: 1 }, uDown: { value: 0 },
    uBones: { value: bones }, uWob: { value: 1 }, uSeedR: { value: Math.random() },
  };
  return new THREE.ShaderMaterial({ uniforms: { ...U, ...own }, vertexShader: RIG_VERT, fragmentShader: legacy(ALLY_FRAG), vertexColors: true, side: THREE.DoubleSide });
}
// a teammate's beam seen from outside: the viewmodel beam's soft cone, tinted by the class colour
const ALLY_BEAM_FRAG = /* glsl */`
uniform float uOn; uniform float uTimeB; uniform vec3 uTint; uniform float uInner;
varying vec2 vUv; varying vec3 vNv; varying vec3 vPv;
void main(){
  float along = 1.0 - vUv.y;
  float face = abs(dot(normalize(vNv + 1e-6), normalize(-vPv + 1e-6)));
  float a = pow(clamp(along, 0.0, 1.0), 1.3) * mix(0.35, 1.0, face * face) * smoothstep(1.0, 0.9, along);
  float streak = 0.8 + 0.2 * sin(vUv.x * 50.0 + uTimeB * 7.0);
  vec3 col = mix(mix(uTint, vec3(1.0, 0.86, 0.7), 0.4), mix(uTint, vec3(1.0, 0.97, 0.9), 0.65), along * along);
  gl_FragColor = vec4(col * streak, a * (uInner > 0.5 ? 0.6 : 0.5) * uOn);
}`;
export function allyBeamMaterial(classHex) {
  return new THREE.ShaderMaterial({
    uniforms: { uOn: { value: 0 }, uTimeB: U.uTime, uTint: { value: new THREE.Color(classHex) }, uInner: { value: 0 } },
    vertexShader: BEAM_VERT, fragmentShader: legacy(ALLY_BEAM_FRAG), transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}
// ground decals in the class colour: 0 = the beam's pool of light (an ellipse, flat bands), 1 = revive ring (progress arc)
const DECAL_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const DECAL_FRAG = /* glsl */`
uniform vec3 uCol; uniform float uA; uniform float uMode; uniform float uProg; uniform float uT;
varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 q = vUv * 2.0 - 1.0; float r = length(q);
  float a;
  if (uMode < 0.5) {
    float core = 1.0 - smoothstep(0.0, 1.0, r);
    a = (floor(core * 3.0 + 0.6) / 3.0 * 0.85 + core * 0.15) * 1.25;      // three flat bands, soft at the rim
    float mote = step(0.985, h(floor(vUv * 26.0) + floor(uT * 3.0))) * core; // dust motes in the light
    a += mote * 0.6;
  } else {
    float ang = atan(q.x, -q.y) / 6.2831853 + 0.5;
    float band = 1.0 - smoothstep(0.05, 0.09, abs(r - 0.85));
    float dash = step(0.45, fract(ang * 24.0 - uT * 0.5));
    a = band * (ang < uProg ? 1.0 : 0.55 * dash);
  }
  if (a <= 0.01 || r > 1.0) discard;
  // normal blending (not additive): a warm class colour must stay warm over the teal smog (additive yellow turns green)
  gl_FragColor = vec4(mix(uCol, vec3(1.0, 0.97, 0.9), 0.35 * a), clamp(a * uA, 0.0, 0.85));
}`;
export function decalMaterial(classHex, mode = 0) {
  return new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(classHex) }, uA: { value: 1 }, uMode: { value: mode }, uProg: { value: 0 }, uT: U.uTime },
    vertexShader: DECAL_VERT, fragmentShader: legacy(DECAL_FRAG), transparent: true, depthWrite: false,
  });
}
