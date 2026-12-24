// Seeded district (Reclaim): a grid of blocks and streets, all dark. The Hearth sits in a square at the near (south)
// edge, the great beacon in a square on the far (north) side. Dead street lamps stand at every crossing and halfway
// along every street (some posts are broken: gaps you bridge with planted lamps). Houses with dark windows on the
// blocks; alleys split some blocks; a plaza or a canal with bridges for variety. Night 3: the far edge is the harbour.
//
// Coordinates: x east, z north, both from 0 to world.E. Street line i covers [i*pitch, i*pitch + S].
// Buildings are axis-aligned boxes (rot is a multiple of 90 degrees), so walking is circle-vs-box push-out
// (clampWalkable) and enemies path on the nav grid (src/nav.js).
// Layout only (data + the queries the rules use): no three.js, no meshes. view/worldView.js builds the district's
// meshes from this layout, continuing the same seeded RNG (world.viewRng), so the district looks as before.
import { makeRng, hashSeed } from '../core/math.js';
import { DATA } from '../core/data.js';
import { flag } from '../core/flags.js';
import { streetLayout, routeOf, WIDTH } from './streets.js';

const FAMILIES = ['Pell', 'Harrow', 'Marsh', 'Quill', 'Thorne', 'Ashby', 'Vane', 'Coyle', 'Brindle', 'Locke', 'Moth',
  'Fenwick', 'Grail', 'Hobb', 'Sallow', 'Tindall', 'Wren', 'Bligh', 'Crane', 'Dunmore', 'Ember', 'Kettle', 'Lark', 'Oakes',
  'Pryce', 'Rook', 'Tallow', 'Voss'];

// ---------------------------------------------------------------- building helpers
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
// v8.15: districts are street networks (rules/streets.js); #flags=-streets for the old 6x6 grid.
export function generateNight(seed, nightIndex, nightData) {
  return flag('streets') ? streetNight(seed, nightIndex, nightData) : gridNight(seed, nightIndex, nightData);
}

function gridNight(seed, nightIndex, nightData) {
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
  const ring = (side) => outerRing(world, rng, side);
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

  chooseHouses(world, rng, nightIndex);
  houseSpots(world);
  world.viewRng = rng;   // the meshes (view/worldView.js) draw the rest of this stream, after all layout draws
  return world;
}

// ---- saveable houses: front on walkable ground, spread out, not right by the Hearth
function chooseHouses(world, rng, nightIndex) {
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
}

// ---------------------------------------------------------------- v8.15: the street-network district
// Tries seeded layouts until the walk from the Hearth to the beacon winds (at least 1.45x the straight line, no
// straight stretch over 55 m); keeps the best if none does in 12 tries. Same world shape as gridNight, except:
// buildings stand at any angle (b.rot; solids carry their rotation), world.blocks are the terrace blocks found on the
// 1 m raster (world.blockMap: block id per cell), world.bridges are bridge objects, no grid fields (N, pitch, lineMid).
function streetNight(seed, nightIndex, nightData) {
  const D = DATA.district, E = D.blocks * (D.blockSize + D.streetWidth) + D.streetWidth;
  const isHarbour = !!nightData.harbour;
  const opts = { canal: !!nightData.canal, harbour: isHarbour, market: true, maxBridges: 3 };
  let L = null, rng = null, best = -Infinity;
  for (let attempt = 0; attempt < 12; attempt++) {
    const r = makeRng(hashSeed(seed, 'district', nightIndex, attempt));
    const lay = streetLayout(r, E, opts), rt = routeOf(lay);
    if (!(rt.len < Infinity)) continue;
    const score = rt.len / rt.straight - (rt.longest > 55 ? 1 : 0);
    if (score > best) { best = score; L = lay; rng = r; L.route = rt; L.attempt = attempt; }
    if (rt.len / rt.straight >= 1.45 && rt.longest <= 55) break;
  }
  const world = { seed, nightIndex, isHarbour, E, S: WIDTH.street, buildings: [], houses: [], streetLamps: [], obstacles: [], water: [],
    blocks: [], alleys: [], bridges: [], plazaBlock: null, canalLine: -1, streets: L.streets, squares: L.squares,
    canal: L.canal, layoutTry: L.attempt, route: { len: L.route.len, straight: L.route.straight, turns: L.route.turns } };

  // ---- buildings from the layout (terraces), then the tall back buildings closing the district
  for (const lb of L.buildings) {
    const b = rotBuilding(rng, lb.x, lb.z, lb.rot, lb.w, lb.d, lb.h, 'main', { street: lb.street.id, alley: lb.street.kind === 'lane' });
    world.buildings.push(b);
  }
  outerRing(world, rng, 's'); outerRing(world, rng, 'w'); outerRing(world, rng, 'e');
  if (!isHarbour) outerRing(world, rng, 'n');

  // ---- the canal: water cells (not under a bridge) merged into row runs
  if (L.canal) {
    const n = L.n, wet = (i, j) => {
      const x = i + 0.5, z = j + 0.5;
      let dc = Infinity;
      for (let k = 0; k + 1 < L.canal.pts.length; k++) dc = Math.min(dc, segDistW(x, z, L.canal.pts[k], L.canal.pts[k + 1]));
      if (dc >= L.canal.w / 2) return false;
      for (const br of L.bridges) if (br.x2 !== undefined && segDistW(x, z, [br.x, br.z], [br.x2, br.z2]) < br.w / 2) return false;
      return true;
    };
    L.wet = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) {
      let run = -1;
      for (let i = 0; i <= n; i++) {
        const w = i < n && wet(i, j);
        if (w) L.wet[j * n + i] = 1;
        if (w && run < 0) run = i;
        if (!w && run >= 0) { world.water.push({ x0: run, x1: i, z0: j, z1: j + 1 }); run = -1; }
      }
    }
    for (const br of L.bridges) if (br.x2 !== undefined) world.bridges.push({ x: br.x, z: br.z, x2: br.x2, z2: br.z2, w: br.w });
  }

  // ---- squares: the Hearth, the beacon (lighthouse on the harbour night), the market (with the fountain on plaza nights)
  const sq = (k) => L.squares.find((q) => q.kind === k);
  const hq = sq('hearth'), bq = sq('beacon'), mq = sq('market');
  world.hearth = { x: hq.x, z: hq.z, r: 1.6, block: null };
  world.obstacles.push({ x: hq.x, z: hq.z, r: 1.7, tall: false });
  world.plaza = { x: bq.x, z: bq.z, r: Math.min(bq.hw, bq.hd), tx: 0, tz: 1, block: null };
  world.beacon = { x: bq.x, z: bq.z, r: isHarbour ? 2.4 : 1.3, progress: 0, lit: false };
  world.beacon.useX = bq.x; world.beacon.useZ = bq.z - (world.beacon.r + 1.2);
  world.obstacles.push({ x: bq.x, z: bq.z, r: world.beacon.r + 0.3, tall: isHarbour });
  if (mq && nightData.plaza) {
    world.fountain = { x: mq.x, z: mq.z };
    world.plazaBlock = { x: mq.x, z: mq.z };
    world.obstacles.push({ x: mq.x, z: mq.z, r: 2.2, tall: false });
  }

  buildSolids(world);
  // ---- yards: ground that is neither street, square, towpath, water nor building is solid (the backs of the
  // terraces); a 1 m raster the walking checks read (world.yard)
  {
    const n = L.n, yard = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = j * n + i;
      if (L.open[c] || (L.wet && L.wet[c])) continue;
      if (walkableAt(world, i + 0.5, j + 0.5, 0.05)) yard[c] = 1;
    }
    world.yard = yard; world.yardN = n;
    // pockets: walkable ground you can't reach from the Hearth (a towpath cut off by buildings, a sliver behind a
    // corner) is sealed too, so no lamp, house or Murk spawn ends up in one (same clearance as rules/nav.js)
    const walk = new Uint8Array(n * n), seen = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) walk[j * n + i] = !yard[j * n + i] && walkableAt(world, i + 0.5, j + 0.5, 0.45) ? 1 : 0;
    let c0 = Math.floor(world.hearth.z - 4) * n + Math.floor(world.hearth.x);
    const stack = [c0]; seen[c0] = 1;
    while (stack.length) {
      const c = stack.pop(), i = c % n, j = Math.floor(c / n);
      for (const k of [i > 0 ? c - 1 : -1, i < n - 1 ? c + 1 : -1, j > 0 ? c - n : -1, j < n - 1 ? c + n : -1])
        if (k >= 0 && walk[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
    }
    for (let c = 0; c < n * n; c++) if (walk[c] && !seen[c] && !(L.wet && L.wet[c])) yard[c] = 1;
  }

  // ---- street lamps: along every street every lampSpacing, alternating sides; the first on a side street is a
  // heavy crossing post; one at each lane's middle; never broken near the Hearth or the beacon
  const posts = [];
  const tooClose = (x, z, m) => posts.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < m * m);
  for (const s of L.streets) {
    if (s.kind === 'lane') {
      const [x, z, tx, tz] = streetPoint(s.pts, s.len / 2);
      posts.push({ x: x - tz * (s.w / 2 - 0.5), z: z + tx * (s.w / 2 - 0.5), kind: 'alley' });
      continue;
    }
    let side = rng.sign(), first = true;
    for (let d = rng.range(3, 8); d < s.len - 2; d += D.lampSpacing) {
      const [x, z, tx, tz] = streetPoint(s.pts, d), o = s.w / 2 - 0.7;
      const px = x - tz * side * o, pz = z + tx * side * o;
      side = -side;
      if (tooClose(px, pz, 6) || !walkableAt(world, px, pz, 0.5)) continue;
      posts.push({ x: px, z: pz, kind: first && s.kind !== 'high' ? 'cross' : 'mid' });
      first = false;
    }
  }
  if (world.fountain) {
    const c = mq.ax, sn = mq.az;
    for (const [dx, dz] of [[-5.5, -5.5], [5.5, 5.5]]) posts.push({ x: mq.x + dx * c - dz * sn, z: mq.z + dx * sn + dz * c, kind: 'plaza', keep: true });
  }
  for (const p of posts) {
    const keep = p.keep || Math.hypot(p.x - hq.x, p.z - hq.z) < 22 || Math.hypot(p.x - bq.x, p.z - bq.z) < 24;
    if (!keep && p.kind !== 'plaza' && rng() < nightData.brokenLamps) continue;
    if (!walkableAt(world, p.x, p.z, 0.5)) continue;
    world.streetLamps.push({ x: p.x, z: p.z, lit: false, kind: p.kind });
  }
  world.streetLamps.forEach((l, i) => { l.id = i; });

  // ---- blocks: 4-connected runs of solid ground (terraces + yards) on the raster, for the map and reclaim shares
  findBlocks(world, L);

  chooseHouses(world, rng, nightIndex);
  houseSpots(world);
  world.viewRng = rng;   // the meshes (view/worldView.js) draw the rest of this stream, after all layout draws
  return world;
}

function segDistW(x, z, a, b) {
  const abx = b[0] - a[0], abz = b[1] - a[1], l2 = abx * abx + abz * abz;
  let t = l2 > 0 ? ((x - a[0]) * abx + (z - a[1]) * abz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(a[0] + abx * t - x, a[1] + abz * t - z);
}
function streetPoint(pts, d) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], L = Math.hypot(dx, dz);
    if (d <= L || i + 2 === pts.length) { const k = L > 0 ? 1 / L : 0, t = Math.min(d, L); return [pts[i][0] + dx * k * t, pts[i][1] + dz * k * t, dx * k, dz * k]; }
    d -= L;
  }
  return [pts[0][0], pts[0][1], 1, 0];
}

// a building at any angle: front = (sin rot, cos rot); hx / hz are its axis-aligned half extents (for the hash)
function rotBuilding(rng, x, z, rot, w, d, h, kind, extra) {
  const b = { x, z, rot, face: null, w, d, h, kind, roof: rng() < 0.75 ? 'gable' : 'flat', overhang: rng() < 0.45, chimneys: rng.int(0, 2) };
  for (const k in extra) b[k] = extra[k];
  const fx = Math.sin(rot), fz = Math.cos(rot);
  b.fx = fx; b.fz = fz;
  b.hx = Math.abs(fx) * d / 2 + Math.abs(fz) * w / 2; b.hz = Math.abs(fz) * d / 2 + Math.abs(fx) * w / 2;
  b.doorX = x + fx * (d / 2); b.doorZ = z + fz * (d / 2);
  b.useX = x + fx * (d / 2 + 1.0); b.useZ = z + fz * (d / 2 + 1.0);
  b.angled = true;
  return b;
}

function findBlocks(world, L) {
  const n = L.n, map = new Int16Array(n * n).fill(-1), solid = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) solid[j * n + i] = !L.open[j * n + i] && !(L.wet && L.wet[j * n + i]) ? 1 : 0;
  const stack = [];
  for (let c0 = 0; c0 < n * n; c0++) {
    if (!solid[c0] || map[c0] >= 0) continue;
    if (L.wet && L.wet[c0]) continue;
    const id = world.blocks.length, blk = { id, kind: 'block', x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, cells: 0 };
    stack.push(c0); map[c0] = id;
    while (stack.length) {
      const c = stack.pop(), i = c % n, j = Math.floor(c / n);
      blk.cells++; blk.x0 = Math.min(blk.x0, i); blk.x1 = Math.max(blk.x1, i + 1); blk.z0 = Math.min(blk.z0, j); blk.z1 = Math.max(blk.z1, j + 1);
      for (const k of [i > 0 ? c - 1 : -1, i < n - 1 ? c + 1 : -1, j > 0 ? c - n : -1, j < n - 1 ? c + n : -1]) {
        if (k >= 0 && solid[k] && map[k] < 0 && !(L.wet && L.wet[k])) { map[k] = id; stack.push(k); }
      }
    }
    world.blocks.push(blk);
  }
  world.blockMap = map;
}

// tall back buildings closing one side of the district (same draws as ever: generateNight's order)
function outerRing(world, rng, side) {
  const E = world.E, spans = tileSpan(rng, -10, E + 10, 7, 12);
  for (const [a0, a1] of spans) {
    const w = a1 - a0, d = rng.range(7, 10), h = rng.range(9, 15), m = (a0 + a1) / 2;
    if (side === 's') world.buildings.push(makeBuilding(rng, m, -d / 2, 'n', w, d, h, 'back'));
    if (side === 'n') world.buildings.push(makeBuilding(rng, m, E + d / 2, 's', w, d, h, 'back'));
    if (side === 'w') world.buildings.push(makeBuilding(rng, -d / 2, m, 'e', w, d, h, 'back'));
    if (side === 'e') world.buildings.push(makeBuilding(rng, E + d / 2, m, 'w', w, d, h, 'back'));
  }
}

// ---------------------------------------------------------------- authored districts (v8.10 First Round tutorial)
// The same world shape generateNight returns (so nav, chain, lamps, houses, stations, the map and the meshes all work
// unchanged), built from a hand-written layout instead of the seeded generator:
//   L = { name, N, special: { 'c,r': 'hearth' | 'beacon' }, custom: { 'c,r': (world, rng, blk, api) => {} },
//         lamps: [[x, z, kind]], seed }
// Every ordinary block is filled the generator's way (two rows of houses) from a fixed RNG, so it looks the same every
// time; a `custom` block builds its own buildings (api.makeBuilding / fillRow / fillCol) and may mark one savable house
// with api.house(b, name). Street lamps sit exactly where the layout says (a missing post is a gap to plant across).
export function authoredDistrict(L) {
  const rng = makeRng(hashSeed(L.seed || 'authored', 'district', 0));
  const D = DATA.district, N = L.N, B = D.blockSize, S = D.streetWidth, pitch = B + S;
  const E = N * pitch + S;
  const world = { seed: L.seed || 0, nightIndex: 0, isHarbour: false, N, B, S, pitch, E, buildings: [], houses: [], streetLamps: [], obstacles: [], water: [],
    blocks: [], alleys: [], bridges: [], plazaBlock: null, canalLine: -1, authored: L.name || 'authored' };
  const lineMid = (i) => i * pitch + S / 2, blk0 = (j) => j * pitch + S, blk1 = (j) => (j + 1) * pitch;
  world.lineMid = lineMid; world.blk0 = blk0; world.blk1 = blk1;
  const houses = [];
  const api = { makeBuilding, fillRow, fillCol, house: (b, name) => { houses.push([b, name]); return b; } };
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const x0 = blk0(c), x1 = blk1(c), z0 = blk0(r), z1 = blk1(r);
    const kind = (L.special && L.special[`${c},${r}`]) || 'block';
    const blk = { c, r, x0, x1, z0, z1, kind, id: world.blocks.length };
    world.blocks.push(blk);
    if (kind !== 'block') continue;
    const own = L.custom && L.custom[`${c},${r}`];
    if (own) { own(world, rng, blk, api); continue; }
    const m = (z0 + z1) / 2;
    fillRow(world, rng, x0, x1, z0, m, 's', blk);
    fillRow(world, rng, x0, x1, m, z1, 'n', blk);
  }
  for (const side of ['s', 'w', 'e', 'n']) outerRing(world, rng, side);
  const hb = world.blocks.find((b) => b.kind === 'hearth');
  world.hearth = { x: (hb.x0 + hb.x1) / 2, z: (hb.z0 + hb.z1) / 2, r: 1.6, block: hb };
  world.obstacles.push({ x: world.hearth.x, z: world.hearth.z, r: 1.7, tall: false });
  const bb = world.blocks.find((b) => b.kind === 'beacon');
  const bx = (bb.x0 + bb.x1) / 2, bz = (bb.z0 + bb.z1) / 2;
  world.plaza = { x: bx, z: bz, r: B / 2, tx: 0, tz: 1, block: bb };
  world.beacon = { x: bx, z: bz, r: 1.3, progress: 0, lit: false };
  world.beacon.useX = bx; world.beacon.useZ = bz - (world.beacon.r + 1.2);
  world.obstacles.push({ x: bx, z: bz, r: world.beacon.r + 0.3, tall: false });
  for (const [x, z, kind] of L.lamps) world.streetLamps.push({ x, z, lit: false, kind: kind || 'mid' });
  world.streetLamps.forEach((l, i) => { l.id = i; });
  buildSolids(world);
  for (const [b, name] of houses) {
    b.savable = true;
    const house = { id: world.houses.length, b, name, state: 'dark', alley: -1 };
    world.houses.push(house);
    b.house = house;
  }
  houseSpots(world);
  world.viewRng = rng;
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
  for (const b of world.buildings) {
    const sd = { x0: b.x - b.hx, x1: b.x + b.hx, z0: b.z - b.hz, z1: b.z + b.hz };
    // v8.15: an angled building is an oriented box: local u along its frontage (fz, -fx), v towards its front (fx, fz)
    if (b.angled) { sd.rot = true; sd.cx = b.x; sd.cz = b.z; sd.fx = b.fx; sd.fz = b.fz; sd.hw = b.w / 2; sd.hd = b.d / 2; }
    solids.push(sd);
  }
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
  if (world.yard && yardHit(world, x, z, r)) return false;
  for (const arr of solidsAround(world, x, z, r)) {
    for (const s of arr) {
      if (x > s.x0 - r && x < s.x1 + r && z > s.z0 - r && z < s.z1 + r) {
        if (s.rot) {
          const dx = x - s.cx, dz = z - s.cz, u = dx * s.fz - dz * s.fx, v = dx * s.fx + dz * s.fz;
          const cu = Math.max(-s.hw, Math.min(s.hw, u)), cv = Math.max(-s.hd, Math.min(s.hd, v));
          if ((u - cu) ** 2 + (v - cv) ** 2 < r * r) return false;
          continue;
        }
        // rounded corners
        const cx = Math.max(s.x0, Math.min(s.x1, x)), cz = Math.max(s.z0, Math.min(s.z1, z));
        if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return false;
      }
    }
  }
  for (const o of world.obstacles) if ((x - o.x) ** 2 + (z - o.z) ** 2 < (o.r + r) ** 2) return false;
  return true;
}

// v8.15: does a circle touch a solid yard cell (1 m boxes)?
function yardHit(world, x, z, r) {
  const n = world.yardN, Y = world.yard;
  for (let j = Math.max(0, Math.floor(z - r)); j <= Math.min(n - 1, Math.floor(z + r)); j++)
    for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(n - 1, Math.floor(x + r)); i++) {
      if (!Y[j * n + i]) continue;
      const cx = Math.max(i, Math.min(i + 1, x)), cz = Math.max(j, Math.min(j + 1, z));
      if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true;
    }
  return false;
}

// Returns a position pushed out of buildings / water / obstacles and kept inside the district.
export function clampWalkable(world, x, z, r = 0.4, air = false) {
  for (let it = 0; it < 3; it++) {
    let moved = false;
    for (const arr of solidsAround(world, x, z, r)) {
      for (const s of arr) {
        if (x <= s.x0 - r || x >= s.x1 + r || z <= s.z0 - r || z >= s.z1 + r) continue;
        if (s.rot) {
          const ox = x - s.cx, oz = z - s.cz, u = ox * s.fz - oz * s.fx, v = ox * s.fx + oz * s.fz;
          const cu = Math.max(-s.hw, Math.min(s.hw, u)), cv = Math.max(-s.hd, Math.min(s.hd, v));
          let du = u - cu, dv = v - cv, nu = u, nv = v;
          const d2r = du * du + dv * dv;
          if (d2r > 1e-8) {
            if (d2r >= r * r) continue;
            const d = Math.sqrt(d2r); nu = cu + du / d * r; nv = cv + dv / d * r;
          } else {
            const pl = u + s.hw, pr = s.hw - u, pd = v + s.hd, pu = s.hd - v, m = Math.min(pl, pr, pd, pu);
            if (m === pl) nu = -s.hw - r; else if (m === pr) nu = s.hw + r; else if (m === pd) nv = -s.hd - r; else nv = s.hd + r;
          }
          x = s.cx + nu * s.fz + nv * s.fx; z = s.cz - nu * s.fx + nv * s.fz; moved = true;
          continue;
        }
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
    if (world.yard) {
      const n = world.yardN, Y = world.yard;
      for (let j = Math.max(0, Math.floor(z - r)); j <= Math.min(n - 1, Math.floor(z + r)); j++)
        for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(n - 1, Math.floor(x + r)); i++) {
          if (!Y[j * n + i]) continue;
          const cx = Math.max(i, Math.min(i + 1, x)), cz = Math.max(j, Math.min(j + 1, z)), dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          if (d2 > 1e-8) { const d = Math.sqrt(d2); x = cx + dx / d * r; z = cz + dz / d * r; }
          else { const pl = x - i, pr = i + 1 - x, pd = z - j, pu = j + 1 - z, m = Math.min(pl, pr, pd, pu); if (m === pl) x = i - r; else if (m === pr) x = i + 1 + r; else if (m === pd) z = j - r; else z = j + 1 + r; }
          moved = true;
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
  // v8.15 street districts: pushed deep into the terraces (a shove into a wall, a spawn on a seam), push-out can
  // bounce between solid cells; then step to the nearest walkable cell centre (rings out to 20 m)
  if (world.yard && !walkableAt(world, x, z, r * 0.5)) {
    const i0 = Math.floor(x), j0 = Math.floor(z);
    for (let R = 1; R <= 20; R++) {
      let bx = 0, bz = 0, bd = Infinity;
      for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== R) continue;
        const cx = i0 + di + 0.5, cz = j0 + dj + 0.5;
        if (!walkableAt(world, cx, cz, r)) continue;
        const d = (cx - x) ** 2 + (cz - z) ** 2;
        if (d < bd) { bd = d; bx = cx; bz = cz; }
      }
      if (bd < Infinity) { x = bx; z = bz; break; }
    }
  }
  return [x, z];
}

// where a saved house's lights and glints sit (rules data: the house light, the door lantern, the window glint);
// computed with the same expressions the mesh builder uses for the door and windows
function houseSpots(world) {
  for (const house of world.houses) {
    const b = house.b;
    const { x, z, rot, w, d, h } = b;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const front = d / 2 + (b.overhang ? 0.33 : 0) + 0.03;
    const frontGround = d / 2 + 0.03;
    const cols = Math.max(2, Math.floor(w / 2.1));
    const lx = 1.0, lz = frontGround + 0.25;
    b.house.lanternX = x + lx * cs + lz * sn; b.house.lanternZ = z - lx * sn + lz * cs;
    b.house.x = b.useX; b.house.z = b.useZ;
    // the house's light sits a little out in the street, in front of the door
    b.house.lightX = x + (d / 2 + 1.6) * sn; b.house.lightZ = z + (d / 2 + 1.6) * cs;
    const up = h > 5.6, gl = -w / 2 + (up ? 0.5 : cols - 0.5) * (w / cols), gz = (up ? front : frontGround) + 0.12;
    b.house.glintX = x + gl * cs + gz * sn; b.house.glintZ = z - gl * sn + gz * cs; b.house.glintY = up ? 4.45 : 1.55;
  }
}

// which block (index) a point belongs to for the map: the block whose rectangle (grown by half a street) contains it
export function blockAt(world, x, z) {
  if (world.blockMap) { const n = world.yardN, i = Math.max(0, Math.min(n - 1, Math.floor(x))), j = Math.max(0, Math.min(n - 1, Math.floor(z))); return world.blockMap[j * n + i]; }
  const p = world.pitch, S = world.S;
  const c = Math.max(0, Math.min(world.N - 1, Math.floor((x - S / 2) / p)));
  const r = Math.max(0, Math.min(world.N - 1, Math.floor((z - S / 2) / p)));
  return r * world.N + c;
}
