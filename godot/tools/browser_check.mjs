// Proves the headless sim (sim.mjs) against the real game in Chromium: runs the bot in Node with every QA call
// recorded, replays those calls in the browser game (window.__game), and compares full rules-state snapshots.
// Usage: node godot/tools/browser_check.mjs [cls] [seed] [maxT] [every]
// OUT=<file.json>: also write a trace whose expected states are Chromium's (the real game), for tests/test_run.gd.
//   Godot's libm matches Chromium's (sin/cos/atan2/exp/log: a handful of 20000 differ) but not Node's (3-18%), so
//   Chromium is the reference; Node only drives the bot and records its calls. SKIP=boss starts at the Lamp-Eater.
// Needs playwright: NODE_PATH pointing at a probe/node_modules that has it (the ptr worktree's does).
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBot, SNAPSHOT_SRC, diffSnap } from './sim.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const lib = require(path.join(root, 'probe/tests/lib.js'));
const [cls = 'keeper', seed = '3', maxT = '60', every = '1'] = process.argv.slice(2);

const node = await runBot({ seed: +seed, cls, maxT: +maxT, record: { every: +every }, skip: process.env.SKIP || null });
console.log(`node: ${node.calls.length} calls, ${node.snaps.length} snapshots`);
const srv = await lib.serve(), browser = await lib.launch();
const page = await lib.newPage(browser, { width: 320, height: 200 });
await page.goto(`${srv.url}#test-seed-${seed}`);
await page.waitForFunction(() => window.__game && __game.state.phase === 'walk');
await page.waitForLoadState('networkidle');
await page.waitForTimeout(500);
page.on('framenavigated', (f) => console.log('navigated:', f.url()));
// replay chunk by chunk: run the calls up to each snapshot in the page, bring that one snapshot back, compare, stop at the first difference
await page.evaluate((src) => { window.__snap = eval(src); __game.setPaused(true); __game.noRender(true); }, SNAPSHOT_SRC);
let bad = 0, from = 0;
const out = process.env.OUT, snaps = [];
for (const s of node.snaps) {
  const got = await page.evaluate(({ calls }) => { for (const [m, ...a] of calls) __game[m](...a); return window.__snap(window.G); }, { calls: node.calls.slice(from, s.call) });
  from = s.call;
  if (out) snaps.push({ call: s.call, step: s.step, state: got });
  if (bad) continue;
  const d = diffSnap(got, s.state, '');
  if (d.length) { console.log(`step ${s.step} (t ${(s.step * 0.1).toFixed(1)} s): browser vs node differ\n  ${d.join('\n  ')}`); bad++; if (!out) break; }
}
if (out) {
  const f64 = (v) => {
    if (typeof v === 'number' && !Number.isInteger(v)) { const b = Buffer.alloc(8); b.writeDoubleBE(v); return '#' + b.toString('hex'); }
    if (Array.isArray(v)) return v.map(f64);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, f64(x)]));
    return v;
  };
  const exact = !!process.env.EXACT;
  (await import('node:fs')).writeFileSync(out, JSON.stringify({ seed: +seed, cls, maxT: +maxT, end: node.end, ref: 'chromium', exact,
    calls: node.calls.map(f64), snaps: exact ? snaps.map(f64) : snaps }));
  console.log(`wrote ${out}: ${snaps.length} Chromium snapshots`);
}
await browser.close(); await srv.close();
console.log(bad ? 'DIFFER' : `same: ${node.snaps.length} snapshots`);
process.exit(bad ? 1 : 0);
