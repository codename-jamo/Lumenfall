// QA only (v8.13): bot-driven teammates for co-op balance measurements. __game.botTeam(n) turns a #test run into an
// n-player co-op run on one page: player 0 is the local player (the balance bot drives it), players 1..n-1 are
// simulated exactly as the host simulates remote clients (netInput + a reported position), steered by teamTick():
//   - stay in formation near the leader (player 0), beam the nearest Murk in range (the Lamp-Eater first)
//   - revive a guttering teammate (hold E), refill at the nearest station when low, take bar cards, use abilities
// It is a sticks-together team (no splitting up to save houses), so it measures fighting strength more than map control.
// Never used by the game itself; the golden bot never calls it, so solo runs are untouched.
import { DATA } from './core/data.js';
import { clampWalkable } from './rules/world.js';
import { fieldTo, stepAlong } from './rules/nav.js';
import { linkBlocked } from './rules/light.js';
import { stationList } from './rules/stations.js';
import { canPick } from './rules/bar.js';
import { cooldowns } from './rules/classes/index.js';

const FORM = [[0, 0], [2.6, 2.2], [-2.6, 2.2], [0, 4]];   // offsets behind the leader (leader frame: -z ahead)
const ACT = ['walk', 'stand', 'boss', 'bossIntro'];

export function teamTick(G, dt) {
  if (!G.botTeam || !ACT.includes(G.phase) || !G.world) return;
  const lead = G.players[0], W = G.world;
  const foes = G.enemies.filter((e) => !e.dead && !(e.rise > 0 && e.rise < 1 && e.state === 'rise'));
  for (const P of G.players) {
    if (!P.remote || P.state === 'out') continue;
    const n = P.net || (P.net = { b: 0, u: 0, s: 0, my: 0, pl: 0, cy: 0 });
    n.b = 0; n.u = 0; n.s = 0;
    const T = P.team || (P.team = { refill: false, abT: 0 });
    if (P.state === 'down') { P.moving = 0; continue; }
    // where to go
    let gx, gz, near = 1.2;
    const down = G.players.filter((Q) => Q !== P && Q.state === 'down').sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];
    const maxOil = (P.stats0 || G.stats0).maxOil;
    if (P.oil < 0.35 * maxOil) T.refill = true;
    if (P.oil > 0.9 * maxOil) T.refill = false;
    let st = null;
    if (T.refill) st = stationList(G).filter((s) => s.res > DATA.stations.minToUse + 5).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];
    if (down && P.oil > DATA.coop.reviveCost + 2) { gx = down.x; gz = down.z; near = DATA.coop.reviveRange - 1; }
    else if (st) { gx = st.x; gz = st.z; near = st.r * 0.5; }
    else {
      const [ox, oz] = FORM[P.id % FORM.length], s = Math.sin(lead.yaw), c = Math.cos(lead.yaw);
      gx = lead.x + ox * c + oz * s; gz = lead.z - ox * s + oz * c; near = 1.5;
    }
    const d = Math.hypot(gx - P.x, gz - P.z);
    let mx = 0, mz = 0;
    if (d > near) {
      const f = fieldTo(W.nav, gx, gz, G.time, 1.0);
      let [tx, tz] = stepAlong(W.nav, f, P.x, P.z);
      if (d < 3) { tx = gx; tz = gz; }
      const l = Math.hypot(tx - P.x, tz - P.z) || 1;
      const sp = (d > 8 ? P.stats0.sprintSpeed : P.stats0.moveSpeed) * (P.state === 'down' ? DATA.coop.downCrawl : 1);
      const step = Math.min(d - near * 0.5, sp * dt);
      mx = (tx - P.x) / l * step; mz = (tz - P.z) / l * step;
      n.s = d > 8 ? 1 : 0;
    }
    const [nx, nz] = clampWalkable(W, P.x + mx, P.z + mz, P.radius);
    P.moving = Math.min(1.5, Math.hypot(nx - P.x, nz - P.z) / Math.max(1e-3, dt) / P.stats0.moveSpeed);
    P.x = nx; P.z = nz;
    if (down && Math.hypot(down.x - P.x, down.z - P.z) < DATA.coop.reviveRange - 0.3) n.u = 1;
    // aim: the boss first, else the nearest Murk in beam range with a clear line
    const R = (P.stats0 || G.stats0).beamRange;
    let best = null, bd = 1e9;
    for (const e of foes) {
      const de = Math.hypot(e.x - P.x, e.z - P.z) - (e.type === 'lampEater' ? 30 : 0);
      if (de > R * 1.05 || de >= bd) continue;
      if (linkBlocked(W, P.x, P.z, e.x, e.z)) continue;
      best = e; bd = de;
    }
    if (best) { P.yaw = Math.atan2(-(best.x - P.x), -(best.z - P.z)); P.pitch = -0.08; if (!n.u) n.b = 1; }
    else if (mx || mz) P.yaw = Math.atan2(-mx, -mz);
    // bar cards: take the first offer once in the light
    if (P.offers && P.offers.length && canPick(P)) (P.intents || (P.intents = [])).push({ k: 'cpick', i: 0 });
    // abilities: with Murk close, every few seconds
    T.abT -= dt;
    if (best && T.abT <= 0 && Math.hypot(best.x - P.x, best.z - P.z) < 12) {
      T.abT = 3;
      const ready = cooldowns(G, P).filter((c) => c && c.ready);
      if (ready.length) (P.intents || (P.intents = [])).push({ k: 'ab', s: ready[0].slot });
    }
  }
}

// before the local pick at dawn: each bot teammate takes its first card
export function teamDawn(G) {
  if (!G.botTeam) return;
  for (const P of G.players) if (P.remote && P.draft && P.draft.length && !P.pick) P.pick = P.draft[0];
}
