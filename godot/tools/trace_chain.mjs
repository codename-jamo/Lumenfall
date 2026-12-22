// Parity trace for the chain + lamps rules (rules/chain.js, rules/lamps.js) -> godot/tests/traces/chain.json.
// Runs the WEB rules in Node on generated districts with a hand-built G (no other rules groups involved), relights
// street lamps, plants lamps, saves houses, cuts and mends the chain, and records every op plus snapshots of the chain,
// the lights and the lamps. tests/test_chain.gd replays the same ops through the Godot port and compares.
// Usage (repo root): node godot/tools/trace_chain.mjs
//
// Paths that reach other groups' code are kept off: no 'long' / 'arc' / 'furnace' / 'tripwire' lamps (cards.js
// lampNum, tinkerer.js), no ember relit by the chain (cards.js tlv) and no bar embers (relight with barDone preset or
// outside walk/stand). Planted lamps that burn out do call cards.js lv(O, 'salvage') (0 here, null from the stub).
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
const { buildNav } = await web('rules/nav.js');
const { computeStats } = await web('rules/cards.js');
const CH = await web('rules/chain.js');
const LA = await web('rules/lamps.js');

const noop = () => undefined;
const sink = (fields = {}) => new Proxy(fields, { get: (t, k) => (k in t ? t[k] : noop) });
const fnv = (arr) => { let h = 2166136261; for (let i = 0; i < arr.length; i++) { h ^= arr[i]; h = Math.imul(h, 16777619); } return h >>> 0; };

function makeFx() {
  const r = makeRng(777);
  return sink({
    rng: r, glow: sink(), smoke: sink(), halos: sink(), lines: sink(), rays: sink(),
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

// the same hand-built G in tests/test_chain.gd (_make_g)
function makeG(seed, night, phase, stats0) {
  const world = generateNight(seed, night, DATA.nights[night]);
  buildNav(world);
  world.glass = { setAttr: noop };
  const H = world.hearth;
  const player = { id: 0, x: H.x, z: H.z - 3, litR: 3, glowR: 5, state: 'walk', alive: true, lamps: 1, beam: { on: false, ox: 0, oz: 0, dx: 0, dz: 1, range: 15, cos: 0.96 } };
  const G = {
    time: 0, phase, night, world, stats0, player, players: [player], beam: player.beam,
    lamps: [], lights: [], pickups: [], enemies: [], chain: CH.makeChain(),
    stats: { lampsRelit: 0, lampsPlanted: 0 }, nightStats: { time: 0 }, emitted: [],
    fx: makeFx(), ui: sink({ hintShown: new Set() }), audio: sink(), view: { addLamp: noop, removeLamp: noop, uploadLights: noop },
  };
  G.withCtx = (P, fn) => fn();
  G.emit = (name, data) => { G.emitted.push({ name, data: { ...data } }); };
  return G;
}

function keyOf(G, o) {
  const W = G.world;
  if (o === W.hearth) return 'H';
  if (o === W.beacon) return 'B';
  if (W.streetLamps.includes(o)) return 's' + o.id;
  if (W.houses.includes(o)) return 'h' + o.id;
  if (o.kind === 'planted') return 'p' + o.uid;
  return '?';
}
const pick = (o, keys) => { const r = {}; for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; };
const LAMPF = ['lit', 'gutterT', 'joined', 'connected', 'ember', 'dimOnly', 'cutValue', 'looped', 'exposed', 'waveAt', 'flareAt', 'dipAt', 'emberHopN', 'barDone'];

function snapshot(G) {
  const ch = G.chain, W = G.world, k = (o) => keyOf(G, o);
  const probes = { powered: [], reclaimed: [], flare: [], gscale: [] };
  const H = W.hearth;
  for (let i = 0; i < 40; i++) {
    const x = H.x + ((i * 37.3) % 90) - 45, z = H.z + ((i * 53.9) % 110) - 10;
    probes.powered.push(CH.poweredAt(G, x, z));
    probes.reclaimed.push(CH.reclaimedAt(G, x, z));
  }
  for (const l of [...W.streetLamps, ...G.lamps]) { probes.flare.push(CH.flareOf(G, l)); probes.gscale.push(LA.gutterScale(G, l, l.x)); }
  return {
    time: G.time,
    chain: {
      sig: ch.sig, reclaimT: ch.reclaimT, reclaimed: ch.reclaimed, blockFrac: ch.blockFrac, hearthScale: ch.hearthScale,
      connectedCount: ch.connectedCount, cutCount: ch.cutCount, changed: ch.changed, bridges: ch.bridges, looped: ch.looped,
      exposedCount: ch.exposedCount, lastRelink: ch.lastRelink, lastCut: ch.lastCut,
      nodes: ch.nodes.map((n) => pick(n, ['kind', 'key', 'r', 'root', 'connected', 'parent', 'depth', 'exposed', 'looped'])),
      edges: ch.edges, links: ch.links.map((L) => [L[0].key, L[1].key, L[2], L[3], L[4]]),
      frontier: ch.frontier.map((n) => n.key), roots: ch.roots.map((n) => n.key),
      events: ch.events.map((e) => ({ t: e.t, kind: e.kind, key: k(e.obj), x: e.x, z: e.z, y: e.y, hop: e.hop })),
      cellsHash: ch.reclaimedCells ? fnv(ch.reclaimedCells) : 0,
    },
    street: W.streetLamps.map((l) => pick(l, LAMPF)),
    lamps: G.lamps.map((l) => pick(l, [...LAMPF, 'uid', 'type', 'x', 'z', 't', 'litR', 'dimR', 'gutter', 'zapT', 'ringT', 'lit2', 'spin', 'beamLit'])),
    houses: W.houses.map((h) => pick(h, ['state', 'anchor', 'connected', 'looped', 'exposed', 'cutValue', 'waveAt', 'flareAt', 'dipAt'])),
    hearth: pick(H, ['connected', 'looped', 'exposed']),
    beacon: pick(W.beacon, ['connected', 'looped', 'exposed', 'progress']),
    lights: G.lights.map((s) => ({ ...pick(s, ['x', 'z', 'lit', 'dim', 'player', 'kind', 'connected', 'down']), ref: k(s.ref) === '?' ? 'P' : k(s.ref) })),
    pickups: G.pickups, stats: G.stats, nightStats: G.nightStats, emitted: G.emitted, lampUid: G.lampUid,
    puffRings: G.puffRings || [], player: pick(G.player, ['x', 'z', 'lamps']),
    probes, fxProbe: G.fx.rng(),
  };
}

// one op, applied the same way in tests/test_chain.gd (_apply)
function apply(G, op, snaps) {
  const W = G.world;
  switch (op[0]) {
    case 'step': {
      const dt = op[1], view = !!op[2];
      G.time += dt; G.nightStats.time += dt;
      CH.updateChain(G, dt, view);
      LA.buildLights(G);
      LA.updateLamps(G, dt, view);
      LA.updatePickups(G, dt, view);
      CH.updateCascade(G);
      break;
    }
    case 'relight': LA.relightStreetLamp(G, W.streetLamps[op[1]]); break;
    case 'snuff': LA.snuffStreetLamp(G, W.streetLamps[op[1]], op[2]); break;
    case 'emberRelight': LA.emberRelight(G, W.streetLamps[op[1]], G.time + op[2]); break;
    case 'restore': LA.restoreStreetLamp(G, W.streetLamps[op[1]]); break;
    case 'plant': LA.plantLamp(G, op[1], op[2], op[3], op[4] || 0); break;
    case 'remove': LA.removeLamp(G, G.lamps[op[1]], op[2]); break;
    case 'springFx': LA.springPuffFx(G, G.lamps[op[1]]); break;
    case 'save': W.houses[op[1]].state = 'saved'; break;
    case 'beacon': W.beacon.progress = op[1]; break;
    case 'ntime': G.nightStats.time = op[1]; break;
    case 'player': G.player.x = op[1]; G.player.z = op[2]; break;
    case 'barDone': for (const l of W.streetLamps) l.barDone = true; break;
    case 'snap': snaps.push(snapshot(G)); break;
    default: throw new Error('op ' + op[0]);
  }
}

function runCase(seed, phase, pattern) {
  const night = (seed - 1) % DATA.nights.length;
  const stats0 = computeStats([]);
  const G = makeG(seed, night, phase, stats0);
  const W = G.world, H = W.hearth, rng = makeRng(9000 + seed * 7 + pattern.length);
  const ops = [], snaps = [];
  const run = (op) => { ops.push(op); apply(G, op, snaps); };
  const steps = (n, dt = 0.1, snapEvery = 0) => { for (let i = 0; i < n; i++) { run(['step', dt]); if (snapEvery && (i + 1) % snapEvery === 0) run(['snap']); } };
  const byDist = W.streetLamps.map((l, i) => [i, Math.hypot(l.x - H.x, l.z - H.z)]).sort((a, b) => a[1] - b[1]).map((p) => p[0]);
  const maxCut = () => { let bi = -1, bv = 0; for (const [i, l] of W.streetLamps.entries()) if (l.lit && (l.cutValue || 0) > bv) { bv = l.cutValue; bi = i; } return bi; };
  const plantNear = (types) => {
    for (const type of types) {
      const fr = G.chain.frontier;
      if (!fr.length) return;
      const nd = fr[Math.floor(rng() * Math.min(4, fr.length))], a = rng() * Math.PI * 2, d = rng.range(5, 9);
      run(['plant', +(nd.x + Math.cos(a) * d).toFixed(3), +(nd.z + Math.sin(a) * d).toFixed(3), type, 0]);
    }
  };
  if (phase === 'walk') run(['barDone']);
  run(['snap']);
  if (pattern === 'grow' || pattern === 'walk') {
    const K = Math.min(18, byDist.length);
    for (let i = 0; i < K; i++) { run(['relight', byDist[i]]); if (i % 4 === 3) { run(['step', 0.1]); run(['snap']); } }
    steps(3, 0.1, 3);
    plantNear(['lamp', 'bell', 'mirror', 'spring', 'lamp']);
    steps(2, 0.1, 2);
    // save the two houses nearest the Hearth: they anchor when the chain reaches them
    const hs = W.houses.map((h, i) => [i, Math.hypot(h.lightX - H.x, h.lightZ - H.z)]).sort((a, b) => a[1] - b[1]).slice(0, 3);
    for (const [i] of hs) run(['save', i]);
    run(['beacon', 0.35]);
    steps(2, 0.1, 2);
    // cut: snuff the light whose loss cuts off the most, watch the dip wave and the guttering, then mend it
    for (let rep = 0; rep < 2; rep++) {
      const c = maxCut();
      if (c < 0) break;
      run(['snuff', c, false]);
      steps(12, 0.1, 4);
      run(['relight', c]);
      steps(12, 0.05, 4);
    }
    if (G.lamps.length > 1) { run(['remove', 1, 'snuffed']); steps(2, 0.1, 2); }
    run(['step', 0.1, true]); run(['snap']);   // a co-op client's view rebuild
    run(['ntime', 400]);   // the Hearth burns low
    steps(4, 0.25, 2);
    const sp = G.lamps.findIndex((l) => l.type === 'spring');
    if (sp >= 0) { run(['springFx', sp]); run(['snap']); }
  } else if (pattern === 'burn') {
    const K = Math.min(14, byDist.length);
    for (let i = 0; i < K; i++) run(['relight', byDist[i]]);
    steps(2, 0.1, 2);
    plantNear(['lamp', 'lamp', 'bell']);
    steps(2, 0.1, 2);
    const c = maxCut();
    if (c >= 0) run(['snuff', c, false]);
    steps(Math.ceil((DATA.chain.gutterTime + 2) / 0.5), 0.5, 6);   // past gutterTime: embers, burned-out lamps, charges
    run(['snap']);
    if (G.pickups.length) { run(['player', G.pickups[0].x, G.pickups[0].z]); steps(2, 0.1, 1); }
    const em = W.streetLamps.findIndex((l) => l.ember);
    if (em >= 0) { run(['emberRelight', em, 0.3]); steps(8, 0.05, 4); run(['restore', em]); steps(2, 0.1, 2); }
    if (c >= 0) { run(['relight', c]); steps(10, 0.05, 5); }
  }
  return { seed, night, phase, pattern, stats0, ops, snaps };
}

const cases = [];
for (const seed of [1, 2, 3, 4, 5, 6]) {
  cases.push(runCase(seed, 'bossIntro', 'grow'));
  cases.push(runCase(seed, 'dawnT', 'burn'));
  if (seed <= 3) cases.push(runCase(seed, 'walk', 'walk'));
}
const file = path.join(outDir, 'chain.json');
writeFileSync(file, JSON.stringify(cases));
console.log(`trace chain: ${cases.length} cases, ${cases.reduce((a, c) => a + c.snaps.length, 0)} snapshots, ${cases.reduce((a, c) => a + c.ops.length, 0)} ops -> ${path.relative(root, file)}`);
