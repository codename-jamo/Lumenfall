// PTR lighting foundation (flag `pbr`): the district's ground and walls as physically based materials (three.js
// MeshStandardMaterial, Drowned Coast kit textures) lit by the game's OWN light list. Every light the rules know (U.uL:
// the lanterns, placed lamps, the Hearth, the beacon) becomes a real light in the shader, so what you see and the light
// rule (Dark / Dim / Lit / Blazing) come from one source. The rule still decides gameplay; the rings, the beacon stand
// ring, Blazing flashes and the Murk's fog are drawn over the lit surface from the same lightField().
// Colour: everything here is linear light; post.js encodes it to sRGB (POST.encode) before bloom and grade. The old
// stylised shaders are converted back to linear (shaders.js legacy()) so they look as before during the move.
import * as THREE from 'three';
import { U, COMMON, PBRL } from './shaders.js';
import { ARC_BEACON as ARC } from './models/arcBeaconMesh.js';
import { arcGeometry } from './arcBeacon.js';

// tuning (first pass): light brightness by kind, heights, colours
export const PBR = {
  exposure: 5.0,       // camera exposure for the lit surfaces (the kit's albedos are physical: brick ~0.05)
  lamp: 9.0,           // placed lamps / Hearth / beacon (scaled by (litRadius / 5)^2)
  lantern: 3.2,        // a player's lantern glow
  cut: 2.2,            // a cut-off light (no chain): weaker, cooler
  lampH: 3.1, lanternH: 1.15,
  lampCol: [1.0, 0.58, 0.28], lanternCol: [1.0, 0.7, 0.42], cutCol: [0.55, 0.78, 0.86],
  moon: 1.1, hemi: 0.55, env: 0.5,
  // bounce fill by the light rule's band at the pixel (linear irradiance): a whole Lit area reads lit, not just the
  // lamp's foot; Dim faintly; Dark gets none (moon and sky only)
  fillDim: 0.10, fillLit: 0.42, fillBlaze: 0.8, fillCol: [1.0, 0.62, 0.34],
  smogDark: 0.75, smogDim: 0.2,   // how much of the Murk's teal smog covers Dark / Dim ground
  ring: 1.6,           // brightness of the dashed rings drawn over the lit ground
};

const LIVE = [], MATS = [];
// the shared rig lives in U (shaders.js) so the glass and Murk shaders see it too; only the ground's extras are here
const UPBR = { uRingK: { value: 1 }, uSmog: { value: new THREE.Vector2() } };
const MOON_COL = [0.55, 0.66, 0.80], MOON_DIR = new THREE.Vector3(-30, 45, 40).normalize();
const HEMI_SKY = [0.16, 0.24, 0.27], HEMI_GND = [0.35, 0.22, 0.12];
export function syncPbr() {
  U.uPbrK.value.set(PBR.lamp, PBR.lantern, PBR.cut); U.uPbrH.value.set(PBR.lampH, PBR.lanternH);
  U.uLampCol.value.set(...PBR.lampCol); U.uLanternCol.value.set(...PBR.lanternCol); U.uCutCol.value.set(...PBR.cutCol);
  U.uExpo.value = PBR.exposure; U.uEnvK.value = PBR.env;
  U.uMoonDir.value.copy(MOON_DIR); U.uMoonCol.value.set(...MOON_COL).multiplyScalar(PBR.moon);
  U.uHemiSky.value.set(...HEMI_SKY).multiplyScalar(PBR.hemi); U.uHemiGnd.value.set(...HEMI_GND).multiplyScalar(PBR.hemi);
  UPBR.uRingK.value = PBR.ring; UPBR.uSmog.value.set(PBR.smogDark, PBR.smogDim);
  for (const l of LIVE) { l.moon.intensity = PBR.moon; l.hemi.intensity = PBR.hemi; }
  for (const m of MATS) m.envMapIntensity = PBR.env;
  U.uFill.value.set(PBR.fillDim, PBR.fillLit, PBR.fillBlaze); U.uFillCol.value.set(...PBR.fillCol);
}
syncPbr();
if (typeof window !== 'undefined') window.__pbr = { PBR, sync: syncPbr };

const HEAD = /* glsl */`
varying vec3 vWp; varying vec3 vWn;
uniform float uRingK;
uniform vec2 uTile; uniform float uGround; uniform vec2 uSmog;
float pbLvl, pbRing, pbRingP, pbRecl, pbRingCut;
// world-space UVs: the ground on x/z, walls box-projected (x or z by facing, y up), tops on x/z
vec2 worldUv(){
  if (uGround > 0.5) return vWp.xz / uTile.x;
  vec3 n = abs(vWn);
  if (n.y > 0.6) return vWp.xz / uTile.x;
  return (n.x > n.z ? vec2(-sign(vWn.x) * vWp.z, vWp.y) : vec2(sign(vWn.z) * vWp.x, vWp.y)) / uTile;
}
`;

const LIGHTS = /* glsl */`
pbLvl = lightField(vWp.xz, uGround > 0.5 ? 0.0 : max(0.0, vWp.y - 0.4) * 1.6, uGround > 0.5, length(fwidth(vWp.xz)), pbRing, pbRingP, pbRecl, pbRingCut);
{
  float fill = pbLvl < 0.5 ? 0.0 : (pbLvl < 1.5 ? uFill.x : (pbLvl < 2.5 ? uFill.y : uFill.z));
  reflectedLight.indirectDiffuse += uFillCol * fill * BRDF_Lambert(material.diffuseColor);
}
for (int i = 0; i < MAXL; i++) {
  if (i >= uLN) break;
  vec4 L = uL[i];
  if (L.w <= 0.0) continue;
  float lc = uLC[i];
  bool lantern = (i == 0 || lc == 0.0);
  vec3 dv = (viewMatrix * vec4(L.x, lantern ? uPbrH.y : uPbrH.x, L.y, 1.0)).xyz - geometryPosition;
  float d = length(dv);
  IncidentLight dl;
  dl.direction = dv / max(d, 1e-4);
  dl.visible = true;
  float k = lantern ? uPbrK.y : (lc < 0.0 ? uPbrK.z : uPbrK.x);
  float s = L.z > 0.0 ? L.z / 5.0 : 0.45 * L.w / 6.2;          // a bigger Lit core is a brighter light; Dim-only glows faintly
  dl.color = (lantern ? uLanternCol : (lc < 0.0 ? uCutCol : uLampCol)) * k * s * s * getDistanceAttenuation(d, L.w * 1.3, 2.0);
  RE_Direct(dl, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
}
`;

const OVERLAY = /* glsl */`
{
  float aa = length(fwidth(vWp.xz));
  float lvl = pbLvl, ring = pbRing, ringP = pbRingP, recl = pbRecl, ringCut = pbRingCut;
  vec3 col = gl_FragColor.rgb * uExpo;
  // filmic shoulder: highlights roll off toward 1.4 instead of clipping (bloom still picks them up)
  col = mix(col, 0.7 + 0.7 * (1.0 - exp(-(col - 0.7) / 0.7)), step(0.7, col));
  // the Murk's ground: the same crawling teal smog as the stylised ground, laid over Dark (and a little over Dim) ground
  // that the chain has not reclaimed, so "you are in the dark" still reads at a glance
  if (uGround > 0.5 && lvl < 1.5) {
    vec2 p = vWp.xz;
    float n = fbm(p * 0.11 + vec2(uTime * 0.035, -uTime * 0.025));
    float n2 = fbm(p * 0.3 - vec2(uTime * 0.06, uTime * 0.02));
    vec3 smog = mix(cDark0, cDark1, step(0.53, n + n2 * 0.15));
    float tendril = step(0.62, fbm(p * 0.18 + vec2(-uTime * 0.05, uTime * 0.04) + n2));
    smog = linC(mix(smog, cDeep, tendril * 0.6));
    float amt = (lvl < 0.5 ? uSmog.x : uSmog.y) * (1.0 - pbRecl);
    col = mix(col, smog + col * 0.35, amt);
  }
  if (uGround > 0.5) {
    vec3 rc = ringCut > 0.5 ? cCut * (0.7 + 0.3 * sin(uTime * 12.0)) : (lvl >= 2.5 ? cRingB : cRing);
    float rp = ringP * (1.0 - uOilLow * 0.6 * step(0.5, fract(uTime * 4.0)));
    col = mix(col, linC(rc) * uRingK * (lvl < 0.5 ? 0.6 : 1.0), max(ring * 0.85, rp));
    if (uStand.w > 0.0) {
      vec2 sd = vWp.xz - uStand.xy; float sdl = length(sd);
      float dash = step(0.45, fract(atan(sd.y, sd.x) * uStand.z * 0.5 / 3.14159 - uTime * 0.25));
      float l1 = 1.0 - smoothstep(0.08, 0.16 + aa, abs(sdl - uStand.z));
      float l2 = 1.0 - smoothstep(0.04, 0.08 + aa, abs(sdl - uStand.z + 0.45));
      col = mix(col, linC(vec3(1.0, 0.86, 0.55)) * uRingK, uStand.w * max(l1 * dash, l2 * 0.7));
    }
    for (int i = 0; i < 4; i++) {
      vec4 F = uFlash[i];
      if (F.w <= 0.0) continue;
      float fd = length(vWp.xz - F.xy);
      float disc = 1.0 - smoothstep(F.z * 0.85, F.z, fd);
      float edge = 1.0 - smoothstep(0.0, 0.25 + aa, abs(fd - F.z));
      col = mix(col, vec3(1.0, 0.93, 0.75) * 2.0, F.w * max(disc * 0.5, edge));
    }
  }
  // the game's fog (thinner on Lit ground) and the Murk's short-sight fog over Dark / Dim ground, in linear colour
  float fdist = length(vWp - uCam);
  float den = uFogDen * (lvl >= 2.0 ? 0.55 : 1.0);
  col = mix(col, linC(uFogCol), clamp(1.0 - exp(-fdist * fdist * den * den), 0.0, 1.0));
  col = mix(col, linC(uFogDark), clamp(murkFog(vWp, lvl, recl), 0.0, 1.0));
  gl_FragColor.rgb = col;
}
`;

const CHUNKS = ['map_fragment', 'roughnessmap_fragment', 'metalnessmap_fragment', 'normal_fragment_begin', 'normal_fragment_maps', 'aomap_fragment'];
const UVS = /v(Map|Roughness|Metalness|Normal|Ao)MapUv/g;

const loader = new THREE.TextureLoader();
const TEX = new Map();
function tex(key, srgb, anis) {
  const k = key + (srgb ? ':s' : '');
  if (TEX.has(k)) return TEX.get(k);
  const t = loader.load(new URL('../../assets/drowned-coast/' + key + '.webp', import.meta.url).href);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anis;
  TEX.set(k, t);
  return t;
}

let envTex = null;
function envMap(renderer) {
  if (envTex) return envTex;
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 vD; void main(){ float y = vD.y; vec3 c = mix(vec3(0.020,0.026,0.028), vec3(0.055,0.075,0.085), smoothstep(-0.1,0.8,y)); c = mix(vec3(0.030,0.022,0.016), c, smoothstep(-0.25,0.0,y)); gl_FragColor = vec4(c,1.0); }',
  })));
  const pm = new THREE.PMREMGenerator(renderer);
  envTex = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return envTex;
}

// a MeshStandardMaterial lit by the game's own lights (LIGHTS), with the rule's band fill, the overlay (rings on the
// ground) and the game's fog. worldUv: tiling kit sets projected in world space; otherwise the mesh's own UVs.
// Works on InstancedMesh too (instanceMatrix folded into vWp / vWn).
function lfMaterial(renderer, params, { worldUv = null, ground = false, key = 'mesh' } = {}) {
  const m = new THREE.MeshStandardMaterial({ envMap: envMap(renderer), envMapIntensity: PBR.env, ...params });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, UPBR, { uTile: { value: new THREE.Vector2(...(worldUv || [1, 1])) }, uGround: { value: ground ? 1 : 0 } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vec4 lfW = vec4(transformed, 1.0); vec3 lfN = objectNormal;
#ifdef USE_INSTANCING
lfW = instanceMatrix * lfW; lfN = mat3(instanceMatrix) * lfN;
#endif
vWp = (modelMatrix * lfW).xyz; vWn = normalize(mat3(modelMatrix) * lfN);`);
    let f = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + COMMON + PBRL + HEAD);
    if (worldUv) {
      for (const c of CHUNKS) f = f.replace(`#include <${c}>`, THREE.ShaderChunk[c].replace(UVS, 'wuv'));
      f = f.replace('#include <clipping_planes_fragment>', 'vec2 wuv = worldUv();\n#include <clipping_planes_fragment>');
    }
    f = f.replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\n' + LIGHTS)
      .replace('#include <fog_fragment>', OVERLAY);
    sh.fragmentShader = f;
  };
  MATS.push(m);
  m.customProgramCacheKey = () => 'lf-pbr-' + key;
  return m;
}

// set: tiling texture key in assets/drowned-coast (DC_<key>_base / _orm / _normal), tile = metres per repeat
function litMaterial(renderer, key, tile, ground) {
  const anis = renderer.capabilities.getMaxAnisotropy();
  const orm = tex('DC_' + key + '_orm', false, anis);
  return lfMaterial(renderer, {
    map: tex('DC_' + key + '_base', true, anis), normalMap: tex('DC_' + key + '_normal', false, anis),
    roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1,
  }, { worldUv: tile, ground, key: ground ? 'ground' : 'wall' });
}

// ---------------------------------------------------------------- street lamps: the Arc Beacon (PTR test lamppost)
// The gallery's Arc Beacon (Blender model, baked PBR maps in assets/arc-beacon/) stands in for every street lamp, as
// instanced meshes. Scaled so its lantern sits where the old gaslamp's glass was (3.45 m). The lamp's STATE (lit, dead,
// dim-only, embers) is still the glass part the rules flip (worldView: a small core inside the lantern, drawn by the
// glass shader), so the lamp reads exactly as the rules say.
export const LAMP_HEAD_Y = 3.45;
const LAMP_S = LAMP_HEAD_Y / ARC.light[1];
let lampGeo = null;
export function pbrStreetLamps(world, renderer) {
  const lamps = world.streetLamps;
  const g = new THREE.Group();
  if (!lamps.length) return g;
  if (!lampGeo) lampGeo = { body: arcGeometry(ARC.body), glass: arcGeometry(ARC.glass) };
  const anis = renderer.capabilities.getMaxAnisotropy();
  const at = (f, srgb) => {
    const k = 'arc:' + f;
    if (TEX.has(k)) return TEX.get(k);
    const t = loader.load(new URL('../../assets/arc-beacon/' + f, import.meta.url).href);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = anis;
    TEX.set(k, t); return t;
  };
  const orm = at('orm.webp', false);
  const bodyMat = lfMaterial(renderer, {
    map: at('base.webp', true), normalMap: at('normal.webp', false), aoMap: orm, roughnessMap: orm, metalnessMap: orm,
    roughness: 1, metalness: 1,
  }, { key: 'lamp-body' });
  const glassMat = lfMaterial(renderer, {
    color: new THREE.Color(0.9, 0.85, 0.75), roughness: 0.06, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false,
    side: THREE.DoubleSide,
  }, { key: 'lamp-glass' });
  const body = new THREE.InstancedMesh(lampGeo.body, bodyMat, lamps.length);
  const glass = new THREE.InstancedMesh(lampGeo.glass, glassMat, lamps.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(LAMP_S, LAMP_S, LAMP_S), v = new THREE.Vector3();
  lamps.forEach((l, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (l.id * 2.39996) % (Math.PI * 2));   // turned per lamp, like the old crossbars
    m.compose(v.set(l.x, 0, l.z), q, sc);
    body.setMatrixAt(i, m); glass.setMatrixAt(i, m);
  });
  body.castShadow = true; body.receiveShadow = true;
  glass.renderOrder = 2;
  body.computeBoundingSphere(); glass.computeBoundingSphere();
  g.add(body, glass);
  return g;
}

export function pbrGroundMaterial(renderer) { return litMaterial(renderer, 'Cobble', [3, 3], true); }
export function pbrWallMaterial(renderer) { return litMaterial(renderer, 'Brick', [3, 3.2], false); }

// moonlight with shadows over the district, a faint sky/bounce fill; added to world.group so they go with the night
export function pbrSceneLights(world) {
  const g = new THREE.Group();
  const c = world.E / 2;
  const moon = new THREE.DirectionalLight(new THREE.Color(...MOON_COL), PBR.moon);
  moon.position.set(c + MOON_DIR.x * 60, MOON_DIR.y * 60, c + MOON_DIR.z * 60);
  moon.target.position.set(c, 0, c);
  moon.castShadow = true;
  moon.shadow.mapSize.set(4096, 4096);
  const r = world.E * 0.75;
  Object.assign(moon.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 200 });
  moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.04;
  g.add(moon, moon.target);
  const hemi = new THREE.HemisphereLight(new THREE.Color(...HEMI_SKY), new THREE.Color(...HEMI_GND), PBR.hemi);
  g.add(hemi);
  LIVE.length = 0; LIVE.push({ moon, hemi });
  return g;
}
