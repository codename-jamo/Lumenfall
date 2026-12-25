// The Wisp: small, quick, shy of the beam. Spirals in, stops dead and flares (the tell), then lunges where you stood;
// touches and retreats. Called from updateEnemies (index.js) with the steering state `sv` ({ tx, tz, speed, want } in/out).
import { findBell } from './index.js';

export function updateWisp(G, e, sv) {
  const { P, D, dpx, dpz, dP, guttering, beam } = sv;
  const bell = dP > 3 ? findBell(G, e) : null;
  if (bell) { sv.tx = bell.x + Math.cos(e.t * 2 + e.seed * 6) * 1.5; sv.tz = bell.z + Math.sin(e.t * 2 + e.seed * 6) * 1.5; }
  const touching = dP < D.radius + P.radius + 0.35;
  if (e.state === 'retreat') {
    sv.tx = e.x - dpx; sv.tz = e.z - dpz;
    if (e.t > e.retreatUntil) e.state = 'approach';
  } else if (e.state === 'tell') {
    // the tell: it stops dead and flares, locked on to where you stood
    sv.want = false;
    if (guttering) e.state = 'approach';
    else if (e.t > e.tellEnd) {
      const lx = e.lockX - e.x, lz = e.lockZ - e.z, l = Math.hypot(lx, lz) || 1;
      e.ldx = lx / l; e.ldz = lz / l; e.state = 'lunge'; e.lungeEnd = e.t + D.lungeTime;
    }
  } else if (e.state === 'lunge') {
    sv.speed = D.lungeSpeed; sv.tx = e.x + e.ldx * 10; sv.tz = e.z + e.ldz * 10;
    e.vx = e.ldx * sv.speed; e.vz = e.ldz * sv.speed; // committed: no steering, no easing in
    if (touching) {
      G.hurtPlayer(D.touchDamage, e.x, e.z, 'wisp', P);
      e.cd = D.touchCooldown; e.state = 'retreat'; e.retreatUntil = e.t + D.retreatTime;
    } else if (e.t > e.lungeEnd) { e.state = 'retreat'; e.retreatUntil = e.t + D.retreatTime * 0.5; e.cd = D.touchCooldown * 0.6; }
  } else if (!bell && !guttering && touching && e.rise >= 1 && e.cd <= 0) {
    G.hurtPlayer(D.touchDamage, e.x, e.z, 'wisp', P);
    e.cd = D.touchCooldown; e.state = 'retreat'; e.retreatUntil = e.t + D.retreatTime;
  } else if (!bell && !guttering && dP < D.lungeRange && dP > 1.2 && e.rise >= 1 && e.cd <= 0) {
    e.state = 'tell'; e.tellEnd = e.t + D.tellTime;
    // lock on a little past you, so a lunge you don't dodge connects
    e.lockX = P.x + dpx / (dP || 1) * 0.8; e.lockZ = P.z + dpz / (dP || 1) * 0.8;
    G.audio.playAt('wispTell', e.x, e.z);   // v8.12: from where it is (a recording with flag sfx; the synth has none)
  } else if (!bell) {
    // spiral in
    const side = Math.sin(e.t * 1.7 + e.seed * 10) * 2.5;
    sv.tx = P.x + (-dpz / (dP || 1)) * side; sv.tz = P.z + (dpx / (dP || 1)) * side;
  }
  if (e.beamed && e.state !== 'lunge' && e.state !== 'tell') {
    // shy: dodge sideways out of the cone
    const bx = beam.dx, bz = beam.dz;
    const cross = (e.x - beam.ox) * bz - (e.z - beam.oz) * bx;
    const s = cross >= 0 ? 1 : -1;
    sv.tx = e.x + bz * s * 4 * D.beamShy - bx * 1.5; sv.tz = e.z - bx * s * 4 * D.beamShy - bz * 1.5;
  }
  e.y = 1.1 + Math.sin(e.t * 5 + e.seed * 9) * 0.25 + (e.state === 'tell' ? 0.25 : 0);
}

// bobbing height while watching / surging (the other states set it in updateWisp)
export function wispWatchY(e) { e.y = 0.95 + Math.sin(e.t * 2 + e.seed * 9) * 0.12; }
export function wispSurgeY(e) { e.y = 1.1 + Math.sin(e.t * 5 + e.seed * 9) * 0.25; }
