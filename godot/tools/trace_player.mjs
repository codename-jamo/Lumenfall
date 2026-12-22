// Unit parity traces for rules/player.js and rules/run.js: the parts that only need world, nav and light (no other M2
// group's code). Writes godot/tests/traces/player.json; tests/test_player.gd replays the same inputs in Godot.
// Usage (repo root): node godot/tools/trace_player.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const web = (p) => import(pathToFileURL(path.join(root, 'probe/web/src', p)).href);
const outDir = path.join(root, 'godot/tests/traces');
mkdirSync(outDir, { recursive: true });

// as trace.mjs (importing it would run its suites): functions dropped, a repeated object -> "<ref>", +-Infinity -> "<inf>"
function serialize(v, seen = new Set()) {
  if (typeof v === 'number') return v === Infinity ? '<inf>' : v === -Infinity ? '<-inf>' : v;
  if (v === null || typeof v !== 'object') return typeof v === 'function' || v === undefined ? undefined : v;
  if (seen.has(v)) return '<ref>';
  seen.add(v);
  if (Array.isArray(v)) return v.map((x) => { const s = serialize(x, seen); return s === undefined ? null : s; });
  const o = {};
  for (const k of Object.keys(v)) { const s = serialize(v[k], seen); if (s !== undefined) o[k] = s; }
  return o;
}

const { DATA } = await web('core/data.js');
const { makeRng } = await web('core/math.js');
const { generateNight } = await web('rules/world.js');
const { buildNav } = await web('rules/nav.js');
const { computeStats } = await web('rules/cards.js');
const PL = await web('rules/player.js');
const RN = await web('rules/run.js');

// the headless fx of sim.mjs (every G.fx.rng draw, no drawing)
function makeFx() {
  const r = makeRng(777), noop = () => undefined;
  return {
    rng: r, addShake: noop, groundArc: noop,
    ember(x, y, z, dirx = 0, diry = 0, dirz = 0, spread = 1.5, hot = false) {
      r.range(-spread, spread); r.range(0, spread * 1.2); r.range(-spread, spread); r.range(0.35, 0.8); if (!hot) r.range(0.45, 0.7); r.range(0.06, 0.12);
    },
    sparks(x, y, z, n, hot = false, speed = 4) { for (let i = 0; i < n; i++) { r(); r.range(-0.3, 1); r.range(0.4, 1); r.range(0.4, 1); this.ember(0, 0, 0, 0, 0, 0, 0.4, hot); } },
    burst() { for (let i = 0; i < 40; i++) { r(); r.range(3, 9); r.range(-0.3, 0.6); r.range(1, 6); r.range(0.3, 0.7); r.range(0.12, 0.25); } },
  };
}
const sink = () => new Proxy({}, { get: () => () => undefined });

const stats0 = computeStats([]);
const out = { stats0: serialize(stats0), makePlayer: serialize(PL.makePlayer()), KEEP: PL.KEEP };

// glowRadii
out.glow = [-5, 0, 0.5, 10, 37.3, 100, 150, 250, 400].map((oil) => [oil, PL.glowRadii({ oil }, stats0)]);

// relightCost / relitLamp / relightCostFor
const gs = [{ stats0: null }, { stats0: {} }, { stats0: { relightCost: 3 } }, { stats0: { relightCost: 7, relitCost: 2 } }, { stats0: { relightCost: 1, relitCost: 4, relitSpeed: 2 } }, { stats0: { relitCost: null } }];
const ls = [null, {}, { barDone: false }, { barDone: true }];
out.relight = { gs, ls, res: gs.map((G) => ls.map((l) => [PL.relightCost(G), PL.relitLamp(G, l), PL.relightCostFor(G, l)])) };

// draftSize, snufferScale
out.draft = [[0, 0], [0, 5], [1, 5], [2, 5], [4, 5], [5, 5], [3, 7], [7, 7]].map(([saved, houses]) => {
  const G = { nightStats: { saved, houses } };
  return { saved, houses, r: RN.draftSize(G) };
});
out.snuffer = [];
for (const night of [0, 1, 2, 3]) for (const phase of ['walk', 'stand']) for (const phaseT of [0, 10, 45, 90, 200, 600])
  out.snuffer.push([night, phase, phaseT, RN.snufferScale({ night, phase, phaseT })]);

// teamScales
out.team = [];
for (const n of [0, 1, 2, 3, 4]) for (const prev of [undefined, 1, 1.8]) {
  const G = { players: n ? Array.from({ length: n }, (_, i) => ({ id: i })) : undefined, enemies: [{ type: 'lampEater', hp: 900, maxHp: 1000 }, { type: 'wisp', hp: 5, maxHp: 5 }, { type: 'lampEater', dead: true, hp: 1, maxHp: 1000 }] };
  if (prev !== undefined) G.bossHp = prev;
  RN.teamScales(G);
  out.team.push({ n, prev: prev ?? null, coopScale: G.coopScale, murkHp: G.murkHp, bossHp: G.bossHp, enemies: G.enemies });
}

// per district: movePlayer, connectedLevel, connectWhy / wouldConnect, depthOf, spotByPath
out.worlds = [];
for (const seed of [1, 2, 3]) {
  const night = (seed - 1) % DATA.nights.length;
  const world = generateNight(seed, night, DATA.nights[night]);
  buildNav(world);
  const rng = makeRng(5000 + seed), E = world.E, H = world.hearth;
  const W = { seed, night };

  // movePlayer: scripted input from rng, written out so Godot replays the same input
  const P = PL.makePlayer();
  P.stats0 = stats0; P.x = H.x + 1.5; P.z = H.z + 4.2; P.kx = 2; P.kz = -1;
  const G = { world, stats0, audio: {} };
  const steps = [], snaps = [];
  let inp = { moveX: 0, moveY: 1, lookX: 0, lookY: 0, sprint: false, jump: false };
  for (let k = 0; k < 900; k++) {
    if (k % 30 === 0) inp = { moveX: rng() < 0.3 ? rng.range(-1.2, 1.2) : 0, moveY: rng() < 0.8 ? rng.range(-0.5, 1.2) : 0, lookX: 0, lookY: 0, sprint: rng() < 0.4, jump: false };
    const step = { ...inp, lookX: rng() < 0.2 ? rng.range(-0.08, 0.08) : 0, lookY: rng() < 0.1 ? rng.range(-0.05, 0.05) : 0, jump: rng() < 0.01 };
    const mul = k % 200 < 20 ? 0.4 : 1;
    P.beamOn = (k % 150) < 40;
    if (k === 300) P.state = 'down';
    if (k === 360) P.state = 'up';
    PL.movePlayer(G, P, 1 / 60, step, mul);
    steps.push([step.moveX, step.moveY, step.lookX, step.lookY, step.sprint, step.jump, mul, P.beamOn, P.state]);
    if (k % 15 === 14) snaps.push({ x: P.x, z: P.z, yaw: P.yaw, pitch: P.pitch, vx: P.vx, vz: P.vz, kx: P.kx, kz: P.kz, y: P.y, vy: P.vy, moving: P.moving, bob: P.bob, sprint: P.sprint });
  }
  W.move = { start: [H.x + 1.5, H.z + 4.2], steps, snaps };

  // connectedLevel on random lights
  const lights = [];
  for (let i = 0; i < 30; i++) lights.push({ x: rng.range(5, E - 5), z: rng.range(5, E - 5), lit: rng() < 0.1 ? 0 : rng.range(2, 6), dim: rng.range(5, 9), player: i < 2, connected: rng() < 0.7 });
  const Gl = { lights };
  W.lights = lights;
  W.cl = [];
  for (let k = 0; k < 300; k++) { const x = rng.range(0, E), z = rng.range(0, E), c = PL.connectedLevel(Gl, x, z); W.cl.push([x, z, c.level, c.any, c.cut]); }

  // connectWhy / wouldConnect on random chain nodes
  const nodes = [];
  for (let i = 0; i < 25; i++) nodes.push({ x: rng.range(5, E - 5), z: rng.range(5, E - 5), r: rng.range(3, 8), connected: rng() < 0.75 });
  const Gc = { world, chain: { nodes }, stats0 };
  W.nodes = nodes;
  W.cw = [];
  for (let k = 0; k < 300; k++) {
    const x = rng.range(0, E), z = rng.range(0, E), r = rng.range(1, 9);
    W.cw.push([x, z, r, PL.connectWhy(Gc, x, z, r), PL.wouldConnect(Gc, x, z), PL.wouldConnect(Gc, x, z, 'lamp', r)]);
  }

  // depthOf
  W.depth = [];
  for (let k = 0; k < 40; k++) { const x = rng.range(0, E), z = rng.range(0, E); W.depth.push([x, z, RN.depthOf({ world, player: { x, z } }), RN.depthOf({ world }, { x, z })]); }

  // spotByPath (no notReclaimed: that needs chain.js)
  const players = [{ x: H.x + 1, z: H.z + 6, state: 'up', glowR: 6 }, { x: rng.range(10, E - 10), z: rng.range(10, E - 10), state: 'out', glowR: 6 }];
  const Gs = { world, time: 3.5, rng: makeRng(77 + seed), players, player: players[0], lights: lights.map((l) => ({ ...l, player: false })) };
  W.spotPlayers = players;
  W.spots = [];
  for (let k = 0; k < 30; k++) {
    const x = k % 2 ? world.beacon.x : rng.range(5, E - 5), z = k % 2 ? world.beacon.z : rng.range(5, E - 5);
    const minD = [9, 13, 4][k % 3], maxD = [20, 24, 30][k % 3], opts = k % 4 === 0 ? { minFromPlayer: 10 } : {};
    W.spots.push([x, z, minD, maxD, opts, RN.spotByPath(Gs, x, z, minD, maxD, opts)]);
  }
  W.spotRngAfter = Gs.rng();
  out.worlds.push(W);
}

// hurtPlayer (oil stays above 0: no Second Wind, which needs cards.js) and revivePlayer
out.hurt = [];
for (const remote of [false, true]) {
  const P = PL.makePlayer(); P.stats0 = stats0; P.x = 20; P.z = 30; P.vx = 1.5; P.oil = 80;
  const sent = [];
  if (remote) { P.remote = true; P.send = (m) => sent.push(m); }
  const G = { phase: 'walk', god: false, fx: makeFx(), ui: sink(), audio: sink(), stats: { damageTaken: 0 }, player: P, local: remote ? null : P, stats0 };
  const log = [];
  for (const [amt, fx, fz, src, dt] of [[7, 22, 31, 'wisp', 0], [5, 20, 30, null, 0], [12.4, 18, 33, 'gloam', 1], [3, 25, 25, 'wisp', 2]]) {
    P.invuln -= dt;
    PL.hurtPlayer(G, amt, fx, fz, src);
    log.push({ oil: P.oil, invuln: P.invuln, hurtT: P.hurtT, kx: P.kx, kz: P.kz, glowR: P.glowR, litR: P.litR });
  }
  P.state = 'down'; P.alive = false; P.oil = 10;
  PL.revivePlayer(G, P, 40);
  out.hurt.push({ remote, log, sent, stats: G.stats, fxNext: G.fx.rng(), revived: { state: P.state, alive: P.alive, oil: P.oil, invuln: P.invuln, glowR: P.glowR, litR: P.litR } });
}

const file = path.join(outDir, 'player.json');
writeFileSync(file, JSON.stringify(serialize(out)));
console.log(`trace player -> ${path.relative(root, file)}`);
