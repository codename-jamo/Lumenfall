// The district's look: builds every mesh of a generated district (rules/world.js layout) into world.group, plus the
// glass part list world.glass (window / lamp / door states the rules flip with glass.setAttr) and world.sea on the
// harbour night. WorldView adds the group to the scene for a night and removes + disposes it at the next.
// The meshes continue the district's seeded RNG (world.viewRng, left by generateNight) so roofs, props and glass
// seeds come out exactly as when layout and meshes were one pass.
import * as THREE from 'three';
import { paint, merge, PartList, place } from './geom.js';
import { makeRng, hashSeed } from '../core/math.js';
import { groundMaterial, wallMaterial, glassMaterial } from './shaders.js';
import { flag } from '../core/flags.js';
import { pbrGroundMaterial, pbrWallMaterial, pbrSceneLights, pbrStreetLamps, LAMP_HEAD_Y } from './pbrWorld.js';
// art3: house / prop / skyline builders (look only)
import { buildRoof, windowTrim, paneId, doorLantern } from './houseModels.js';
import { streetLampModel, hearthModel, beaconModel, lighthouseModel, streetDressing } from './props.js';
import { buildSkyline, buildSmog, buildSmoke } from './skyline.js';

function box(w, h, d) { return new THREE.BoxGeometry(w, h, d).toNonIndexed(); }
function quad(w, h) { return new THREE.PlaneGeometry(w, h).toNonIndexed(); }

export class WorldView {
  constructor(scene, renderer) { this.scene = scene; this.renderer = renderer; }
  // build the night's meshes (once per district) and put them in the scene
  show(world) { buildWorldView(world, this.renderer); this.scene.add(world.group); }
  // take the old district out of the scene and free its GPU buffers
  hide(world) { this.scene.remove(world.group); world.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
}

// Build world.group / world.glass / world.sea from the layout. Must run once per district, before anything else draws
// from world.viewRng (nothing else does).
export function buildWorldView(world, renderer) {
  if (world.group) return world.group;
  buildMeshes(world, world.viewRng, renderer);
  return world.group;
}

// ---------------------------------------------------------------- meshes
function buildMeshes(world, rng, renderer) {
  const pbr = flag('pbr') && !!renderer;   // PTR: physically based ground + walls (pbrWorld.js)
  const group = new THREE.Group();
  const walls = [];
  const glass = new PartList();
  const boarded = [];
  const glassPart = (g, state, seed) => { g = paint(g, 'aState', [state]); g = paint(g, 'aSeed', [seed]); return g; };
  const deco = { smoke: [] }; // art3: chimney tops for the smoke plumes

  for (const b of world.buildings) {
    const { x, z, rot, w, d, h } = b;
    const body = box(w, h, d); place(body, x, h / 2, z, rot); walls.push(body);
    if (b.overhang && h > 6) {
      const up = box(w + 0.2, h - 3.2, d + 0.6); place(up, x, 3.2 + (h - 3.2) / 2, z, rot); walls.push(up);
    }
    buildRoof(b, rng, walls, deco); // art3: varied rooflines + chimneys (same rng draws as before)
    if (b.kind === 'back' && rng() < 0.5) continue;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const front = d / 2 + (b.overhang ? 0.33 : 0) + 0.03;
    const frontGround = d / 2 + 0.03;
    const cols = Math.max(2, Math.floor(w / 2.1));
    const parts = [];
    for (let fl = 0; ; fl++) {
      const y = fl === 0 ? 1.55 : 1.55 + 2.6 * fl + 0.3;
      if (y + 1.0 > h) break;
      for (let c = 0; c < cols; c++) {
        const lx = -w / 2 + (c + 0.5) * (w / cols);
        if (fl === 0 && b.savable && Math.abs(lx) < w / cols * 0.6) continue; // door spot
        if (fl === 0 && !b.savable && c === Math.floor(cols / 2)) continue;
        const fz = fl === 0 ? frontGround : front;
        const q = paneId(quad(0.95, fl === 0 ? 1.15 : 1.3), b, parts.length); // art3: pane id in uv.x
        place(q, x + lx * cs + fz * sn, y, z - lx * sn + fz * cs, rot);
        parts.push(q);
        windowTrim(walls, b, lx, y, fz, fl === 0 ? 1.15 : 1.3); // art3: sill + lintel
      }
    }
    if (b.savable) {
      const door = quad(1.25, 2.25); place(door, x + frontGround * sn, 1.12, z + frontGround * cs, rot);
      const lx = 1.0, lz = frontGround + 0.25;
      const dl = doorLantern(walls, b, frontGround, lx, lz); // art3: door frame, canopy, step + bracketed lantern
      const doorG = glassPart(door, 6, 0);
      const winG = parts.length ? merge(parts).geometry : null;
      const all = [glassPart(dl, 0, rng())];
      if (winG) all.push(glassPart(winG, 0, rng()));
      b.house.part = glass.add(merge(all).geometry);
      glass.add(doorG);
    } else if (parts.length) boarded.push(...parts);
    if (b.kind === 'main' && rng() < 0.3) {
      const pr = rng() < 0.5 ? new THREE.CylinderGeometry(0.35, 0.35, 0.9, 8).toNonIndexed() : box(0.8, 0.8, 0.8);
      const lx = rng.range(-w / 2 + 0.6, w / 2 - 0.6), lz = d / 2 + 0.45;
      place(pr, x + lx * cs + lz * sn, 0.45, z - lx * sn + lz * cs, rot + rng.range(-0.4, 0.4));
      walls.push(pr);
    }
  }
  if (boarded.length) glass.add(glassPart(merge(boarded).geometry, 3, 0));

  // street lamp posts
  // art3: gaslamp posts. PTR pbr: the Arc Beacon (instanced, pbrWorld.js); the glass part is then a small flame core
  // inside its lantern, so the rules still flip the lamp's state (same rng draws either way)
  for (const l of world.streetLamps) {
    const head = pbr ? place(box(0.13, 0.3, 0.13), l.x, LAMP_HEAD_Y, l.z) : streetLampModel(l, walls);
    l.part = glass.add(glassPart(head, 5, rng()));
  }
  if (pbr) group.add(pbrStreetLamps(world, renderer));

  // the Hearth: a great iron brazier on a stepped plinth
  {
    const H = world.hearth;
    H.part = glass.add(glassPart(merge(hearthModel(H, walls)).geometry, 4, 0.2)); // art3: crowned brazier
  }
  // plaza fountain
  if (world.fountain) {
    const F = world.fountain;
    const basin = new THREE.CylinderGeometry(2.1, 2.2, 0.6, 12).toNonIndexed(); place(basin, F.x, 0.3, F.z); walls.push(basin);
    const col = new THREE.CylinderGeometry(0.3, 0.45, 2.2, 8).toNonIndexed(); place(col, F.x, 1.4, F.z); walls.push(col);
    const top = new THREE.CylinderGeometry(0.9, 0.4, 0.3, 8).toNonIndexed(); place(top, F.x, 2.5, F.z); walls.push(top);
  }
  // v8.15 street districts: the backs of the terraces (solid yard cells) as low walls and outbuildings, row runs
  if (world.yard) {
    const n = world.yardN, Y = world.yard, yr = makeRng(hashSeed('yards', world.seed, world.nightIndex));
    for (let j = 0; j < n; j++) {
      let run = -1;
      for (let i = 0; i <= n; i++) {
        const on = i < n && Y[j * n + i];
        if (on && run < 0) run = i;
        if (!on && run >= 0) { const h = 3.4 + yr() * 0.6; const g = box(i - run, h, 1); place(g, (run + i) / 2, h / 2, j + 0.5); walls.push(g); run = -1; }
      }
    }
  }
  // v8.15 street districts: the canal is a winding channel (water in row runs, stone kerbs along both banks)
  if (world.canal) {
    for (const w of world.water) {
      const water = new THREE.Mesh(new THREE.PlaneGeometry(w.x1 - w.x0, w.z1 - w.z0), new THREE.MeshBasicMaterial({ color: 0x050f12 }));
      water.rotation.x = -Math.PI / 2; water.position.set((w.x0 + w.x1) / 2, 0.03, (w.z0 + w.z1) / 2);
      group.add(water);
    }
    const C = world.canal;
    for (let i = 0; i + 1 < C.pts.length; i++) {
      const a = C.pts[i], b = C.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L;
      for (const sd of [1, -1]) for (let u = 0; u < L; u += 2) {
        const seg = Math.min(2, L - u), mx = a[0] + tx * (u + seg / 2) - tz * sd * (C.w / 2 + 0.15), mz = a[1] + tz * (u + seg / 2) + tx * sd * (C.w / 2 + 0.15);
        if (world.bridges.some((br) => segD(mx, mz, br) < br.w / 2 + 0.3)) continue;
        const k = box(seg + 0.05, 0.45, 0.3); place(k, mx, 0.22, mz, Math.atan2(tx, tz) + Math.PI / 2); walls.push(k);
      }
    }
    for (const br of world.bridges) {
      const L = Math.hypot(br.x2 - br.x, br.z2 - br.z), tx = (br.x2 - br.x) / L, tz = (br.z2 - br.z) / L;
      for (const sd of [1, -1]) {
        const ox = -tz * sd * (br.w / 2 - 0.15), oz = tx * sd * (br.w / 2 - 0.15);
        const rail = box(0.15, 0.9, L); place(rail, (br.x + br.x2) / 2 + ox, 0.45, (br.z + br.z2) / 2 + oz, Math.atan2(tx, tz)); walls.push(rail);
      }
    }
  } else for (const w of world.water) {
    for (const zz of [w.z0 + 0.15, w.z1 - 0.15]) { const k = box(w.x1 - w.x0, 0.45, 0.3); place(k, (w.x0 + w.x1) / 2, 0.22, zz); walls.push(k); }
    const water = new THREE.Mesh(new THREE.PlaneGeometry(w.x1 - w.x0, w.z1 - w.z0 - 0.6), new THREE.MeshBasicMaterial({ color: 0x050f12 }));
    water.rotation.x = -Math.PI / 2; water.position.set((w.x0 + w.x1) / 2, 0.03, (w.z0 + w.z1) / 2);
    group.add(water);
  }
  streetDressing(world, walls); // art3: kerbs, canal railings, bridge arches, square bollards
  if (world.canalLine >= 0) for (const bi of world.bridges) {
    const z0 = world.canalLine * world.pitch, z1 = z0 + world.S;
    for (const xx of [bi * world.pitch + 0.15, bi * world.pitch + world.S - 0.15]) {
      if (xx < 0.5 || xx > world.E - 0.5) continue;
      const rail = box(0.15, 0.9, z1 - z0); place(rail, xx, 0.45, (z0 + z1) / 2); walls.push(rail);
    }
  }

  // beacon / lighthouse
  const B = world.beacon;
  if (world.isHarbour) {
    const LH = lighthouseModel(B, walls); // art3: gallery, mullions, vane, tower windows
    B.part = glass.add(glassPart(LH.lamp, 5, 0.3));
    glass.add(glassPart(LH.door, 6, 0));
    glass.add(glassPart(merge(LH.windows).geometry, 3, 0));
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(world.E + 260, 140), new THREE.MeshBasicMaterial({ color: 0x050d10 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(world.E / 2, 0.02, world.E + 70.5);
    group.add(sea);
    world.sea = sea;
    // sea wall along the north edge
    for (let x = 1.3; x < world.E; x += 2.8) { const bl = box(2.6, 0.9, 0.6); place(bl, x, 0.45, world.E + 0.3); walls.push(bl); }
  } else {
    B.part = glass.add(glassPart(beaconModel(B, walls), 5, 0.6)); // art3: caged fire basket
  }

  const wallMesh = new THREE.Mesh(merge(walls).geometry, pbr ? pbrWallMaterial(renderer) : wallMaterial());
  if (pbr) { wallMesh.castShadow = wallMesh.receiveShadow = true; group.add(pbrSceneLights(world)); }
  group.add(wallMesh);
  const glassMesh = new THREE.Mesh(glass.build(), glassMaterial());
  group.add(glassMesh);
  world.glass = glass;

  const pad = 60;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(world.E + pad * 2, world.E + pad * 2), pbr ? pbrGroundMaterial(renderer) : groundMaterial());
  ground.receiveShadow = pbr;
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(world.E / 2, 0, world.E / 2);
  group.add(ground);
  // art3: city beyond the district, drifting smog bands, chimney smoke (3 draw calls)
  group.add(buildSkyline(world), buildSmog(world), buildSmoke(world, deco.smoke));
  world.group = group;
}

// distance from (x, z) to a bridge's centre segment
function segD(x, z, br) {
  const abx = br.x2 - br.x, abz = br.z2 - br.z, l2 = abx * abx + abz * abz;
  let t = l2 > 0 ? ((x - br.x) * abx + (z - br.z) * abz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(br.x + abx * t - x, br.z + abz * t - z);
}
