// PTR (flag pbr): the realistic first-person lanterns, modelled and baked in Blender (LumenfallArt/FirstPerson), drawn with
// MeshStandardMaterial and lit by the lantern's own flame, the moon and the light around you (viewmodel.js adds those).
// Same contract as avatarModels.js viewmodelLantern(): { L, arm, glassMat, flameMat, flame, haloY, yaw, needle, npivot, update }.
import * as THREE from 'three';
import { arcGeometry } from '../arcBeacon.js';
import { VM_LAMPLIGHTER } from './vmLamplighterMesh.js';
import { VM_KEEPER } from './vmKeeperMesh.js';

const SETS = { lamplighter: { D: VM_LAMPLIGHTER, dir: 'vm-lamplighter' }, keeper: { D: VM_KEEPER, dir: 'vm-keeper', halo: 0.25, glow: 0.6, tint: [0.28, 0.2, 0.11] } };
// halo / glow: per-class scale; tint: the glass shell colour (the Keeper's wide globe sits close round a steady flame, so it is lit hard from inside)
export const hasPbrViewmodel = (cls) => !!SETS[cls] && !VMK.off;   // VMK.off: A/B against the old set (then G.vm.vmCls = null)

// live tuning (window.__vm): flame light, glass glow
export const VMK = { flame: 0.18, glassEmit: 0.12, glassGlow: 0.10, glassOpacity: 0.2, env: 1.0, amb: 0.85, halo: 0.6, moon: 1.0, fillK: 1.0 };

const loader = new THREE.TextureLoader();
const texCache = new Map();
function tex(dir, f, srgb) {
  const key = dir + '/' + f;
  if (!texCache.has(key)) {
    const t = loader.load(new URL('../../../assets/' + dir + '/' + f, import.meta.url).href);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    texCache.set(key, t);
  }
  return texCache.get(key);
}
const geoCache = new Map();
function geo(part) {
  if (!geoCache.has(part)) geoCache.set(part, arcGeometry(part));
  return geoCache.get(part);
}

export function pbrViewmodelLantern(cls) {
  const { D, dir, halo = 1, glow: gk = 1, tint = [1.0, 0.72, 0.4] } = SETS[cls];
  const L = new THREE.Group(), arm = new THREE.Group();
  const mat = (k) => {
    const orm = tex(dir, k + '_orm.webp', false);
    return new THREE.MeshStandardMaterial({
      map: tex(dir, k + '_base.webp', true), normalMap: tex(dir, k + '_normal.webp', false),
      aoMap: orm, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, envMapIntensity: VMK.env,
    });
  };
  const body = new THREE.Mesh(geo(D.lantern), mat('lantern'));
  body.castShadow = body.receiveShadow = true;   // the roof and straps shade the hand and sleeve from the flame
  L.add(body);
  // the glass: a thin amber shell that glows with the oil level, and an additive inner glow (the lit chimney)
  const glassPbr = new THREE.MeshStandardMaterial({
    color: new THREE.Color(...tint), roughness: 0.08, metalness: 0, transparent: true, opacity: VMK.glassOpacity,
    emissive: new THREE.Color(1, 0.6, 0.25), emissiveIntensity: 1, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.2,
  });
  const glass = new THREE.Mesh(geo(D.glass), glassPbr); glass.renderOrder = 2; L.add(glass);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide });
  const glow = new THREE.Mesh(geo(D.glass), glowMat); glow.renderOrder = 1; glow.scale.setScalar(0.985); L.add(glow);
  // viewmodel.js writes the oil-brightness colour into glassMat.color each frame; here it drives the glass, glow and light
  const glassMat = { color: new THREE.Color(1, 0.86, 0.55) };
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const flame = new THREE.Mesh(geo(D.flame), flameMat); flame.position.set(...D.flameAt); L.add(flame);
  const light = new THREE.PointLight(0xffb060, VMK.flame, 0, 2);
  light.position.set(D.flameAt[0], D.flameAt[1] + 0.012, D.flameAt[2]); L.add(light);
  light.castShadow = true; light.shadow.mapSize.set(512, 512); light.shadow.camera.near = 0.004; light.shadow.camera.far = 1.2;
  light.shadow.bias = -0.0004; light.shadow.normalBias = 0.0015; light.shadow.radius = 3;
  const armMesh = new THREE.Mesh(geo(D.arm), mat('arm')); armMesh.castShadow = armMesh.receiveShadow = true; arm.add(armMesh);
  // the heat needle over the printed dial (gameplay readout, animated in viewmodel.js)
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.0035, 0.024, 0.0025), new THREE.MeshStandardMaterial({ color: 0x0a0604, roughness: 0.4, metalness: 0.6 }));
  needle.geometry.translate(0, 0.009, 0);
  const npivot = new THREE.Group(); npivot.position.set(-0.0925, -0.255, 0); npivot.rotation.y = -Math.PI / 2; npivot.add(needle);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.003, 12), needle.material); hub.rotation.x = Math.PI / 2; npivot.add(hub);
  L.add(npivot);
  const c = new THREE.Color();
  function update() {
    c.copy(glassMat.color);
    const lum = Math.max(0.02, c.r * 0.5 + c.g * 0.4 + c.b * 0.1);
    light.color.copy(c);
    light.intensity = VMK.flame * lum;
    glassPbr.emissive.copy(c).multiplyScalar(VMK.glassEmit * gk);
    glassPbr.opacity = VMK.glassOpacity;
    glowMat.color.copy(c).multiplyScalar(VMK.glassGlow * gk);
  }
  L.rotation.y = D.yaw;
  return { L, arm, glassMat, flameMat, flame, haloY: D.haloY, yaw: D.yaw, needle, npivot, update, pbr: true, haloK: halo };
}
