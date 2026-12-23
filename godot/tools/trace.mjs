// Parity traces: runs the WEB rules (probe/web/src/rules) in plain Node and writes what they produce to
// godot/tests/traces/<suite>.json. tests/test_parity.gd runs the Godot port on the same inputs and compares.
// Usage (repo root): node godot/tools/trace.mjs [suite...]   (no suite: all of them)
// Serialisation: functions are dropped (as JSON does), a Map becomes "<map>", an object met a second time becomes
// "<ref>" (the comparer skips those), and +-Infinity becomes "<inf>" / "<-inf>".
import { writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const web = (p) => import(pathToFileURL(path.join(root, 'probe/web/src', p)).href);
const outDir = path.join(root, 'godot/tests/traces');
mkdirSync(outDir, { recursive: true });

export function serialize(v, seen = new Set()) {
  if (typeof v === 'number') return v === Infinity ? '<inf>' : v === -Infinity ? '<-inf>' : v;
  if (v === null || typeof v !== 'object') return typeof v === 'function' || v === undefined ? undefined : v;
  if (seen.has(v)) return '<ref>';
  seen.add(v);
  if (v instanceof Map) return '<map>';
  if (ArrayBuffer.isView(v)) return '<typed>';
  if (Array.isArray(v)) return v.map((x) => { const s = serialize(x, seen); return s === undefined ? null : s; });
  const o = {};
  for (const k of Object.keys(v)) { const s = serialize(v[k], seen); if (s !== undefined) o[k] = s; }
  return o;
}
const fnv = (arr) => { let h = 2166136261; for (let i = 0; i < arr.length; i++) { h ^= arr[i]; h = Math.imul(h, 16777619); } return h >>> 0; };

// full runs: the balance bot (probe/tests/bot.js) in the headless web sim (sim.mjs, proven against Chromium by
// browser_check.mjs); every QA call it makes + a rules-state snapshot every second -> tests/traces/run_<cls>_<seed>.json
// RUNS env: "full" = whole runs (to win / loss, cap 2400 s) on more seeds, a snapshot every 5 s -> run_<cls>_<seed>_full.json
const FULL = process.env.RUNS === 'full';
let RUNS = FULL ? { classes: ['lamplighter', 'keeper', 'arcwright', 'tinkerer'], seeds: [11, 27], maxT: 2400, every: 50 }
  : { classes: ['lamplighter', 'keeper', 'arcwright', 'tinkerer'], seeds: [3], maxT: 300, every: 10 };
// one window at full detail: RUNS=window CLS=keeper SEED=27 FROM=4700 TO=4810 EVERY=1 -> run_<cls>_<seed>_window.json
if (process.env.RUNS === 'window') {
  RUNS.classes = [process.env.CLS]; RUNS.seeds = [+process.env.SEED]; RUNS.maxT = +process.env.TO / 10; RUNS.every = +(process.env.EVERY || 1); RUNS.from = +process.env.FROM; if (process.env.SKIP) RUNS.skip = process.env.SKIP;
}
// Godot's JSON parser misreads ~14% of doubles by one bit, so the replayed inputs carry every non-integer number
// bit-exact: '#' + its 64 bits in hex (big-endian). tests/test_run.gd decodes them.
const f64 = (v) => {
  if (typeof v === 'number' && !Number.isInteger(v)) { const b = Buffer.alloc(8); b.writeDoubleBE(v); return '#' + b.toString('hex'); }
  if (Array.isArray(v)) return v.map(f64);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, f64(x)]));
  return v;
};
// the boss: RUNS=boss -> the bot fights the Lamp-Eater from the start of the boss phase, run_<cls>_<seed>_boss.json
if (process.env.RUNS === 'boss') RUNS = { classes: ['lamplighter', 'keeper', 'arcwright', 'tinkerer'], seeds: [3, 11], maxT: 600, every: 10, skip: 'boss' };
async function runSuite() {
  const { runBot } = await import('./sim.mjs');
  for (const seed of RUNS.seeds) for (const cls of RUNS.classes) {
    const r = await runBot({ seed, cls, maxT: RUNS.maxT, record: { every: RUNS.every, from: RUNS.from || 0 }, skip: RUNS.skip || null });
    const file = path.join(outDir, `run_${cls}_${seed}${FULL ? '_full' : RUNS.from !== undefined ? '_window' : RUNS.skip ? '_' + RUNS.skip : ''}.json`);
    writeFileSync(file, JSON.stringify({ seed, cls, maxT: RUNS.maxT, end: r.end, calls: r.calls.map(f64), snaps: process.env.EXACT ? r.snaps.map(f64) : r.snaps, exact: !!process.env.EXACT }));
    console.log(`trace run ${cls} seed ${seed}: ${r.calls.length} calls, ${r.snaps.length} snapshots, end ${r.end.end}${r.end.night ? ' night ' + r.end.night : ''} t ${r.end.t ?? '?'} -> ${path.relative(root, file)}`);
  }
  return [];
}

const SUITES = {
  run: runSuite,
  // light field: random light layouts and beams over real districts; the scenario is written out so Godot rebuilds it
  async light() {
    const { DATA } = await web('core/data.js');
    const { makeRng } = await web('core/math.js');
    const { generateNight } = await web('rules/world.js');
    const L = await web('rules/light.js');
    const cases = [];
    for (const seed of [1, 2, 3]) for (const coop of [false, true]) {
      const night = (seed - 1) % DATA.nights.length;
      const world = generateNight(seed, night, DATA.nights[night]);
      const rng = makeRng(1000 + seed * 2 + (coop ? 1 : 0));
      const E = world.E;
      const mkBeam = () => ({ on: rng() < 0.8, ox: rng.range(5, E - 5), oz: rng.range(5, E - 5), dx: 0, dz: 1, range: rng.range(8, 18), cos: Math.cos(rng.range(0.1, 0.4)) });
      const players = [];
      for (let i = 0; i < (coop ? 3 : 1); i++) { const b = mkBeam(); const a = rng() * Math.PI * 2; b.dx = Math.sin(a); b.dz = Math.cos(a); players.push({ id: i, beam: b }); }
      const lights = [];
      for (let i = 0; i < 40; i++) {
        const isP = i < players.length;
        lights.push({ x: isP ? players[i].beam.ox : rng.range(5, E - 5), z: isP ? players[i].beam.oz : rng.range(5, E - 5),
          lit: rng() < 0.1 ? 0 : rng.range(2, 6), dim: rng.range(5, 9), player: isP, pi: isP ? i : -1 });
      }
      const G = { world, lights: lights.map((l) => ({ ...l, ref: l.player ? players[l.pi] : { id: 100 + lights.indexOf(l) } })), players, player: players[0], beam: players[0].beam };
      const samples = [], segs = [];
      for (let k = 0; k < 400; k++) {
        const x = rng.range(0, E), z = rng.range(0, E), pad = rng() < 0.3 ? rng.range(0.2, 1.5) : 0;
        const r = L.sample(G, x, z, pad);
        samples.push([x, z, pad, r.level, r.worldLit, r.playerLit, r.highest, L.worldLevelAt(G, x, z), L.beamsReaching(G, x, z, pad).length]);
      }
      for (let k = 0; k < 300; k++) {
        const x0 = rng.range(0, E), z0 = rng.range(0, E), x1 = x0 + rng.range(-30, 30), z1 = z0 + rng.range(-30, 30);
        segs.push([x0, z0, x1, z1, L.segmentBlocked(world, x0, z0, x1, z1), L.segmentBlocked(world, x0, z0, x1, z1, true), L.linkBlocked(world, x0, z0, x1, z1)]);
      }
      cases.push({ seed, night, coop, players: serialize(players), lights, samples, segs });
    }
    return cases;
  },
  async world() {
    const { DATA } = await web('core/data.js');
    const { generateNight } = await web('rules/world.js');
    const { buildNav, bfs, nearestWalkable, checkReachable, stepAlong, clearLine } = await web('rules/nav.js');
    const cases = [];
    for (const seed of [1, 2, 3, 4, 5]) for (let night = 0; night < DATA.nights.length; night++) {
      const world = generateNight(seed, night, DATA.nights[night]);
      const nav = buildNav(world);
      const H = world.hearth, B = world.beacon;
      const dist = bfs(nav, [nearestWalkable(nav, H.x, H.z - 4)]);
      let sum = 0; for (let i = 0; i < dist.length; i++) sum += dist[i];
      const probes = [];
      for (let k = 0; k < 12; k++) {   // fixed probe points across the district: path steps and clear lines
        const x = 3 + (k * 37.7) % (world.E - 6), z = 3 + (k * 53.3) % (world.E - 6);
        probes.push({ step: stepAlong(nav, dist, x, z), line: clearLine(nav, x, z, B.x, B.z), near: nearestWalkable(nav, x, z) });
      }
      cases.push({ seed, night, world: serialize(world), nav: { n: nav.n, walkHash: fnv(nav.walk), distSum: sum, reach: checkReachable(world), probes } });
    }
    return cases;
  },
};

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SUITES);
for (const name of names) {
  const data = await SUITES[name]();
  if (name === 'run') continue;   // writes its own files
  const file = path.join(outDir, `${name}.json`);
  writeFileSync(file, JSON.stringify(data));
  console.log(`trace ${name}: ${data.length} cases -> ${path.relative(root, file)}`);
}
