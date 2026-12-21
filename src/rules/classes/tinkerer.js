// v8.7 THE TINKERER (docs/TINKERER.md): pin, splice and trick. Traps are CONTROL, not damage: someone's beam still kills.
//  - Snap Traps (G.traps): thrown; ARMED only in connected Lit light (or a flare's Lit), OVERCLOCKED in Blazing; the first
//    Murk to step on one is PINNED (can't move, strike or snuff) and hurt. Never the Lamp-Eater. Cap, 90 s life.
//  - Decoy Lamps (G.decoys): a clockwork fake that Snuffers, nearby surges and the Lamp-Eater's lunge go for first; once
//    snuffed it bursts.
//  - Splices (G.splices): a brass wire that links a cut-off light to a connected one for a while (an extra chain edge,
//    chain.js extraLinks). No light of its own.
//  - The Spring Lamp's puff and the Tripwire Post's wire run in lamps.js; the shared helpers (wirePartner, segDist) live here.
// Host-authoritative: the host owns the lists; a co-op client gets copies in the snapshot (net.js m.tr / m.dc / m.sp) and
// only draws them (view/tinkerView.js drawTinker). Every number: DATA.abilities (trap*, decoy*, splice*) and DATA.cards (per level).
// Also the Tinkerer's three abilities (snap_trap, splice, decoy_lamp), assembled into the ability table by ./index.js.
import { DATA } from '../../core/data.js';
import { num, lv, pnum, tlv } from '../cards.js';
import { linkBlocked } from '../light.js';
import { clampWalkable } from '../world.js';
import { fxEvent, aimPoint } from './index.js';

const A = () => DATA.abilities;
export const COPPER = [0.85, 0.38, 0.23];   // #d9603b, the Tinkerer's colour (never teal: teal is the Murk's)
const ownerOf = (G, id) => (G.players || [G.player]).find((Q) => (Q.id || 0) === (id || 0)) || null;

// distance from (x, z) to the segment a-b
export function segDist(x, z, ax, az, bx, bz) {
  const sx = bx - ax, sz = bz - az, l2 = sx * sx + sz * sz;
  let t = l2 > 1e-6 ? ((x - ax) * sx + (z - az) * sz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(ax + sx * t - x, az + sz * t - z);
}

// ------------------------------------------------------------------ Snap Trap
// 0 cold (grey, does nothing), 1 armed (connected Lit, or a flare's Lit out in the dark), 2 overclocked (connected Blazing)
export function trapPower(G, x, z) {
  let n = 0, flare = 0;
  for (const s of G.lights) {
    if (s.player || !(s.lit > 0)) continue;
    if ((x - s.x) ** 2 + (z - s.z) ** 2 > s.lit * s.lit) continue;
    if (s.connected) n++; else if (s.kind === 'flare') flare = 1;
  }
  return n >= 2 ? 2 : n >= 1 ? 1 : flare;
}
export function trapCap(P, l) { return Math.min(A().trapCapTotal, num('snap_trap', 'max', l) + (pnum(P, 'spare_springs', 'traps') || 0)); }
export function placeTrap(G, P, x, z, l) {
  G.traps = G.traps || [];
  [x, z] = clampWalkable(G.world, x, z, 0.3);
  const mine = G.traps.filter((t) => t.owner === (P.id || 0));
  while (mine.length >= trapCap(P, l)) removeTrap(G, mine.shift(), 'replaced');   // the oldest one folds up
  while (G.traps.length >= A().trapCapTotal) removeTrap(G, G.traps[0], 'replaced');
  G.trapSeq = (G.trapSeq || 0) + 1;
  const t = { id: G.trapSeq, x, z, owner: P.id || 0, l, until: G.time + A().trapLife, power: trapPower(G, x, z), t0: G.time };
  G.traps.push(t);
  G.stats.traps = (G.stats.traps || 0) + 1;
  return t;
}
export function removeTrap(G, t, why = '') {
  G.traps = (G.traps || []).filter((q) => q !== t);
  if (why === 'replaced' || why === 'expired') fxEvent(G, 'puff', t.x, 0.2, t.z, 3, 0.6, true, 0.4);
}
// PINNED: can't move, strike or snuff for secs. burst: a kill while pinned bursts like a Blazing kill (Snap Trap III)
export function pinEnemy(G, e, secs, owner = null, burst = false) {
  if (e.dead || e.type === 'lampEater') return false;
  if (e.type === 'snuffer' && tlv(G, 'barbed_jaws') >= 3) secs *= 2;   // Barbed Jaws III
  e.pinUntil = Math.max(e.pinUntil || 0, G.time + secs); e.pinOwner = owner; e.pinBurst = !!burst;
  if (['tell', 'lunge', 'windup', 'retreat'].includes(e.state)) e.state = 'approach';
  e.cd = Math.max(e.cd || 0, 0.4); e.vx = e.vz = e.px = e.pz = 0;
  G.stats.pins = (G.stats.pins || 0) + 1;
  G.ui.caption(DATA.guide.captions.pinned, 'cap:pinned');
  return true;
}
function springTrap(G, t, e) {
  const O = ownerOf(G, t.owner);
  const secs = num('snap_trap', 'pin', t.l) * (e.type === 'gloam' ? A().trapGloam : 1) * (t.power >= 2 ? A().trapBlazing : 1);
  pinEnemy(G, e, secs, O, t.l >= 3);
  G.damageEnemy(e, num('snap_trap', 'dmg', t.l), 'trap');
  removeTrap(G, t, 'sprung');
  G.audio.springThunk && G.audio.playAt('springThunk', t.x, t.z, t.x, t.z);
  fxEvent(G, 'sparks', t.x, 0.4, t.z, 14, true, 3);
  fxEvent(G, 'ring', t.x, t.z, 0.9, COPPER[0], COPPER[1], COPPER[2]);
}

// v8.9 pick up your own trap or decoy (hold E, rules/player.js): it folds up quietly and takes pickupRefund of that
// ability's full cooldown off what is left of it (a trap also frees its slot). Returns the seconds refunded.
export function tinkerRefund(G, P, kind) {
  const id = kind === 'decoy' ? 'decoy_lamp' : 'snap_trap';
  const left = Math.max(0, ((P.cd || {})[id] || 0) - G.time), full = (P.cdMax || {})[id] || num(id, 'cd', Math.max(1, lv(P, id))) || 0;
  return Math.min(left, full * A().pickupRefund);
}
export function pickUpTinker(G, P, obj, kind) {
  if (kind === 'decoy') { if (!(G.decoys || []).includes(obj)) return -1; endDecoy(G, obj); }
  else { if (!(G.traps || []).includes(obj)) return -1; removeTrap(G, obj, 'picked'); }
  const back = tinkerRefund(G, P, kind);
  if (back > 0) P.cd[kind === 'decoy' ? 'decoy_lamp' : 'snap_trap'] -= back;
  fxEvent(G, 'sparks', obj.x, 0.4, obj.z, 10, true, 2);
  G.audio.ratchet && G.audio.playAt('ratchet', obj.x, obj.z, obj.x, obj.z, 2);
  G.stats.trapsPickedUp = (G.stats.trapsPickedUp || 0) + 1;
  return back;
}

// ------------------------------------------------------------------ Decoy Lamp
export function throwDecoy(G, P, x, z, l) {
  G.decoys = G.decoys || [];
  for (const d of G.decoys.slice()) endDecoy(G, d);   // one at a time: the old one folds up
  [x, z] = clampWalkable(G.world, x, z, 0.4);
  G.decoySeq = (G.decoySeq || 0) + 1;
  const d = { id: G.decoySeq, kind: 'decoy', lit: true, x, z, owner: P.id || 0, l, hold: num('decoy_lamp', 'holds', l), p: 0, t0: G.time };
  G.decoys.push(d);
  G.ui.caption(DATA.guide.captions.decoy, 'cap:decoy');
  return d;
}
export function nearestDecoy(G, x, z, R) {
  let best = null, bd = R * R;
  for (const d of G.decoys || []) { if (!d.lit) continue; const q = (d.x - x) ** 2 + (d.z - z) ** 2; if (q < bd) { bd = q; best = d; } }
  return best;
}
// surge Murk that were sent at the decoy go back to their lamp (if it still burns)
function endDecoy(G, d) {
  d.lit = false;
  G.decoys = (G.decoys || []).filter((q) => q !== d);
  for (const e of G.enemies) if (e.goal === d) {
    const o = e.goalOrig;
    e.goal = o && o.lit !== false && (o.kind !== 'planted' || G.lamps.includes(o)) ? o : null;
    e.goalOrig = null;
  }
}
export function burstDecoy(G, d, why = 'snuffed') {
  endDecoy(G, d);
  const R = A().decoyRadius, dmg = num('decoy_lamp', 'dmg', d.l);
  let n = 0;
  for (const e of G.enemies) {
    if (e.dead || (e.x - d.x) ** 2 + (e.z - d.z) ** 2 > R * R) continue;
    if (d.l >= 3) pinEnemy(G, e, A().decoyPin, ownerOf(G, d.owner), false);
    G.damageEnemy(e, dmg, 'decoy'); n++;
  }
  fxEvent(G, 'burst', d.x, d.z, R);
  fxEvent(G, 'sparks', d.x, 1.2, d.z, 30, true, 6);
  fxEvent(G, 'addShake', 0.2);
  G.audio.decoyBurst && G.audio.playAt('decoyBurst', d.x, d.z, d.x, d.z);
  G.stats.decoyBursts = (G.stats.decoyBursts || 0) + 1;
  if (why === 'boss') G.ui.toast('The Lamp-Eater lunged at the decoy: no lamp to drink', 'good');
  return n;
}

// ------------------------------------------------------------------ Splice
const H_OF = { street: 3.4, lamp: 2.4, house: 2.4, hearth: 3.0, flare: 0.6, beacon: 3.0 };
function cutLights(G) {
  const out = [];
  for (const l of G.world.streetLamps) if (l.lit && l.connected === false) out.push({ obj: l, kind: 'street', x: l.x, z: l.z });
  for (const l of G.lamps) if (l.lit && l.connected === false) out.push({ obj: l, kind: 'lamp', x: l.x, z: l.z });
  return out;
}
// the cut-off light you aim at, within R m (spliceCone degrees of your aim, or right beside you)
export function spliceTarget(G, P, R) {
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), cosMax = Math.cos(A().spliceCone * Math.PI / 180);
  let best = null, bs = Infinity;
  for (const c of cutLights(G)) {
    const dx = c.x - P.x, dz = c.z - P.z, d = Math.hypot(dx, dz);
    if (d > R) continue;
    const co = d < 0.5 ? 1 : (dx * fx + dz * fz) / d;
    if (co < cosMax && d > 3) continue;
    const s = d * (2 - co);
    if (s < bs) { bs = s; best = c; }
  }
  return best;
}
// the nearest connected light within R m of the target, with no building in between
export function spliceAnchor(G, tgt, R) {
  let best = null, bd = R * R;
  for (const nd of G.chain.nodes) {
    if (!nd.connected || nd.obj === tgt.obj || nd.kind === 'beacon') continue;
    const q = (nd.x - tgt.x) ** 2 + (nd.z - tgt.z) ** 2;
    if (q >= bd || linkBlocked(G.world, nd.x, nd.z, tgt.x, tgt.z)) continue;
    bd = q; best = nd;
  }
  return best;
}
export function makeSplice(G, P, anchor, tgt, l) {
  G.splices = G.splices || [];
  G.spliceSeq = (G.spliceSeq || 0) + 1;
  const s = { id: G.spliceSeq, a: anchor.obj, aKind: anchor.kind, b: tgt.obj, bKind: tgt.kind, owner: P.id || 0, l3: l >= 3,
    ax: anchor.x, az: anchor.z, ay: H_OF[anchor.kind] || 2.4, bx: tgt.x, bz: tgt.z, by: H_OF[tgt.kind] || 2.4, until: G.time + num('splice', 'time', l), t0: G.time };
  G.splices.push(s);
  G.ui.caption(DATA.guide.captions.splice, 'cap:splice');
  G.stats.splices = (G.stats.splices || 0) + 1;
  return s;
}
function alive(G, o, kind) {
  if (!o) return false;
  if (kind === 'lamp') return o.lit && G.lamps.includes(o);
  if (kind === 'street') return !!o.lit;
  if (kind === 'house') return o.state === 'saved';
  if (kind === 'flare') return (G.flares || []).includes(o);
  return true;
}
// extra chain edges (chain.js): live splices, and Tripwire Post III wires
export function extraLinks(G) {
  const out = [];
  for (const s of G.splices || []) out.push([s.a, s.b]);
  for (const l of G.lamps) if (l.type === 'tripwire' && l.lit && l.wireTo && l.wireLv >= 3) out.push([l, l.wireTo]);
  return out;
}

// ------------------------------------------------------------------ Tripwire Post
// the nearest of the owner's other lit planted lamps within wireRange m (host and client both work it out)
export function wirePartner(G, lamp) {
  const R = DATA.lamps.types.tripwire.wireRange;
  let best = null, bd = R * R;
  for (const o of G.lamps) {
    if (o === lamp || !o.lit || (o.owner || 0) !== (lamp.owner || 0)) continue;
    const q = (o.x - lamp.x) ** 2 + (o.z - lamp.z) ** 2;
    if (q < bd) { bd = q; best = o; }
  }
  return best;
}

// ------------------------------------------------------------------ per step (host)
export function updateTinker(G, dt) {
  const t = G.time;
  if (G.traps && G.traps.length) for (const tr of G.traps.slice()) {
    if (t > tr.until) { removeTrap(G, tr, 'expired'); continue; }
    const was = tr.power;
    tr.power = trapPower(G, tr.x, tr.z);
    if (tr.power && !was) G.audio.ratchet && G.audio.playAt('ratchet', tr.x, tr.z, tr.x, tr.z, 2);   // it just armed: a couple of clicks
    if (!tr.power) continue;
    for (const e of G.enemies) {
      if (e.dead || e.rise < 1 || e.type === 'lampEater' || e.pinUntil > t) continue;
      const r = e.D.radius + A().trapReach;
      if ((e.x - tr.x) ** 2 + (e.z - tr.z) ** 2 > r * r) continue;
      springTrap(G, tr, e); break;
    }
  }
  if (G.decoys && G.decoys.length) for (const d of G.decoys.slice()) {
    if (d.snuffing) d.p += dt;
    d.snuffing = false;
    if (d.p >= d.hold) { burstDecoy(G, d, 'snuffed'); continue; }
    // a surge whose target is within decoySurge m goes for the decoy first
    let turned = 0;
    for (const e of G.enemies) {
      if (e.dead || !e.surge || !e.goal || e.goal.kind === 'decoy' || e.type === 'snuffer' || e.type === 'lampEater') continue;
      if ((e.goal.x - d.x) ** 2 + (e.goal.z - d.z) ** 2 > A().decoySurge ** 2) continue;
      e.goalOrig = e.goal; e.goal = d; turned++;
    }
    if (turned && !d.turnNoted) { d.turnNoted = true; G.ui.toast('The surge turns toward the decoy', 'good'); }
  }
  if (G.splices && G.splices.length) for (const s of G.splices.slice()) {
    if (t > s.until || !alive(G, s.a, s.aKind) || !alive(G, s.b, s.bKind)) {
      G.splices = G.splices.filter((q) => q !== s);
      fxEvent(G, 'sparks', s.bx, s.by, s.bz, 8, true, 2);
      continue;
    }
    // Splice III: the wire shocks Murk that cross it
    if (s.l3) for (const e of G.enemies) {
      if (e.dead || e.rise < 1 || (e.spliceT || 0) > t) continue;
      if (segDist(e.x, e.z, s.ax, s.az, s.bx, s.bz) > A().wireReach + e.D.radius * 0.5) continue;
      e.spliceT = t + A().spliceShockEvery;
      G.damageEnemy(e, A().spliceShock, 'splice');
      fxEvent(G, 'sparks', e.x, 1.2, e.z, 8, true, 3);
      G.audio.tripZap && G.audio.playAt('tripZap', e.x, e.z, e.x, e.z);
    }
  }
}

// ------------------------------------------------------------------ the Tinkerer's abilities (FN entries, ./index.js)
// Each returns a reason string to refuse (no cooldown spent), or nothing.
export function snap_trap(G, P, l) {
  const [x, z] = aimPoint(G, P, A().trapRange);
  const t = placeTrap(G, P, x, z, l);
  G.audio.ratchet && G.audio.playAt('ratchet', x, z, x, z, 3);
  if (!t.power) G.ui.hint(DATA.hints.trapCold, 'trapCold');
  return null;
}
export function splice(G, P, l) {
  const R = num('splice', 'range', l), tgt = spliceTarget(G, P, R);
  if (!tgt) return `Aim at a cut-off lamp within ${R} m`;
  const a = spliceAnchor(G, tgt, R);
  if (!a) return `No connected light within ${R} m of that lamp`;
  makeSplice(G, P, a, tgt, l);
  G.audio.splice && G.audio.playAt('splice', tgt.x, tgt.z, tgt.x, tgt.z);
  fxEvent(G, 'sparks', tgt.x, 2.6, tgt.z, 14, true, 3);
  return null;
}
export function decoy_lamp(G, P, l) {
  const [x, z] = aimPoint(G, P, A().decoyRange);
  const d = throwDecoy(G, P, x, z, l);
  G.audio.ratchet && G.audio.playAt('ratchet', d.x, d.z, d.x, d.z, 4);
  fxEvent(G, 'sparks', d.x, 1.2, d.z, 12, true, 3);
  return null;
}

// a new night: everything the Tinkerer left out folds up
export function clearTinker(G) { G.traps = []; G.decoys = []; G.splices = []; G.puffRings = []; }
