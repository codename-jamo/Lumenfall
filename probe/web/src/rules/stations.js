// REFILL STATIONS (v8): light stops the drain, it doesn't heal. Real oil comes from stations: the Hearth and every
// anchored house (a saved house your chain has reached). Standing in a station's inner ring refills you fast from that
// station's own reservoir; the reservoir recovers slowly while nobody draws on it (v8.9: the Hearth's never runs dry,
// DATA.stations.hearth.endless). In co-op the reservoirs are shared
// (they live on the host; snapshots carry them). The ring around a station shows how full its reservoir is, and the
// Hearth's / doorstep's glow burns lower as it empties. Numbers: DATA.stations.
import { DATA } from '../core/data.js';

// where a house's station sits: its doorstep, 1.6 m out from the door lantern toward the street (the anchor rings)
export function doorstep(h) {
  const ox = h.lightX - h.lanternX, oz = h.lightZ - h.lanternZ, ol = Math.hypot(ox, oz) || 1;
  return [h.lanternX + ox / ol * 1.6, h.lanternZ + oz / ol * 1.6];
}

// every live station this night: [{ kind, obj, x, z, r, res, cap }]
export function stationList(G) {
  const W = G.world, S = DATA.stations, out = [];
  if (!W) return out;
  const hold = (G.stats0 && G.stats0.stationHold) || 1;   // Wellspring (TEAM)
  // v8.9 the Hearth never runs dry: its reservoir is endless (always full; capacity only sizes its gauge)
  const H = W.hearth, endless = !!S.hearth.endless, hcap = S.hearth.capacity * (endless ? 1 : hold);
  if (endless || H.res === undefined) H.res = hcap;
  out.push({ kind: 'hearth', obj: H, x: H.x, z: H.z, r: S.hearth.ring, res: H.res, cap: hcap, id: 0, endless });
  for (const h of W.houses) {
    if (h.state !== 'saved' || !h.anchor) continue;
    if (h.res === undefined) h.res = S.house.capacity;
    const [x, z] = doorstep(h);
    out.push({ kind: 'house', obj: h, x, z, r: S.house.ring, res: h.res, cap: S.house.capacity * hold, id: h.id });
  }
  // the great beacon, once lit and while your chain reaches it: the stand's own station (at its hold spot)
  const B = W.beacon;
  if (B.progress > 0 && B.connected) {
    if (B.res === undefined) B.res = S.beacon.capacity;
    out.push({ kind: 'beacon', obj: B, x: B.useX, z: B.useZ, r: S.beacon.ring, res: B.res, cap: S.beacon.capacity * hold, id: -1 });
  }
  // v8.2 the Keeper's Sanctuary: a temporary refill ring paid from their oil (does not recover)
  for (const q of G.sanct || []) out.push({ kind: 'sanctuary', obj: q, x: q.x, z: q.z, r: DATA.abilities.sanctRadius, res: q.res, cap: q.cap, id: -100 - q.id, owner: q.owner });
  return out;
}

// the station whose inner ring (x, z) stands in, or null
// (co-op: a Sanctuary is for teammates, not the Keeper who set it down)
export function stationAt(G, x, z, P = null) {
  const coop = G.players && G.players.length > 1;
  for (const s of stationList(G)) {
    if (s.kind === 'sanctuary' && coop && P && s.owner === P.id) continue;
    if ((x - s.x) ** 2 + (z - s.z) ** 2 <= s.r * s.r) return s;
  }
  return null;
}

// draw oil from the station P stands in. Returns the oil moved (0 if none / dry / full).
export function drawStation(G, P, dt, maxOil) {
  if (G.fr && G.fr.holdOil) { P.station = null; P.stationDry = false; return 0; }   // First Round: the low-oil lesson
  const s = stationAt(G, P.x, P.z, P);
  P.station = s ? s.kind : null; P.stationDry = false;
  if (!s) return 0;
  const S = DATA.stations;
  if (s.res < S.minToUse) { P.stationDry = true; return 0; }
  const want = Math.max(0, maxOil - P.oil);
  if (want <= 0.001) return 0;
  const take = Math.min((s.kind === 'sanctuary' ? DATA.abilities.sanctRate : S.refillRate * (S[s.kind].rateMul || 1)) * dt, s.res, want);
  if (!s.endless) s.obj.res = s.res - take;
  s.obj.drawT = G.time;
  G.stats.stationOil = (G.stats.stationOil || 0) + take;
  // one "refill taken" per visit that actually moved oil
  if (!P.refilling) { P.refilling = true; G.stats.stationRefills = (G.stats.stationRefills || 0) + 1; }
  P.refillT = G.time;
  return take;
}

// host: reservoirs recover while nobody draws on them; a player who left the ring ends their visit
export function updateStations(G, dt) {
  const S = DATA.stations;
  for (const s of stationList(G)) {
    if (s.kind === 'sanctuary' || s.endless) continue;
    const o = s.obj, rec = (S[s.kind].recover || 0) * ((G.stats0 && G.stats0.stationRecover) || 1);
    if (!(G.time - (o.drawT ?? -9) < 0.4)) o.res = Math.min(s.cap, o.res + rec * dt);
  }
  for (const P of G.players || [G.player]) if (P.refilling && G.time - (P.refillT ?? -9) > 0.6) P.refilling = false;
}

// the rings on the ground (every sim step, host and client): a faint track, the reservoir as a bright arc that empties
// clockwise, and while someone refills, sparks drawn from the station into them. Plus the Hearth's spare-lamp kindling.
export function drawStations(G) {
  const fx = G.fx, P = G.player, t = G.time;
  for (const s of stationList(G)) {
    if ((s.x - P.x) ** 2 + (s.z - P.z) ** 2 > 80 * 80) continue;
    const f = Math.max(0, Math.min(1, s.res / s.cap)), R = s.r, dry = s.res < DATA.stations.minToUse;
    const busy = t - (s.obj.drawT ?? -9) < 0.3;
    const p = 0.5 + 0.5 * Math.sin(t * (busy ? 9 : 2.2) + s.id);
    fx.groundArc(s.x, s.z, R, 0, Math.PI, 0.2, 0.16, 0.09, 0.03, 0.85, 28, 0.065);
    if (f > 0.004) {
      const half = Math.PI * f;
      fx.groundArc(s.x, s.z, R, half, half, 0.15 + 0.05 * p, 1, 0.72 + 0.15 * p, 0.3 + 0.2 * p, 0.95, Math.max(1, Math.round(28 * f)), 0.07);
    }
    if (dry) fx.groundArc(s.x, s.z, R + 0.25, t * 0.5, Math.PI, 0.08, 0.37, 0.83, 0.77, 0.5 + 0.3 * p, 14, 0.07);
    // v8.9 endless (the Hearth): a bright bead of light runs round the full ring, so it never reads as a draining arc
    if (s.endless) fx.groundArc(s.x, s.z, R, t * 0.9, 0.45, 0.17, 1, 0.95, 0.7, 0.85, 4, 0.075);
    // refilling: sparks drawn into whoever stands in the ring
    if (busy) for (const Q of G.players || [G.player]) {
      if ((Q.x - s.x) ** 2 + (Q.z - s.z) ** 2 > R * R || fx.rng() > 0.7) continue;
      const a = fx.rng() * Math.PI * 2, sx = s.x + Math.cos(a) * R, sz = s.z + Math.sin(a) * R;
      fx.glow.emit(sx, 0.2, sz, (Q.x - sx) * 1.6, 1.6, (Q.z - sz) * 1.6, 0.55, 1, 0.8, 0.4, 1, 0.16, 0.05, 0);
    }
  }
  drawGauges(G);
  // the Hearth kindling a spare lamp: a small arc filling round the brazier (the tester's "progress bar at the hearth")
  const W = G.world, k = G.hearthLampT || 0;
  if (W && k > 0 && G.phase === 'walk') {
    const f = Math.min(1, k / DATA.hearth.spareLampEvery), half = Math.PI * f;
    fx.groundArc(W.hearth.x, W.hearth.z, 2.2, half, half, 0.1, 1, 0.95, 0.75, 0.9, Math.max(1, Math.round(18 * f)), 0.075);
  }
}

// v8.8 HOW MUCH OIL IS LEFT: an upright gauge at every Hearth / anchored house / beacon station near you, readable from
// down the street. One cell per DATA.stations.gaugeCell oil (a house's 100 = 5 cells): bright amber = full cells, the
// top one fills partly; dark = spent. Dry: the empty cells glow teal. Camera-facing ribbons via G.fx (visual only).
function gaugeSpot(s) {
  const W = s.obj;
  if (s.kind === 'house') {
    // beside the door, on the street side of the door lantern (where you stand to refill)
    const ox = W.lightX - W.lanternX, oz = W.lightZ - W.lanternZ, ol = Math.hypot(ox, oz) || 1;
    return [W.lanternX + ox / ol * 0.55, W.lanternZ + oz / ol * 0.55, 0.75, 2.25];
  }
  if (s.kind === 'hearth') return [s.x, s.z, 5.0, 7.4];          // above the brazier's flame
  return [s.x, s.z, 2.6, 4.0];                                     // the beacon's hold spot
}
function drawGauges(G) {
  const fx = G.fx, P = G.player, S = DATA.stations, R2 = S.gaugeRange * S.gaugeRange, t = G.time;
  for (const s of stationList(G)) {
    if (s.kind === 'sanctuary' || (s.x - P.x) ** 2 + (s.z - P.z) ** 2 > R2) continue;
    const [x, z, y0, y1] = gaugeSpot(s);
    if (s.endless) { drawEndlessGauge(G, s, x, z, y0, y1); continue; }
    const cells = Math.max(2, Math.round(s.cap / S.gaugeCell)), left = Math.max(0, s.res) / s.cap * cells;
    const dry = s.res < S.minToUse, busy = t - (s.obj.drawT ?? -9) < 0.3;
    const h = (y1 - y0) / cells, gap = Math.min(0.06, h * 0.18);
    // a dark backing post so it reads against a lit wall
    fx.dashLine(x, y0 - 0.06, z, x, y1 + 0.06, z, 0.32, 0.05, 0.035, 0.02, 0.85, 50, 0, false);
    for (let i = 0; i < cells; i++) {
      const a = y0 + i * h + gap / 2, b = y0 + (i + 1) * h - gap / 2, f = Math.max(0, Math.min(1, left - i));
      if (f < 1) fx.dashLine(x, a, z, x, b, z, 0.21, dry ? 0.25 : 0.3, dry ? 0.75 : 0.2, dry ? 0.7 : 0.1, dry ? 0.45 + 0.3 * Math.sin(t * 4) : 0.75, 50, 0, false);
      if (f > 0.02) {
        const glow = busy && i === Math.ceil(left) - 1 ? 0.5 + 0.5 * Math.sin(t * 14) : 0;
        fx.dashLine(x, a, z, x, a + (b - a) * f, z, 0.21, 1, 0.72 + 0.2 * glow, 0.28 + 0.4 * glow, 0.95, 50, 0, false);
      }
    }
  }
}

// v8.9 the Hearth's oil never runs out: one unbroken gold column (no cells) with light flowing up it, crowned by an
// infinity loop that turns to face you. Visual only.
function drawEndlessGauge(G, s, x, z, y0, y1) {
  const fx = G.fx, P = G.player, t = G.time, busy = t - (s.obj.drawT ?? -9) < 0.3;
  fx.dashLine(x, y0 - 0.06, z, x, y1 + 0.06, z, 0.32, 0.05, 0.035, 0.02, 0.85, 50, 0, false);
  fx.dashLine(x, y0, z, x, y1, z, 0.21, 1, 0.74, 0.3, 0.95, 50, 0, false);
  // flowing light: short bright dashes scrolling upward (faster while someone draws on it)
  fx.dashLine(x, y0, z, x, y1, z, 0.13, 1, 0.97, 0.78, 0.9, 0.18, t * (busy ? 3.2 : 1.1), false);
  // the infinity loop, in the vertical plane facing the local player
  let ux = P.z - z, uz = -(P.x - x); const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
  const cy = y1 + 0.55, A = 0.5, n = 28;
  let px = 0, py = 0;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, d = 1 + Math.sin(a) ** 2, lx = A * Math.cos(a) / d, ly = A * Math.sin(a) * Math.cos(a) / d;
    if (i > 0) fx.dashLine(x + ux * px, cy + py, z + uz * px, x + ux * lx, cy + ly, z + uz * lx, 0.09, 1, 0.85, 0.45, 0.95, 50, 0, false);
    px = lx; py = ly;
  }
}

// QA hook: every station with its reservoir
export function stationInfo(G) {
  return stationList(G).map((s) => ({ kind: s.kind, id: s.id, x: +s.x.toFixed(2), z: +s.z.toFixed(2), r: s.r, res: +s.res.toFixed(1), cap: s.cap,
    busy: G.time - (s.obj.drawT ?? -9) < 0.3 }));
}
