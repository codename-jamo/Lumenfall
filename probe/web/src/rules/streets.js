// The district's street network (v8.15): a winding high street north from the Hearth square that leaves the district
// on the far side from the beacon, side streets branching off it, back streets linking them into blocks, lanes and
// courts, a market square, and an optional canal crossed by a few bridges. The beacon hides in a north corner behind
// one or two crooked back streets, so the way to it winds. Buildings stand in terraces along every frontage, facing
// their street; whatever is left behind them is yard (solid). Pure layout: points, widths, boxes and a 1 m raster.
//
// Coordinates: x east, z north, 0..E. Directions are unit vectors [x, z]. A building's front is (sin rot, cos rot).
// Written to translate line for line to GDScript (godot/rules/streets.gd): plain loops, no spread, no closures over
// mutable state beyond the layout object L.

export const WIDTH = { high: 9, street: 6.5, back: 5.5, lane: 3.2 };
const HC = 10;   // spatial hash cell (m)
const KIND_ORDER = { high: 0, street: 1, back: 2, lane: 3 };

// ---------------------------------------------------------------- small vector helpers
function segDist(px, pz, ax, az, bx, bz) {
  const abx = bx - ax, abz = bz - az, l2 = abx * abx + abz * abz;
  let t = l2 > 0 ? ((px - ax) * abx + (pz - az) * abz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + abx * t - px, qz = az + abz * t - pz;
  return Math.sqrt(qx * qx + qz * qz);
}
// segment a->b against c->d: the fraction along a->b where they cross, or -1
function segHit(ax, az, bx, bz, cx, cz, dx, dz) {
  const rx = bx - ax, rz = bz - az, sx = dx - cx, sz = dz - cz, den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return -1;
  const t = ((cx - ax) * sz - (cz - az) * sx) / den, u = ((cx - ax) * rz - (cz - az) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
}
function polyLength(pts) { let L = 0; for (let i = 0; i + 1 < pts.length; i++) L += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); return L; }
// point and unit tangent at arclength d along a polyline
function pointAt(pts, d) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], L = Math.hypot(dx, dz);
    if (d <= L || i + 2 === pts.length) { const k = L > 0 ? 1 / L : 0; const t = Math.min(d, L); return [pts[i][0] + dx * k * t, pts[i][1] + dz * k * t, dx * k, dz * k]; }
    d -= L;
  }
  return [pts[0][0], pts[0][1], 1, 0];
}

// ---------------------------------------------------------------- the layout object
function newLayout(rng, E, opts) {
  const n = Math.ceil(E);
  return { rng, E, opts, n, streets: [], squares: [], segHash: new Map(), buildings: [], bldHash: new Map(),
    canal: null, bridges: [], open: new Uint8Array(n * n), approach: false, beaconSq: null };
}
function hashAdd(map, x0, z0, x1, z1, item) {
  for (let cx = Math.floor(x0 / HC); cx <= Math.floor(x1 / HC); cx++) for (let cz = Math.floor(z0 / HC); cz <= Math.floor(z1 / HC); cz++) {
    const k = cx * 4096 + cz; let l = map.get(k); if (!l) { l = []; map.set(k, l); } l.push(item);
  }
}
function addStreet(L, pts, w, kind, extra) {
  const s = { id: L.streets.length, pts, w, kind, len: polyLength(pts) };
  if (extra) for (const k in extra) s[k] = extra[k];
  L.streets.push(s);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], pad = w / 2 + 0.5;
    hashAdd(L.segHash, Math.min(a[0], b[0]) - pad, Math.min(a[1], b[1]) - pad, Math.max(a[0], b[0]) + pad, Math.max(a[1], b[1]) + pad,
      { s, ax: a[0], az: a[1], bx: b[0], bz: b[1], w });
  }
  return s;
}
// min over nearby streets of (distance to centreline - half width); +Infinity if none within reach r
function streetDist(L, x, z, r, skip) {
  let m = Infinity;
  const seen = new Set();
  for (let cx = Math.floor((x - r) / HC); cx <= Math.floor((x + r) / HC); cx++) for (let cz = Math.floor((z - r) / HC); cz <= Math.floor((z + r) / HC); cz++) {
    const l = L.segHash.get(cx * 4096 + cz); if (!l) continue;
    for (const g of l) {
      if (g.s === skip || seen.has(g)) continue; seen.add(g);
      const d = segDist(x, z, g.ax, g.az, g.bx, g.bz) - g.w / 2;
      if (d < m) m = d;
    }
  }
  return m;
}
function addSquare(L, x, z, ax, az, hw, hd, kind) { const q = { x, z, ax, az, hw, hd, kind }; L.squares.push(q); return q; }
function inSquare(L, x, z, pad, kind) {
  for (const q of L.squares) {
    if (kind && q.kind !== kind) continue;
    const dx = x - q.x, dz = z - q.z, lx = dx * q.ax + dz * q.az, lz = -dx * q.az + dz * q.ax;
    if (Math.abs(lx) < q.hw + pad && Math.abs(lz) < q.hd + pad) return true;
  }
  return false;
}
function canalDist(L, x, z) {
  const c = L.canal; if (!c) return Infinity;
  let m = Infinity;
  for (let i = 0; i + 1 < c.pts.length; i++) m = Math.min(m, segDist(x, z, c.pts[i][0], c.pts[i][1], c.pts[i + 1][0], c.pts[i + 1][1]));
  return m - c.w / 2;
}
function canalTangent(L, x, z) {
  const c = L.canal; let best = 0, bd = Infinity;
  for (let i = 0; i + 1 < c.pts.length; i++) { const d = segDist(x, z, c.pts[i][0], c.pts[i][1], c.pts[i + 1][0], c.pts[i + 1][1]); if (d < bd) { bd = d; best = i; } }
  const a = c.pts[best], b = c.pts[best + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}

// March a street from (x, z) heading (dx, dz) until it meets the edge, another street, a square or the canal bank
// (or crosses the canal on a new bridge while bridges remain). One optional bend after 22-45 m.
function march(L, x, z, dx, dz, maxLen, w, bendChance) {
  const rng = L.rng, E = L.E, pts = [[x, z]], step = 2;
  const bendAt = rng.range(22, 45);
  let walked = 0, bent = false, onBridge = null;
  while (walked < maxLen) {
    const nx = x + dx * step, nz = z + dz * step;
    if (nx < 2 || nx > E - 2 || nz < 2 || nz > E - 2) {
      pts.push([nx < 0 ? 0 : nx > E ? E : nx, nz < 0 ? 0 : nz > E ? E : nz]);
      return { pts, end: 'edge' };
    }
    if (walked > 4) {
      // met another street? (look one step plus the widest half-width ahead)
      const reach = step + 4.5, ex = x + dx * reach, ez = z + dz * reach;
      let hit = -1, into = null;
      for (let cx = Math.floor((Math.min(x, ex) - 1) / HC); cx <= Math.floor((Math.max(x, ex) + 1) / HC); cx++)
        for (let cz = Math.floor((Math.min(z, ez) - 1) / HC); cz <= Math.floor((Math.max(z, ez) + 1) / HC); cz++) {
          const l = L.segHash.get(cx * 4096 + cz); if (!l) continue;
          for (const g of l) {
            const t = segHit(x, z, x + dx * (step + g.w / 2), z + dz * (step + g.w / 2), g.ax, g.az, g.bx, g.bz);
            if (t >= 0 && (hit < 0 || t * (step + g.w / 2) < hit)) { hit = t * (step + g.w / 2); into = g.s; }
          }
        }
      if (into) { pts.push([x + dx * hit, z + dz * hit]); return { pts, end: 'street', into }; }
    }
    if (!L.approach && walked > 2 && inSquare(L, nx, nz, 6, 'beacon')) { pts.push([x, z]); return { pts, end: 'blocked' }; }
    if (walked > 6 && inSquare(L, nx, nz, 1)) { pts.push([nx, nz]); return { pts, end: 'square' }; }
    if (L.canal) {
      const cd = canalDist(L, nx, nz);
      if (cd < w / 2 + 1 && !onBridge) {
        const [tx, tz] = canalTangent(L, nx, nz);
        if (L.bridges.length < L.opts.maxBridges && Math.abs(dx * tx + dz * tz) < 0.55) { onBridge = { x: nx, z: nz, dx, dz, w }; L.bridges.push(onBridge); }
        else { pts.push([x, z]); return { pts, end: 'canal' }; }
      }
      if (onBridge && cd > w / 2 + 2) { onBridge.x2 = nx; onBridge.z2 = nz; onBridge = null; }
    }
    x = nx; z = nz; walked += step;
    if (!bent && !onBridge && walked > bendAt && rng() < bendChance) {
      pts.push([x, z]);
      const a = rng.range(-0.38, 0.38), c = Math.cos(a), s = Math.sin(a), ndx = dx * c - dz * s, ndz = dx * s + dz * c;
      dx = ndx; dz = ndz; bent = true;
    }
  }
  pts.push([x, z]);
  return { pts, end: 'open' };
}

// ---------------------------------------------------------------- the layout
// opts: { canal, harbour, market, maxBridges }. Returns the layout object L (see newLayout), with L.hearth, L.beacon.
export function streetLayout(rng, E, opts) {
  const L = newLayout(rng, E, opts);
  // ---- the Hearth square (south) and the beacon square, tucked into a north corner
  const hx = E / 2 + rng.range(-28, 28), hz = 16.5;   // as the grid had it: room to circle south of the Hearth
  addSquare(L, hx, hz, 1, 0, 11, 10, 'hearth');
  const west = rng() < 0.5;
  const bx = west ? rng.range(16, 48) : rng.range(E - 48, E - 16);
  const bz = opts.harbour ? E - 10 : rng.range(E - 32, E - 14);
  L.beaconSq = addSquare(L, bx, bz, 1, 0, 11, opts.harbour ? 9 : 10, 'beacon');
  L.hearth = [hx, hz]; L.beacon = [bx, bz];

  // ---- the canal: west to east across the middle, gently winding
  if (opts.canal) {
    const cz = rng.range(E * 0.44, E * 0.58), pts = [];
    for (let i = 0; i <= 4; i++) pts.push([E * i / 4, cz + (i === 0 || i === 4 ? 0 : rng.range(-9, 9))]);
    pts[0][0] = -2; pts[4][0] = E + 2;
    L.canal = { pts, w: 6 };
  }

  // ---- high street: from the Hearth north through 3 wandering control points, out of the district on the far
  // side from the beacon (the beacon is never on the main road)
  const a0x = hx, a0z = hz + 10, a1x = west ? rng.range(E * 0.62, E - 22) : rng.range(22, E * 0.38), a1z = E;
  const lx = a1x - a0x, lz = a1z - a0z, ll = Math.hypot(lx, lz), sx = -lz / ll, sz = lx / ll;
  const hp = [[a0x, a0z]];
  let off = 0;
  for (const t of [0.22, 0.5, 0.78]) {
    off = off * 0.4 + rng.range(-20, 20);
    let px = a0x + lx * t + sx * off;
    px = px < 28 ? 28 : px > E - 28 ? E - 28 : px;
    hp.push([px, a0z + lz * t + sz * off]);
  }
  hp.push([a1x, a1z]);
  const high = addStreet(L, hp, WIDTH.high, 'high');
  if (L.canal) {   // the high street always crosses the canal on a bridge
    for (let i = 0; i + 1 < hp.length; i++) for (let j = 0; j + 1 < L.canal.pts.length; j++) {
      const t = segHit(hp[i][0], hp[i][1], hp[i + 1][0], hp[i + 1][1], L.canal.pts[j][0], L.canal.pts[j][1], L.canal.pts[j + 1][0], L.canal.pts[j + 1][1]);
      if (t < 0) continue;
      const dx = hp[i + 1][0] - hp[i][0], dz = hp[i + 1][1] - hp[i][1], l = Math.hypot(dx, dz);
      const cx = hp[i][0] + dx * t, cz = hp[i][1] + dz * t, half = L.canal.w / 2 + 2;
      L.bridges.push({ x: cx - dx / l * half, z: cz - dz / l * half, x2: cx + dx / l * half, z2: cz + dz / l * half, dx: dx / l, dz: dz / l, w: WIDTH.high });
    }
  }

  // ---- the beacon's approaches: out of its square sideways (away from the middle) or north, then a hard turn
  // south: the way in doubles back. One or two.
  L.approach = true;
  const exits = [[west ? -1 : 1, 0], [0, 1]];
  if (opts.harbour) exits.pop();
  const nEx = rng() < 0.55 ? 1 : 2, q0 = L.beaconSq;
  for (let k = 0; k < nEx && exits.length; k++) {
    const e = exits.splice(rng.int(0, exits.length - 1), 1)[0];
    if (e[0] !== 0 && (bx + e[0] * 20 < 4 || bx + e[0] * 20 > E - 4)) continue;
    if (e[1] !== 0 && bz + q0.hd > E - 12) continue;   // no room north of the square for a street
    const q = L.beaconSq, a = rng.range(-0.15, 0.15), c = Math.cos(a), s = Math.sin(a);
    const m = march(L, bx + e[0] * q.hw, bz + e[1] * q.hd, e[0] * c - e[1] * s, e[0] * s + e[1] * c, rng.range(10, 18), WIDTH.back, 0);
    // sideways exits turn back south; the north exit turns along the edge towards the middle
    const end = m.pts[m.pts.length - 1], a2 = (e[0] !== 0 ? -Math.PI / 2 : west ? 0 : Math.PI) + rng.range(-0.3, 0.3);
    const m2 = march(L, end[0], end[1], Math.cos(a2), Math.sin(a2), rng.range(25, 45), WIDTH.back, 0.5);
    for (let i = 1; i < m2.pts.length; i++) m.pts.push(m2.pts[i]);
    addStreet(L, m.pts, WIDTH.back, 'back', { approach: true });
  }
  L.approach = false;

  // ---- market square on the high street (where side streets will meet), unless it would sit on the canal
  if (opts.market) {
    const mx = hp[2][0], mz = hp[2][1], ax = hp[3][0] - hp[1][0], az = hp[3][1] - hp[1][1], al = Math.hypot(ax, az);
    if (canalDist(L, mx, mz) > 16) addSquare(L, mx, mz, ax / al, az / al, 9, 12, 'market');
  }

  // ---- side streets off both sides of the high street
  const sides = { l: [], r: [] };
  for (let d = rng.range(26, 34); d < high.len - 22; d += rng.range(27, 38)) {
    const [px, pz, tx, tz] = pointAt(hp, d);
    for (const sd of ['l', 'r']) {
      if (rng() > 0.82) continue;
      const nx = sd === 'l' ? -tz : tz, nz = sd === 'l' ? tx : -tx;
      const a = Math.atan2(nz, nx) + rng.range(-0.3, 0.3);
      const m = march(L, px + nx * WIDTH.high / 2, pz + nz * WIDTH.high / 2, Math.cos(a), Math.sin(a), 200, WIDTH.street, 0.6);
      if (polyLength(m.pts) < 12) continue;
      sides[sd].push(addStreet(L, m.pts, WIDTH.street, 'street'));
    }
  }
  // a street each way along the south row from the Hearth square
  for (const sd of [-1, 1]) {
    const a = (sd < 0 ? Math.PI : 0) + rng.range(-0.15, 0.15);
    const m = march(L, hx + sd * 11, hz + rng.range(-3, 3), Math.cos(a), Math.sin(a), 200, WIDTH.street, 0.3);
    if (polyLength(m.pts) > 12) addStreet(L, m.pts, WIDTH.street, 'street');
  }

  // ---- back streets linking neighbouring side streets into blocks
  for (const sd of ['l', 'r']) {
    const list = sides[sd];
    for (let i = 0; i + 1 < list.length; i++) {
      const A = list[i], B = list[i + 1];
      if (A.len < 30 || B.len < 30) continue;
      const pa = pointAt(A.pts, Math.min(A.len - 8, rng.range(28, 50))), pb = pointAt(B.pts, Math.min(B.len - 8, rng.range(28, 50)));
      let dx = pb[0] - pa[0], dz = pb[1] - pa[1]; const dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
      const m = march(L, pa[0] + dx * A.w / 2, pa[1] + dz * A.w / 2, dx, dz, 80, WIDTH.back, 0.35);
      if (m.end === 'street' && polyLength(m.pts) > 10) addStreet(L, m.pts, WIDTH.back, 'back');
    }
  }

  // ---- lanes: narrow cuts off a street into a block; some run through, some end in a court
  const tries = rng.int(5, 8);
  for (let k = 0; k < tries; k++) {
    const s = L.streets[rng.int(0, L.streets.length - 1)];
    if (s.len < 30) continue;
    const [px, pz, tx, tz] = pointAt(s.pts, rng.range(10, s.len - 10));
    const sg = rng.sign(), nx = -tz * sg, nz = tx * sg, x0 = px + nx * s.w / 2, z0 = pz + nz * s.w / 2;
    if (streetDist(L, x0 + nx * 3, z0 + nz * 3, 6, s) < 4 || inSquare(L, x0, z0, 3) || canalDist(L, x0, z0) < 6) continue;
    const a = Math.atan2(nz, nx) + rng.range(-0.2, 0.2);
    const m = march(L, x0, z0, Math.cos(a), Math.sin(a), rng.range(14, 30), WIDTH.lane, 0.2);
    if (polyLength(m.pts) < 8) continue;
    const court = m.end === 'open';
    addStreet(L, m.pts, WIDTH.lane, 'lane', { court });
    if (court) { const e = m.pts[m.pts.length - 1]; addSquare(L, e[0], e[1], Math.cos(a), Math.sin(a), 3.5, 3.5, 'court'); }
  }

  // ---- coverage: wherever ground lies far from every street, run a street through it (no dead quarters)
  rasterOpen(L);
  const skip = [];
  for (let pass = 0; pass < 14; pass++) {
    const dist = distanceField(L);
    let fx = -1, fz = -1, fd = -1;
    for (let z = 6; z < E - 6; z += 3) for (let x = 6; x < E - 6; x += 3) {
      if (inSquare(L, x, z, 4) || canalDist(L, x, z) < 3) continue;
      let near = false; for (const k of skip) if (Math.hypot(k[0] - x, k[1] - z) < 10) { near = true; break; }
      if (near) continue;
      const d = dist[Math.floor(z) * L.n + Math.floor(x)];
      if (d > fd) { fd = d; fx = x; fz = z; }
    }
    if (fd < 19) break;
    const nb = nearestOnStreets(L, fx, fz);
    let dx = fx - nb.x, dz = fz - nb.z; const dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
    const a = Math.atan2(dz, dx) + rng.range(-0.15, 0.15);
    const m = march(L, nb.x + dx * nb.s.w / 2, nb.z + dz * nb.s.w / 2, Math.cos(a), Math.sin(a), 220, WIDTH.back, 0.4);
    if (polyLength(m.pts) < 8) { skip.push([fx, fz]); continue; }
    const s = addStreet(L, m.pts, m.end === 'edge' ? WIDTH.street : WIDTH.back, 'back');
    stampStreet(L, s);
  }

  // ---- the beacon must join the network: an approach that dead-ended (at the edge, in mid-block) carries on from
  // its end until it meets a street; failing that, a back street from the square's south side
  if (!(routeOf(L).len < Infinity)) {
    L.approach = true;
    for (const st of L.streets.filter((q) => q.approach)) {
      const p = st.pts, a = p[p.length - 2], b = p[p.length - 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      let dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l;
      if (b[1] > E - 4 || b[0] < 4 || b[0] > E - 4) { dx = (b[0] < E / 2 ? 1 : -1) * 0.7; dz = -0.7; }   // ran into the edge: head inland
      const m = march(L, b[0], b[1], dx, dz, 150, WIDTH.back, 0.4);
      if (m.end === 'street' || m.end === 'square') { stampStreet(L, addStreet(L, m.pts, WIDTH.back, 'back', { approach: true })); if (routeOf(L).len < Infinity) break; }
    }
    if (!(routeOf(L).len < Infinity)) {
      const q = L.beaconSq, m = march(L, q.x + rng.range(-3, 3), q.z - q.hd, rng.range(-0.3, 0.3), -1, 150, WIDTH.back, 0.6);
      stampStreet(L, addStreet(L, m.pts, WIDTH.back, 'back', { approach: true }));
    }
    L.approach = false;
  }

  placeBuildings(L);
  rasterOpen(L);   // again: bridges and the towpath are final now
  return L;
}

function nearestOnStreets(L, x, z) {
  let best = null, bd = Infinity;
  for (const s of L.streets) for (let i = 0; i + 1 < s.pts.length; i++) {
    const a = s.pts[i], b = s.pts[i + 1], abx = b[0] - a[0], abz = b[1] - a[1], l2 = abx * abx + abz * abz;
    let t = l2 > 0 ? ((x - a[0]) * abx + (z - a[1]) * abz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = a[0] + abx * t, qz = a[1] + abz * t, d = Math.hypot(x - qx, z - qz) - s.w / 2;
    if (d < bd) { bd = d; best = { x: qx, z: qz, s }; }
  }
  return best;
}

// ---------------------------------------------------------------- the 1 m raster: open ground (streets, squares, towpaths)
function stampStreet(L, s) {
  const n = L.n;
  for (let i = 0; i + 1 < s.pts.length; i++) {
    const a = s.pts[i], b = s.pts[i + 1], r = s.w / 2 + 0.3;
    const i0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r)), i1 = Math.min(n - 1, Math.floor(Math.max(a[0], b[0]) + r));
    const j0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r)), j1 = Math.min(n - 1, Math.floor(Math.max(a[1], b[1]) + r));
    for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) if (segDist(k + 0.5, j + 0.5, a[0], a[1], b[0], b[1]) < r) L.open[j * n + k] = 1;
  }
}
function rasterOpen(L) {
  const n = L.n;
  L.open.fill(0);
  for (const s of L.streets) stampStreet(L, s);
  for (const q of L.squares) {
    const R = Math.hypot(q.hw, q.hd) + 0.3;
    for (let j = Math.max(0, Math.floor(q.z - R)); j <= Math.min(n - 1, Math.floor(q.z + R)); j++)
      for (let i = Math.max(0, Math.floor(q.x - R)); i <= Math.min(n - 1, Math.floor(q.x + R)); i++)
        if (inSquareOne(q, i + 0.5, j + 0.5, 0.3)) L.open[j * n + i] = 1;
  }
  if (L.canal) {   // towpaths: 2 m of open bank either side of the water
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const d = canalDist(L, i + 0.5, j + 0.5); if (d < 2.3) L.open[j * n + i] = 1; }
  }
}
function inSquareOne(q, x, z, pad) {
  const dx = x - q.x, dz = z - q.z, lx = dx * q.ax + dz * q.az, lz = -dx * q.az + dz * q.ax;
  return Math.abs(lx) < q.hw + pad && Math.abs(lz) < q.hd + pad;
}
// metres from each cell to the nearest open cell (two-pass chamfer, 1 / 1.414)
function distanceField(L) {
  const n = L.n, d = new Float32Array(n * n);
  for (let c = 0; c < n * n; c++) d[c] = L.open[c] ? 0 : 1e6;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i; let v = d[c];
    if (i > 0) v = Math.min(v, d[c - 1] + 1);
    if (j > 0) { v = Math.min(v, d[c - n] + 1); if (i > 0) v = Math.min(v, d[c - n - 1] + 1.414); if (i < n - 1) v = Math.min(v, d[c - n + 1] + 1.414); }
    d[c] = v;
  }
  for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) {
    const c = j * n + i; let v = d[c];
    if (i < n - 1) v = Math.min(v, d[c + 1] + 1);
    if (j < n - 1) { v = Math.min(v, d[c + n] + 1); if (i < n - 1) v = Math.min(v, d[c + n + 1] + 1.414); if (i > 0) v = Math.min(v, d[c + n - 1] + 1.414); }
    d[c] = v;
  }
  return d;
}

// ---------------------------------------------------------------- buildings: terraces along every frontage
// b = { x, z, rot, w, d, h, street, fx, fz } (front = (fx, fz) = (sin rot, cos rot), towards its street)
function corners(b) {
  const rx = b.fz, rz = -b.fx, out = [];   // r: along the frontage
  for (const [a, c] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) out.push([b.x + b.fx * a * b.d / 2 + rx * c * b.w / 2, b.z + b.fz * a * b.d / 2 + rz * c * b.w / 2]);
  return out;
}
function overlaps(A, B) {
  const ca = corners(A), cb = corners(B);
  for (const ax of [[A.fx, A.fz], [A.fz, -A.fx], [B.fx, B.fz], [B.fz, -B.fx]]) {
    let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
    for (const p of ca) { const v = p[0] * ax[0] + p[1] * ax[1]; if (v < amin) amin = v; if (v > amax) amax = v; }
    for (const p of cb) { const v = p[0] * ax[0] + p[1] * ax[1]; if (v < bmin) bmin = v; if (v > bmax) bmax = v; }
    if (amax <= bmin + 0.05 || bmax <= amin + 0.05) return false;
  }
  return true;
}
function boxOk(L, b) {
  const E = L.E, cs = corners(b), pts = [[b.x, b.z]];
  for (let i = 0; i < 4; i++) { pts.push(cs[i]); pts.push([(cs[i][0] + cs[(i + 1) % 4][0]) / 2, (cs[i][1] + cs[(i + 1) % 4][1]) / 2]); }
  for (const p of pts) {
    if (p[0] < 0.5 || p[0] > E - 0.5 || p[1] < 0.5 || p[1] > E - 0.5) return false;
    if (streetDist(L, p[0], p[1], 1, null) < -0.05 || inSquare(L, p[0], p[1], 0.3) || canalDist(L, p[0], p[1]) < 2.4) return false;
  }
  const R = Math.hypot(b.w, b.d) / 2, seen = new Set();
  for (let cx = Math.floor((b.x - R) / HC); cx <= Math.floor((b.x + R) / HC); cx++) for (let cz = Math.floor((b.z - R) / HC); cz <= Math.floor((b.z + R) / HC); cz++) {
    const l = L.bldHash.get(cx * 4096 + cz); if (!l) continue;
    for (const o of l) { if (seen.has(o)) continue; seen.add(o); if (overlaps(b, o)) return false; }
  }
  return true;
}
function placeBuildings(L) {
  const rng = L.rng, order = L.streets.slice().sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.id - b.id);
  for (const s of order) {
    for (let i = 0; i + 1 < s.pts.length; i++) {
      const a = s.pts[i], b = s.pts[i + 1], SL = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (SL < 0.01) continue;
      const tx = (b[0] - a[0]) / SL, tz = (b[1] - a[1]) / SL;
      for (const sd of [1, -1]) {
        const nx = -tz * sd, nz = tx * sd;   // out of the street, into this side
        let u = 0.2;
        while (u < SL - 2) {
          const w = Math.min(rng.range(5.5, 9.5), SL - u);
          const dep = s.kind === 'lane' ? rng.range(6, 8) : rng.range(8, 11.5);
          const h = s.kind === 'high' ? rng.range(8, 12) : rng.range(6, 10.5);
          let placed = false;
          for (const dd of [dep, 6.5, 4.5]) {
            for (const ww of [w, w * 0.7, 4.2, 3.2]) {
              if (ww < 3 || ww > SL - u + 0.01) continue;
              const cx = a[0] + tx * (u + ww / 2) + nx * (s.w / 2 + 0.25 + dd / 2), cz = a[1] + tz * (u + ww / 2) + nz * (s.w / 2 + 0.25 + dd / 2);
              const bl = { x: cx, z: cz, fx: -nx, fz: -nz, rot: Math.atan2(-nx, -nz), w: ww, d: dd, h, street: s };
              if (boxOk(L, bl)) {
                L.buildings.push(bl);
                const R = Math.hypot(ww, dd) / 2;
                hashAdd(L.bldHash, cx - R, cz - R, cx + R, cz + R, bl);
                u += ww; placed = true; break;
              }
            }
            if (placed) break;
          }
          if (!placed) u += 0.5;
        }
      }
    }
  }
}

// ---------------------------------------------------------------- the walk from the Hearth to the beacon
// BFS over open cells (8-neighbour). Returns { len, straight, longest straight stretch, turns, path }.
export function routeOf(L) {
  const n = L.n, open = L.open, cell = (x, z) => Math.floor(z) * n + Math.floor(x);
  const s = cell(L.hearth[0], L.hearth[1]), t = cell(L.beacon[0], L.beacon[1]);
  const dist = new Float32Array(n * n).fill(Infinity), prev = new Int32Array(n * n).fill(-1);
  dist[s] = 0;
  let q = [s];
  const N8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  while (q.length) {
    const nq = [];
    for (const c of q) {
      const ci = c % n, cj = Math.floor(c / n);
      for (const [di, dj, cost] of N8) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const k = j * n + i;
        if (!open[k]) continue;
        if (dist[c] + cost < dist[k] - 1e-6) { dist[k] = dist[c] + cost; prev[k] = c; nq.push(k); }
      }
    }
    q = nq;
  }
  const straight = Math.hypot(L.beacon[0] - L.hearth[0], L.beacon[1] - L.hearth[1]);
  if (!(dist[t] < Infinity)) return { len: Infinity, straight, longest: 0, turns: 0, path: [] };
  const path = [];
  for (let c = t; c !== -1; c = prev[c]) path.push([(c % n) + 0.5, Math.floor(c / n) + 0.5]);
  path.reverse();
  // longest straight stretch: simplify the path (Douglas-Peucker, 2.5 m)
  const keep = new Uint8Array(path.length); keep[0] = 1; keep[path.length - 1] = 1;
  const stack = [[0, path.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let m = -1, mi = -1;
    for (let i = a + 1; i < b; i++) { const d = segDist(path[i][0], path[i][1], path[a][0], path[a][1], path[b][0], path[b][1]); if (d > m) { m = d; mi = i; } }
    if (m > 2.5) { keep[mi] = 1; stack.push([a, mi]); stack.push([mi, b]); }
  }
  let longest = 0, last = 0, turns = -1;
  for (let i = 0; i < path.length; i++) if (keep[i]) { if (i > 0) longest = Math.max(longest, Math.hypot(path[i][0] - path[last][0], path[i][1] - path[last][1])); last = i; turns++; }
  return { len: dist[t], straight, longest, turns: Math.max(0, turns - 1), path };
}
