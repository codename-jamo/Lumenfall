// Parity traces for the enemies + surges group: runs the WEB rules (probe/web/src/rules/enemies/*, surge.js) on hand-built
// G states in plain Node and writes godot/tests/traces/enemies.json. tests/test_enemies.gd rebuilds the same states from
// each case's `input` and compares.
// Usage (repo root): node godot/tools/trace_enemies.mjs
// The hand-built G avoids every path into another group's module that is still a stub in Godot (cards, lamps, houses,
// tinkerer decoys, run.snufferScale, player.hurtPlayer): no cards, no planted lamps, no decoys, no snuffer reaches its
// light, no surge Murk reaches its lamp, and hurtPlayer / spawnNear are local recorders.
import { writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const web = (p) => import(pathToFileURL(path.join(root, 'probe/web/src', p)).href);
const outDir = path.join(root, 'godot/tests/traces');
mkdirSync(outDir, { recursive: true });

const { DATA } = await web('core/data.js');
const { makeRng } = await web('core/math.js');
const { generateNight } = await web('rules/world.js');
const { buildNav, nearestWalkable, cellX, cellZ } = await web('rules/nav.js');
const { computeStats } = await web('rules/cards.js');
const EN = await web('rules/enemies/index.js');
const { Surges } = await web('rules/surge.js');

const noop = () => undefined;
const sink = (fields = {}) => new Proxy(fields, { get: (t, k) => (k in t ? t[k] : noop) });
// view/fx.js's draws on the effects stream (same as godot/sim/sinks.gd Fx and tools/sim.mjs)
function makeFx() {
  const r = makeRng(777);
  return sink({
    rng: r, glow: sink(), smoke: sink(), halos: sink(), lines: sink(), rays: sink(), reset: noop,
    ember(x, y, z, dirx = 0, diry = 0, dirz = 0, spread = 1.5, hot = false) {
      r.range(-spread, spread); r.range(0, spread * 1.2); r.range(-spread, spread); r.range(0.35, 0.8); if (!hot) r.range(0.45, 0.7); r.range(0.06, 0.12);
    },
    sparks(x, y, z, n, hot = false, speed = 4) { for (let i = 0; i < n; i++) { r(); r.range(-0.3, 1); r.range(0.4, 1); r.range(0.4, 1); this.ember(0, 0, 0, 0, 0, 0, 0.4, hot); } },
    puff(x, y, z, n = 6, size = 1.4, dark = true, rise = 0.8) {
      for (let i = 0; i < n; i++) { if (dark) r.range(0.01, 0.05); r.range(-0.5, 0.5); r.range(0, 0.6); r.range(-0.5, 0.5); r.range(-0.4, 0.4); r.range(0.2, rise + 0.4); r.range(-0.4, 0.4); r.range(0.9, 1.8); }
    },
    burst() { for (let i = 0; i < 40; i++) { r(); r.range(3, 9); r.range(-0.3, 0.6); r.range(1, 6); r.range(0.3, 0.7); r.range(0.12, 0.25); } },
  });
}

// ---- shared G builder: both sides build exactly this from `input`
function buildG(input) {
  const world = generateNight(input.seed, input.night, DATA.nights[input.night]);
  buildNav(world);
  world.streetLamps.forEach((l, i) => { l.lit = input.litLamps.includes(i); });
  for (const h of world.houses) h.state = 'lit';
  const P = { id: 0, x: input.P0[0], z: input.P0[1], alive: true, radius: 0.4, oil: input.oil, inMurk: true, glowR: 4, kx: 0, kz: 0,
    stats0: input.stats0, beam: { on: false, ox: input.P0[0], oz: input.P0[1], dx: 0, dz: 1, range: 15, cos: 0.96 } };
  P.beam.P = P;
  const lights = [{ x: P.x, z: P.z, lit: 2.5, dim: 6, player: true, ref: P, kind: 'player' }];
  input.lights.forEach((l, i) => lights.push({ x: l[0], z: l[1], lit: l[2], dim: l[3], player: false, connected: l[4], kind: 'lamp', ref: { id: 100 + i } }));
  const G = { time: 0, world, lights, players: [P], player: P, beam: P.beam, stats0: input.stats0, lamps: [], enemies: [], pendingBursts: [],
    stats: { kills: 0, bursts: 0, crits: 0 }, rng: makeRng(input.rngSeed), fx: makeFx(), ui: sink({ hintShown: new Set() }), audio: sink(), hurts: [] };
  G.hurtPlayer = (a, x, z, s) => { G.hurts.push([a, x, z, s, G.time]); };
  G.spawnNear = (t, x, z) => EN.spawnEnemy(G, t, x, z);
  G.damageEnemy = (e, a, s) => EN.damageEnemy(G, e, a, s);
  return G;
}
const STRIP = new Set(['D', 'lastBeam', 'surge', 'goal', 'drinkLamp', 'lungeLamp', 'burstOwner', 'scripted']);
function snapEnemy(e) {
  const o = {};
  for (const k of Object.keys(e)) {
    if (STRIP.has(k)) continue;
    const v = e[k];
    if (k === 'target') { o.target = v ? { x: v.x, z: v.z, kind: v.kind } : null; continue; }
    o[k] = v === Infinity ? '<inf>' : v === -Infinity ? '<-inf>' : v;
  }
  return o;
}
const snapBursts = (G) => G.pendingBursts.map((b) => ({ x: b.x, z: b.z, t: b.t, big: b.big, chain: b.chain, extra: b.extra || false, fromId: b.from ? b.from.id : -1 }));
const snapMarks = (G) => (G.snuffMarks ? [...G.snuffMarks].map(([id, v]) => [id, v]) : []);
const clone = (v) => JSON.parse(JSON.stringify(v));
const snapG = (G) => clone({ time: G.time, enemies: G.enemies.map(snapEnemy), bursts: snapBursts(G), stats: G.stats, hurts: G.hurts, marks: snapMarks(G),
  hitStop: G.hitStop || 0, kx: G.player.kx, kz: G.player.kz });

function walkableNear(nav, x, z) { const c = nearestWalkable(nav, x, z); return [cellX(nav, c), cellZ(nav, c)]; }

// ---- scenario: a pack of every type around a moving lamplighter with a sweeping beam; lights make Lit / Blazing ground
function scenario(seed, night) {
  const world = generateNight(seed, night, DATA.nights[night]);
  const nav = buildNav(world);
  const H = world.hearth;
  const r = makeRng(5000 + seed);
  const P0 = walkableNear(nav, H.x + 2, H.z + 6);
  // street lamps: only far ones lit (snuffers / surge Murk never reach them within the trace)
  const far = world.streetLamps.map((l, i) => [i, Math.hypot(l.x - P0[0], l.z - P0[1])]).filter(([, d]) => d > 45).sort((a, b) => a[1] - b[1]);
  const litLamps = far.slice(0, 3).map(([i]) => i);
  const goalLamp = litLamps[0];
  const lights = [];
  // two overlapping placed lights near the player (Blazing where their Lit cores overlap), one far connected ring
  const a = walkableNear(nav, P0[0] + 4, P0[1]), b = walkableNear(nav, P0[0] + 6, P0[1] + 1);
  lights.push([a[0], a[1], 3, 7, true], [b[0], b[1], 3, 7, true]);
  const c = walkableNear(nav, P0[0] - 12, P0[1] - 3); lights.push([c[0], c[1], 2, 8, true]);
  const spawns = [];
  const around = (rad) => { const ang = r() * Math.PI * 2; return walkableNear(nav, P0[0] + Math.sin(ang) * rad, P0[1] + Math.cos(ang) * rad); };
  for (let i = 0; i < 4; i++) { const p = around(r.range(5, 12)); spawns.push({ type: 'wisp', x: p[0], z: p[1], set: { rise: 1 } }); }
  for (let i = 0; i < 2; i++) { const p = around(r.range(3, 9)); spawns.push({ type: 'gloam', x: p[0], z: p[1], set: { rise: 1 } }); }
  for (let i = 0; i < 2; i++) { const p = around(r.range(6, 14)); spawns.push({ type: 'snuffer', x: p[0], z: p[1], set: {} }); }
  { const p = around(10); spawns.push({ type: 'lampEater', x: p[0], z: p[1], set: { rise: 1, hp: 900 } }); }   // under half: roars at once
  { const p = around(16); spawns.push({ type: 'wisp', x: p[0], z: p[1], set: { rise: 1 }, watch: true }); }
  { const p = around(15); spawns.push({ type: 'gloam', x: p[0], z: p[1], set: { rise: 1 }, watch: true }); }
  { const p = around(9); spawns.push({ type: 'gloam', x: p[0], z: p[1], set: { rise: 1, gutter: 2.5 } }); }
  { const p = around(12); spawns.push({ type: 'wisp', x: p[0], z: p[1], set: { rise: 0.3, pullUntil: 1.5, pullX: P0[0] + 3, pullZ: P0[1] - 2 } }); }
  { const p = around(13); spawns.push({ type: 'gloam', x: p[0], z: p[1], set: { rise: 1 }, goal: goalLamp }); }
  { const p = around(11); spawns.push({ type: 'wisp', x: p[0], z: p[1], set: { rise: 1, mirrorHitT: 0.5 } }); }
  const steps = 720, hz = 60, dt = 1 / hz;
  const path = [];
  for (let s = 0; s < steps; s++) {
    const t = (s + 1) * dt;
    path.push([P0[0] + Math.sin(t * 0.4) * 2.5, P0[1] + Math.cos(t * 0.4) * 2.5 - 2.5, Math.sin(t * 0.9), Math.cos(t * 0.9), Math.floor(t / 1.5) % 2 === 0]);
  }
  return { seed, night, rngSeed: 900 + seed, P0, oil: 45, stats0: computeStats([]), litLamps, lights, spawns, steps, hz, every: Number(process.env.EVERY || 10), path };
}

function setup(G, input) {
  for (const s of input.spawns) {
    const e = EN.spawnEnemy(G, s.type, s.x, s.z);
    Object.assign(e, s.set);
    if (s.watch) EN.startWatch(G, e, G.player);
    if (s.goal != null) { e.goal = G.world.streetLamps[s.goal]; e.surge = { t: 0 }; }
  }
}
function step(G, input, s) {
  const dt = 1 / input.hz, P = G.player, p = input.path[s];
  G.time += dt;
  P.x = p[0]; P.z = p[1];
  P.beam.ox = P.x; P.beam.oz = P.z; P.beam.dx = p[2]; P.beam.dz = p[3]; P.beam.on = p[4];
  G.lights[0].x = P.x; G.lights[0].z = P.z;
  EN.updateEnemies(G, dt);
  for (const b of G.pendingBursts) b.t -= dt;
  const ready = G.pendingBursts.filter((b) => b.t <= 0);
  G.pendingBursts = G.pendingBursts.filter((b) => b.t > 0);
  for (const b of ready) EN.doBurst(G, b);
}
function runScenario(input) {
  const G = buildG(input);
  setup(G, input);
  const snaps = [snapG(G)];
  for (let s = 0; s < input.steps; s++) {
    step(G, input, s);
    if ((s + 1) % input.every === 0) snaps.push({ ...snapG(G), watchers: EN.watcherCount(G) });
  }
  return { snaps, rngEnd: [G.rng(), G.fx.rng()] };
}

// ---- damage / kill / burst / clear / marks: an op list both sides interpret
function damageCase(seed) {
  const input = { seed, night: 0, rngSeed: 300 + seed, P0: [40, 40], oil: 60, stats0: computeStats([]), litLamps: [], lights: [], spawns: [], steps: 0, hz: 60, every: 1, path: [] };
  const ops = [
    ['spawn', 'wisp', 40, 45], ['spawn', 'gloam', 43, 41], ['spawn', 'snuffer', 38, 42], ['spawn', 'lampEater', 30, 30], ['spawn', 'gloam', 41, 44], ['spawn', 'wisp', 39, 47],
    ['time', 2],
    ['set', 0, { rise: 1, lvl: 0 }], ['dmg', 0, 5, 'beam'],
    ['set', 1, { rise: 1, lvl: 2 }], ['dmg', 1, 30, 'arc'], ['dmg', 1, 10, 'burn'],
    ['set', 2, { rise: 0.4 }], ['dmg', 2, 50, 'beam'],          // not risen: ignored
    ['set', 3, { rise: 1, lvl: 1 }], ['dmg', 3, 100, 'beam'],    // the boss, not Blazing
    ['set', 3, { lvl: 3 }], ['dmg', 3, 100, 'beam'],
    ['set', 4, { rise: 1, lvl: 3, lastBeam: '$beam' }], ['dmg', 4, 500, 'beam'],   // Blazing kill: a burst
    ['set', 0, { lvl: 3 }], ['dmg', 0, 1000, 'beam'],
    ['set', 5, { rise: 1, lvl: 1, scripted: true }], ['dmg', 5, 1000, 'beam'], // the taught cut: immune
    ['time', 2.5], ['dmg', 5, 10, 'beam'],
    ['set', 2, { rise: 1, lvl: 0 }],
    ['bursts'],
    ['mark', 7, 3, 4, 0.5], ['mark', 2, 5, 6, 0.25], ['mark', 7, 3, 4, 0.75],
    ['mul'],
    ['watch', 1], ['count'],
    ['clear', true], ['bursts'], ['clear', false],
  ];
  const G = buildG(input);
  const out = [];
  for (const op of ops) out.push(applyOp(G, op));
  return { input, ops, out, rngEnd: [G.rng(), G.fx.rng()] };
}
function applyOp(G, op) {
  const [k, a, b, c, d] = op;
  if (k === 'spawn') return snapEnemy(EN.spawnEnemy(G, a, b, c));
  if (k === 'time') { G.time = a; return null; }
  if (k === 'set') { const e = G.enemies[a]; for (const key of Object.keys(b)) e[key] = b[key] === '$beam' ? G.beam : b[key]; return null; }
  if (k === 'dmg') { EN.damageEnemy(G, G.enemies[a], b, c); return snapG(G); }
  if (k === 'bursts') { const ready = G.pendingBursts; G.pendingBursts = []; for (const bb of ready) EN.doBurst(G, bb); return snapG(G); }
  if (k === 'mark') { EN.markSnuff(G, a, b, c, d); return snapMarks(G); }
  if (k === 'mul') {
    const P = G.player, r = [EN.beamMul(G, null), EN.beamMul(G, P)];
    P.overT = G.time + 1; r.push(EN.beamMul(G, P)); P.overMul = 2; r.push(EN.beamMul(G, P)); P.shutBonusUntil = G.time + 1; r.push(EN.beamMul(G, P));
    P.overT = 0; r.push(EN.beamMul(G, P)); delete P.overT; delete P.overMul; delete P.shutBonusUntil;
    return r;
  }
  if (k === 'watch') { EN.startWatch(G, G.enemies[a], G.player); return snapEnemy(G.enemies[a]); }
  if (k === 'count') return EN.watcherCount(G);
  if (k === 'clear') { EN.clearEnemies(G, a); return snapG(G); }
  throw new Error('op ' + k);
}

// ---- surges: the anti-drag step, the gap, the whole warn / roll / finish cycle on a hand-built chain (no snuffers in the
// weights: snufferScale is run.js)
function surgeCase(seed, night) {
  const world = generateNight(seed, night, DATA.nights[night]);
  const nav = buildNav(world);
  const H = world.hearth;
  const byD = world.streetLamps.map((l, i) => [i, Math.hypot(l.x - H.x, l.z - H.z)]).sort((a, b) => a[1] - b[1]);
  const chainLamps = byD.slice(0, 6).map(([i]) => i);
  const P0 = (() => { const c = nearestWalkable(nav, H.x, H.z - 4); return [cellX(nav, c), cellZ(nav, c)]; })();
  const N = DATA.nights[night];
  const nightIn = { ...N, surges: { ...N.surges, weights: { wisp: 0.6, gloam: 0.4 } } };
  const input = { seed, night, rngSeed: 700 + seed, P0, oil: 60, stats0: computeStats([]), litLamps: chainLamps, lights: [], spawns: [], steps: 900, hz: 10, every: 30, path: [],
    chainLamps, cut: [0, 2, 1, 0, 3, 1], surgeNight: nightIn, nightTime0: 700 };
  const G = buildG(input);
  buildChain(G, input);
  G.phase = 'walk'; G.nightStats = { time: input.nightTime0 }; G.coopScale = 1;
  const S = new Surges();
  G.surge = S;
  const drag = [];
  for (const t of [0, 100, 719, 720, 839, 840, 1000, 1500, 5000]) drag.push(S.dragStep(t));
  S.reset(nightIn);
  const r0 = { drag, reset: snapSurge(S, G), quiet: S.quiet(G), warn: S.warnTime(G) };
  S.force(G);
  const snaps = [];
  for (let s = 0; s < input.steps; s++) {
    const dt = 1 / input.hz; G.time += dt; G.nightStats.time += dt;
    S.update(G, dt);
    if ((s + 1) % input.every === 0) snaps.push(snapSurgeFull(S, G));
  }
  return { input, r0, snaps, rngEnd: [G.rng(), G.fx.rng()] };
}
function buildChain(G, input) {
  const H = G.world.hearth;
  const nodes = [{ obj: H, kind: 'hearth', x: H.x, z: H.z, root: true, parent: -1 }];
  input.chainLamps.forEach((li, i) => {
    const l = G.world.streetLamps[li];
    l.cutValue = input.cut[i]; l.connected = true;
    nodes.push({ obj: l, kind: 'street', x: l.x, z: l.z, root: false, parent: i });   // a line: each hangs off the previous
  });
  const links = [];
  for (let i = 1; i < nodes.length; i++) links.push([nodes[i - 1], nodes[i], i % 3 !== 0]);
  const frontier = nodes.slice(1).reverse();
  G.chain = { nodes, links, frontier };
}
const snapSurge = (S, G) => ({ nextT: S.nextT, count: S.count, intensity: S.intensity, hush: S.hush, quietUntil: S.quietUntil, drag: S.drag, flickT: S.flickT });
function snapSurgeFull(S, G) {
  const c = S.cur;
  return clone({ ...snapSurge(S, G), lastFlicker: S.lastFlicker || null, marker: S.marker(),
    cur: c ? { phase: c.phase, t: c.t, warn: c.warn, ox: c.ox, oz: c.oz, dx: c.dx, dz: c.dz, len: c.len, front: c.front, alpha: c.alpha, n: c.n, foes: c.foes.length,
      target: { x: c.target.x, z: c.target.z, kind: c.target.kind, y: c.target.y ?? null } } : null,
    dips: G.chain.nodes.map((n) => n.obj.dipAt ?? -1), enemies: G.enemies.map(snapEnemy), stats: G.stats });
}

const cases = { scenarios: [], damage: [], surges: [] };
for (const [seed, night] of [[1, 0], [2, 1], [3, 2]]) {
  const input = scenario(seed, night);
  cases.scenarios.push({ input, ...runScenario(input) });
}
for (const seed of [1, 2]) cases.damage.push(damageCase(seed));
for (const [seed, night] of [[1, 0], [2, 1], [4, 2]]) cases.surges.push(surgeCase(seed, night));
const file = path.join(outDir, 'enemies.json');
writeFileSync(file, JSON.stringify(cases));
console.log(`trace enemies: ${cases.scenarios.length} scenarios, ${cases.damage.length} damage, ${cases.surges.length} surge cases -> ${path.relative(root, file)}`);
