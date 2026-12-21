// Gameplay light field. The ground/wall shader (shaders.js, lightField) implements the SAME rule,
// so what you see on the cobbles is exactly what the game uses.
//
// Sources: G.lights = [{x, z, lit, dim, player:bool, kind, ref}]. Index 0 is always the local player's glow.
// Beams:   every player's P.beam = {on, ox, oz, dx, dz, range, cos} (a Lit cone owned by that player); G.beam = the local one.
// Rule (v8.8): highest band wins; Blazing = the Lit cores of 2+ PLACED lights overlap (planted lamps, street lamps,
// houses, the beacon, the Hearth, a flare), OR a lantern's Lit core (any player's glow, not the beam) overlaps one placed
// light's Lit core. The beam alone never counts, and lanterns without a placed light never do (two lanterns = Lit).
// (v8.2 had placed lights only; v8.8 brings lantern + lamp back.) A guttering (downed) player has no Lit band.

import { DATA } from '../core/data.js';
export const DARK = 0, DIM = 1, LIT = 2, BLAZING = 3;
export const LEVEL_NAMES = ['Dark', 'Dim', 'Lit', 'Blazing'];

export function inBeam(beam, x, z, pad = 0) {
  if (!beam || !beam.on) return false;
  const dx = x - beam.ox, dz = z - beam.oz;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l > beam.range + pad) return false;
  if (l < 0.3 + pad) return true;
  // widen by the target's radius so big enemies are easier to hit
  const c = (dx * beam.dx + dz * beam.dz) / l;
  const padAngle = pad > 0 ? Math.atan(pad / l) : 0;
  return Math.acos(Math.min(1, Math.max(-1, c))) <= Math.acos(beam.cos) + padAngle;
}

// Beam occlusion (2D): is the segment (x0,z0)->(x1,z1) cut by a building footprint or a tall round obstacle
// (the lighthouse)? Footprints are oriented rectangles, shrunk a little so a beam grazing a facade still reaches.
const SHRINK = 0.2;
function footprint(b) {
  if (!b._fp) {
    const c = Math.cos(b.rot), s = Math.sin(b.rot);
    b._fp = { c, s, hw: Math.max(0.05, b.w / 2 - SHRINK), hd: Math.max(0.05, b.d / 2 - SHRINK), R: Math.hypot(b.w, b.d) / 2 };
  }
  return b._fp;
}
// skipEnds (links): ignore a building or tall obstacle that contains either end (a light standing in or on it,
// e.g. the harbour lighthouse, whose tall base would otherwise block every link from its own centre)
function insideFp(f, b, x, z) { const ax = x - b.x, az = z - b.z; return Math.abs(ax * f.c - az * f.s) <= f.hw && Math.abs(ax * f.s + az * f.c) <= f.hd; }
export function segmentBlocked(world, x0, z0, x1, z1, skipEnds = false) {
  if (!world) return false;
  const sx = x1 - x0, sz = z1 - z0, len2 = sx * sx + sz * sz;
  if (len2 < 1e-6) return false;
  const B = world.buildings;
  for (let i = 0; i < B.length; i++) {
    const b = B[i], f = footprint(b);
    // cheap reject: distance from the footprint's centre to the segment vs its bounding radius
    let t = ((b.x - x0) * sx + (b.z - z0) * sz) / len2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = x0 + sx * t - b.x, qz = z0 + sz * t - b.z;
    if (qx * qx + qz * qz > f.R * f.R) continue;
    if (skipEnds && (insideFp(f, b, x0, z0) || insideFp(f, b, x1, z1))) continue;
    // links: a corner clipped by less than DATA.chain.losCorner metres doesn't block (the halos reach round it)
    const k = skipEnds ? Math.max(0, (DATA.chain.losCorner || 0) - SHRINK) : 0;
    // slab test in the building's local frame (lx = dx*c - dz*s, lz = dx*s + dz*c)
    const ax = x0 - b.x, az = z0 - b.z;
    const p0 = ax * f.c - az * f.s, q0 = ax * f.s + az * f.c;
    const dp = sx * f.c - sz * f.s, dq = sx * f.s + sz * f.c;
    let tmin = 0, tmax = 1, ok = true;
    for (const [o, d, h] of [[p0, dp, Math.max(0.05, f.hw - k)], [q0, dq, Math.max(0.05, f.hd - k)]]) {
      if (Math.abs(d) < 1e-9) { if (o < -h || o > h) { ok = false; break; } continue; }
      let ta = (-h - o) / d, tb = (h - o) / d;
      if (ta > tb) { const tt = ta; ta = tb; tb = tt; }
      if (ta > tmin) tmin = ta; if (tb < tmax) tmax = tb;
      if (tmin > tmax) { ok = false; break; }
    }
    if (ok) return true;
  }
  for (const o of world.obstacles) {
    if (!o.tall) continue;
    if (skipEnds && (Math.hypot(x0 - o.x, z0 - o.z) < o.r || Math.hypot(x1 - o.x, z1 - o.z) < o.r)) continue;
    let t = ((o.x - x0) * sx + (o.z - z0) * sz) / len2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = x0 + sx * t - o.x, qz = z0 + sz * t - o.z;
    if (qx * qx + qz * qz < (o.r - 0.3) * (o.r - 0.3)) return true;
  }
  return false;
}

// The beam reaches (x, z): inside the cone and not behind a wall. pad = target radius; a wide target is
// reached if its centre or either flank has a clear line.
export function beamReaches(G, x, z, pad = 0, B = G.beam) {
  if (!inBeam(B, x, z, pad)) return false;
  const W = G.world;
  if (!W || !segmentBlocked(W, B.ox, B.oz, x, z)) return true;
  if (pad > 0.3) {
    const dx = x - B.ox, dz = z - B.oz, l = Math.hypot(dx, dz) || 1, nx = -dz / l * pad * 0.8, nz = dx / l * pad * 0.8;
    if (!segmentBlocked(W, B.ox, B.oz, x + nx, z + nz) || !segmentBlocked(W, B.ox, B.oz, x - nx, z - nz)) return true;
  }
  return false;
}

// Every player's beam that reaches (x, z) (co-op: two beams on one enemy both sear it).
const _bms = [];
export function beamsReaching(G, x, z, pad = 0) {
  _bms.length = 0;
  const Ps = G.players;
  if (!Ps || Ps.length < 2) { if (beamReaches(G, x, z, pad, G.beam)) _bms.push(G.beam); return _bms; }
  for (const P of Ps) if (P.beam.on && beamReaches(G, x, z, pad, P.beam)) _bms.push(P.beam);
  return _bms;
}

// Returns {level, worldLit, playerLit, highest}. opts.pad widens beam test; opts.exclude skips one source ref.
const _res = { level: 0, worldLit: 0, playerLit: false, highest: 0 };
export function sample(G, x, z, pad = 0, exclude = null) {
  let highest = DARK, worldLit = 0, mask = 0, glow = false;
  const L = G.lights;
  for (let i = 0; i < L.length; i++) {
    const s = L[i];
    if (exclude && s.ref === exclude) continue;
    const dx = x - s.x, dz = z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 <= s.lit * s.lit && s.lit > 0) {
      highest = LIT;
      if (s.player) { mask |= 1 << (s.ref.id || 0); glow = true; } else worldLit++;
    } else if (d2 <= s.dim * s.dim) {
      if (highest < DIM) highest = DIM;
    }
  }
  const Ps = G.players;
  if (!Ps || Ps.length < 2) { if (beamReaches(G, x, z, pad)) { highest = Math.max(highest, LIT); mask |= 1 << ((G.player && G.player.id) || 0); } }
  else for (const P of Ps) if (P.beam.on && beamReaches(G, x, z, pad, P.beam)) { highest = Math.max(highest, LIT); mask |= 1 << P.id; }
  let pOwners = 0; for (let m = mask; m; m &= m - 1) pOwners++;
  const playerLit = pOwners > 0;
  const owners = worldLit + pOwners;
  _res.level = highest >= LIT && (worldLit >= 2 || (worldLit >= 1 && glow)) ? BLAZING : highest;
  void owners;
  _res.worldLit = worldLit; _res.playerLit = playerLit; _res.highest = highest;
  return _res;
}

// v8.2 LINKS NEED LINE OF SIGHT: a building between two lights stops them linking (footprints, unshrunk so a link
// can't slip through a seam; tall obstacles too). Cached per pair of positions (lights don't move).
const _los = new Map();
let _losWorld = null;
export function linkBlocked(world, x0, z0, x1, z1) {
  if (!world || !DATA.chain.linkNeedsLOS) return false;
  if (_losWorld !== world) { _los.clear(); _losWorld = world; }
  const k = x0 < x1 || (x0 === x1 && z0 < z1) ? `${x0.toFixed(2)},${z0.toFixed(2)},${x1.toFixed(2)},${z1.toFixed(2)}` : `${x1.toFixed(2)},${z1.toFixed(2)},${x0.toFixed(2)},${z0.toFixed(2)}`;
  let v = _los.get(k);
  if (v === undefined) { v = segmentBlocked(world, x0, z0, x1, z1, true); if (_los.size > 60000) _los.clear(); _los.set(k, v); }
  return v;
}

export function levelAt(G, x, z, pad = 0) { return sample(G, x, z, pad).level; }

// Level ignoring the player's glow and beam: "is this spot lit by the world?"
export function worldLevelAt(G, x, z) {
  let highest = DARK, worldLit = 0;
  const L = G.lights;
  for (let i = 0; i < L.length; i++) {
    const s = L[i];
    if (s.player) continue;
    const d2 = (x - s.x) ** 2 + (z - s.z) ** 2;
    if (d2 <= s.lit * s.lit) { highest = LIT; worldLit++; }
    else if (d2 <= s.dim * s.dim && highest < DIM) highest = DIM;
  }
  return highest >= LIT && worldLit >= 2 ? BLAZING : highest;
}
