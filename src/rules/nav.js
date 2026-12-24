// Navigation on the district: a 1 m walkable grid, BFS distance fields ("flow fields") toward targets, and the
// reachability check run on every generated district. Enemies follow a field toward their target when they can't
// walk straight there; spawns pick cells by path distance, so everything spawned can reach you.
import { walkableAt } from './world.js';

const CELL = 1;
const CLEAR = 0.45;          // a cell is walkable if a circle this big fits at its centre

export function buildNav(world) {
  const n = Math.ceil(world.E / CELL);
  const walk = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    walk[j * n + i] = walkableAt(world, (i + 0.5) * CELL, (j + 0.5) * CELL, CLEAR) ? 1 : 0;
  }
  const nav = { n, walk, cache: new Map(), queue: new Int32Array(n * n), tick: 0 };
  world.nav = nav;
  return nav;
}

export const cellOf = (nav, x, z) => {
  const i = Math.max(0, Math.min(nav.n - 1, Math.floor(x / CELL))), j = Math.max(0, Math.min(nav.n - 1, Math.floor(z / CELL)));
  return j * nav.n + i;
};
export const cellX = (nav, c) => ((c % nav.n) + 0.5) * CELL;
export const cellZ = (nav, c) => (Math.floor(c / nav.n) + 0.5) * CELL;

// nearest walkable cell to (x, z) (spiral search)
export function nearestWalkable(nav, x, z) {
  const c0 = cellOf(nav, x, z);
  if (nav.walk[c0]) return c0;
  const i0 = c0 % nav.n, j0 = Math.floor(c0 / nav.n);
  for (let r = 1; r < 8; r++) {
    let best = -1, bd = Infinity;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= nav.n || j >= nav.n) continue;
      const c = j * nav.n + i;
      if (!nav.walk[c]) continue;
      const d = di * di + dj * dj; if (d < bd) { bd = d; best = c; }
    }
    if (best >= 0) return best;
  }
  return c0;
}

// BFS distance field (4-neighbour, in cells) from a set of source cells. Unreachable = 65535.
export function bfs(nav, sources, maxD = 65534) {
  const n = nav.n, dist = new Uint16Array(n * n).fill(65535), q = nav.queue;
  let h = 0, t = 0;
  for (const c of sources) { if (dist[c] !== 0) { dist[c] = 0; q[t++] = c; } }
  while (h < t) {
    const c = q[h++], d = dist[c] + 1;
    if (d > maxD) continue;
    const i = c % n;
    if (i > 0) { const k = c - 1; if (nav.walk[k] && dist[k] > d) { dist[k] = d; q[t++] = k; } }
    if (i < n - 1) { const k = c + 1; if (nav.walk[k] && dist[k] > d) { dist[k] = d; q[t++] = k; } }
    if (c >= n) { const k = c - n; if (nav.walk[k] && dist[k] > d) { dist[k] = d; q[t++] = k; } }
    if (c < n * n - n) { const k = c + n; if (nav.walk[k] && dist[k] > d) { dist[k] = d; q[t++] = k; } }
  }
  return dist;
}

// Cached field toward (x, z). Fields are keyed by the target cell (2 m buckets) and kept for maxAge seconds.
export function fieldTo(nav, x, z, now, maxAge = 0.5) {
  const c = nearestWalkable(nav, x, z);
  const key = (Math.floor((c % nav.n) / 2)) * 10000 + Math.floor(Math.floor(c / nav.n) / 2);
  const hit = nav.cache.get(key);
  if (hit && now - hit.t <= maxAge) return hit.dist;
  const dist = bfs(nav, [c]);
  nav.cache.set(key, { dist, t: now });
  if (nav.cache.size > 24) {
    let oldK = null, oldT = Infinity;
    for (const [k, v] of nav.cache) if (v.t < oldT) { oldT = v.t; oldK = k; }
    nav.cache.delete(oldK);
  }
  return dist;
}

// Next point to walk toward along a field from (x, z): the lowest neighbour within 2 cells (smooths the staircase).
export function stepAlong(nav, dist, x, z) {
  const n = nav.n, c = cellOf(nav, x, z);
  let cur = dist[c];
  if (cur === 65535) { const w = nearestWalkable(nav, x, z); return [cellX(nav, w), cellZ(nav, w)]; }
  const i0 = c % n, j0 = Math.floor(c / n);
  let best = c, bd = cur;
  for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
    const i = i0 + di, j = j0 + dj;
    if (i < 0 || j < 0 || i >= n || j >= n) continue;
    const k = j * n + i, d = dist[k];
    if (d === 65535) continue;
    // prefer real progress per metre, and skip cells we can't step to in a straight line (corners)
    const score = d + Math.hypot(di, dj) * 0.35;
    if (score < bd && lineWalkable(nav, i0, j0, i, j)) { bd = score; best = k; }
  }
  return [cellX(nav, best), cellZ(nav, best)];
}
function lineWalkable(nav, i0, j0, i1, j1) {
  const steps = Math.max(Math.abs(i1 - i0), Math.abs(j1 - j0));
  for (let s = 1; s <= steps; s++) {
    const i = Math.round(i0 + (i1 - i0) * s / steps), j = Math.round(j0 + (j1 - j0) * s / steps);
    if (!nav.walk[j * nav.n + i]) return false;
  }
  return true;
}

// v8.11 STRING-PULLING: follow the field downhill from (x, z) for up to maxCells cells and return the furthest of those
// cells that a circle of radius r can walk to in a straight line (tested against the real buildings, not the 1 m grid).
// Murk aim at that point, so they cut corners in one smooth line instead of stepping cell to cell. Falls back to
// stepAlong when even the first cell isn't clear.
export function lookAhead(world, nav, dist, x, z, r = 0.45, maxCells = 8) {
  const n = nav.n;
  let c = cellOf(nav, x, z);
  if (dist[c] === 65535) {
    // v8.15: standing off the grid (a wide Murk pressed into a cell the 0.45 m clearance calls blocked, common by angled
    // houses): head for the nearby on-grid cell, best by field distance, that its own width can reach in a straight line;
    // the plain nearest cell can sit behind the very corner it is stuck on
    const i0 = c % n, j0 = Math.floor(c / n);
    let best = -1, bd = Infinity;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      const q = j * n + i, d = dist[q];
      if (d === 65535) continue;
      const score = d + Math.hypot(di, dj) * 0.5;
      if (score < bd && clearPath(world, x, z, cellX(nav, q), cellZ(nav, q), r)) { bd = score; best = q; }
    }
    return best >= 0 ? [cellX(nav, best), cellZ(nav, best)] : stepAlong(nav, dist, x, z);
  }
  let bx = null, bz = null;
  for (let k = 0; k < maxCells; k++) {
    const cur = dist[c];
    if (cur === 0) break;
    const i = c % n, j = Math.floor(c / n);
    let best = -1, bd = cur;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
      const q = jj * n + ii, d = dist[q];
      if (d >= bd) continue;
      if (di && dj && (!nav.walk[j * n + ii] || !nav.walk[jj * n + i])) continue;   // no squeezing past a corner diagonally
      bd = d; best = q;
    }
    if (best < 0) break;
    c = best;
    const cx = cellX(nav, c), cz = cellZ(nav, c);
    if (!clearPath(world, x, z, cx, cz, r)) break;
    bx = cx; bz = cz;
  }
  return bx === null ? stepAlong(nav, dist, x, z) : [bx, bz];
}
// v8.11: a straight walk for a circle of radius r between two points, sampled every 0.4 m against the real buildings
export function clearPath(world, x0, z0, x1, z1, r = 0.45) {
  const L = Math.hypot(x1 - x0, z1 - z0), steps = Math.ceil(L / 0.4);
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    if (!walkableAt(world, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r)) return false;
  }
  return true;
}

// Path distance in metres from a field at (x, z) (Infinity if unreachable)
export function pathDist(nav, dist, x, z) { const d = dist[nearestWalkable(nav, x, z)]; return d === 65535 ? Infinity : d * CELL; }

// Straight walkable line between two points (cheap: samples the grid every metre)
export function clearLine(nav, x0, z0, x1, z1) {
  const L = Math.hypot(x1 - x0, z1 - z0), steps = Math.ceil(L / CELL);
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    if (!nav.walk[cellOf(nav, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)]) return false;
  }
  return true;
}

// The check: every street lamp, house door and the beacon can be reached on foot from the Hearth.
// Returns { ok, unreachable: [...] }.
export function checkReachable(world) {
  const nav = world.nav;
  const H = world.hearth;
  const dist = bfs(nav, [nearestWalkable(nav, H.x, H.z - 4)]);
  const bad = [];
  const reach = (x, z, r) => {
    const c = cellOf(nav, x, z), i0 = c % nav.n, j0 = Math.floor(c / nav.n), R = Math.ceil(r);
    for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
      const i = i0 + di, j = j0 + dj; if (i < 0 || j < 0 || i >= nav.n || j >= nav.n) continue;
      if (di * di + dj * dj > r * r) continue;
      if (dist[j * nav.n + i] !== 65535) return true;
    }
    return false;
  };
  for (const l of world.streetLamps) if (!reach(l.x, l.z, 2.2)) bad.push({ kind: 'lamp', id: l.id, x: l.x, z: l.z });
  for (const h of world.houses) if (!reach(h.x, h.z, 1.5)) bad.push({ kind: 'house', id: h.id, x: h.x, z: h.z });
  const b = world.beacon;
  if (!reach(b.useX, b.useZ, 1.5)) bad.push({ kind: 'beacon', x: b.x, z: b.z });
  let walkCells = 0, reached = 0;
  for (let c = 0; c < nav.walk.length; c++) if (nav.walk[c]) { walkCells++; if (dist[c] !== 65535) reached++; }
  return { ok: bad.length === 0, unreachable: bad, walkCells, reached };
}
