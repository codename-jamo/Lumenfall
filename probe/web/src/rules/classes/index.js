// v8.2 ABILITIES: two slots (Q / F, mouse side buttons, the two round touch buttons). Slot 1 = the class's starting
// ability, slot 2 = whichever other class ability you picked (cards.js abilitySlots). All numbers: DATA.cards (per level)
// and DATA.abilities. Host-authoritative: a client sends {k:'ab', s}; the host runs useAbility inside that player's
// context (G.withCtx), so their sounds / captions reach them and world effects reach everyone (net events 'fx').
import { DATA } from '../../core/data.js';
import { CARD, lv, num, pnum, abilitySlots } from '../cards.js';
import { walkableAt, clampWalkable } from '../world.js';
import { segmentBlocked, LIT } from '../light.js';
import { plantLamp, restoreStreetLamp, springPuffFx } from '../lamps.js';
import { placeTrap, throwDecoy, spliceTarget, spliceAnchor, makeSplice, updateTinker } from './tinkerer.js';

const A = () => DATA.abilities;

// a world effect everyone sees (the host draws it, clients get it in the next snapshot)
const FX_OK = new Set(['burst', 'sparks', 'puff', 'addShake', 'ring', 'flashOut', 'spring']);
export function fxEvent(G, kind, ...args) {
  playFx(G, kind, args);
  if (G.netRole === 'host' && G.netEvent) G.netEvent(['fx', kind, ...args]);
}
export function playFx(G, kind, args) {
  if (!FX_OK.has(kind)) return;
  const fx = G.fx;
  if (kind === 'spring') { springPuffFx(G, { x: args[0], z: args[1], litR: args[2] }); return; }
  if (kind === 'ring') { const [x, z, r, cr, cg, cb] = args; for (let i = 0; i < 3; i++) fx.groundArc(x, z, r * (0.7 + i * 0.15), 0, Math.PI, 0.18, cr, cg, cb, 0.9 - i * 0.25, 28, 0.08); fx.sparks(x, 1, z, 14, true, 4); return; }
  if (kind === 'flashOut') {
    const [x, z, r] = args;
    fx.burst(x, z, r); fx.sparks(x, 1.2, z, 40, true, 7);
    for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; fx.glow.emit(x, 1.1, z, Math.cos(a) * r * 2.2, 0.4, Math.sin(a) * r * 2.2, 0.4, 0.8, 0.93, 1, 1, 0.6, 0.1, 0); }
    if (G.ui.flash && Math.hypot(G.player.x - x, G.player.z - z) < r + 4) G.ui.flash(0.35);
    return;
  }
  if (typeof fx[kind] === 'function') fx[kind](...args);
}

// where you aim on the ground: along your look, up to range m, stopping short of walls
export function aimPoint(G, P, range) {
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), eye = DATA.player.eyeHeight;
  let d = range;
  if (P.pitch < -0.04) d = Math.min(range, eye / Math.tan(-P.pitch));
  d = Math.max(1.5, d);
  const W = G.world;
  let x = P.x, z = P.z;
  for (let s = 0.5; s <= d + 1e-6; s += 0.5) {
    const nx = P.x + fx * s, nz = P.z + fz * s;
    if (!walkableAt(W, nx, nz, 0.35) || segmentBlocked(W, P.x, P.z, nx, nz)) break;
    x = nx; z = nz;
  }
  return [x, z];
}

const cdLeft = (G, P, id) => Math.max(0, ((P.cd || {})[id] || 0) - G.time);
export function cooldowns(G, P) {
  return abilitySlots(P).map((id, i) => (id ? { slot: i, id, name: CARD[id].name, level: lv(P, id), left: +cdLeft(G, P, id).toFixed(2),
    max: (P.cdMax || {})[id] || num(id, 'cd', Math.max(1, lv(P, id))) || 0, ready: cdLeft(G, P, id) <= 0, active: activeOf(G, P, id) } : null));
}
function activeOf(G, P, id) {
  if (id === 'overcharge') return P.overT > G.time;
  if (id === 'shutter') return P.shutT > G.time;
  if (id === 'oil_flask' && G.players.length < 2) return (P.flask ?? 1) > 0;
  return false;
}

// Use the ability in slot (0 / 1). Returns { ok, why }.
export function useAbility(G, P, slot) {
  const id = abilitySlots(P)[slot];
  const deny = (why) => { G.audio.abilityDenied && G.audio.abilityDenied(); if (why) G.ui.toast(why, 'bad'); return { ok: false, why }; };
  if (!id) return deny(slot === 1 ? 'No ability on F yet: take one from your cards' : null);
  if (P.state !== 'up' || !P.alive) return { ok: false, why: 'down' };
  if (!['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase)) return { ok: false, why: 'phase' };
  if (cdLeft(G, P, id) > 0) { G.audio.abilityDenied && G.audio.abilityDenied(); return { ok: false, why: 'cooldown' }; }
  if ((P.gcd || 0) > G.time) return { ok: false, why: 'gcd' };
  // a second press of Shutter opens the lantern early
  if (id === 'shutter' && P.shutT > G.time) { openShutter(G, P); return { ok: true, why: 'opened' }; }
  const l = Math.max(1, lv(P, id));
  const why = FN[id](G, P, l);
  if (why) return deny(why);
  let cd = num(id, 'cd', l) || 10;
  if (id === 'snap_trap' || id === 'decoy_lamp') cd *= pnum(P, 'spare_springs', 'cdcut') || 1;   // Spare Springs
  P.cd = P.cd || {}; P.cdMax = P.cdMax || {};
  P.cd[id] = G.time + cd; P.cdMax[id] = cd; P.gcd = G.time + A().globalCd;
  P.abUsed = (P.abUsed || 0) + 1;
  G.stats.abilities = G.stats.abilities || {};
  G.stats.abilities[id] = (G.stats.abilities[id] || 0) + 1;
  return { ok: true };
}

// ---- the twelve abilities. Each returns a reason string to refuse (no cooldown spent), or nothing.
const FN = {
  // KEEPER
  oil_flask(G, P, l) {
    const amt = num('oil_flask', 'amount', l);
    if (G.players.length < 2) {
      // solo: a flask you drink, refilled at stations
      if ((P.flask ?? 1) <= 0) return 'Your flask is empty: refill it at a station';
      if (P.oil >= P.stats0.maxOil - 1) return 'Your oil is full';
      P.flask = 0; P.oil = Math.min(P.stats0.maxOil, P.oil + amt);
      G.audio.oilFlask && G.audio.oilFlask(); G.ui.pulseOil && G.ui.pulseOil();
      fxEvent(G, 'sparks', P.x, 1.2, P.z, 12, true, 2);
      return null;
    }
    const T = teammateInFront(G, P, A().flaskRange, A().flaskCone);
    if (!T) return 'Look at a teammate within 6 m to pour';
    const cost = amt / 2;
    if (P.oil < cost + 5) return `Pouring costs you ${cost} oil`;
    P.oil -= cost;
    pour(G, T, amt);
    if (l >= 3) for (const O of G.players) if (O !== T && O !== P && O.state === 'up' && Math.hypot(O.x - T.x, O.z - T.z) < 4) pour(G, O, amt / 2);
    G.audio.oilFlask && G.audio.oilFlask();
    fxEvent(G, 'sparks', T.x, 1.2, T.z, 16, true, 3);
    G.ui.oilSpent && G.ui.oilSpent(cost);
    return null;
  },
  mend(G, P, l) {
    const t = mendTarget(G, P);
    if (!t) return 'Aim at a cut-off or dim-only lamp within 10 m';
    const extra = num('mend', 'extra', l);
    const doOne = (o) => {
      if (o.dimOnly) { restoreStreetLamp(G, o); return; }
      o.gutterT = Math.max(-extra, (o.gutterT || 0) - extra);   // negative = extra seconds before it starts guttering
      o.flareAt = G.time;
      fxEvent(G, 'sparks', o.x, 2.8, o.z, 14, true, 2);
    };
    doOne(t);
    if (l >= 3) for (const o of cutLights(G)) if (o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 6) doOne(o);
    G.audio.mend && G.audio.mend(t.x, t.z);
    fxEvent(G, 'ring', t.x, t.z, 1.6, 1, 0.85, 0.5);
    G.stats.mends = (G.stats.mends || 0) + 1;
    return null;
  },
  sanctuary(G, P, l) {
    const cost = num('sanctuary', 'cost', l), pool = num('sanctuary', 'pool', l);
    if (P.oil < cost + 10) return `Sanctuary costs ${cost} oil`;
    const [x, z] = aimPoint(G, P, 4);
    P.oil -= cost;
    G.sanct = G.sanct || []; G.sanctSeq = (G.sanctSeq || 0) + 1;
    G.sanct.push({ id: G.sanctSeq, x, z, res: pool, cap: pool, owner: P.id || 0, until: G.time + (l >= 3 ? A().sanctTimeL3 : A().sanctTime) });
    G.audio.sanctuary && G.audio.sanctuary(x, z);
    fxEvent(G, 'ring', x, z, A().sanctRadius, 1, 0.75, 0.45);
    G.ui.oilSpent && G.ui.oilSpent(cost);
    return null;
  },
  // LAMPLIGHTER
  flare(G, P, l) {
    const [x, z] = aimPoint(G, P, A().aimRange);
    G.flares = G.flares || []; G.flareSeq = (G.flareSeq || 0) + 1;
    G.flares.push({ id: G.flareSeq, x, z, until: G.time + num('flare', 'time', l), owner: P.id || 0, lit: true, kind: 'flare', t0: G.time });
    G.audio.flare && G.audio.flare(x, z);
    fxEvent(G, 'sparks', x, 0.6, z, 30, true, 5);
    G.stats.flares = (G.stats.flares || 0) + 1;
    return null;
  },
  bridge_lamp(G, P, l) {
    if (P.lamps <= 0) return 'No lamp charges to throw';
    const [x, z] = aimPoint(G, P, num('bridge_lamp', 'range', l));
    if (Math.hypot(x - P.x, z - P.z) < 2) return 'Aim further out to throw a lamp';
    const [lx, lz] = clampWalkable(G.world, x, z, 0.5);
    const lamp = plantLamp(G, lx, lz, P.lampType, P.id || 0);
    lamp.linkBonus = num('bridge_lamp', 'link', l); lamp.thrown = true;
    P.lamps--;
    G.audio.throwWhoosh && G.audio.throwWhoosh();
    return null;
  },
  bell(G, P, l) {
    const [x, z] = aimPoint(G, P, A().aimRange);
    const R = num('bell', 'radius', l), T = num('bell', 'time', l);
    let n = 0;
    for (const e of G.enemies) {
      if (e.dead || e.type === 'lampEater' || Math.hypot(e.x - x, e.z - z) > R) continue;
      e.pullUntil = G.time + T; e.pullX = x; e.pullZ = z; e.pullStun = l >= 3; e.stunned = false; n++;
    }
    G.bells = G.bells || []; G.bells.push({ x, z, until: G.time + T });
    G.audio.bellAbility && G.audio.bellAbility(x, z);
    fxEvent(G, 'ring', x, z, 2.2, 1, 0.82, 0.4);
    G.stats.bellPulled = (G.stats.bellPulled || 0) + n;
    return null;
  },
  // ARC-WRIGHT
  flash(G, P, l) { doFlash(G, P, l); return null; },
  overcharge(G, P, l) {
    P.overT = G.time + A().overTime; P.overMul = num('overcharge', 'mult', l); P.heat = 0; P.lock = 0;
    G.audio.overcharge && G.audio.overcharge();
    fxEvent(G, 'sparks', P.x, 1.3, P.z, 16, false, 3);
    return null;
  },
  shutter(G, P, l) {
    P.shutT = G.time + num('shutter', 'time', l); P.shutX = P.x; P.shutZ = P.z;
    P.beamOn = false; P.beam.on = false;
    // Murk that were after you lose you (watchers forget, lunges miss the spot)
    for (const e of G.enemies) if (!e.dead && (e.state === 'watch' || e.state === 'scatter')) e.state = 'approach';
    G.audio.shutter && G.audio.shutter();
    fxEvent(G, 'puff', P.x, 1.2, P.z, 6, 1, true, 0.6);
    return null;
  },
  // TINKERER (tinker.js)
  snap_trap(G, P, l) {
    const [x, z] = aimPoint(G, P, A().trapRange);
    const t = placeTrap(G, P, x, z, l);
    G.audio.ratchet && G.audio.ratchet(x, z, 3);
    if (!t.power) G.ui.hint(DATA.hints.trapCold, 'trapCold');
    return null;
  },
  splice(G, P, l) {
    const R = num('splice', 'range', l), tgt = spliceTarget(G, P, R);
    if (!tgt) return `Aim at a cut-off lamp within ${R} m`;
    const a = spliceAnchor(G, tgt, R);
    if (!a) return `No connected light within ${R} m of that lamp`;
    makeSplice(G, P, a, tgt, l);
    G.audio.splice && G.audio.splice(tgt.x, tgt.z);
    fxEvent(G, 'sparks', tgt.x, 2.6, tgt.z, 14, true, 3);
    return null;
  },
  decoy_lamp(G, P, l) {
    const [x, z] = aimPoint(G, P, A().decoyRange);
    const d = throwDecoy(G, P, x, z, l);
    G.audio.ratchet && G.audio.ratchet(d.x, d.z, 4);
    fxEvent(G, 'sparks', d.x, 1.2, d.z, 12, true, 3);
    return null;
  },
};

function pour(G, T, amt) {
  T.oil = Math.min(T.stats0.maxOil, T.oil + amt);
  G.withCtx(T, () => { G.ui.pulseOil && G.ui.pulseOil(); G.ui.toast(`Oil poured: +${Math.round(amt)}`, 'good'); });
}
function teammateInFront(G, P, range, cone) {
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  let best = null, bs = -Infinity;
  for (const O of G.players) {
    if (O === P || O.state !== 'up') continue;
    const dx = O.x - P.x, dz = O.z - P.z, d = Math.hypot(dx, dz);
    if (d > range) continue;
    const c = d < 0.01 ? 1 : (dx * fx + dz * fz) / d;
    if (c < cone && d > 2.5) continue;
    const s = c * 2 - d / range;
    if (s > bs) { bs = s; best = O; }
  }
  return best;
}
function cutLights(G) {
  const out = [];
  for (const l of G.world.streetLamps) if (l.lit && (l.connected === false || l.dimOnly)) out.push(l);
  for (const l of G.lamps) if (l.lit && l.connected === false) out.push(l);
  return out;
}
function mendTarget(G, P) {
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), cosMax = Math.cos(A().mendCone * Math.PI / 180), R = A().mendRange;
  let best = null, bs = Infinity;
  for (const o of cutLights(G)) {
    const dx = o.x - P.x, dz = o.z - P.z, d = Math.hypot(dx, dz);
    if (d > R) continue;
    const c = d < 0.5 ? 1 : (dx * fx + dz * fz) / d;
    if (c < cosMax && d > 2) continue;
    const s = d * (2 - c);
    if (s < bs) { bs = s; best = o; }
  }
  return best;
}

// Flash: a burst of light around you. Murk knocked back and burned, watchers scatter.
export function doFlash(G, P, l) {
  const R = num('flash', 'radius', l), dmg = num('flash', 'dmg', l);
  for (const e of G.enemies) {
    if (e.dead) continue;
    const dx = e.x - P.x, dz = e.z - P.z, d = Math.hypot(dx, dz) || 0.01;
    if (d > R + e.D.radius) continue;
    e.lastBeam = P.beam;
    G.damageEnemy(e, dmg * (e.type === 'lampEater' ? 0.5 : 1), 'flash');
    e.px += dx / d * A().flashPush / e.D.mass; e.pz += dz / d * A().flashPush / e.D.mass;
    if (e.state === 'watch') { e.state = 'scatter'; e.scatterEnd = e.t + DATA.watchers.scatterTime; }
    if (e.state === 'tell' || e.state === 'windup') { e.state = 'approach'; e.cd = Math.max(e.cd || 0, 1); }
  }
  G.audio.flash && G.audio.flash(P.x, P.z);
  fxEvent(G, 'flashOut', P.x, P.z, R);
  fxEvent(G, 'addShake', 0.3);
  G.stats.flashes = (G.stats.flashes || 0) + 1;
}
// Cold Brass III: overheating sets off a free Flash (at your Flash level, or level 1)
export function freeFlash(G, P) { doFlash(G, P, Math.max(1, lv(P, 'flash'))); }

function openShutter(G, P) {
  P.shutT = 0; P.shutBonusUntil = G.time + A().shutBonusTime + 0.5;
  G.audio.unshutter && G.audio.unshutter();
  fxEvent(G, 'sparks', P.x, 1.3, P.z, 10, true, 2);
}

// ---- per step (host): flares burn out, sanctuaries close, shutters open, the solo flask refills at stations
export function updateAbilities(G, dt) {
  const t = G.time;
  if (G.flares && G.flares.length) {
    for (const f of G.flares) {
      const left = f.until - t;
      if (G.fx.rng() < dt * 30) G.fx.glow.emit(f.x + (G.fx.rng() - 0.5) * 0.2, 0.25, f.z + (G.fx.rng() - 0.5) * 0.2, (G.fx.rng() - 0.5) * 0.8, 2 + G.fx.rng(), (G.fx.rng() - 0.5) * 0.8, 0.5, 1, 0.45 + 0.3 * G.fx.rng(), 0.2, 1, 0.35, 0.05, -1);
      if (left < 2 && G.fx.rng() < dt * 6) G.fx.puff(f.x, 0.4, f.z, 1, 0.6, true, 0.6);
    }
    G.flares = G.flares.filter((f) => f.until > t);
  }
  if (G.sanct && G.sanct.length) G.sanct = G.sanct.filter((q) => q.until > t && q.res > 0.5);
  if (G.bells && G.bells.length) {
    for (const b of G.bells) if (G.fx.rng() < dt * 8) G.fx.groundArc(b.x, b.z, 1.2 + 2 * ((t * 1.5) % 1), 0, Math.PI, 0.1, 1, 0.8, 0.4, 0.5, 16, 0.07);
    G.bells = G.bells.filter((b) => b.until > t);
  }
  updateTinker(G, dt);
  for (const P of G.players) {
    if (P.shutT && P.shutT <= t && P.shutT > 0) G.withCtx(P, () => openShutter(G, P));
    if (G.players.length < 2 && P.station && (P.flask ?? 1) <= 0) { P.flask = 1; G.ui.toast('Flask refilled at the station', 'good'); }
    // a cooldown just finished: a tiny chime
    for (const id of abilitySlots(P)) if (id && P.cd && P.cd[id] && P.cd[id] <= t && P.cd[id] > t - dt) G.withCtx(P, () => G.audio.abilityReady && G.audio.abilityReady());
  }
}

// a flare's light (light.js / lamps.js buildLights)
export function flareLights(G, out) {
  for (const f of G.flares || []) {
    const left = f.until - G.time, k = left < 1.5 ? Math.max(0.2, left / 1.5) : Math.min(1, (G.time - f.t0) * 3 + 0.3);
    const fl = 0.94 + 0.06 * Math.sin(G.time * 23 + f.id);
    out.push({ x: f.x, z: f.z, lit: A().flareLit * k * fl, dim: A().flareDim * k, ref: f, kind: 'flare', connected: !!f.connected });
  }
}
void LIT;
