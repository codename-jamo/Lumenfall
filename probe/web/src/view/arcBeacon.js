// Arc Beacon (visual quality test, gallery only): the Blender model with its materials baked to PBR maps,
// drawn with three.js MeshStandardMaterial (image-based light + the beacon's own arc light) instead of the
// game's LightField shaders. Mesh: models/arcBeaconMesh.js (generated); textures: assets/arc-beacon/*.webp.
import * as THREE from 'three';
import { ARC_BEACON as A } from './models/arcBeaconMesh.js';

function b64(s, T) {
  const bin = atob(s), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new T(u8.buffer);
}
export function arcGeometry(d) {
  const g = new THREE.BufferGeometry();
  const p = b64(d.pos, Int16Array), pos = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) pos[i] = p[i] / 10000;
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(b64(d.nrm, Int8Array), 3, true));
  if (d.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(b64(d.uv, Uint16Array), 2, true));
    g.setAttribute('tangent', new THREE.BufferAttribute(b64(d.tan, Int8Array), 4, true));
  }
  g.setIndex(new THREE.BufferAttribute(b64(d.idx, d.idx32 ? Uint32Array : Uint16Array), 1));
  g.computeBoundingSphere();
  return g;
}

// a small studio-night environment for image-based light: dark teal-black sky, a cool moon panel, warm street spill
function envScene() {
  const s = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 vD; void main(){ float y = vD.y; vec3 c = mix(vec3(0.020,0.026,0.028), vec3(0.055,0.075,0.085), smoothstep(-0.1,0.8,y)); c = mix(vec3(0.030,0.022,0.016), c, smoothstep(-0.25,0.0,y)); gl_FragColor = vec4(c,1.0); }',
  }));
  s.add(sky);
  const panel = (w, h, col, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  panel(4, 3, new THREE.Color(0.55, 0.68, 0.80), -5, 5, 4);     // moon / cool key from above-left-front
  panel(6, 2, new THREE.Color(0.90, 0.55, 0.25), 6, 1, -3);     // warm lamp spill from the street
  panel(3, 5, new THREE.Color(0.25, 0.30, 0.34), 0, 3, -7);     // faint back rim
  return s;
}

export function createArcBeacon(renderer) {
  const root = new THREE.Group();
  root.name = 'ArcBeacon';
  const loader = new THREE.TextureLoader();
  const tex = (f, srgb) => {
    const t = loader.load(new URL('../../assets/arc-beacon/' + f, import.meta.url).href);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  };
  const orm = tex('orm.webp', false);
  const bodyMat = new THREE.MeshStandardMaterial({
    map: tex('base.webp', true), normalMap: tex('normal.webp', false),
    aoMap: orm, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, aoMapIntensity: 1,
  });
  // Blender UVs with the textures' default flipY match Blender's own image orientation (and its MikkTSpace tangents)
  const body = new THREE.Mesh(arcGeometry(A.body), bodyMat);
  root.add(body);

  const glassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(1.0, 0.62, 0.28), emissive: new THREE.Color(1.0, 0.5, 0.18), emissiveIntensity: 0.1,
    roughness: 0.08, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide,
  });
  const glass = new THREE.Mesh(arcGeometry(A.glass), glassMat);
  glass.renderOrder = 2;
  root.add(glass);
  const arc = new THREE.Mesh(arcGeometry(A.arc), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 1.8, 0.8) }));
  root.add(arc);

  const lamp = new THREE.PointLight(new THREE.Color(1, 0.6, 0.3), 7, 16, 2);
  lamp.position.set(...A.light);
  root.add(lamp);
  const moon = new THREE.DirectionalLight(new THREE.Color(0.55, 0.66, 0.78), 1.1);
  moon.position.set(-4, 7, 5);
  root.add(moon); root.add(moon.target);
  // the viewer's own lantern (in the game everyone carries one): a soft warm fill from the camera side
  const carry = new THREE.PointLight(new THREE.Color(1, 0.7, 0.42), 4, 12, 1.2);
  root.add(carry);
  // bounce off the lit cobbles around it (the LightField pool the gallery draws), cool sky above
  root.add(new THREE.HemisphereLight(new THREE.Color(0.16, 0.24, 0.27), new THREE.Color(0.75, 0.45, 0.22), 1.3));

  const pm = new THREE.PMREMGenerator(renderer);
  const envTex = pm.fromScene(envScene(), 0.02).texture;
  pm.dispose();
  for (const m of [bodyMat, glassMat]) { m.envMap = envTex; m.envMapIntensity = 1.6; }

  let tris = 0; root.traverse((o) => { if (o.isMesh) tris += o.geometry.index.count / 3; });
  return {
    root, tris, bodyMat, lamp, moon,
    update(t, cam) { const f = 1 + 0.04 * Math.sin(t * 23) + 0.03 * Math.sin(t * 7.3); lamp.intensity = 7 * f; arc.material.color.setRGB(3 * f, 1.8 * f, 0.8 * f);
      if (cam) carry.position.set(cam.x + 0.35, cam.y - 0.35, cam.z); },
  };
}
