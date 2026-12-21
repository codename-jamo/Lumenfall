// v8.2 ABILITIES (the shared runner; each class's kit is in its own file: keeper.js, lamplighter.js, arcwright.js,
// tinkerer.js): two slots (Q / F, mouse side buttons, the two round touch buttons). Slot 1 = the class's starting
// ability, slot 2 = whichever other class ability you picked (cards.js abilitySlots). All numbers: DATA.cards (per level)
// and DATA.abilities. Host-authoritative: a client sends {k:'ab', s}; the host runs useAbility inside that player's
// context (G.withCtx), so their sounds / captions reach them and world effects reach everyone (net events 'fx').
import { DATA } from '../../core/data.js';
import { CARD, lv, num, pnum, abilitySlots } from '../cards.js';
import { walkableAt } from '../world.js';
import { segmentBlocked, LIT } from '../light.js';
import { springPuffFx } from '../lamps.js';
import { updateTinker, snap_trap, splice, decoy_lamp } from './tinkerer.js';
import { oil_flask, mend, sanctuary } from './keeper.js';
import { flare, bridge_lamp, bell } from './lamplighter.js';
import { flash, overcharge, shutter, openShutter } from './arcwright.js';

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

// ---- the twelve abilities, one module per class (same key order as ever). Each returns a reason string to refuse
// (no cooldown spent), or nothing.
const FN = {
  // KEEPER (keeper.js)
  oil_flask, mend, sanctuary,
  // LAMPLIGHTER (lamplighter.js)
  flare, bridge_lamp, bell,
  // ARC-WRIGHT (arcwright.js)
  flash, overcharge, shutter,
  // TINKERER (tinkerer.js)
  snap_trap, splice, decoy_lamp,
};

// Flash and Shutter live in arcwright.js (freeFlash is re-exported for main.js)
export { doFlash, freeFlash } from './arcwright.js';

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
