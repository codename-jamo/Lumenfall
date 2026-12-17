// Seeded procedural street: a winding main street through blocks of houses, side alleys with houses
// worth the detour, dead street lamps every ~15 m and a beacon plaza at the end.
import * as THREE from 'three';
import { makeRng, hashSeed, clamp, paint, merge, PartList, place } from './util.js';
import { groundMaterial, wallMaterial, glassMaterial } from './shaders.js';

export const HALF_W = 4.2;        // main street half width
const ALLEY_HW = 2.3;
const ALLEY_LEN = 27;
const SETBACK = 0.25;

const FAMILIES = ['Pell', 'Harrow', 'Marsh', 'Quill', 'Thorne', 'Ashby', 'Vane', 'Coyle', 'Brindle', 'Locke', 'Moth',
  'Fenwick', 'Grail', 'Hobb', 'Sallow', 'Tindall', 'Wren', 'Bligh', 'Crane', 'Dunmore', 'Ember', 'Kettle', 'Lark', 'Oakes'];

// ---------------------------------------------------------------- route
function buildRoute(rng, L) {
  const pts = [];
  let x = 0, z = 0, h = 0, target = 0, segLeft = rng.range(22, 32);
  for (let s = 0; s <= L + 30; s++) {
    pts.push({ x, z, h });
    segLeft -= 1;
    if (segLeft <= 0) {
      const turn = rng.range(0.3, 0.6) * (target > 0.25 ? -1 : target < -0.25 ? 1 : rng.sign());
      target = clamp(target + turn, -0.75, 0.75);
      segLeft = rng.range(24, 42);
    }
    h += clamp(target - h, -0.045, 0.045);
    x += Math.sin(h); z += Math.cos(h);
  }
  // spatial hash for projection
  const CELL = 8, grid = new Map();
  const key = (cx, cz) => cx * 73856093 ^ cz * 19349663;
  pts.forEach((p, i) => {
    const k = key(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  });
  const route = { pts, L };
  route.sample = (s) => {
    if (s <= 0) return { x: 0, z: s, tx: 0, tz: 1, nx: 1, nz: 0 };
    const i = Math.min(Math.floor(s), pts.length - 2), f = Math.min(1, s - i);
    const a = pts[i], b = pts[i + 1];
    const h = a.h + (b.h - a.h) * f;
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, tx: Math.sin(h), tz: Math.cos(h), nx: Math.cos(h), nz: -Math.sin(h) };
  };
  // nearest point on the route: {s, lat (signed, + = n side), x, z}
  route.project = (x, z) => {
    let best = -1, bd = Infinity;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      const list = grid.get(key(cx + ox, cz + oz));
      if (!list) continue;
      for (const i of list) { const p = pts[i]; const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; } }
    }
    if (best < 0) {
      for (let i = 0; i < pts.length; i++) { const p = pts[i]; const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; } }
    }
    // refine on the two neighbouring segments
    let bs = best, bx = pts[best].x, bz = pts[best].z; bd = (bx - x) ** 2 + (bz - z) ** 2;
    for (const j of [best - 1, best]) {
      if (j < 0 || j >= pts.length - 1) continue;
      const a = pts[j], b = pts[j + 1];
      const abx = b.x - a.x, abz = b.z - a.z;
      const t = clamp(((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz), 0, 1);
      const px = a.x + abx * t, pz = a.z + abz * t;
      const d = (px - x) ** 2 + (pz - z) ** 2;
      if (d < bd) { bd = d; bs = j + t; bx = px; bz = pz; }
    }
    // behind the start: straight extension
    if (bs <= 0.001 && z < 0) { bs = z; bx = 0; bz = z; }
    const smp = route.sample(bs);
    const lat = (x - bx) * smp.nx + (z - bz) * smp.nz;
    return { s: bs, lat, x: bx, z: bz };
  };
  return route;
}

// ---------------------------------------------------------------- geometry helpers
function gable(w, d, rh) {
  // prism along local x, ridge at top, spanning depth d (local z)
  const hw = w / 2, hd = d / 2;
  const v = [
    // left end
    -hw, 0, -hd, -hw, 0, hd, -hw, rh, 0,
    // right end
    hw, 0, hd, hw, 0, -hd, hw, rh, 0,
    // front slope
    -hw, 0, hd, hw, 0, hd, hw, rh, 0, -hw, 0, hd, hw, rh, 0, -hw, rh, 0,
    // back slope
    hw, 0, -hd, -hw, 0, -hd, -hw, rh, 0, hw, 0, -hd, -hw, rh, 0, hw, rh, 0,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((v.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}
function box(w, h, d) { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); return g; }
function quad(w, h) { return new THREE.PlaneGeometry(w, h).toNonIndexed(); }

// ---------------------------------------------------------------- generation
export function generateNight(seed, nightIndex, nightData) {
  const rng = makeRng(hashSeed(seed, 'night', nightIndex));
  const L = nightData.routeLength;
  const route = buildRoute(rng, L);
  const isHarbour = !!nightData.boss;

  // alleys
  const alleys = [];
  for (let tries = 0; alleys.length < nightData.alleys && tries < 200; tries++) {
    const s = rng.range(35, L - 40);
    if (alleys.some((a) => Math.abs(a.s - s) < 45)) continue;
    const side = rng.sign();
    const p = route.sample(s);
    alleys.push({ s, side, ox: p.x, oz: p.z, ux: p.nx * side, uz: p.nz * side, tx: p.tx, tz: p.tz, len: ALLEY_LEN, hw: ALLEY_HW });
  }
  alleys.sort((a, b) => a.s - b.s);

  // beacon plaza
  const end = route.sample(L);
  const plaza = { x: end.x + end.tx * 9, z: end.z + end.tz * 9, r: 12.5, tx: end.tx, tz: end.tz };

  const world = { seed, nightIndex, route, alleys, plaza, isHarbour, buildings: [], houses: [], streetLamps: [], obstacles: [] };

  // ---- buildings along the main street
  const inAlleyMouth = (s0, s1, side) => alleys.some((a) => a.side === side && s1 > a.s - a.hw - 0.6 && s0 < a.s + a.hw + 0.6);
  for (const side of [-1, 1]) {
    let s = -9;
    while (s < L - 1) {
      const w = rng.range(5.5, 9.5);
      const s0 = s, s1 = s + w;
      s = s1 + (rng() < 0.15 ? rng.range(0.5, 1.5) : 0);
      if (inAlleyMouth(s0, s1, side)) continue;
      const d = rng.range(6.5, 8.5);
      addStreetBuilding(world, rng, (s0 + s1) / 2, side, w, d, HALF_W + SETBACK, 'main');
    }
    // second row for the skyline
    s = -12;
    while (s < L + 6) {
      const w = rng.range(7, 12);
      const sc = s + w / 2; s += w + rng.range(0, 2);
      if (alleys.some((a) => a.side === side && Math.abs(a.s - sc) < 10)) continue;
      addStreetBuilding(world, rng, sc, side, w, rng.range(6, 9), HALF_W + 11 + rng.range(0, 3), 'back');
    }
  }
  // back wall behind the start
  world.buildings.push(makeBuilding(rng, 0, -6.5, Math.PI * 0, 16, 5, rng.range(8, 10), 'back'));

  // ---- alleys: houses deep inside, worth the detour
  alleys.forEach((a, ai) => {
    const atx = a.tx, atz = a.tz; // across direction inside the alley
    const spots = [];
    for (const along of [15.5, 22]) for (const sgn of [-1, 1]) spots.push({ along, sgn });
    for (const sp of spots) {
      const w = 6, d = 6.5;
      const off = a.hw + SETBACK + d / 2;
      const cx = a.ox + a.ux * sp.along + atx * off * sp.sgn, cz = a.oz + a.uz * sp.along + atz * off * sp.sgn;
      const fx = -atx * sp.sgn, fz = -atz * sp.sgn;
      world.buildings.push(makeBuilding(rng, cx, cz, Math.atan2(fx, fz), w, d, rng.range(6, 9), 'alley', { alley: ai, s: a.s }));
    }
    // end house, facing back down the alley
    const d = 7;
    const ex = a.ox + a.ux * (a.len + d / 2 + SETBACK), ez = a.oz + a.uz * (a.len + d / 2 + SETBACK);
    world.buildings.push(makeBuilding(rng, ex, ez, Math.atan2(-a.ux, -a.uz), a.hw * 2 + 4, d, rng.range(7, 10), 'alley', { alley: ai, s: a.s, end: true }));
  });

  // ---- plaza ring
  const ringN = 9;
  for (let i = 0; i < ringN; i++) {
    const ang = Math.atan2(-plaza.tx, -plaza.tz) + (i + 0.5) * (Math.PI * 2 / ringN);
    const dx = Math.sin(ang), dz = Math.cos(ang);
    // leave the entrance (pointing back along the route) open
    if (dx * -plaza.tx + dz * -plaza.tz > 0.82) continue;
    if (isHarbour && dx * plaza.tx + dz * plaza.tz > 0.3) continue; // open to the sea
    const d = 8, r = plaza.r + 1.2 + d / 2;
    world.buildings.push(makeBuilding(rng, plaza.x + dx * r, plaza.z + dz * r, Math.atan2(-dx, -dz), 9.5, d, rng.range(7, 12), 'back'));
  }

  // ---- choose savable houses
  const mains = world.buildings.filter((b) => b.kind === 'main' && b.s > 12 && b.s < L - 8).sort((a, b) => a.s - b.s);
  const wantMain = nightData.mainHouses;
  const chosen = [];
  for (let k = 0; k < wantMain; k++) {
    const target = 14 + (k + rng.range(0.1, 0.9)) * ((L - 26) / wantMain);
    let best = null, bd = Infinity;
    for (const b of mains) {
      if (chosen.includes(b) || chosen.some((c) => Math.abs(c.s - b.s) < 9)) continue;
      const dd = Math.abs(b.s - target);
      if (dd < bd) { bd = dd; best = b; }
    }
    if (best) chosen.push(best);
  }
  alleys.forEach((a, ai) => {
    const list = world.buildings.filter((b) => b.alley === ai);
    const endB = list.find((b) => b.end);
    const sides = list.filter((b) => !b.end);
    const picks = [endB];
    while (picks.length < nightData.alleyHouses && sides.length) picks.push(sides.splice(Math.floor(rng() * sides.length), 1)[0]);
    chosen.push(...picks);
  });
  const fam = FAMILIES.slice();
  for (const b of chosen) {
    b.savable = true;
    const name = fam.splice(Math.floor(rng() * fam.length), 1)[0] || 'Smith';
    const house = { id: world.houses.length, b, name, state: 'dark', alley: b.alley !== undefined ? b.alley : -1, s: b.lossS };
    world.houses.push(house);
    b.house = house;
  }

  // ---- street lamps
  let side = rng.sign();
  for (let s = 9; s < L - 4; s += nightData.streetLampSpacing) {
    const ss = s + rng.range(-1.5, 1.5);
    let sd = side; side = -side;
    if (inAlleyMouth(ss - 1, ss + 1, sd)) sd = -sd;
    const p = route.sample(ss);
    world.streetLamps.push({ x: p.x + p.nx * sd * (HALF_W - 0.6), z: p.z + p.nz * sd * (HALF_W - 0.6), s: ss, lit: false, alley: -1 });
  }
  alleys.forEach((a, ai) => {
    const along = 12;
    world.streetLamps.push({ x: a.ox + a.ux * along + a.tx * (a.hw - 0.45), z: a.oz + a.uz * along + a.tz * (a.hw - 0.45), s: a.s, lit: false, alley: ai });
  });
  world.streetLamps.forEach((l, i) => { l.id = i; });

  // ---- beacon
  world.beacon = { x: plaza.x, z: plaza.z, r: isHarbour ? 2.4 : 1.3, progress: 0, lit: false };
  world.beacon.useX = plaza.x - plaza.tx * (world.beacon.r + 1.2);
  world.beacon.useZ = plaza.z - plaza.tz * (world.beacon.r + 1.2);
  world.obstacles.push({ x: plaza.x, z: plaza.z, r: world.beacon.r + 0.3, tall: isHarbour });

  buildMeshes(world, rng);
  return world;
}

function addStreetBuilding(world, rng, sc, side, w, d, offset, kind) {
  const p = world.route.sample(sc);
  let cx = p.x + p.nx * side * (offset + d / 2), cz = p.z + p.nz * side * (offset + d / 2);
  const fx = -p.nx * side, fz = -p.nz * side;
  const rot = Math.atan2(fx, fz);
  // push out until no footprint corner intrudes on the street
  const cos = Math.cos(rot), sin = Math.sin(rot);
  for (let it = 0; it < 6; it++) {
    let worst = 0;
    for (const [lx, lz] of [[-w / 2, d / 2], [w / 2, d / 2], [0, d / 2]]) {
      const wx = cx + lx * cos + lz * sin, wz = cz - lx * sin + lz * cos;
      const pr = world.route.project(wx, wz);
      if (pr.s > -2 && pr.s < world.route.L + 2) worst = Math.max(worst, HALF_W + 0.15 - Math.abs(pr.lat));
    }
    if (worst <= 0) break;
    cx -= fx * (worst + 0.05); cz -= fz * (worst + 0.05);
  }
  // keep out of the plaza
  if (Math.hypot(cx - world.plaza.x, cz - world.plaza.z) < world.plaza.r + d / 2 + 1) return;
  const h = kind === 'back' ? rng.range(9, 15) : rng.range(6, 10.5);
  const b = makeBuilding(rng, cx, cz, rot, w, d, h, kind);
  b.s = sc; b.lossS = sc;
  world.buildings.push(b);
}

function makeBuilding(rng, x, z, rot, w, d, h, kind, extra = {}) {
  const b = { x, z, rot, w, d, h, kind, roof: rng() < 0.75 ? 'gable' : 'flat', overhang: rng() < 0.45, chimneys: rng.int(0, 2), ...extra };
  if (extra.s !== undefined) { b.s = extra.s; b.lossS = extra.s; }
  const fx = Math.sin(rot), fz = Math.cos(rot);
  b.fx = fx; b.fz = fz;
  b.doorX = x + fx * (d / 2); b.doorZ = z + fz * (d / 2);
  b.useX = x + fx * (d / 2 + 1.0); b.useZ = z + fz * (d / 2 + 1.0);
  return b;
}

// ---------------------------------------------------------------- meshes
function buildMeshes(world, rng) {
  const group = new THREE.Group();
  const walls = [];
  const glass = new PartList();
  const boarded = [];

  const glassPart = (g, state, seed) => { g = paint(g, 'aState', [state]); g = paint(g, 'aSeed', [seed]); return g; };

  for (const b of world.buildings) {
    const { x, z, rot, w, d, h } = b;
    const body = box(w, h, d); place(body, x, h / 2, z, rot); walls.push(body);
    if (b.overhang && h > 6) {
      const up = box(w + 0.2, h - 3.2, d + 0.6); place(up, x, 3.2 + (h - 3.2) / 2, z, rot); walls.push(up);
    }
    if (b.roof === 'gable') {
      const rh = rng.range(2.2, 3.6);
      const r = gable(w + 0.4, d + 0.9, rh); place(r, x, h, z, rot); walls.push(r);
    } else {
      const par = box(w + 0.3, 0.6, d + 0.3); place(par, x, h + 0.3, z, rot); walls.push(par);
    }
    for (let c = 0; c < b.chimneys; c++) {
      const lx = rng.range(-w / 2 + 0.8, w / 2 - 0.8), lz = rng.range(-d / 4, d / 4);
      const ch = box(0.7, 2.6, 0.7);
      const cs = Math.cos(rot), sn = Math.sin(rot);
      place(ch, x + lx * cs + lz * sn, h + 2.2, z - lx * sn + lz * cs, rot); walls.push(ch);
    }

    // windows on the street-facing facade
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
        const q = quad(0.95, fl === 0 ? 1.15 : 1.3);
        place(q, x + lx * cs + fz * sn, y, z - lx * sn + fz * cs, rot);
        parts.push(q);
      }
    }
    if (b.savable) {
      // door + door lantern
      const door = quad(1.25, 2.25); place(door, x + frontGround * sn, 1.12, z + frontGround * cs, rot);
      const dl = box(0.32, 0.45, 0.32); const lx = 1.0, lz = frontGround + 0.25;
      place(dl, x + lx * cs + lz * sn, 2.45, z - lx * sn + lz * cs, rot);
      const arm = box(0.06, 0.06, 0.4); place(arm, x + lx * cs + (frontGround + 0.1) * sn, 2.75, z - lx * sn + (frontGround + 0.1) * cs, rot); walls.push(arm);
      const doorG = glassPart(door, 6, 0);
      const winG = parts.length ? merge(parts.map((g) => g)).geometry : null;
      const all = [glassPart(dl, 0, rng())];
      if (winG) all.push(glassPart(winG, 0, rng()));
      b.house.part = glass.add(merge(all).geometry);
      glass.add(doorG);
      b.house.lanternX = x + lx * cs + lz * sn; b.house.lanternZ = z - lx * sn + lz * cs;
      b.house.x = b.useX; b.house.z = b.useZ;
      // a window that glints now and then (a candle moving inside): readable from down the street
      const up = h > 5.6, gl = -w / 2 + (up ? 0.5 : cols - 0.5) * (w / cols), gz = (up ? front : frontGround) + 0.12;
      b.house.glintX = x + gl * cs + gz * sn; b.house.glintZ = z - gl * sn + gz * cs; b.house.glintY = up ? 4.45 : 1.55;
    } else if (parts.length) {
      boarded.push(...parts);
    }
    // props by the door
    if (b.kind === 'main' && rng() < 0.3) {
      const pr = rng() < 0.5 ? new THREE.CylinderGeometry(0.35, 0.35, 0.9, 8).toNonIndexed() : box(0.8, 0.8, 0.8);
      const lx = rng.range(-w / 2 + 0.6, w / 2 - 0.6), lz = d / 2 + 0.5;
      place(pr, x + lx * cs + lz * sn, 0.45, z - lx * sn + lz * cs, rot + rng.range(-0.4, 0.4));
      walls.push(pr);
    }
  }
  if (boarded.length) glass.add(glassPart(merge(boarded).geometry, 3, 0));

  // street lamp posts
  for (const l of world.streetLamps) {
    const post = new THREE.CylinderGeometry(0.06, 0.09, 3.2, 6).toNonIndexed(); place(post, l.x, 1.6, l.z); walls.push(post);
    const base = box(0.32, 0.5, 0.32); place(base, l.x, 0.25, l.z); walls.push(base);
    const cap = new THREE.ConeGeometry(0.34, 0.35, 4).toNonIndexed(); place(cap, l.x, 3.82, l.z, Math.PI / 4); walls.push(cap);
    const bot = box(0.3, 0.08, 0.3); place(bot, l.x, 3.2, l.z); walls.push(bot);
    const head = box(0.28, 0.42, 0.28); place(head, l.x, 3.45, l.z);
    l.part = glass.add(glassPart(head, 5, rng()));
  }

  // beacon / lighthouse
  const B = world.beacon;
  if (world.isHarbour) {
    const tower = new THREE.CylinderGeometry(1.7, 2.4, 15, 12).toNonIndexed(); place(tower, B.x, 7.5, B.z); walls.push(tower);
    for (let i = 0; i < 3; i++) { const band = new THREE.CylinderGeometry(2.3 - i * 0.22, 2.35 - i * 0.22, 0.6, 12).toNonIndexed(); place(band, B.x, 3 + i * 4, B.z); walls.push(band); }
    const gallery = new THREE.CylinderGeometry(2.4, 2.4, 0.3, 12).toNonIndexed(); place(gallery, B.x, 15.1, B.z); walls.push(gallery);
    const roof = new THREE.ConeGeometry(1.8, 1.8, 12).toNonIndexed(); place(roof, B.x, 18.4, B.z); walls.push(roof);
    const lampRoom = new THREE.CylinderGeometry(1.4, 1.4, 2.2, 12).toNonIndexed(); place(lampRoom, B.x, 16.4, B.z);
    B.part = glass.add(glassPart(lampRoom, 5, 0.3));
    const door = quad(1.3, 2.3); place(door, B.x - world.plaza.tx * 2.25, 1.15, B.z - world.plaza.tz * 2.25, Math.atan2(-world.plaza.tx, -world.plaza.tz));
    glass.add(glassPart(door, 6, 0));
    // sea
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(200, 120), new THREE.MeshBasicMaterial({ color: 0x050d10 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(world.plaza.x + world.plaza.tx * 70, -0.4, world.plaza.z + world.plaza.tz * 70);
    sea.rotation.z = Math.atan2(world.plaza.tx, world.plaza.tz);
    group.add(sea);
    world.sea = sea;
    // sea wall
    for (let i = -4; i <= 4; i++) {
      const ang = Math.atan2(world.plaza.tx, world.plaza.tz) + i * 0.2;
      const sx = world.plaza.x + Math.sin(ang) * (world.plaza.r + 0.6), sz = world.plaza.z + Math.cos(ang) * (world.plaza.r + 0.6);
      const bl = box(2.6, 0.9, 0.6); place(bl, sx, 0.45, sz, ang); walls.push(bl);
    }
  } else {
    const plinth = new THREE.CylinderGeometry(1.25, 1.45, 1.1, 8).toNonIndexed(); place(plinth, B.x, 0.55, B.z); walls.push(plinth);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      const leg = box(0.12, 2.6, 0.12); place(leg, B.x + Math.sin(a) * 0.8, 2.3, B.z + Math.cos(a) * 0.8, a, 1, 1, 1, 0.12 * (i % 2 ? 1 : -1)); walls.push(leg);
    }
    const bowl = new THREE.CylinderGeometry(1.0, 0.6, 0.5, 8).toNonIndexed(); place(bowl, B.x, 3.6, B.z); walls.push(bowl);
    const flame = new THREE.CylinderGeometry(0.55, 0.75, 1.1, 8).toNonIndexed(); place(flame, B.x, 4.35, B.z);
    B.part = glass.add(glassPart(flame, 5, 0.6));
  }

  const wallGeo = merge(walls).geometry;
  const wallMesh = new THREE.Mesh(wallGeo, wallMaterial());
  group.add(wallMesh);
  const glassMesh = new THREE.Mesh(glass.build(), glassMaterial());
  group.add(glassMesh);
  world.glass = glass;

  // ground
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of world.route.pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const pad = 45;
  const gw = maxX - minX + pad * 2, gd = maxZ - minZ + pad * 2;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(gw, gd), groundMaterial());
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2 - 10);
  group.add(ground);

  world.group = group;
}

// ---------------------------------------------------------------- walkable space
// Returns a position pushed back inside the street / alleys / plaza (minus radius r).
export function clampWalkable(world, x, z, r = 0.4) {
  const { route, alleys, plaza } = world;
  // plaza
  const pdx = x - plaza.x, pdz = z - plaza.z, pd = Math.hypot(pdx, pdz);
  let ox = x, oz = z, inside = false;
  let bestX = x, bestZ = z, bestD = Infinity;
  if (pd <= plaza.r - r) inside = true;
  else { const k = (plaza.r - r) / pd; const cx = plaza.x + pdx * k, cz = plaza.z + pdz * k; const dd = (cx - x) ** 2 + (cz - z) ** 2; if (dd < bestD) { bestD = dd; bestX = cx; bestZ = cz; } }
  // main street
  if (!inside) {
    const pr = route.project(x, z);
    const maxLat = HALF_W - r;
    const sMin = -3.5 + r, sMax = route.L + 4;
    if (pr.s >= sMin && pr.s <= sMax && Math.abs(pr.lat) <= maxLat) inside = true;
    else {
      const s = clamp(pr.s, sMin, sMax);
      const p = route.sample(s);
      const lat = clamp(pr.lat, -maxLat, maxLat);
      const cx = p.x + p.nx * lat, cz = p.z + p.nz * lat;
      const dd = (cx - x) ** 2 + (cz - z) ** 2;
      if (dd < bestD) { bestD = dd; bestX = cx; bestZ = cz; }
    }
  }
  // alleys
  if (!inside) {
    for (const a of alleys) {
      const rx = x - a.ox, rz = z - a.oz;
      const al = rx * a.ux + rz * a.uz, ac = rx * a.tx + rz * a.tz;
      if (al >= 0 && al <= a.len - r && Math.abs(ac) <= a.hw - r) { inside = true; break; }
      const cal = clamp(al, 0, a.len - r), cac = clamp(ac, -(a.hw - r), a.hw - r);
      const cx = a.ox + a.ux * cal + a.tx * cac, cz = a.oz + a.uz * cal + a.tz * cac;
      const dd = (cx - x) ** 2 + (cz - z) ** 2;
      if (dd < bestD) { bestD = dd; bestX = cx; bestZ = cz; }
    }
  }
  if (!inside) { ox = bestX; oz = bestZ; }
  // round obstacles
  for (const o of world.obstacles) {
    const dx = ox - o.x, dz = oz - o.z, d = Math.hypot(dx, dz), m = o.r + r;
    if (d < m && d > 1e-4) { ox = o.x + dx / d * m; oz = o.z + dz / d * m; }
  }
  return [ox, oz];
}

// Distance along the route that counts for the Tide (alley points use their branch point).
export function routeS(world, x, z) {
  for (const a of world.alleys) {
    const rx = x - a.ox, rz = z - a.oz;
    const al = rx * a.ux + rz * a.uz, ac = rx * a.tx + rz * a.tz;
    if (al > HALF_W * 0.8 && al <= a.len + 1 && Math.abs(ac) <= a.hw + 0.5) return a.s;
  }
  const pd = Math.hypot(x - world.plaza.x, z - world.plaza.z);
  if (pd < world.plaza.r + 0.5) return world.route.L + 4;
  return world.route.project(x, z).s;
}
