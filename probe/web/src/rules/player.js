// First-person lamplighter: movement, oil (= health = glow ring), beam heat, planting, interaction,
// and the lantern held in the off hand (its glass brightness and flicker show oil).
import * as THREE from 'three';
import { DATA } from '../core/data.js';
import { beamMaterial, gaugeMaterial, arcGeometry } from '../view/shaders.js';
import { DARK, DIM, LIT, BLAZING, levelAt, linkBlocked, beamReaches } from './light.js';
import { clampWalkable } from './world.js';
import { clamp, lerp } from '../core/math.js';
import { radialTexture } from '../view/geom.js';
import { plantLamp, removeLamp, relightStreetLamp, restoreStreetLamp } from './lamps.js';
import { lv, pnum, num } from './cards.js';
import { saveHouse } from './houses.js';
import { placeTrap } from './classes/tinkerer.js';
import { drawStation } from './stations.js';

// state: 'up' | 'down' (co-op: guttering, revivable) | 'out' (co-op: until dawn). alive = state === 'up' (solo: false once snuffed).
// Each player owns its beam (a Lit cone; G.beam is the local player's) and, in co-op, its cards and lamp types.
export function makePlayer() {
  return {
    id: 0, x: 0, z: 4, yaw: Math.PI, pitch: -0.08, vx: 0, vz: 0, kx: 0, kz: 0,
    oil: DATA.player.maxOil, glowR: 7, litR: 3.8, heat: 0, lock: 0, beamOn: false,
    lamps: DATA.lamps.startCharges, lampType: 'lamp', plantCd: 0, invuln: 0, hurtT: 0,
    interact: { target: null, progress: 0 }, bob: 0, moving: 0, radius: DATA.player.radius, alive: true, sprint: false,
    state: 'up', downT: 0, reviveP: 0, y: 0, vy: 0, cd: {}, gcd: 0,
    beam: { on: false, ox: 0, oz: 0, dx: 0, dz: 1, range: 15, cos: 0.96 },
  };
}
// identity that survives a new night (startNight resets everything else)
export const KEEP = ['id', 'name', 'color', 'remote', 'replica', 'peer', 'cards', 'unlocked', 'cls', 'offers', 'owed', 'beam', 'stats0', 'net', 'send', 'uiSink', 'audioSink'];

export function glowRadii(P, st) {
  const t = clamp(P.oil / DATA.player.maxOil, 0, 2);
  const r = P.oil <= 0 ? 0 : st.glowMinRadius + (st.glowMaxRadius - st.glowMinRadius) * t;
  return [r, r * DATA.player.litShare];
}

export const relightCost = (G) => (G.stats0 && G.stats0.relightCost !== undefined ? G.stats0.relightCost : DATA.streetLamps.relightCost);
// v8.7 Tinkerer "Handy": a lamp already lit tonight (l.barDone) relights for relitCost oil
export const relitLamp = (G, l) => !!(l && l.barDone && G.stats0 && G.stats0.relitCost !== null && G.stats0.relitCost !== undefined);
export const relightCostFor = (G, l) => (relitLamp(G, l) ? Math.min(relightCost(G), G.stats0.relitCost) : relightCost(G));

// v8.2 a lamp type's ring and link reach for player P (Long Lamp levels, Long Thread)
export function plantRing(G, P, type) {
  const st = P.stats0 || G.stats0, base = DATA.lamps.types[type].dimRadius * st.lampRadius;
  const l = lv(P, 'long_lamp'), ring = type === 'long' ? num('long_lamp', 'ring', Math.max(1, l)) : 1;
  const link = type === 'long' ? num('long_lamp', 'link', Math.max(1, l)) : 0;
  return { ring: base * ring, link: base * ring + link + (st.linkBonus || 0) };
}

function interactCandidates(G) {
  const P = G.player, W = G.world, out = [];
  const R = DATA.player.interactRange;
  for (const l of W.streetLamps) {
    if (l.lit) {
      // a dim-only lamp (relit from embers): a quick, cheap tap restores its full light
      if (!l.dimOnly) continue;
      const d = Math.hypot(l.x - P.x, l.z - P.z);
      if (d >= R) continue;
      const S = DATA.streetLamps, cost = G.stats0.restoreCost ?? S.restoreCost, afford = P.oil > cost + 0.5 || G.god;
      out.push({ kind: 'restore', obj: l, d, hold: S.restoreHold, afford, cost,
        label: afford ? (cost > 0 ? `Restore the lamp \u00B7 ${cost} oil` : 'Restore the lamp \u00B7 free') : `Restoring needs ${cost} oil \u00B7 you have ${Math.floor(P.oil)}` });
      continue;
    }
    const d = Math.hypot(l.x - P.x, l.z - P.z);
    if (d >= R) continue;
    // RELIGHTING COSTS OIL: you need more than the cost (it can't snuff you), paid when the relight completes
    const cost = relightCostFor(G, l), afford = P.oil > cost + 0.5;
    const why = connectWhy(G, l.x, l.z, DATA.streetLamps.dimRadius * G.stats0.lampRadius + (G.stats0.linkBonus || 0));
    const links = why === 'ok';
    const label = !afford ? `Relighting needs ${cost} oil · you have ${Math.floor(P.oil)}`
      : links ? `Relight the street lamp · ${cost} oil` : why === 'blocked' ? `Relight · ${cost} oil · won’t touch the chain · blocked by a building`
      : `Relight · ${cost} oil · won’t touch the chain (starts cut off)`;
    out.push({ kind: 'street', obj: l, d, hold: DATA.streetLamps.holdTime / (relitLamp(G, l) ? G.stats0.relitSpeed || 1 : 1), label, afford, cost, links });
  }
  // v8.2 pick up one of your own planted lamps (hold E): not with Murk close by
  for (const lamp of G.lamps) {
    if ((lamp.owner || 0) !== (P.id || 0) || !lamp.lit) continue;
    const d = Math.hypot(lamp.x - P.x, lamp.z - P.z);
    if (d >= R) continue;
    const A = DATA.lamps.pickup, mr = G.stats0.pickupMurk ?? A.murkRange;   // Tinkerer: 0.6 s, Murk as close as 4 m
    let near = Infinity;
    for (const e of G.enemies) if (!e.dead && e.rise >= 0.5) near = Math.min(near, Math.hypot(e.x - lamp.x, e.z - lamp.z));
    const safe = near > mr, n = lamp.cutValue || 0;
    const label = !safe ? `Can’t pick up: Murk within ${mr} m` : `Pick up your lamp${n > 0 ? ` · it holds ${n} light${n === 1 ? '' : 's'}` : ''}`;
    out.push({ kind: 'pickup', obj: lamp, d: d + 0.3, hold: G.stats0.pickupHold ?? A.hold, label, afford: safe });
  }
  for (const h of W.houses) {
    if (h.state !== 'dark') continue;
    const d = Math.min(Math.hypot(h.x - P.x, h.z - P.z), Math.hypot(h.lanternX - P.x, h.lanternZ - P.z) + 0.6);
    if (d < R + 0.4) out.push({ kind: 'house', obj: h, d: d - 0.3, hold: DATA.houses.holdTime, label: `Save the ${h.name} household` });
  }
  // co-op: a guttering teammate (hold E: it costs you oil, they wake with some)
  if (G.players && G.players.length > 1) {
    const C = DATA.coop;
    for (const O of G.players) {
      if (O === P || O.state !== 'down') continue;
      const d = Math.hypot(O.x - P.x, O.z - P.z);
      if (d >= C.reviveRange) continue;
      const afford = P.oil > C.reviveCost + 0.5 || G.god;
      out.push({ kind: 'revive', obj: O, d: d - 1, hold: C.reviveHold, afford, cost: C.reviveCost,
        label: afford ? `Revive ${O.name} · gives ${C.reviveCost} oil` : `Reviving needs ${C.reviveCost} oil · you have ${Math.floor(P.oil)}` });
    }
  }
  const b = W.beacon;
  if (G.phase === 'walk') {
    const d = Math.hypot(b.x - P.x, b.z - P.z) - b.r;
    if (d < R + 0.6) out.push({ kind: 'beacon', obj: b, d, hold: DATA.beacon.startHold, label: W.isHarbour ? 'Light the harbour lighthouse' : 'Light the beacon' });
  }
  // Prefer what the player is looking at, so a street lamp beside a door doesn't steal the house.
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  for (const c of out) {
    const o = c.obj, tx = (c.kind === 'house' ? o.lanternX : o.x) - P.x, tz = (c.kind === 'house' ? o.lanternZ : o.z) - P.z;
    const len = Math.hypot(tx, tz) || 1, dot = (tx * fx + tz * fz) / len;
    c.score = c.d + (1 - dot) * 1.6;
  }
  out.sort((a, b) => a.score - b.score);
  return out[0] || null;
}

// Look + walk (the local player on the host and on a co-op client; a client's own movement is client-owned).
export function movePlayer(G, P, dt, input, speedMul = 1) {
  const st = P.stats0 || G.stats0, D = DATA.player;
  P.yaw -= input.lookX; P.pitch = clamp(P.pitch - input.lookY, -1.2, 1.2);
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
  let mx = input.moveX, my = input.moveY;
  const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
  P.sprint = input.sprint && my > 0.2 && speedMul >= 1;
  const speed = (P.sprint ? st.sprintSpeed : st.moveSpeed) * (P.beamOn ? 0.85 : 1) * speedMul;
  const tvx = (fx * my + rx * mx) * speed, tvz = (fz * my + rz * mx) * speed;
  const k = Math.min(1, dt * D.accel);
  P.vx += (tvx - P.vx) * k; P.vz += (tvz - P.vz) * k;
  P.kx *= Math.max(0, 1 - dt * 5); P.kz *= Math.max(0, 1 - dt * 5);
  // v8.2 jump: Space, a ~1 m hop; high enough clears low obstacles (the hearth's kerb, the fountain rim)
  if (input.jump && P.y <= 0 && P.vy <= 0 && P.state !== 'down' && speedMul >= 0.5) {
    P.vy = Math.sqrt(2 * D.gravity * D.jumpHeight); P.y = 1e-3;
    if (G.audio.jump) G.audio.jump();
  }
  if (P.y > 0 || P.vy > 0) {
    P.vy -= D.gravity * dt; P.y += P.vy * dt;
    if (P.y <= 0) { P.y = 0; P.vy = 0; if (G.audio.land) G.audio.land(); }
  }
  let nx = P.x + (P.vx + P.kx) * dt, nz = P.z + (P.vz + P.kz) * dt;
  [nx, nz] = clampWalkable(G.world, nx, nz, P.radius, P.y > D.jumpClear);
  P.x = nx; P.z = nz;
  const hs = Math.hypot(P.vx, P.vz);
  P.moving = hs / st.moveSpeed;
  P.bob += hs * dt * 1.9;
}

// Co-op GUTTERING: down for DATA.coop.downTime s as a dim cut-off light. A teammate holding E on you revives you
// (interactCandidates 'revive'); lying inside connected Lit light revives you slowly. Run out of time: out until dawn.
function updateDowned(G, P, dt, input) {
  const C = DATA.coop;
  P.beamOn = false; P.beam.on = false; P.interact.target = null; P.plantPreview = null;
  if (!P.remote) movePlayer(G, P, dt, input, C.downCrawl);
  P.downT -= dt;
  const cl = connectedLevel(G, P.x, P.z);
  P.connLevel = cl.level; P.inCut = cl.cut; P.inMurk = cl.level === DARK; P.oilRate = 0;
  if (cl.level >= LIT) P.reviveP = Math.min(1, P.reviveP + dt / C.reviveInLight);
  else P.reviveP = Math.max(0, P.reviveP - dt / C.reviveInLight * 0.5);
  if (P.reviveP >= 1) { revivePlayer(G, P, C.reviveOil); return; }
  if (P.downT <= 0) {
    P.state = 'out'; P.downT = 0; P.glowR = 0; P.litR = 0;
    G.onPlayerOut && G.onPlayerOut(P);
  }
}

export function revivePlayer(G, P, oil) {
  P.state = 'up'; P.alive = true; P.downT = 0; P.reviveP = 0; P.invuln = 1.5;
  P.oil = Math.max(P.oil, oil);
  [P.glowR, P.litR] = glowRadii(P, P.stats0 || G.stats0);
  G.onRevived && G.onRevived(P);
}

export function updatePlayer(G, dt, input) {
  const P = G.player, st = G.stats0, D = DATA.player;
  if (P.state === 'down') { updateDowned(G, P, dt, input); return; }
  if (!P.alive) { P.beam.on = false; P.beamOn = false; return; }

  // ---- look + move (a remote co-op client moves itself; the host applies its reported position)
  if (!P.remote) movePlayer(G, P, dt, input);
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);

  // ---- oil: your leash. Drains outside CONNECTED light (your own glow never counts). v8: light stops the drain, it
  // doesn't heal: connected Dim holds, connected Lit/Blazing trickles back only up to oilTrickleCap. Stations refill.
  const cl = connectedLevel(G, P.x, P.z);
  P.worldLevel = cl.any; P.connLevel = cl.level; P.inCut = cl.cut;
  P.inMurk = cl.level === DARK;
  let doil;
  let cap = st.maxOil * (st.trickleCap || D.oilTrickleCap), rate = cl.level === BLAZING ? D.oilTrickleBlazing : D.oilTrickleLit;
  // Hearth Lamp (Keeper): standing in the Lit core of one of your own Hearth lamps trickles past half
  const hl = lv(P, 'hearth_lamp');
  if (hl) for (const l of G.lamps) if (l.type === 'hearth' && (l.owner || 0) === (P.id || 0) && l.lit && (l.x - P.x) ** 2 + (l.z - P.z) ** 2 <= l.litR * l.litR) {
    cap = Math.max(cap, st.maxOil * num('hearth_lamp', 'cap', hl)); rate = Math.max(rate, num('hearth_lamp', 'rate', hl)); P.inHearthLamp = true; break;
  }
  if (cl.level >= LIT || P.inHearthLamp) { doil = P.oil < cap ? rate : 0; P.atCap = P.oil >= cap - 0.05; }
  else { doil = cl.level === DIM ? 0 : cl.cut ? -st.oilDrainCutOff : -st.oilDrainDark; P.atCap = false; }
  P.inHearthLamp = false;
  // Lifeline (Keeper, co-op): teammates within 4 m of a Keeper refill from their light, up to 75%
  if (G.players.length > 1) for (const K of G.players) {
    if (K === P || K.state !== 'up') continue;
    const lr = pnum(K, 'lifeline', 'rate');
    if (lr && (K.x - P.x) ** 2 + (K.z - P.z) ** 2 < DATA.abilities.lifelineRadius ** 2 && P.oil < st.maxOil * DATA.abilities.lifelineCap) { doil = Math.max(doil, 0) + lr; P.lifelineT = G.time; }
  }
  if (P.shutT > G.time) doil = Math.max(doil, 0);   // Shutter: a closed lantern burns nothing
  if (G.phase === 'bossIntro' || G.phase === 'boss') doil = Math.max(doil, 0); // the lit lighthouse holds the harbour
  if (G.god) doil = Math.max(doil, 0);
  if (doil > 0 && !(P.lifelineT === G.time)) doil = Math.min(doil, Math.max(0, cap - P.oil) / dt);
  const fromStation = drawStation(G, P, dt, st.maxOil) / dt;
  if (fromStation > 0) doil = Math.max(0, doil) + fromStation;
  P.oil = clamp(P.oil + doil * dt, 0, st.maxOil);
  P.oilRate = doil;
  // danger telemetry: time spent below DATA.player.lowOil
  G.stats.playerT = (G.stats.playerT || 0) + dt;
  if (P.oil < D.lowOil) G.stats.lowOilT = (G.stats.lowOilT || 0) + dt;
  if (levelAt(G, P.x, P.z) === BLAZING) G.stats.blazingT = (G.stats.blazingT || 0) + dt;
  [P.glowR, P.litR] = glowRadii(P, st);
  if (P.shutT > G.time) { P.glowR = 0.9; P.litR = 0; }
  if (P.oil <= 0 && !G.god && !secondWind(G, P)) { G.onSnuffed(P); return; }

  // ---- beam + heat (LanternMath.StepHeat)
  P.invuln -= dt; P.hurtT -= dt; P.plantCd -= dt;
  const wantBeam = input.beam;
  if (P.lock > 0) {
    P.lock = Math.max(0, P.lock - dt);
    P.heat = Math.max(0, P.heat - st.beamCool * dt);
    P.beamOn = false;
  } else if (wantBeam && P.shutT > G.time) {
    P.beamOn = false;   // shuttered: the lantern is closed (Q/F or the timer opens it)
  } else if (wantBeam) {
    P.beamOn = true;
    if (!(P.overT > G.time)) P.heat += st.beamHeat * dt;   // Overcharge: no heat
    if (P.heat >= 1) {
      P.heat = 1; P.lock = DATA.beam.overheatLock; P.beamOn = false; G.audio.overheat(); G.ui.caption(DATA.hints.overheat, 'overheat'); G.fx.puff(P.x + fx * 0.6, 1.2, P.z + fz * 0.6, 6, 0.8, false, 1.5); G.stats.overheats++;
      if (lv(P, 'cold_brass') >= 3 && G.freeFlash) G.freeFlash(P);   // Cold Brass III: overheating sets off a free Flash
    }
  } else {
    P.beamOn = false;
    P.heat = Math.max(0, P.heat - st.beamCool * dt);
  }
  const B = P.beam;
  B.on = P.beamOn; B.ox = P.x; B.oz = P.z; B.dx = fx; B.dz = fz; B.range = st.beamRange; B.cos = Math.cos(st.beamHalfAngle);
  // Ward Coils: lamps your beam touches are warded for a while (Snuffers at them get shocked)
  if (B.on && lv(P, 'ward_coils')) {
    const until = G.time + DATA.abilities.wardWindow;
    for (const l of G.lamps) if (l.lit && beamReaches(G, l.x, l.z, 0.5, B)) l.wardT = until;
    for (const l of G.world.streetLamps) if (l.lit && (l.x - P.x) ** 2 + (l.z - P.z) ** 2 < B.range * B.range && beamReaches(G, l.x, l.z, 0.5, B)) l.wardT = until;
  }
  if (P.beamOn && G.fx.rng() < dt * 40) {
    const d = 1 + G.fx.rng() * st.beamRange * 0.8, sp = (G.fx.rng() - 0.5) * d * 0.4;
    G.fx.ember(P.x + fx * d + rx * sp, 1.0 + G.fx.rng() * 0.8 + P.pitch * d * 0.6, P.z + fz * d + rz * sp, fx * 2, 0.5, fz * 2, 0.6, false);
  }

  // ---- plant a lamp
  if (input.plantPressed) {
    if (P.lamps > 0 && P.plantCd <= 0) {
      let [lx, lz] = clampWalkable(G.world, P.x + fx * DATA.lamps.plantDistance, P.z + fz * DATA.lamps.plantDistance, 0.5);
      plantLamp(G, lx, lz, P.lampType, P.id);
      P.lamps--; P.plantCd = DATA.lamps.plantCooldown;
      if (G.lamps.length === 1 && !G.tut) G.ui.hint(DATA.hints.blazing, 'blazing');
    } else if (P.lamps <= 0) { G.audio.denied(); G.ui.toast(DATA.hints.noLamps, 'bad'); }
  }
  // plant preview (drawn by whoever's screen it is: a remote client draws its own)
  if (!P.remote) plantPreview(G, P); else P.plantPreview = null;
  if (input.cyclePressed && G.unlockedLamps.length > 1) {
    const i = G.unlockedLamps.indexOf(P.lampType);
    P.lampType = G.unlockedLamps[(i + 1) % G.unlockedLamps.length];
    G.audio.click();
  }

  // ---- interact (hold)
  const cand = interactCandidates(G);
  const I = P.interact;
  if (!cand || (I.target && cand.obj !== I.target.obj)) { I.progress = Math.max(0, I.progress - dt * 3); if (!cand) I.target = null; }
  if (cand) {
    if (!I.target || I.target.obj !== cand.obj) I.progress = 0;
    I.target = cand;
    const blocked = (cand.kind === 'street' || cand.kind === 'revive' || cand.kind === 'restore' || cand.kind === 'pickup') && !cand.afford;
    if (input.use && blocked) {
      I.progress = Math.max(0, I.progress - dt * 3);
      if (!I.deniedT || G.time - I.deniedT > 1.2) { I.deniedT = G.time; G.audio.denied(); }
    } else if (input.use) {
      I.progress += dt * (cand.kind === 'street' ? st.interactSpeed * st.relightSpeed : st.interactSpeed) / cand.hold;
      if (G.fx.rng() < dt * 20) {
        const o = cand.obj; const ox = o.lanternX ?? o.x, oz = o.lanternZ ?? o.z;
        G.fx.ember(ox, cand.kind === 'street' || cand.kind === 'restore' ? 3.4 : cand.kind === 'revive' ? 0.6 : 2.4, oz, 0, 0.5, 0, 0.6, true);
      }
      if (I.progress >= 1) {
        I.progress = 0;
        if (cand.kind === 'street') {
          const cost = relightCostFor(G, cand.obj);
          if (P.oil > cost + 0.5 || G.god) {
            if (!G.god) P.oil -= cost;
            G.stats.oilSpent = (G.stats.oilSpent || 0) + cost;
            relightStreetLamp(G, cand.obj);
            G.ui.oilSpent && G.ui.oilSpent(cost);
          } else G.audio.denied();
        }
        else if (cand.kind === 'restore') {
          const cost = st.restoreCost ?? DATA.streetLamps.restoreCost;
          if (cand.obj.lit && cand.obj.dimOnly && (P.oil > cost + 0.5 || G.god)) {
            if (!G.god) P.oil -= cost;
            G.stats.oilSpent = (G.stats.oilSpent || 0) + cost;
            restoreStreetLamp(G, cand.obj);
            G.ui.oilSpent && G.ui.oilSpent(cost);
          }
        }
        else if (cand.kind === 'house') saveHouse(G, cand.obj);
        else if (cand.kind === 'pickup') {
          const lamp = cand.obj;
          if (G.lamps.includes(lamp)) {
            removeLamp(G, lamp, 'quiet');
            P.lamps = Math.max(P.lamps, Math.min(st.maxLamps + 1, P.lamps + 1));
            G.fx.sparks(lamp.x, 2.4, lamp.z, 10, true, 2);
            G.audio.lampPickup && G.audio.lampPickup();
            G.stats.lampsPickedUp = (G.stats.lampsPickedUp || 0) + 1;
            // Salvage (Tinkerer): oil back; level 3 leaves a free Snap Trap where it stood
            const so = pnum(P, 'salvage', 'oil');
            if (so) { P.oil = Math.min(st.maxOil, P.oil + so); G.ui.pulseOil && G.ui.pulseOil(); }
            if (lv(P, 'salvage') >= 3) { placeTrap(G, P, lamp.x, lamp.z, Math.max(1, lv(P, 'snap_trap'))); G.audio.ratchet && G.audio.ratchet(lamp.x, lamp.z, 2); }
            G.ui.toast(`Lamp picked up (${P.lamps} carried)${so ? ` \u00B7 Salvage +${so} oil` : ''}`, 'good');
          }
        }
        else if (cand.kind === 'revive') {
          const C = DATA.coop, rc = C.reviveCost * (pnum(P, 'second_wind', 'revive') || 1);
          if (cand.obj.state === 'down' && (P.oil > rc + 0.5 || G.god)) {
            if (!G.god) P.oil -= rc;
            revivePlayer(G, cand.obj, C.reviveOil);
            G.ui.oilSpent && G.ui.oilSpent(rc);
          }
        }
        else if (cand.kind === 'beacon') G.startStand();
        I.target = null;
      }
    } else I.progress = Math.max(0, I.progress - dt * 2);
  }
}

// Where a lamp would go: amber if its ring would join the chain, teal if it would start cut off.
export function plantPreview(G, P) {
  const st = P.stats0 || G.stats0;
  if (P.alive && P.lamps > 0 && (P.inMurk || P.connLevel === DIM || (G.tut && G.tut.cur === 'plant'))) {
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    const [lx, lz] = clampWalkable(G.world, P.x + fx * DATA.lamps.plantDistance, P.z + fz * DATA.lamps.plantDistance, 0.5);
    const pr = plantRing(G, P, P.lampType), why = connectWhy(G, lx, lz, pr.link);
    const ok = why === 'ok', R = pr.ring;
    P.plantPreview = { x: lx, z: lz, ok, blocked: why === 'blocked' };
    if (ok) G.fx.groundArc(lx, lz, R, 0, Math.PI, 0.1, 1, 0.8, 0.4, 0.5, 18, 0.07);
    else G.fx.groundArc(lx, lz, R, 0, Math.PI, 0.1, 0.37, 0.83, 0.77, 0.4, 18, 0.07);
    G.fx.groundArc(lx, lz, 0.45, 0, Math.PI, 0.08, ok ? 1 : 0.37, ok ? 0.8 : 0.83, ok ? 0.4 : 0.77, 0.7, 4, 0.07);
  } else P.plantPreview = null;
}

// Light at (x, z) counting only CONNECTED world lights (oil). level: Dark/Dim/Lit/Blazing (Blazing = 2+ connected Lit
// lights overlap). any: the band from any world light. cut: standing in the light of a cut-off source.
const _cl = { level: 0, any: 0, cut: false };
export function connectedLevel(G, x, z) {
  let lvl = DARK, any = DARK, litN = 0, cut = false;
  for (const s of G.lights) {
    if (s.player) continue;
    const d2 = (x - s.x) ** 2 + (z - s.z) ** 2;
    if (d2 > s.dim * s.dim) continue;
    const band = d2 <= s.lit * s.lit ? LIT : DIM;
    if (band > any) any = band;
    if (s.connected) { if (band === LIT) litN++; if (band > lvl) lvl = band; } else cut = true;
  }
  _cl.level = litN >= 2 ? BLAZING : lvl; _cl.any = any; _cl.cut = cut;
  return _cl;
}

// Would a lamp planted at (x, z) touch a connected source's ring (with a clear line, v8.2)?
export function wouldConnect(G, x, z, type = 'lamp', radius = null) {
  return connectWhy(G, x, z, radius ?? DATA.lamps.types[type].dimRadius * G.stats0.lampRadius) === 'ok';
}
// 'ok' | 'blocked' (in reach, but a building is in the way of every link) | 'far'
export function connectWhy(G, x, z, r) {
  const slack = DATA.chain.touchSlack;
  let blocked = false;
  for (const nd of G.chain.nodes) {
    if (!nd.connected) continue;
    const R = r + nd.r + slack;
    if ((nd.x - x) ** 2 + (nd.z - z) ** 2 > R * R) continue;
    if (linkBlocked(G.world, x, z, nd.x, nd.z)) { blocked = true; continue; }
    return 'ok';
  }
  return blocked ? 'blocked' : 'far';
}

// Second Wind (Keeper): solo, once a night at 0 oil you get back up (co-op: level 3 only)
export function secondWind(G, P) {
  const l = lv(P, 'second_wind');
  if (!l || P.windUsed || (G.players.length > 1 && l < 3)) return false;
  P.windUsed = true; P.oil = num('second_wind', 'oil', l); P.invuln = 2;
  [P.glowR, P.litR] = glowRadii(P, P.stats0 || G.stats0);
  G.fx.burst(P.x, P.z, 3); G.fx.sparks(P.x, 1.2, P.z, 24, true, 4);
  G.audio.houseSaved && G.audio.houseSaved();
  G.ui.toast('Second Wind: you get back up', 'good');
  G.stats.secondWinds = (G.stats.secondWinds || 0) + 1;
  return true;
}

export function hurtPlayer(G, amount, fromX, fromZ, src, P = G.player) {
  if (!P.alive || P.invuln > 0 || G.phase === 'dawn' || G.phase === 'win') return;
  P.invuln = DATA.player.invulnAfterHit;
  if (!G.god) P.oil = Math.max(0, P.oil - amount);
  P.hurtT = 0.4;
  const dx = P.x - fromX, dz = P.z - fromZ, d = Math.hypot(dx, dz) || 1;
  G.fx.sparks(P.x - P.vx * 0.05 - dx / d * 0.3, 1.2, P.z - dz / d * 0.3, 6, false, 2);
  if (P.remote) {
    // a co-op client moves itself: it gets the knock, the shake, the sound and the red vignette from this message
    if (P.send) P.send(['hurt', Math.round(amount), +(dx / d * 3).toFixed(2), +(dz / d * 3).toFixed(2)]);
  } else {
    P.kx += dx / d * 3; P.kz += dz / d * 3;
    if (P === G.local || !G.local) {
      G.fx.addShake(DATA.player.hurtShake + amount * 0.02);
      G.ui.hurt(Math.min(1, amount / 20));
      G.audio.hurt(amount);
    }
  }
  G.stats.damageTaken += amount;
  G.stats.dmgBy = G.stats.dmgBy || {}; G.stats.dmgBy[src || '?'] = (G.stats.dmgBy[src || '?'] || 0) + amount;
  [P.glowR, P.litR] = glowRadii(P, P.stats0 || G.stats0);
  if (P.oil <= 0 && !G.god && !secondWind(G, P)) G.onSnuffed(P);
}

// ------------------------------------------------------------------ viewmodel lantern + beam cone
export class Viewmodel {
  constructor(camera) {
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
    const g = new THREE.Group();
    const M = (c) => new THREE.MeshBasicMaterial({ color: c });
    const brass = M(0x5a3c18), brassDark = M(0x2e1f0e), sleeve = M(0x120d0a), glove = M(0x241812);
    // forearm: drops out of the bottom edge (not across the screen), teal-black coat sleeve, brass cuff, gloved fist on the bail
    const dir = new THREE.Vector3(0.62, -0.42, 0.66).normalize();
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.04, 0.42, 10), M(0x141b1d));
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    arm.position.copy(dir.clone().multiplyScalar(0.23)); g.add(arm);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.0295, 0.0415, 0.40, 10, 1, true, Math.PI * 1.3, Math.PI * 0.5), M(0x7a4e22));
    rim.quaternion.copy(arm.quaternion); rim.position.copy(arm.position); g.add(rim);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.035, 10), M(0x6b4a22));
    cuff.quaternion.copy(arm.quaternion); cuff.position.copy(dir.clone().multiplyScalar(0.05)); g.add(cuff);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.04, 0.05), M(0x2a1c12));
    hand.position.set(0.0, 0.008, 0.0); hand.rotation.z = 0.2; g.add(hand);
    // lantern hangs below the hand
    const L = new THREE.Group(); L.position.set(0, -0.06, 0); g.add(L);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.008, 6, 16, Math.PI), brassDark);
    handle.position.y = -0.02; L.add(handle);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.06, 8), brass); cap.position.y = -0.075; L.add(cap);
    const capRing = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.015, 8), brassDark); capRing.position.y = -0.11; L.add(capRing);
    this.glassMat = new THREE.MeshBasicMaterial({ color: 0xffe0a0 });
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.13, 6), this.glassMat); glass.position.y = -0.18; L.add(glass);
    this.flameMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), this.flameMat); flame.scale.set(1, 1.7, 1); flame.position.y = -0.18; L.add(flame);
    this.flame = flame;
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + Math.PI / 6;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.135, 0.008), brassDark);
      bar.position.set(Math.cos(a) * 0.063, -0.18, Math.sin(a) * 0.063); L.add(bar);
    }
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.04, 8), brass); base.position.y = -0.265; L.add(base);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.012, 8), brassDark); foot.position.y = -0.29; L.add(foot);
    // heat gauge on the side
    const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 16), M(0xe8d6a8));
    gauge.rotation.z = Math.PI / 2; gauge.position.set(-0.075, -0.255, 0.0); gauge.rotation.y = 0.0; L.add(gauge);
    const gaugeRim = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.005, 6, 16), brassDark); gaugeRim.rotation.y = Math.PI / 2; gaugeRim.position.copy(gauge.position); L.add(gaugeRim);
    this.needle = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.024, 0.003), M(0x200a04));
    this.needle.geometry.translate(0, 0.011, 0);
    const npivot = new THREE.Group(); npivot.position.set(-0.081, -0.255, 0); npivot.rotation.y = -Math.PI / 2; npivot.add(this.needle); L.add(npivot);
    // halo
    this.haloMat = new THREE.SpriteMaterial({ map: radialTexture('rgba(255,210,140,1)', 'rgba(255,150,50,0)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.halo = new THREE.Sprite(this.haloMat); this.halo.position.y = -0.18; this.halo.scale.setScalar(0.5); L.add(this.halo);
    this.L = L;
    this.root = g;
    // v8 READABLE OIL: a slim curved gauge hugging the lantern's glass (left side, bottom = empty, top = full), with ticks
    // at one relight's cost and at half (where light stops trickling oil back). Shows while draining, refilling or below
    // 60%; fades out when full and steady. It always faces the camera.
    this.gaugeMat = gaugeMaterial(0xffc35a);
    this.gauge = new THREE.Mesh(arcGeometry(0.11, 0.142, Math.PI * 1.2, Math.PI * 0.58, 48), this.gaugeMat);
    this.gauge.position.set(0.005, -0.215, 0); this.gauge.renderOrder = 30; this.gauge.frustumCulled = false;
    g.add(this.gauge);
    this.gaugeState = { alpha: 0, fill: 1, mode: 'steady', visible: false, ticks: [0, 0] };
    this.steadyT = 0; this.sputT = 0; this.sputNext = 0;
    this.scene.add(g);
    g.scale.setScalar(0.6);
    this.base = new THREE.Vector3(0.22, -0.04, -0.62);
    g.position.copy(this.base);
    g.rotation.set(0.15, -0.35, 0.05);

    // world-space beam cone, child of the main camera
    const range = 1;
    const geo = new THREE.CylinderGeometry(Math.tan(THREE.MathUtils.degToRad(DATA.beam.halfAngleDeg)), 0.003, range, 24, 1, true);
    geo.translate(0, range / 2, 0);
    geo.rotateX(-Math.PI / 2);
    this.beamMat = beamMaterial();
    this.beam = new THREE.Mesh(geo, this.beamMat);
    this.beam.frustumCulled = false;
    this.beam.renderOrder = 6;
    this.beam.position.set(0.26, -0.3, -0.45);
    camera.add(this.beam);
    // white-hot inner core: same cone at 0.45x the radius
    this.beamInner = new THREE.Mesh(geo, beamMaterial());
    this.beamInner.material.uniforms.uInner.value = 1;
    this.beamInner.frustumCulled = false; this.beamInner.renderOrder = 7;
    this.beamInner.scale.set(0.45, 0.45, 1);
    this.beam.add(this.beamInner);
    this.t = 0;
    this.swayX = 0; this.swayY = 0; this.raise = 0;
  }
  resize(aspect) {
    this.cam.aspect = aspect; this.cam.updateProjectionMatrix();
    // keep the lantern in the bottom-right on tall phone screens
    const portrait = aspect < 1;
    this.base.set(portrait ? 0.075 : 0.22, portrait ? -0.17 : -0.04, portrait ? -0.7 : -0.62);
    this.root.scale.setScalar(portrait ? 0.5 : 0.6);
    this.portrait = portrait;
  }
  update(G, dt, input) {
    const P = G.player, st = G.stats0;
    this.t += dt;
    const oilF = clamp(P.oil / DATA.player.maxOil, 0, 1.3);
    // v8 sputter: from half oil the flame catches and gutters (and the lantern pops), more often and harder toward empty
    const spk = P.alive && G.phase !== 'title' && oilF < 0.5 ? (0.5 - oilF) / 0.5 : 0;
    this.sputT = Math.max(0, this.sputT - dt);
    if (spk > 0 && dt > 0) {
      this.sputNext -= dt;
      if (this.sputNext <= 0) {
        this.sputT = 0.12 + 0.22 * spk; this.sputK = spk;
        this.sputNext = (2.6 - 2.15 * spk) * (0.6 + 0.8 * Math.random());
        G.audio.sputter && G.audio.sputter(spk);
      }
    } else this.sputNext = 0.4;
    const sputDip = this.sputT > 0 ? (0.35 + 0.5 * (this.sputK || 0)) * (0.6 + 0.4 * Math.sin(this.t * 60)) : 0;
    // flicker grows as oil falls
    const n = Math.sin(this.t * 23) * 0.5 + Math.sin(this.t * 37.7 + 1) * 0.3 + Math.sin(this.t * 7.3) * 0.2;
    const fl = 1 - Math.max(0, n) * (1 - Math.min(1, oilF)) * 0.9 - (oilF < 0.25 && Math.sin(this.t * 3.1) > 0.85 ? 0.5 : 0) - sputDip;
    const b = clamp((0.25 + 0.75 * Math.min(1, oilF)) * fl, 0.05, 1.2);
    const hot = P.lock > 0 ? 1 : P.heat;
    const c = this.glassMat.color;
    c.setRGB(lerp(0.35, 1.0, b), lerp(0.13, 0.86, b * b), lerp(0.03, 0.55, b * b * b));
    if (P.beamOn) c.setRGB(1, Math.min(1, c.g + 0.1), Math.min(1, c.b + 0.15));
    if (hot > 0.7) c.lerp(new THREE.Color(1, 0.35, 0.15), (hot - 0.7) / 0.3 * 0.6);
    if (!P.alive) c.setRGB(0.06, 0.05, 0.04);
    this.flameMat.color.setRGB(1, lerp(0.6, 1, b), lerp(0.3, 0.9, b));
    this.flame.scale.set(0.6 + 0.6 * b, (0.8 + 1.4 * b) * (0.9 + 0.1 * n), 0.6 + 0.6 * b);
    this.flame.visible = P.alive;
    this.halo.scale.setScalar((P.alive ? 0.12 + 0.55 * b : 0) * (P.beamOn ? 1.3 : 1));
    this.haloMat.opacity = 0.5 + 0.4 * b;
    this.needle.rotation.z = lerp(1.2, -1.2, hot) + (P.lock > 0 ? Math.sin(this.t * 50) * 0.08 : 0);
    if (this.sputT > 0) this.flame.scale.multiplyScalar(0.55);
    this.updateGauge(G, P, dt);

    // sway + bob + raise when beaming
    this.swayX += (input.lookX * 3 - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (input.lookY * 3 - this.swayY) * Math.min(1, dt * 10);
    this.raise += ((P.beamOn ? 1 : 0) - this.raise) * Math.min(1, dt * 10);
    const bob = Math.sin(P.bob * 2) * 0.012 * Math.min(1, P.moving), bob2 = Math.abs(Math.cos(P.bob)) * 0.01 * Math.min(1, P.moving);
    const hurt = Math.max(0, P.hurtT) * 0.1;
    const vib = P.beamOn ? Math.sin(this.t * 70) * 0.002 : 0;
    this.root.position.set(this.base.x + this.swayX * 0.05 + bob - this.raise * 0.08 + vib, this.base.y + bob2 - this.swayY * 0.05 + this.raise * 0.06 - hurt, this.base.z + this.raise * 0.08);
    this.root.rotation.set(0.15 + this.raise * 0.25, -0.35 + this.raise * 0.25, 0.05 + Math.sin(this.t * 1.3) * 0.02);
    this.L.rotation.z = Math.sin(P.bob) * 0.08 * Math.min(1, P.moving) - this.swayX * 0.3;
    this.L.rotation.x = -this.swayY * 0.2;
    if (!P.alive) { this.root.position.y -= Math.min(0.4, (G.phaseT || 0) * 0.3); }

    // beam cone
    const range = st.beamRange;
    const rr = Math.tan(st.beamHalfAngle) / Math.tan(THREE.MathUtils.degToRad(DATA.beam.halfAngleDeg));
    this.beam.scale.set(range * rr, range * rr, range);
    this.beam.position.set(this.portrait ? 0.12 : 0.26, -0.3 + this.raise * 0.05, -0.45);
    this.beam.rotation.set(0.025, 0.02, 0);
    const on = P.beamOn ? 1 : 0;
    this.beamMat.uniforms.uOn.value += (on - this.beamMat.uniforms.uOn.value) * Math.min(1, dt * 20);
    this.beamMat.uniforms.uHeat.value = P.heat;
    const im = this.beamInner.material.uniforms;
    im.uOn.value = this.beamMat.uniforms.uOn.value; im.uHeat.value = P.heat;
    this.beam.visible = this.beamMat.uniforms.uOn.value > 0.01;
    this.gauge.quaternion.copy(this.root.quaternion).invert();
  }
  updateGauge(G, P, dt) {
    const max = (P.stats0 || G.stats0).maxOil, f = clamp(P.oil / max, 0, 1), r = P.oilRate || 0;
    const playing = ['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase) && P.alive;
    const mode = P.oil < DATA.player.lowOil ? 'low' : r > 0.05 ? 'refill' : r < -0.05 ? 'drain' : 'steady';
    const want = playing && (mode !== 'steady' || f < 0.6);
    this.steadyT = want ? 0 : this.steadyT + dt;
    // testers wanted the gauge on screen all the time: when full and steady it dims instead of fading out
    const rest = playing ? DATA.player.gaugeRestAlpha : 0;
    const target = want ? 1 : this.steadyT > 1.2 ? rest : Math.max(rest, this.gaugeState.alpha);
    const a = this.gaugeState.alpha + (target - this.gaugeState.alpha) * Math.min(1, dt * (target > this.gaugeState.alpha ? 6 : 1.8));
    const U2 = this.gaugeMat.uniforms;
    U2.uFill.value = f; U2.uAlpha.value = a;
    U2.uTick.value.set(clamp(DATA.streetLamps.relightCost / max, 0, 1), DATA.player.oilTrickleCap);
    U2.uMode.value = mode === 'low' ? 3 : mode === 'drain' ? 2 : mode === 'refill' ? 1 : 0;
    this.gauge.visible = a > 0.01;
    Object.assign(this.gaugeState, { alpha: +a.toFixed(3), fill: +f.toFixed(3), mode, visible: a > 0.05, ticks: [+U2.uTick.value.x.toFixed(3), +U2.uTick.value.y.toFixed(3)] });
  }
}
