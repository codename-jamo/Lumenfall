// v8.7 THE TINKERER (docs/TINKERER.md): pin, splice and trick. Traps are CONTROL, not damage: someone's beam still kills.
//  - Snap Traps (G.traps): thrown; ARMED only in connected Lit light (or a flare's Lit), OVERCLOCKED in Blazing; the first
//    Murk to step on one is PINNED (can't move, strike or snuff) and hurt. Never the Lamp-Eater. Cap, 90 s life.
//  - Decoy Lamps (G.decoys): a clockwork fake that Snuffers, nearby surges and the Lamp-Eater's lunge go for first; once
//    snuffed it bursts.
//  - Splices (G.splices): a brass wire that links a cut-off light to a connected one for a while (an extra chain edge,
//    chain.js extraLinks). No light of its own.
//  - The Spring Lamp's puff and the Tripwire Post's wire run in lamps.js; the shared helpers (wirePartner, segDist) live here.
// Host-authoritative: the host owns the lists; a co-op client gets copies in the snapshot (net.js m.tr / m.dc / m.sp) and
// only draws them (drawTinker). Every number: DATA.abilities (trap*, decoy*, splice*) and DATA.cards (per level).
import * as THREE from 'three';
import { DATA } from '../../core/data.js';
import { num, lv, pnum, tlv } from '../cards.js';
import { linkBlocked } from '../light.js';
import { clampWalkable } from '../world.js';
import { fxEvent } from './index.js';

const A = () => DATA.abilities;
export const COPPER = [0.85, 0.38, 0.23];   // #d9603b, the Tinkerer's colour (never teal: teal is the Murk's)
const BRASS = [1.0, 0.74, 0.36];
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
  G.audio.springThunk && G.audio.springThunk(t.x, t.z);
  fxEvent(G, 'sparks', t.x, 0.4, t.z, 14, true, 3);
  fxEvent(G, 'ring', t.x, t.z, 0.9, COPPER[0], COPPER[1], COPPER[2]);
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
  G.audio.decoyBurst && G.audio.decoyBurst(d.x, d.z);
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
    if (tr.power && !was) G.audio.ratchet && G.audio.ratchet(tr.x, tr.z, 2);   // it just armed: a couple of clicks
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
      G.audio.tripZap && G.audio.tripZap(e.x, e.z);
    }
  }
}

// ------------------------------------------------------------------ drawing (host and client, every step)
let mats = null;
const meshes = new Map();
function trapMesh() {
  if (!mats) {
    mats = { ring: new THREE.TorusGeometry(0.34, 0.05, 5, 14).rotateX(Math.PI / 2), tooth: new THREE.ConeGeometry(0.045, 0.16, 4), plate: new THREE.CylinderGeometry(0.14, 0.16, 0.05, 8),
      post: new THREE.CylinderGeometry(0.04, 0.06, 1.05, 6), head: new THREE.BoxGeometry(0.2, 0.26, 0.2), gear: new THREE.TorusGeometry(0.16, 0.035, 4, 8) };
  }
  const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: 0xd9603b });
  const ring = new THREE.Mesh(mats.ring, m); ring.position.y = 0.06; g.add(ring);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, t = new THREE.Mesh(mats.tooth, m); t.position.set(Math.cos(a) * 0.3, 0.12, Math.sin(a) * 0.3); g.add(t); }
  const p = new THREE.Mesh(mats.plate, m); p.position.y = 0.04; g.add(p);
  g.userData.mat = m;
  return g;
}
function decoyMesh() {
  trapMesh();
  const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: 0x5a3a26 }), hm = new THREE.MeshBasicMaterial({ color: 0xffb070 });
  const post = new THREE.Mesh(mats.post, m); post.position.y = 0.52; g.add(post);
  const head = new THREE.Mesh(mats.head, hm); head.position.y = 1.15; g.add(head);
  const gear = new THREE.Mesh(mats.gear, new THREE.MeshBasicMaterial({ color: 0xd9603b })); gear.position.set(0, 0.7, 0.07); g.add(gear);
  g.userData.mat = hm; g.userData.gear = gear;
  return g;
}
function syncMeshes(G) {
  const want = new Set();
  for (const t of G.traps || []) {
    const k = 't' + t.id; want.add(k);
    let m = meshes.get(k);
    if (!m) { m = trapMesh(); G.scene.add(m); meshes.set(k, m); }
    m.position.set(t.x, 0, t.z);
    const col = t.power >= 2 ? 0xffb070 : t.power ? 0xd9603b : 0x5c5c5c;
    m.userData.mat.color.setHex(col);
  }
  for (const d of G.decoys || []) {
    const k = 'd' + d.id; want.add(k);
    let m = meshes.get(k);
    if (!m) { m = decoyMesh(); G.scene.add(m); meshes.set(k, m); }
    m.position.set(d.x, 0, d.z);
    const f = d.hold ? d.p / d.hold : d.f || 0, blink = Math.sin(G.time * (6 + 18 * f)) > 0;
    m.userData.mat.color.setHex(blink ? 0xffd2a0 : 0xd9603b);
    m.userData.gear.rotation.z = G.time * (2 + 10 * f);
  }
  for (const [k, m] of meshes) if (!want.has(k)) { G.scene.remove(m); m.traverse((o) => { if (o.material && o.material.dispose) o.material.dispose(); }); meshes.delete(k); }
}
// steam rings for Spring Lamp puffs (a small pool of soft white tori)
const PUFF_T = 0.6, puffs = [];
let puffGeo = null;
function puffMesh(G, i) {
  if (puffs[i]) return puffs[i];
  if (!puffGeo) puffGeo = new THREE.TorusGeometry(1, 0.32, 6, 20).rotateX(Math.PI / 2);
  const m = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: 0xe8e4dc, transparent: true, opacity: 0.5, depthWrite: false }));
  m.renderOrder = 6; G.scene.add(m); puffs[i] = m;
  return m;
}
// a hanging wire (a little sag), dashes of brass; spark crawls along it
function wire(G, ax, ay, az, bx, by, bz, col, a, spark) {
  const fx = G.fx, n = 6, L = Math.hypot(bx - ax, bz - az), sag = Math.min(0.9, L * 0.04);
  let px = ax, py = ay, pz = az;
  for (let i = 1; i <= n; i++) {
    const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = ay + (by - ay) * t - Math.sin(t * Math.PI) * sag;
    fx.dashLine(px, py, pz, x, y, z, 0.06, col[0], col[1], col[2], a, 0.5, -G.time * 2, false);
    px = x; py = y; pz = z;
  }
  if (spark && fx.rng() < 0.5) {
    const t = (G.time * 0.6) % 1, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = ay + (by - ay) * t - Math.sin(t * Math.PI) * sag;
    fx.glow.emit(x, y, z, 0, 0, 0, 0.25, 1, 0.8, 0.45, 1, 0.22, 0.04, 0);
  }
}
export function drawTinker(G, dt) {
  const fx = G.fx, t = G.time;
  for (const tr of G.traps || []) {
    const p = 0.5 + 0.5 * Math.sin(t * 4 + tr.id);
    if (tr.power >= 2) { fx.groundArc(tr.x, tr.z, 0.62 + 0.06 * p, t, Math.PI, 0.07, 1, 0.75, 0.45, 0.75, 8, 0.07); if (fx.rng() < dt * 3) fx.sparks(tr.x, 0.3, tr.z, 1, true, 1.2); }
    else if (tr.power) fx.groundArc(tr.x, tr.z, 0.6 + 0.05 * p, t * 0.5, Math.PI, 0.06, COPPER[0], COPPER[1], COPPER[2], 0.55, 8, 0.07);
    else fx.groundArc(tr.x, tr.z, 0.58, 0, Math.PI, 0.04, 0.45, 0.45, 0.45, 0.35, 8, 0.07);
  }
  for (const d of G.decoys || []) {
    const f = d.hold ? d.p / d.hold : d.f || 0;
    fx.groundArc(d.x, d.z, 0.9, 0, Math.PI, 0.06, COPPER[0], COPPER[1], COPPER[2], 0.45, 10, 0.07);
    if (f > 0.01) fx.groundArc(d.x, d.z, 1.15, Math.PI * (1 - f), Math.PI * f, 0.12, 1, 0.7, 0.4, 0.9, Math.max(1, Math.round(10 * f)), 0.08);
    if (fx.rng() < dt * 2) fx.ember(d.x, 1.2, d.z, 0, 0.6, 0, 0.4, true);
  }
  for (const s of G.splices || []) {
    const left = s.until - t, a = left < 3 ? 0.4 + 0.5 * Math.max(0, Math.sin(t * 12)) : 0.85;
    wire(G, s.ax, s.ay, s.az, s.bx, s.by, s.bz, BRASS, a, true);
    if (s.l3 && fx.rng() < dt * 4) { const k = fx.rng(); fx.sparks(s.ax + (s.bx - s.ax) * k, (s.ay + s.by) / 2 - 0.4, s.az + (s.bz - s.az) * k, 1, true, 1.5); }
  }
  for (const l of G.lamps) {
    if (l.type !== 'tripwire' || !l.lit) continue;
    const o = G.netRole === 'client' ? wirePartner(G, l) : l.wireTo;
    if (!o) continue;
    wire(G, l.x, 0.55, l.z, o.x, 0.55, o.z, COPPER, 0.8, false);
    fx.dashLine(l.x, 0.06, l.z, o.x, 0.06, o.z, 0.05, COPPER[0], COPPER[1], COPPER[2], 0.35, 0.3, 0, true);
  }
  // Spring Lamp puffs: a white ring of steam rolling out across the Lit ring and rising, for PUFF_T s
  G.puffRings = (G.puffRings || []).filter((r) => t - r.t0 < PUFF_T);
  for (let i = 0; i < G.puffRings.length; i++) {
    const r = G.puffRings[i], k = (t - r.t0) / PUFF_T;
    fx.groundArc(r.x, r.z, r.R * (0.25 + 0.85 * k), 0, Math.PI, 0.3 * (1 - k) + 0.06, 0.95, 0.93, 0.88, 0.8 * (1 - k), 22, 0.08);
    const m = puffMesh(G, i);
    m.visible = true; m.position.set(r.x, 0.35 + 1.1 * k, r.z);
    const sc = r.R * (0.3 + 0.8 * Math.sqrt(k)); m.scale.set(sc, 1 + 1.5 * k, sc);
    m.material.opacity = 0.55 * (1 - k) * (1 - k);
  }
  for (let i = G.puffRings.length; i < puffs.length; i++) puffs[i].visible = false;
  // pinned Murk: copper jaws closed round their feet
  for (const e of G.enemies) {
    if (e.dead || !(e.pinUntil > t)) continue;
    const R = e.D.radius * Math.min(e.scale || 1, 1.4) + 0.25;
    fx.groundArc(e.x, e.z, R, t * 3, Math.PI, 0.14, COPPER[0], COPPER[1], COPPER[2], 0.95, 6, 0.08);
    fx.groundArc(e.x, e.z, R * 0.7, -t * 3, Math.PI, 0.09, 1, 0.72, 0.42, 0.8, 4, 0.09);
    // the jaws' teeth: short copper spikes standing up round its feet
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + e.id; fx.dashLine(e.x + Math.cos(a) * R, 0.05, e.z + Math.sin(a) * R, e.x + Math.cos(a) * R * 0.8, 0.45, e.z + Math.sin(a) * R * 0.8, 0.07, COPPER[0], COPPER[1], COPPER[2], 0.9, 1, 0, false); }
    if (fx.rng() < dt * 5) fx.sparks(e.x, 0.4, e.z, 1, true, 1.5);
  }
  syncMeshes(G);
}
// a new night: everything the Tinkerer left out folds up
export function clearTinker(G) { G.traps = []; G.decoys = []; G.splices = []; G.puffRings = []; }
void lv;
