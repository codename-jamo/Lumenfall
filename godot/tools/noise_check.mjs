// Control for replay drift: how soon does the web sim drift from itself when its maths library rounds a little
// differently? Records a clean bot run in Node, then replays the same recorded calls in a fresh game whose
// Math.sin/cos/atan2/exp/acos results are nudged by one ulp about 10% of the time (deterministically), and reports
// the first checkpoint that differs at the replay tolerance. If Godot drifts at about the same times, its drift is
// rounding noise amplified by the game, not a porting bug.
// Usage: node godot/tools/noise_check.mjs <cls> <seed> <maxT> <every> [skip]    (TOL env, default 1e-6)
import { makeGame, runBot, snapshot, diffSnap } from './sim.mjs';

const [cls = 'keeper', seed = '3', maxT = '300', every = '10', skip = ''] = process.argv.slice(2);
const tol = +(process.env.TOL || 1e-6);
const clean = await runBot({ seed: +seed, cls, maxT: +maxT, record: { every: +every }, skip: skip || null });

const buf = new DataView(new ArrayBuffer(8));
let n = 0;
const nudge = (x) => {
  if (!Number.isFinite(x) || x === 0) return x;
  n = (Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) + 1) >>> 0;
  if ((n >>> 8) % 10 !== 0) return x;
  buf.setFloat64(0, x);
  buf.setBigInt64(0, buf.getBigInt64(0) + ((n & 1) ? 1n : -1n));
  return buf.getFloat64(0);
};
for (const f of ['sin', 'cos', 'atan2', 'exp', 'acos']) { const o = Math[f]; Math[f] = (...a) => nudge(o(...a)); }

const { qa, boot, G } = makeGame();
boot(+seed);
let at = 0, first = null;
for (const s of clean.snaps) {
  for (; at < s.call; at++) { const [m, ...a] = clean.calls[at]; qa[m](...a); }
  const d = diffSnap(snapshot(G), s.state, '', [], 3, tol);
  if (d.length) { first = { step: s.step, d }; break; }
}
console.log(`nudge draws: ${n ? "yes" : "none"}`);
const tag = `${cls} ${seed}${skip ? ' ' + skip : ''}`;
if (first) console.log(`noise ${tag}: differs at step ${first.step} (t ${(first.step / 10).toFixed(1)} s) of ${clean.snaps.length} checkpoints\n  ${first.d.join('\n  ')}`);
else console.log(`noise ${tag}: same for all ${clean.snaps.length} checkpoints`);
