// The Lamp-Eater (night 3 boss): drinks lamps to heal and grow, lunges at lamps after a tell, slams you when close,
// spawns wisps, and roars into a faster phase 2 at half health. Called from updateEnemies (index.js) with the steering
// state `s` ({ tx, tz, speed, want } in/out).
import { removeLamp, snuffStreetLamp } from '../lamps.js';
import { nearestDecoy, burstDecoy } from '../classes/tinkerer.js';
import { sfx } from './index.js';

export function updateLampEater(G, e, sv) {
  const { P, D, dt, dpx, dpz, dP } = sv;
  e.spawnT -= dt;
  e.lungeCd = (e.lungeCd || 0) - dt;
  if (e.phase2) sv.speed *= D.phase2Speed;
  // v8.13 co-op pressure (#33 "the boss needs to be harder to kill"): every extra lamplighter adds coopWisps to each
  // spawn and coopPhase2Wisps to the roar's ring, and a drunk lamp heals in proportion to its team-scaled health
  const extra = Math.max(0, ((G.players && G.players.length) || 1) - 1);
  if (e.spawnT <= 0) {
    e.spawnT = D.spawnWispEvery;
    for (let k = 0; k < 2 + extra * (D.coopWisps || 0); k++) G.spawnNear('wisp', e.x + (G.rng() - 0.5) * 4, e.z + (G.rng() - 0.5) * 4);
  }
  // phase change at half health: it roars, throws out a ring of wisps, then drinks faster and walks faster
  if (!e.phase2 && e.hp < e.maxHp * D.phase2At) {
    e.phase2 = true; e.state = 'roar'; e.roarEnd = e.t + 1.3;
    G.fx.addShake(1.0); G.ui.flash(0.25);
    G.audio.growl(true); sfx(G, 'phase');
    G.ui.toast('The Lamp-Eater roars: it hungers faster now!', 'bad');
    G.fx.puff(e.x, 0.3, e.z, 24, 3, true, 1.5);
    const ring = D.phase2Wisps + extra * (D.coopPhase2Wisps || 0);
    for (let k = 0; k < ring; k++) {
      const ang = k / ring * Math.PI * 2;
      const w = G.spawnNear('wisp', e.x + Math.sin(ang) * 4.5, e.z + Math.cos(ang) * 4.5);
      if (w) w.rise = 0.5;
    }
  }
  if (e.state === 'roar') {
    sv.want = false;
    // shock rings rolling out from its feet
    const f = 1 - (e.roarEnd - e.t) / 1.3;
    for (let r = 0; r < 3; r++) { const rr = ((f * 3 + r / 3) % 1) * 7 + 1; G.fx.groundArc(e.x, e.z, rr, 0, Math.PI, 0.2, 0.5, 1, 0.88, 0.8 * (1 - rr / 8), 14); }
    if (G.fx.rng() < dt * 40) G.fx.glow.emit(e.x + (G.fx.rng() - 0.5), 3.4 * e.scale, e.z + (G.fx.rng() - 0.5), (G.fx.rng() - 0.5) * 6, 4, (G.fx.rng() - 0.5) * 6, 0.6, 0.5, 1, 0.88, 1, 0.3, 0.05, 6);
    if (e.t > e.roarEnd) e.state = 'approach';
  } else if (e.state === 'drink') {
    sv.want = false;
    const l = e.drinkLamp;
    if (!l || !l.lit) e.state = 'approach';
    else {
      if (G.fx.rng() < dt * (e.phase2 ? 60 : 30)) G.fx.glow.emit(l.x, 2.4, l.z, (e.x - l.x) * 1.2, 0.8, (e.z - l.z) * 1.2, 0.6, 1, 0.75, 0.4, 1, 0.3, 0.05, 0);
      if (e.t > e.drinkEnd) {
        if (l.kind === 'planted') removeLamp(G, l); else snuffStreetLamp(G, l);
        e.hp = Math.min(e.maxHp, e.hp + D.drinkHeal * (extra && D.coopDrinkScale ? G.bossHp || 1 : 1)); // heals, but never past its starting health
        e.scale = Math.min(1.6, e.scale + D.drinkGrow);
        G.audio.playAt('gulp', e.x, e.z); G.ui.toast('The Lamp-Eater drinks a lamp and grows', 'bad');
        e.state = 'approach';
      }
    }
  } else if (e.state === 'lampTell' || e.state === 'lampLunge') {
    const l = e.lungeLamp;
    if (!l || !l.lit) { e.state = 'approach'; }
    else {
      const dl = Math.hypot(l.x - e.x, l.z - e.z);
      // tell: a heavy teal tether from its maw to the lamp + a dashed lane on the ground
      const tellF = e.state === 'lampTell' ? 1 - Math.max(0, e.tellEnd - e.t) / e.tellDur : 1;
      const pulse = 0.5 + 0.5 * Math.sin(G.time * (10 + 20 * tellF));
      G.fx.dashLine(e.x, 3.4 * e.scale, e.z, l.x, 2.4, l.z, 0.14, 0.5, 1, 0.88, 0.5 + 0.5 * pulse, 0.5, G.time * 6, false);
      G.fx.dashLine(e.x, 0.06, e.z, l.x, 0.06, l.z, 1.6 * e.scale * (0.4 + 0.6 * tellF), 0.35, 0.9, 0.82, 0.18 + 0.2 * tellF, 0.8, G.time * 4, true);
      if (e.state === 'lampTell') {
        sv.want = false;
        if (G.fx.rng() < dt * 25) G.fx.glow.emit(l.x, 2.4, l.z, (e.x - l.x) * 0.6, 0.5, (e.z - l.z) * 0.6, 0.5, 0.5, 1, 0.88, 1, 0.25, 0.05, 0);
        if (e.t > e.tellEnd) { e.state = 'lampLunge'; e.lungeEnd = e.t + 2.0; G.audio.playAt('slam', e.x, e.z, 0.6); G.fx.addShake(0.35); }
      } else {
        sv.tx = l.x; sv.tz = l.z; sv.speed = D.lungeSpeed;
        if (G.fx.rng() < dt * 20) G.fx.puff(e.x, 0.2, e.z, 1, 2, true, 0.4);
        if (dl < 1.6 * e.scale + 0.5 && l.kind === 'decoy') { burstDecoy(G, l, 'boss'); e.state = 'approach'; e.lungeCd = 3; G.stats.decoyLunges = (G.stats.decoyLunges || 0) + 1; }   // v8.7: a wasted lunge
        else if (dl < 1.6 * e.scale + 0.5) { e.state = 'drink'; e.drinkLamp = l; e.drinkEnd = e.t + D.drinkTime * (e.phase2 ? D.phase2DrinkMult : 1); e.lungeCd = 3; }
        else if (e.t > e.lungeEnd) { e.state = 'approach'; e.lungeCd = 2; }
      }
    }
  } else if (e.state === 'windup') {
    sv.want = false;
    const w = 1 - Math.max(0, e.windEnd - e.t) / D.windup;
    G.fx.groundArc(e.x, e.z, D.slamRange * e.scale, 0, Math.PI, 0.22, 1, 0.38, 0.1, 0.5 + 0.5 * w, 16);
    G.fx.groundArc(e.x, e.z, D.slamRange * e.scale * w, 0, Math.PI, 0.1, 1, 0.55, 0.2, 0.6, 1);
    if (e.t > e.windEnd) {
      e.state = 'approach'; e.cd = D.cooldown;
      G.fx.addShake(0.5); G.audio.playAt('slam', e.x, e.z, 1);
      G.fx.puff(e.x, 0.2, e.z, 16, 2.5, true, 0.6);
      if (dP < D.slamRange * e.scale) {
        G.hurtPlayer(D.slamDamage, e.x, e.z, 'boss', P);
        if (!P.remote) { P.kx += dpx / (dP || 1) * 9; P.kz += dpz / (dP || 1) * 9; }
      }
    }
  } else {
    // find a lamp to drink
    let lamp = null, bd = D.drinkRange * D.drinkRange;
    for (const l of G.lamps) if (l.lit) { const d = (l.x - e.x) ** 2 + (l.z - e.z) ** 2; if (d < bd) { bd = d; lamp = l; } }
    // v8.7 a Decoy Lamp in reach comes first (it pops when the lunge lands: no drink, no heal)
    const dc = nearestDecoy(G, e.x, e.z, D.drinkRange);
    if (dc) { lamp = dc; bd = (dc.x - e.x) ** 2 + (dc.z - e.z) ** 2; }
    const dL = Math.sqrt(bd), reach = 1.6 * e.scale + 0.5;
    if (lamp && dP > 3.5) {
      sv.tx = lamp.x; sv.tz = lamp.z;
      if (dL < reach && lamp.kind === 'decoy') { burstDecoy(G, lamp, 'boss'); e.lungeCd = 3; }
      else if (dL < reach) { e.state = 'drink'; e.drinkLamp = lamp; e.drinkEnd = e.t + D.drinkTime * (e.phase2 ? D.phase2DrinkMult : 1); G.audio.playAt('growl', e.x, e.z, true); }
      else if (dL < D.lungeRange && e.lungeCd <= 0) {
        e.state = 'lampTell'; e.lungeLamp = lamp; e.tellDur = D.lungeTell * (e.phase2 ? 0.7 : 1); e.tellEnd = e.t + e.tellDur;
        G.audio.playAt('growl', e.x, e.z, true); G.audio.playAt('telegraph', e.x, e.z, 'lampEater', e.tellDur);
      }
    } else if (dP < D.slamRange * e.scale * 0.85 && e.cd <= 0) {
      e.state = 'windup'; e.windEnd = e.t + D.windup; G.audio.playAt('growl', e.x, e.z, true); G.audio.playAt('telegraph', e.x, e.z, 'lampEater', D.windup);
    }
  }
}
