// REFILL STATIONS (v8): light stops the drain, it doesn't heal. Real oil comes from stations: the Hearth and every
// anchored house (a saved house your chain has reached). Standing in a station's inner ring refills you fast from that
// station's own reservoir; the reservoir recovers slowly while nobody draws on it. In co-op the reservoirs are shared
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
  const H = W.hearth;
  if (H.res === undefined) H.res = S.hearth.capacity;
  out.push({ kind: 'hearth', obj: H, x: H.x, z: H.z, r: S.hearth.ring, res: H.res, cap: S.hearth.capacity * hold, id: 0 });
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
  const s = stationAt(G, P.x, P.z, P);
  P.station = s ? s.kind : null; P.stationDry = false;
  if (!s) return 0;
  const S = DATA.stations;
  if (s.res < S.minToUse) { P.stationDry = true; return 0; }
  const want = Math.max(0, maxOil - P.oil);
  if (want <= 0.001) return 0;
  const take = Math.min((s.kind === 'sanctuary' ? DATA.abilities.sanctRate : S.refillRate) * dt, s.res, want);
  s.obj.res = s.res - take;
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
    if (s.kind === 'sanctuary') continue;
    const o = s.obj, rec = S[s.kind].recover * ((G.stats0 && G.stats0.stationRecover) || 1);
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
    // refilling: sparks drawn into whoever stands in the ring
    if (busy) for (const Q of G.players || [G.player]) {
      if ((Q.x - s.x) ** 2 + (Q.z - s.z) ** 2 > R * R || fx.rng() > 0.7) continue;
      const a = fx.rng() * Math.PI * 2, sx = s.x + Math.cos(a) * R, sz = s.z + Math.sin(a) * R;
      fx.glow.emit(sx, 0.2, sz, (Q.x - sx) * 1.6, 1.6, (Q.z - sz) * 1.6, 0.55, 1, 0.8, 0.4, 1, 0.16, 0.05, 0);
    }
  }
  // the Hearth kindling a spare lamp: a small arc filling round the brazier (the tester's "progress bar at the hearth")
  const W = G.world, k = G.hearthLampT || 0;
  if (W && k > 0 && G.phase === 'walk') {
    const f = Math.min(1, k / DATA.hearth.spareLampEvery), half = Math.PI * f;
    fx.groundArc(W.hearth.x, W.hearth.z, 2.2, half, half, 0.1, 1, 0.95, 0.75, 0.9, Math.max(1, Math.round(18 * f)), 0.075);
  }
}

// QA hook: every station with its reservoir
export function stationInfo(G) {
  return stationList(G).map((s) => ({ kind: s.kind, id: s.id, x: +s.x.toFixed(2), z: +s.z.toFixed(2), r: s.r, res: +s.res.toFixed(1), cap: s.cap,
    busy: G.time - (s.obj.drawT ?? -9) < 0.3 }));
}
