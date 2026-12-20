// Seeded district (Reclaim): a grid of blocks and streets, all dark. The Hearth sits in a square at the near (south)
// edge, the great beacon in a square on the far (north) side. Dead street lamps stand at every crossing and halfway
// along every street (some posts are broken: gaps you bridge with planted lamps). Houses with dark windows on the
// blocks; alleys split some blocks; a plaza or a canal with bridges for variety. Night 3: the far edge is the harbour.
//
// Coordinates: x east, z north, both from 0 to world.E. Street line i covers [i*pitch, i*pitch + S].
// Buildings are axis-aligned boxes (rot is a multiple of 90 degrees), so walking is circle-vs-box push-out
// (clampWalkable) and enemies path on the nav grid (src/nav.js).
import * as THREE from 'three';
import { makeRng, hashSeed, paint, merge, PartList, place } from './util.js';
import { groundMaterial, wallMaterial, glassMaterial } from './shaders.js';
import { DATA } from './data.js';

const FAMILIES = ['Pell', 'Harrow', 'Marsh', 'Quill', 'Thorne', 'Ashby', 'Vane', 'Coyle', 'Brindle', 'Locke', 'Moth',
  'Fenwick', 'Grail', 'Hobb', 'Sallow', 'Tindall', 'Wren', 'Bligh', 'Crane', 'Dunmore', 'Ember', 'Kettle', 'Lark', 'Oakes',
  'Pryce', 'Rook', 'Tallow', 'Voss'];

// ---------------------------------------------------------------- geometry helpers
function gable(w, d, rh) {
  // prism along local x, ridge at top, spanning depth d (local z)
  const hw = w / 2, hd = d / 2;
  const v = [
    -hw, 0, -hd, -hw, 0, hd, -hw, rh, 0,
    hw, 0, hd, hw, 0, -hd, hw, rh, 0,
    -hw, 0, hd, hw, 0, hd, hw, rh, 0, -hw, 0, hd, hw, rh, 0, -hw, rh, 0,
    hw, 0, -hd, -hw, 0, -hd, -hw, rh, 0, hw, 0, -hd, -hw, rh, 0, hw, rh, 0,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((v.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}
function box(w, h, d) { return new THREE.BoxGeometry(w, h, d).toNonIndexed(); }
function quad(w, h) { return new THREE.PlaneGeometry(w, h).toNonIndexed(); }

// front direction -> rotation (front = (sin rot, cos rot))
const ROT = { n: 0, s: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };

function makeBuilding(rng, x, z, face, w, d, h, kind, extra = {}) {
  const rot = ROT[face];
  const b = { x, z, rot, face, w, d, h, kind, roof: rng() < 0.75 ? 'gable' : 'flat', overhang: rng() < 0.45, chimneys: rng.int(0, 2), ...extra };
  const fx = Math.round(Math.sin(rot)), fz = Math.round(Math.cos(rot));
  b.fx = fx; b.fz = fz;
  // axis-aligned half extents
  b.hx = fx !== 0 ? d / 2 : w / 2; b.hz = fx !== 0 ? w / 2 : d / 2;
  b.doorX = x + fx * (d / 2); b.doorZ = z + fz * (d / 2);
  b.useX = x + fx * (d / 2 + 1.0); b.useZ = z + fz * (d / 2 + 1.0);
  return b;
}

// tile the span [a0, a1] with widths in [lo, hi]
function tileSpan(rng, a0, a1, lo = 5.5, hi = 9.5) {
  const L = a1 - a0, out = [];
  let s = 0;
  while (L - s > hi) { const w = rng.range(lo, hi); if (L - s - w < lo) break; out.push(w); s += w; }
  out.push(L - s);
  // if the last piece is too wide, split it
  const last = out[out.length - 1];
  if (last > hi) { out[out.length - 1] = last / 2; out.push(last / 2); }
  const res = []; let p = a0;
  for (const w of out) { res.push([p, p + w]); p += w; }
  return res;
}

// ---------------------------------------------------------------- generation
export function generateNight(seed, nightIndex, nightData) {
  const rng = makeRng(hashSeed(seed, 'district', nightIndex));
  const D = DATA.district, N = D.blocks, B = D.blockSize, S = D.streetWidth, pitch = B + S;
  const E = N * pitch + S;
  const isHarbour = !!nightData.harbour;
  const world = { seed, nightIndex, isHarbour, N, B, S, pitch, E, buildings: [], houses: [], streetLamps: [], obstacles: [], water: [],
    blocks: [], alleys: [], bridges: [], plazaBlock: null };
  const lineLo = (i) => i * pitch, lineHi = (i) => i * pitch + S, lineMid = (i) => i * pitch + S / 2;
  const blk0 = (j) => j * pitch + S, blk1 = (j) => (j + 1) * pitch;
  world.lineMid = lineMid; world.blk0 = blk0; world.blk1 = blk1;

  // ---- special blocks
  const hearthCol = Math.floor(N / 2) - (rng() < 0.5 ? 1 : 0);
  const beaconCol = rng.int(0, N - 1);
  const special = new Map();
  special.set(`${hearthCol},0`, 'hearth');
  special.set(`${beaconCol},${N - 1}`, 'beacon');
  if (nightData.plaza) {
    for (let t = 0; t < 20; t++) {
      const c = rng.int(1, N - 2), r = rng.int(2, N - 3);
      if (!special.has(`${c},${r}`)) { special.set(`${c},${r}`, 'plaza'); world.plazaBlock = { c, r }; break; }
    }
  }
  // canal: replaces one horizontal street (between rows), crossed by 2-3 bridges
  let canalLine = -1;
  if (nightData.canal) {
    canalLine = rng.int(2, N - 2);
    const cols = []; for (let i = 0; i <= N; i++) cols.push(i);
    for (let i = cols.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [cols[i], cols[k]] = [cols[k], cols[i]]; }
    const nb = rng() < 0.5 ? 2 : 3;
    world.bridges = cols.slice(0, nb).sort((a, b) => a - b);
    // water rects between bridges
    let x = 0;
    for (const bi of [...world.bridges, N + 1]) {
      const x1 = bi <= N ? lineLo(bi) : E;
      if (x1 - x > 0.1) world.water.push({ x0: x, x1, z0: lineLo(canalLine), z1: lineHi(canalLine) });
      x = bi <= N ? lineHi(bi) : E;
    }
  }
  world.canalLine = canalLine;

  // ---- blocks: fill with buildings
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const x0 = blk0(c), x1 = blk1(c), z0 = blk0(r), z1 = blk1(r);
    const kind = special.get(`${c},${r}`) || 'block';
    const blk = { c, r, x0, x1, z0, z1, kind, id: world.blocks.length };
    world.blocks.push(blk);
    if (kind !== 'block') continue;
    const alley = rng() < D.alleyChance ? (rng() < 0.5 ? 'x' : 'z') : null;
    const A = D.alleyWidth;
    if (alley === 'x') {
      const m = (z0 + z1) / 2;
      world.alleys.push({ x0, x1, z0: m - A / 2, z1: m + A / 2, axis: 'x', block: blk.id });
      fillRow(world, rng, x0, x1, z0, m - A / 2, 'n', blk);
      fillRow(world, rng, x0, x1, m + A / 2, z1, 's', blk);
    } else if (alley === 'z') {
      const m = (x0 + x1) / 2;
      world.alleys.push({ x0: m - A / 2, x1: m + A / 2, z0, z1, axis: 'z', block: blk.id });
      fillCol(world, rng, x0, m - A / 2, z0, z1, 'e', blk);
      fillCol(world, rng, m + A / 2, x1, z0, z1, 'w', blk);
    } else {
      const m = (z0 + z1) / 2;
      fillRow(world, rng, x0, x1, z0, m, 's', blk);
      fillRow(world, rng, x0, x1, m, z1, 'n', blk);
    }
  }

  // ---- outer ring: tall back buildings closing the district (the harbour night leaves the north side to the sea)
  const ring = (side) => {
    const spans = tileSpan(rng, -10, E + 10, 7, 12);
    for (const [a0, a1] of spans) {
      const w = a1 - a0, d = rng.range(7, 10), h = rng.range(9, 15), m = (a0 + a1) / 2;
      if (side === 's') world.buildings.push(makeBuilding(rng, m, -d / 2, 'n', w, d, h, 'back'));
      if (side === 'n') world.buildings.push(makeBuilding(rng, m, E + d / 2, 's', w, d, h, 'back'));
      if (side === 'w') world.buildings.push(makeBuilding(rng, -d / 2, m, 'e', w, d, h, 'back'));
      if (side === 'e') world.buildings.push(makeBuilding(rng, E + d / 2, m, 'w', w, d, h, 'back'));
    }
  };
  ring('s'); ring('w'); ring('e'); if (!isHarbour) ring('n');

  // ---- Hearth, beacon, plaza
  const hb = world.blocks.find((b) => b.kind === 'hearth');
  world.hearth = { x: (hb.x0 + hb.x1) / 2, z: (hb.z0 + hb.z1) / 2, r: 1.6, block: hb };
  world.obstacles.push({ x: world.hearth.x, z: world.hearth.z, r: 1.7, tall: false });
  const bb = world.blocks.find((b) => b.kind === 'beacon');
  const bx = (bb.x0 + bb.x1) / 2, bz = (bb.z0 + bb.z1) / 2;
  world.plaza = { x: bx, z: bz, r: B / 2, tx: 0, tz: 1, block: bb };
  world.beacon = { x: bx, z: bz, r: isHarbour ? 2.4 : 1.3, progress: 0, lit: false };
  world.beacon.useX = bx; world.beacon.useZ = bz - (world.beacon.r + 1.2);
  world.obstacles.push({ x: bx, z: bz, r: world.beacon.r + 0.3, tall: isHarbour });
  if (world.plazaBlock) {
    const pb = world.blocks.find((b) => b.kind === 'plaza');
    world.fountain = { x: (pb.x0 + pb.x1) / 2, z: (pb.z0 + pb.z1) / 2 };
    world.obstacles.push({ x: world.fountain.x, z: world.fountain.z, r: 2.2, tall: false });
  }

  // ---- street lamps: crossings (near the centre) + halfway along every street, on one side
  const isWaterLine = (i) => i === canalLine;
  const posts = [];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    // crossing of vertical street i (x) and horizontal street j (z)
    if (isWaterLine(j) && !world.bridges.includes(i)) continue;
    const ox = rng.sign() * 1.2, oz = rng.sign() * 1.2;
    posts.push({ x: lineMid(i) + ox, z: lineMid(j) + oz, kind: 'cross' });
  }
  const side = (S / 2 - 0.7);
  for (let j = 0; j <= N; j++) for (let c = 0; c < N; c++) {   // horizontal streets (along x)
    if (isWaterLine(j)) continue;
    posts.push({ x: (blk0(c) + blk1(c)) / 2 + rng.range(-1, 1), z: lineMid(j) + rng.sign() * side, kind: 'mid', blocks: [[c, j - 1], [c, j]] });
  }
  for (let i = 0; i <= N; i++) for (let r = 0; r < N; r++) {   // vertical streets (along z)
    posts.push({ x: lineMid(i) + rng.sign() * side, z: (blk0(r) + blk1(r)) / 2 + rng.range(-1, 1), kind: 'mid', blocks: [[i - 1, r], [i, r]] });
  }
  // the streets beside the Hearth and the beacon squares are never broken and stand on the square's side
  const besides = (p, blk) => p.kind === 'mid' && p.blocks.some(([c, r]) => c === blk.c && r === blk.r);
  for (const p of posts) {
    for (const blk of [hb, bb]) if (besides(p, blk)) {
      p.keep = true;
      const cx = (blk.x0 + blk.x1) / 2, cz = (blk.z0 + blk.z1) / 2;
      if (Math.abs(p.z - cz) > Math.abs(p.x - cx)) p.z = lineMid(Math.round((p.z - S / 2) / pitch)) + Math.sign(cz - p.z) * side;
      else p.x = lineMid(Math.round((p.x - S / 2) / pitch)) + Math.sign(cx - p.x) * side;
    }
  }
  for (const p of posts) {
    if (!p.keep && rng() < nightData.brokenLamps) continue;
    world.streetLamps.push({ x: p.x, z: p.z, lit: false, kind: p.kind });
  }
  // plaza lamps
  if (world.fountain) for (const [dx, dz] of [[-5.5, -5.5], [5.5, 5.5]]) world.streetLamps.push({ x: world.fountain.x + dx, z: world.fountain.z + dz, lit: false, kind: 'plaza' });
  // alley lamps
  for (const a of world.alleys) world.streetLamps.push({ x: (a.x0 + a.x1) / 2, z: (a.z0 + a.z1) / 2, lit: false, kind: 'alley' });
  world.streetLamps.forEach((l, i) => { l.id = i; });

  // ---- spatial hash of solid boxes (buildings + water) for walking
  buildSolids(world);

  // ---- saveable houses: front on walkable ground, spread out, not right by the Hearth
  const cands = world.buildings.filter((b) => b.kind === 'main' && b.w >= 5.5 && walkableAt(world, b.useX, b.useZ, 0.5)
    && Math.hypot(b.useX - world.hearth.x, b.useZ - world.hearth.z) > 20);
  for (let i = cands.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [cands[i], cands[k]] = [cands[k], cands[i]]; }
  const want = (DATA.houses.count[nightIndex] ?? 12);
  const chosen = [];
  for (const minD of [24, 18, 13, 9]) {
    for (const b of cands) {
      if (chosen.length >= want) break;
      if (chosen.includes(b) || chosen.some((c) => Math.hypot(c.useX - b.useX, c.useZ - b.useZ) < minD)) continue;
      chosen.push(b);
    }
  }
  const fam = FAMILIES.slice();
  for (const b of chosen) {
    b.savable = true;
    const name = fam.splice(Math.floor(rng() * fam.length), 1)[0] || 'Smith';
    const house = { id: world.houses.length, b, name, state: 'dark', alley: b.alley ? 1 : -1 };
    world.houses.push(house);
    b.house = house;
  }

  buildMeshes(world, rng);
  return world;
}

// a row of buildings along x in [x0,x1] x [z0,z1], all facing `face` ('n' or 's')
function fillRow(world, rng, x0, x1, z0, z1, face, blk) {
  const d = z1 - z0, cz = (z0 + z1) / 2;
  for (const [a, b] of tileSpan(rng, x0, x1)) {
    const bl = makeBuilding(rng, (a + b) / 2, cz, face, b - a, d, rng.range(6, 10.5), 'main', { block: blk.id, alley: d < 9 && world.alleys.some((al) => al.block === blk.id) });
    world.buildings.push(bl);
  }
}
function fillCol(world, rng, x0, x1, z0, z1, face, blk) {
  const d = x1 - x0, cx = (x0 + x1) / 2;
  for (const [a, b] of tileSpan(rng, z0, z1)) {
    const bl = makeBuilding(rng, cx, (a + b) / 2, face, b - a, d, rng.range(6, 10.5), 'main', { block: blk.id, alley: true });
    world.buildings.push(bl);
  }
}

// ---------------------------------------------------------------- solids + walking
const HC = 10;
function buildSolids(world) {
  const solids = [];
  for (const b of world.buildings) solids.push({ x0: b.x - b.hx, x1: b.x + b.hx, z0: b.z - b.hz, z1: b.z + b.hz });
  for (const w of world.water) solids.push({ ...w, water: true });
  const hash = new Map();
  for (const s of solids) {
    for (let cx = Math.floor(s.x0 / HC); cx <= Math.floor(s.x1 / HC); cx++)
      for (let cz = Math.floor(s.z0 / HC); cz <= Math.floor(s.z1 / HC); cz++) {
        const k = cx * 4096 + cz; if (!hash.has(k)) hash.set(k, []); hash.get(k).push(s);
      }
  }
  world.solids = solids; world.solidHash = hash;
}
function nearSolids(world, x, z) { return world.solidHash.get(Math.floor(x / HC) * 4096 + Math.floor(z / HC)) || EMPTY; }
const EMPTY = [];
// the hash cells a circle at (x, z) of radius r can touch (1, 2 or 4 lists; duplicates only cost a re-check)
function solidsAround(world, x, z, r) {
  const out = [], seen = new Set();
  for (const ox of [-r, r]) for (const oz of [-r, r]) {
    const k = Math.floor((x + ox) / HC) * 4096 + Math.floor((z + oz) / HC);
    if (seen.has(k)) continue; seen.add(k);
    const l = world.solidHash.get(k); if (l) out.push(l);
  }
  return out;
}

// Is (x, z) free for a circle of radius r (inside the district, not in a building, the water or an obstacle)?
export function walkableAt(world, x, z, r = 0.4) {
  if (x < r || z < r || x > world.E - r || z > world.E - r) return false;
  for (const arr of solidsAround(world, x, z, r)) {
    for (const s of arr) {
      if (x > s.x0 - r && x < s.x1 + r && z > s.z0 - r && z < s.z1 + r) {
        // rounded corners
        const cx = Math.max(s.x0, Math.min(s.x1, x)), cz = Math.max(s.z0, Math.min(s.z1, z));
        if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return false;
      }
    }
  }
  for (const o of world.obstacles) if ((x - o.x) ** 2 + (z - o.z) ** 2 < (o.r + r) ** 2) return false;
  return true;
}

// Returns a position pushed out of buildings / water / obstacles and kept inside the district.
export function clampWalkable(world, x, z, r = 0.4, air = false) {
  for (let it = 0; it < 3; it++) {
    let moved = false;
    for (const arr of solidsAround(world, x, z, r)) {
      for (const s of arr) {
        if (x <= s.x0 - r || x >= s.x1 + r || z <= s.z0 - r || z >= s.z1 + r) continue;
        const cx = Math.max(s.x0, Math.min(s.x1, x)), cz = Math.max(s.z0, Math.min(s.z1, z));
        const dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
        if (d2 > 1e-8) {
          if (d2 >= r * r) continue;
          const d = Math.sqrt(d2); x = cx + dx / d * r; z = cz + dz / d * r; moved = true;
        } else {
          // centre inside the box: out along the shallowest side
          const pl = x - s.x0, pr = s.x1 - x, pd = z - s.z0, pu = s.z1 - z, m = Math.min(pl, pr, pd, pu);
          if (m === pl) x = s.x0 - r; else if (m === pr) x = s.x1 + r; else if (m === pd) z = s.z0 - r; else z = s.z1 + r;
          moved = true;
        }
      }
    }
    for (const o of world.obstacles) {
      if (air && !o.tall) continue;   // mid-jump: low obstacles pass under
      const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz), m = o.r + r;
      if (d < m && d > 1e-4) { x = o.x + dx / d * m; z = o.z + dz / d * m; moved = true; }
    }
    x = Math.max(r, Math.min(world.E - r, x)); z = Math.max(r, Math.min(world.E - r, z));
    if (!moved) break;
  }
  return [x, z];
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
      const door = quad(1.25, 2.25); place(door, x + frontGround * sn, 1.12, z + frontGround * cs, rot);
      const dl = box(0.32, 0.45, 0.32); const lx = 1.0, lz = frontGround + 0.25;
      place(dl, x + lx * cs + lz * sn, 2.45, z - lx * sn + lz * cs, rot);
      const arm = box(0.06, 0.06, 0.4); place(arm, x + lx * cs + (frontGround + 0.1) * sn, 2.75, z - lx * sn + (frontGround + 0.1) * cs, rot); walls.push(arm);
      const doorG = glassPart(door, 6, 0);
      const winG = parts.length ? merge(parts).geometry : null;
      const all = [glassPart(dl, 0, rng())];
      if (winG) all.push(glassPart(winG, 0, rng()));
      b.house.part = glass.add(merge(all).geometry);
      glass.add(doorG);
      b.house.lanternX = x + lx * cs + lz * sn; b.house.lanternZ = z - lx * sn + lz * cs;
      b.house.x = b.useX; b.house.z = b.useZ;
      // the house's light sits a little out in the street, in front of the door
      b.house.lightX = x + (d / 2 + 1.6) * sn; b.house.lightZ = z + (d / 2 + 1.6) * cs;
      const up = h > 5.6, gl = -w / 2 + (up ? 0.5 : cols - 0.5) * (w / cols), gz = (up ? front : frontGround) + 0.12;
      b.house.glintX = x + gl * cs + gz * sn; b.house.glintZ = z - gl * sn + gz * cs; b.house.glintY = up ? 4.45 : 1.55;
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
  for (const l of world.streetLamps) {
    const post = new THREE.CylinderGeometry(0.06, 0.09, 3.2, 6).toNonIndexed(); place(post, l.x, 1.6, l.z); walls.push(post);
    const base = box(0.32, 0.5, 0.32); place(base, l.x, 0.25, l.z); walls.push(base);
    const cap = new THREE.ConeGeometry(0.34, 0.35, 4).toNonIndexed(); place(cap, l.x, 3.82, l.z, Math.PI / 4); walls.push(cap);
    const bot = box(0.3, 0.08, 0.3); place(bot, l.x, 3.2, l.z); walls.push(bot);
    const head = box(0.28, 0.42, 0.28); place(head, l.x, 3.45, l.z);
    l.part = glass.add(glassPart(head, 5, rng()));
  }

  // the Hearth: a great iron brazier on a stepped plinth
  {
    const H = world.hearth;
    const st1 = new THREE.CylinderGeometry(2.4, 2.6, 0.35, 10).toNonIndexed(); place(st1, H.x, 0.17, H.z); walls.push(st1);
    const st2 = new THREE.CylinderGeometry(1.7, 1.9, 0.6, 10).toNonIndexed(); place(st2, H.x, 0.65, H.z); walls.push(st2);
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3;
      const leg = box(0.16, 1.6, 0.16); place(leg, H.x + Math.sin(a) * 0.9, 1.7, H.z + Math.cos(a) * 0.9, a, 1, 1, 1, 0.15); walls.push(leg);
    }
    const bowl = new THREE.CylinderGeometry(1.5, 0.8, 0.7, 10).toNonIndexed(); place(bowl, H.x, 2.6, H.z); walls.push(bowl);
    const flame = new THREE.ConeGeometry(0.85, 1.5, 7).toNonIndexed(); place(flame, H.x, 3.65, H.z);
    H.part = glass.add(glassPart(flame, 4, 0.2));
  }
  // plaza fountain
  if (world.fountain) {
    const F = world.fountain;
    const basin = new THREE.CylinderGeometry(2.1, 2.2, 0.6, 12).toNonIndexed(); place(basin, F.x, 0.3, F.z); walls.push(basin);
    const col = new THREE.CylinderGeometry(0.3, 0.45, 2.2, 8).toNonIndexed(); place(col, F.x, 1.4, F.z); walls.push(col);
    const top = new THREE.CylinderGeometry(0.9, 0.4, 0.3, 8).toNonIndexed(); place(top, F.x, 2.5, F.z); walls.push(top);
  }
  // canal: kerbs along the water, rails on the bridges
  for (const w of world.water) {
    for (const zz of [w.z0 + 0.15, w.z1 - 0.15]) { const k = box(w.x1 - w.x0, 0.45, 0.3); place(k, (w.x0 + w.x1) / 2, 0.22, zz); walls.push(k); }
    const water = new THREE.Mesh(new THREE.PlaneGeometry(w.x1 - w.x0, w.z1 - w.z0 - 0.6), new THREE.MeshBasicMaterial({ color: 0x050f12 }));
    water.rotation.x = -Math.PI / 2; water.position.set((w.x0 + w.x1) / 2, 0.03, (w.z0 + w.z1) / 2);
    group.add(water);
  }
  for (const bi of world.bridges) {
    const z0 = world.canalLine * world.pitch, z1 = z0 + world.S;
    for (const xx of [bi * world.pitch + 0.15, bi * world.pitch + world.S - 0.15]) {
      if (xx < 0.5 || xx > world.E - 0.5) continue;
      const rail = box(0.15, 0.9, z1 - z0); place(rail, xx, 0.45, (z0 + z1) / 2); walls.push(rail);
    }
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
    const door = quad(1.3, 2.3); place(door, B.x, 1.15, B.z - 2.25, Math.PI);
    glass.add(glassPart(door, 6, 0));
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(world.E + 260, 140), new THREE.MeshBasicMaterial({ color: 0x050d10 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(world.E / 2, 0.02, world.E + 70.5);
    group.add(sea);
    world.sea = sea;
    // sea wall along the north edge
    for (let x = 1.3; x < world.E; x += 2.8) { const bl = box(2.6, 0.9, 0.6); place(bl, x, 0.45, world.E + 0.3); walls.push(bl); }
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

  const wallMesh = new THREE.Mesh(merge(walls).geometry, wallMaterial());
  group.add(wallMesh);
  const glassMesh = new THREE.Mesh(glass.build(), glassMaterial());
  group.add(glassMesh);
  world.glass = glass;

  const pad = 60;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(world.E + pad * 2, world.E + pad * 2), groundMaterial());
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(world.E / 2, 0, world.E / 2);
  group.add(ground);
  world.group = group;
}

// which block (index) a point belongs to for the map: the block whose rectangle (grown by half a street) contains it
export function blockAt(world, x, z) {
  const p = world.pitch, S = world.S;
  const c = Math.max(0, Math.min(world.N - 1, Math.floor((x - S / 2) / p)));
  const r = Math.max(0, Math.min(world.N - 1, Math.floor((z - S / 2) / p)));
  return r * world.N + c;
}
