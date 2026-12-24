// The Gloam: a hunched brute. Winds up a wide swipe (a telegraphed ground arc) and strikes the wedge in front of it.
// Called from updateEnemies (index.js) with the steering state `sv` ({ tx, tz, speed, want } in/out).
import { findBell, sfx } from './index.js';

export function updateGloam(G, e, sv) {
  const { P, D, dpx, dpz, dP, guttering } = sv;
  const bell = dP > 3.5 ? findBell(G, e) : null;
  e.shuffling = false;
  if (bell) { sv.tx = bell.x; sv.tz = bell.z; if (Math.hypot(bell.x - e.x, bell.z - e.z) < 1.5) sv.want = false; }
  if (e.state === 'windup') {
    sv.want = false;
    const w = 1 - Math.max(0, e.windEnd - e.t) / D.windup;
    const half = D.attackArcDeg * Math.PI / 360, R = D.attackReach;
    // the hit zone: a dashed arc at full reach + a solid front that sweeps out as the swipe winds up
    G.fx.groundArc(e.x, e.z, R, e.windYaw, half, 0.34, 0.03, 0.01, 0.01, 0.55, 9);   // dark under-stroke: reads on lit cobbles too
    G.fx.groundArc(e.x, e.z, R, e.windYaw, half, 0.16, 1, 0.3, 0.08, 0.6 + 0.4 * w, 9);
    G.fx.groundArc(e.x, e.z, 0.9 + (R - 0.9) * w, e.windYaw, half, 0.09, 1, 0.55, 0.2, 0.35 + 0.4 * w, 1);
    for (const sg of [-1, 1]) {
      const a = e.windYaw + sg * half;
      G.fx.dashLine(e.x + Math.sin(a) * 0.9, 0.06, e.z + Math.cos(a) * 0.9, e.x + Math.sin(a) * R, 0.06, e.z + Math.cos(a) * R, 0.1, 1, 0.38, 0.1, 0.5 + 0.4 * w, 0.3, 0, true);
    }
    if (e.t > e.windEnd) {
      e.state = 'approach'; e.cd = D.attackCooldown; e.strikeT = 0.22;
      let ang = Math.atan2(dpx, dpz) - e.windYaw; ang = Math.atan2(Math.sin(ang), Math.cos(ang));
      const inWedge = dP < R + P.radius && (Math.abs(ang) < half + Math.atan2(P.radius, Math.max(0.3, dP)) || dP < 0.9);
      if (inWedge) G.hurtPlayer(D.attackDamage, e.x, e.z, 'gloam', P);
      G.audio.playAt('slam', e.x, e.z, 0.5);
      // the swipe itself: a spray of embers along the arc
      for (let i = 0; i < 12; i++) {
        const a = e.windYaw - half + 2 * half * (i / 11);
        G.fx.ember(e.x + Math.sin(a) * R * 0.85, 0.9, e.z + Math.cos(a) * R * 0.85, Math.sin(a) * 2, 0.5, Math.cos(a) * 2, 0.6, true);
      }
    }
  } else if (!bell && !guttering && dP < D.attackRange && e.cd <= 0 && e.rise >= 1) {
    e.state = 'windup'; e.windEnd = e.t + D.windup; e.windYaw = Math.atan2(dpx, dpz); G.audio.playAt('growl', e.x, e.z);
    G.audio.playAt('telegraph', e.x, e.z, 'gloam', D.windup);   // v8.12.2: from the Gloam (was in your ears)
    e.shufN = (e.shufN || 0) + 1;
  } else if (!bell && dP < D.attackRange + 0.4 && e.rise >= 1 && (e.cd > 0 || guttering)) {
    // v8.11 between swings: a slow restless sidestep around you (one way per swing), keeping just inside its reach, rather
    // than standing still or shoving into you. The next swing still starts only when its cooldown is over, from where it is.
    const dir = ((e.shufN || 0) + (e.seed < 0.5 ? 0 : 1)) % 2 ? 1 : -1;
    const ang = Math.atan2(e.x - P.x, e.z - P.z) + dir * 0.7, keep = D.attackRange * D.shuffleKeep;
    sv.tx = P.x + Math.sin(ang) * keep; sv.tz = P.z + Math.cos(ang) * keep; sv.speed = D.speed * D.shuffleSpeed;
    e.shuffling = true;
  }
}
