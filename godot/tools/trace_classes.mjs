// Parity trace for the class abilities (rules/classes/*.js): runs the WEB rules in plain Node on hand-built scenarios
// over real districts and writes godot/tests/traces/classes.json. tests/test_classes.gd rebuilds every scenario from
// the same spec and runs the Godot port (rules/classes/*.gd).
// Usage (repo root): node godot/tools/trace_classes.mjs
// A scenario spec S is plain JSON: lists (lights, lamps, enemies, players, flares, decoys, traps, splices, sanct, bells,
// nodes) whose string fields "$<list>:<i>" (or "$street:<i>") are references, resolved after the copy. Cases of kind
// "cards" need rules/cards (another group's port): the Godot test runs them only once Cards is ported.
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
const T = await web('rules/classes/tinkerer.js');
const I = await web('rules/classes/index.js');
const AW = await web('rules/classes/arcwright.js');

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

const noop = () => undefined;
const sink = (fields = {}) => new Proxy(fields, { get: (t, k) => (k in t ? t[k] : noop) });
// view/fx.js's draws on the effects stream (same as tools/sim.mjs and sim/sinks.gd Fx)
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

const LISTS = ['lights', 'lamps', 'enemies', 'players', 'flares', 'decoys', 'traps', 'splices', 'sanct', 'bells'];
const REFS = new Set(['goal', 'goalOrig', 'pinOwner', 'a', 'b', 'obj', 'wireTo', 'lastBeam']);
const worldOf = (S) => generateNight(S.seed, S.night, DATA.nights[S.night]);

function makeG(S) {
  const world = worldOf(S), log = [];
  (S.street || []).forEach((st, i) => { const l = world.streetLamps[i]; l.lit = st[0]; if (st[1] === null) delete l.connected; else l.connected = st[1]; });
  const G = { world, time: S.time, phase: S.phase || 'walk', stats: {}, chain: { nodes: structuredClone(S.nodes || []) } };
  for (const k of LISTS) if (S[k]) G[k] = structuredClone(S[k]);
  G.player = (G.players && G.players[0]) || structuredClone(S.player);
  const res = (v) => { const [k, i] = v.slice(1).split(':'); return k === 'street' ? world.streetLamps[+i] : G[k][+i]; };
  for (const k of [...LISTS, 'nodes']) for (const o of (k === 'nodes' ? G.chain.nodes : G[k] || [])) {
    for (const f of Object.keys(o)) if (typeof o[f] === 'string' && o[f][0] === '$') o[f] = res(o[f]);
  }
  G.fx = makeFx();
  G.audio = sink({ playAt: (...a) => log.push(['playAt', ...a]) });
  G.ui = sink({ hintShown: new Set(), toast: (...a) => log.push(['toast', ...a]), caption: (...a) => log.push(['caption', ...a]),
    hint: (...a) => log.push(['hint', ...a]), flash: (...a) => log.push(['flash', ...a]) });
  G.damageEnemy = (e, a, s) => { log.push(['dmg', e.id, a, s]); };
  G.withCtx = (P, fn) => fn();
  return { G, log };
}
function refName(G, o) {
  if (o === null || o === undefined) return null;
  for (const k of LISTS) { const i = (G[k] || []).indexOf(o); if (i >= 0) return `${k}:${i}`; }
  const i = G.world.streetLamps.indexOf(o);
  return i >= 0 ? `street:${i}` : '?';
}
const flat = (G, o) => { const r = {}; for (const [k, v] of Object.entries(o)) r[k] = REFS.has(k) ? refName(G, v) : v; return r; };
function proj(G) {
  const out = { time: G.time, stats: G.stats };
  for (const k of LISTS) if (G[k]) out[k] = G[k].map((o) => flat(G, o));
  return serialize(out);
}

// ---- scenario builders
function base(seed) {
  const night = (seed - 1) % DATA.nights.length;
  const world = worldOf({ seed, night });
  return { seed, night, world, E: world.E, rng: makeRng(7100 + seed) };
}
function mkLights(rng, E, n, near = null) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = near ? near[i % near.length] : null;
    out.push({ x: c ? c.x + rng.range(-3, 3) : rng.range(5, E - 5), z: c ? c.z + rng.range(-3, 3) : rng.range(5, E - 5),
      lit: rng() < 0.15 ? 0 : rng.range(1.5, 6), dim: 7, player: rng() < 0.1, connected: rng() < 0.5, kind: rng() < 0.3 ? 'flare' : 'lamp' });
  }
  return out;
}
function mkStreet(rng, world) { return world.streetLamps.map(() => { const r = rng(); return [rng() < 0.7, r < 0.45 ? false : r < 0.8 ? true : null]; }); }
function mkLamps(rng, world, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = world.streetLamps[Math.floor(rng() * world.streetLamps.length)];
    out.push({ id: 50 + i, x: s.x + rng.range(-7, 7), z: s.z + rng.range(-7, 7), lit: rng() < 0.8, connected: rng() < 0.5 ? false : true,
      type: rng() < 0.4 ? 'tripwire' : 'lamp', owner: rng() < 0.6 ? 0 : 1, wireLv: 1 + Math.floor(rng() * 3), kind: 'planted' });
  }
  for (let i = 0; i < n; i++) if (rng() < 0.5) out[i].wireTo = `$lamps:${Math.floor(rng() * n)}`;
  return out;
}
function mkNodes(rng, world, street, lamps, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = rng();
    if (r < 0.4) { const j = Math.floor(rng() * world.streetLamps.length), s = world.streetLamps[j]; out.push({ x: s.x, z: s.z, connected: rng() < 0.6, kind: 'street', obj: `$street:${j}` }); }
    else if (r < 0.7) { const j = Math.floor(rng() * lamps.length); out.push({ x: lamps[j].x, z: lamps[j].z, connected: rng() < 0.6, kind: 'lamp', obj: `$lamps:${j}` }); }
    else out.push({ x: rng.range(5, world.E - 5), z: rng.range(5, world.E - 5), connected: rng() < 0.7, kind: rng() < 0.3 ? 'beacon' : 'hearth', obj: null });
  }
  return out;
}
const mkPlayer = (rng, x, z, extra = {}) => ({ id: 0, x, z, yaw: rng.range(-Math.PI, Math.PI), pitch: rng.range(-0.5, 0.05), oil: 80, state: 'up', alive: true,
  lamps: 0, lampType: 'lamp', cd: {}, gcd: 0, heat: 0, lock: 0, beamOn: true, beam: { on: true, ox: x, oz: z, dx: 0, dz: 1, range: 15, cos: 0.96 },
  stats0: { maxOil: 100 }, cards: [], ...extra });
function mkEnemy(rng, id, x, z, extra = {}) {
  const types = ['murk', 'gloam', 'watcher', 'snuffer', 'lampEater'];
  return { id, type: types[Math.floor(rng() * 4)], x, z, dead: false, rise: 1, D: { radius: rng.range(0.3, 0.8), mass: rng.range(1, 3) },
    state: ['approach', 'watch', 'scatter', 'tell', 'windup', 'lunge', 'retreat'][Math.floor(rng() * 7)], t: 5, cd: rng() < 0.5 ? 0 : rng.range(0, 2),
    px: 0, pz: 0, vx: 0.3, vz: -0.2, surge: false, ...extra };
}

// ---- cases
function pureCase(seed) {
  const { night, world, E, rng } = base(seed);
  const segs = [];
  for (let k = 0; k < 60; k++) {
    const ax = rng.range(0, 40), az = rng.range(0, 40), bx = k % 10 === 0 ? ax : rng.range(0, 40), bz = k % 10 === 0 ? az : rng.range(0, 40), x = rng.range(-5, 45), z = rng.range(-5, 45);
    segs.push([x, z, ax, az, bx, bz, T.segDist(x, z, ax, az, bx, bz)]);
  }
  const aims = [];
  const G0 = { world };
  for (let k = 0; k < 40; k++) {
    const P = { x: rng.range(5, E - 5), z: rng.range(5, E - 5), yaw: rng.range(-Math.PI, Math.PI), pitch: rng.range(-0.7, 0.1) }, range = rng.range(4, 14);
    aims.push([P.x, P.z, P.yaw, P.pitch, range, ...I.aimPoint(G0, P, range)]);
  }
  const lights = mkLights(rng, E, 30);
  const powers = [];
  for (let k = 0; k < 120; k++) { const c = lights[k % 30], x = c.x + rng.range(-5, 5), z = c.z + rng.range(-5, 5); powers.push([x, z, T.trapPower({ lights }, x, z)]); }
  const decoys = [];
  for (let k = 0; k < 6; k++) decoys.push({ id: k + 1, x: rng.range(5, E - 5), z: rng.range(5, E - 5), lit: rng() < 0.75 });
  const near = [];
  for (let k = 0; k < 40; k++) { const x = rng.range(5, E - 5), z = rng.range(5, E - 5), R = rng.range(3, 40); const d = T.nearestDecoy({ decoys }, x, z, R); near.push([x, z, R, d ? d.id : null]); }
  // splices: cut-off lights, anchors on the chain, extra links, wire partners
  const S = { seed, night, time: 30, street: mkStreet(rng, world) };
  S.lamps = mkLamps(rng, world, 14);
  S.nodes = mkNodes(rng, world, S.street, S.lamps, 40);
  S.splices = [{ id: 1, a: '$street:0', b: '$lamps:1' }, { id: 2, a: '$lamps:2', b: '$street:3' }];
  const { G } = makeG(S);
  const tq = [];
  for (let k = 0; k < 40; k++) {
    const s = G.world.streetLamps[Math.floor(rng() * G.world.streetLamps.length)];
    const P = { x: s.x + rng.range(-6, 6), z: s.z + rng.range(-6, 6), yaw: rng.range(-Math.PI, Math.PI) }, R = rng.range(5, 16);
    const tg = T.spliceTarget(G, P, R), an = tg ? T.spliceAnchor(G, tg, R) : null;
    tq.push({ P, R, target: tg ? { kind: tg.kind, obj: refName(G, tg.obj), x: tg.x, z: tg.z } : null, anchor: an ? G.chain.nodes.indexOf(an) : -1 });
  }
  const links = T.extraLinks(G).map(([a, b]) => [refName(G, a), refName(G, b)]);
  const partners = G.lamps.map((l) => refName(G, T.wirePartner(G, l)));
  return { kind: 'pure', seed, night, segs, aims, lights, powers, decoys, near, S, tq, links, partners };
}

function tinkerSpec(seed) {
  const { night, world, E, rng } = base(seed);
  const S = { seed, night, time: 20, street: mkStreet(rng, world) };
  S.lamps = mkLamps(rng, world, 10);
  S.players = [mkPlayer(rng, E / 2, E / 2)];
  S.traps = [];
  for (let i = 0; i < 5; i++) {
    const s = world.streetLamps[Math.floor(rng() * world.streetLamps.length)];
    S.traps.push({ id: i + 1, x: s.x + rng.range(-2, 2), z: s.z + rng.range(-2, 2), owner: 0, l: 1 + Math.floor(rng() * 3), until: 20 + rng.range(2, 18), power: rng() < 0.5 ? 0 : 1, t0: 10 });
  }
  S.lights = mkLights(rng, E, 24, S.traps);
  S.flares = [{ id: 1, x: S.traps[0].x, z: S.traps[0].z, until: 26, owner: 0, lit: true, kind: 'flare', t0: 18 }];
  S.enemies = [];
  let id = 1;
  // blocked from springing: right on a trap but rising, pinned, the Lamp-Eater or dead
  for (const tr of S.traps) {
    S.enemies.push(mkEnemy(rng, id++, tr.x + 0.1, tr.z, { rise: 0.5 }));
    S.enemies.push(mkEnemy(rng, id++, tr.x, tr.z - 0.1, { pinUntil: 1000 }));
    S.enemies.push(mkEnemy(rng, id++, tr.x - 0.1, tr.z, { type: 'lampEater' }));
    S.enemies.push(mkEnemy(rng, id++, tr.x, tr.z + 0.1, { dead: true }));
  }
  const farFromTraps = (x, z) => S.traps.every((t) => (t.x - x) ** 2 + (t.z - z) ** 2 > 9);
  // surge Murk with a goal (some near the decoys), and Murk that walk across the splices
  S.decoys = [];
  for (let i = 0; i < 2; i++) {
    const s = world.streetLamps[Math.floor(rng() * world.streetLamps.length)];
    S.decoys.push({ id: i + 1, kind: 'decoy', lit: true, x: s.x + rng.range(-4, 4), z: s.z + rng.range(-4, 4), owner: 0, l: 1, hold: 1e6, p: 0, t0: 12 });
  }
  S.splices = [];
  for (let i = 0; i < 4; i++) {
    const ai = Math.floor(rng() * world.streetLamps.length), bi = i === 3 ? 0 : Math.floor(rng() * S.lamps.length);
    const a = world.streetLamps[ai], b = i === 3 ? S.flares[0] : S.lamps[bi];
    S.splices.push({ id: i + 1, a: `$street:${ai}`, aKind: 'street', b: i === 3 ? '$flares:0' : `$lamps:${bi}`, bKind: i === 3 ? 'flare' : 'lamp', owner: 0, l3: i !== 1,
      ax: a.x, az: a.z, ay: 3.4, bx: b.x, bz: b.z, by: 2.4, until: 20 + rng.range(3, 14), t0: 15 });
  }
  S.street[S.splices[0].a.split(':')[1]][0] = true;
  for (let k = 0; S.enemies.length < 40 && k < 400; k++) {
    const sp = S.splices[k % 4], f = rng(), x = sp.ax + (sp.bx - sp.ax) * f + rng.range(-0.6, 0.6), z = sp.az + (sp.bz - sp.az) * f + rng.range(-0.6, 0.6);
    if (farFromTraps(x, z)) S.enemies.push(mkEnemy(rng, id++, x, z, { spliceT: rng() < 0.3 ? 23 : 0 }));
  }
  for (let k = 0; S.enemies.length < 56 && k < 400; k++) {
    const dc = S.decoys[k % 2], x = dc.x + rng.range(-10, 10), z = dc.z + rng.range(-10, 10);
    if (!farFromTraps(x, z)) continue;
    const j = Math.floor(rng() * S.lamps.length);
    S.enemies.push(mkEnemy(rng, id++, x, z, { surge: rng() < 0.8, goal: rng() < 0.85 ? `$lamps:${j}` : null, rise: rng() < 0.2 ? 0.5 : 1 }));
  }
  return S;
}
function tinkerCase(seed) {
  const S = tinkerSpec(seed);
  const { G, log } = makeG(S);
  const snaps = [];
  // a few pins (never a snuffer here: Barbed Jaws needs rules/cards), a removed trap
  for (const e of G.enemies.slice(20, 30)) if (e.type !== 'snuffer') T.pinEnemy(G, e, 3, G.players[0], e.id % 2 === 0);
  T.removeTrap(G, G.traps[4], 'replaced');
  snaps.push(proj(G));
  for (let step = 1; step <= 80; step++) {
    G.time += 0.25;
    for (const d of G.decoys) d.snuffing = step % 3 === 0;
    T.updateTinker(G, 0.25);
    if (step % 20 === 0) snaps.push(proj(G));
  }
  const nearest = T.nearestDecoy(G, G.player.x, G.player.z, 200);
  return { kind: 'tinker', seed, S, snaps, nearest: nearest ? nearest.id : null, log: serialize(log), rngNext: G.fx.rng() };
}

function abilitiesCase(seed) {
  const { night, world, E, rng } = base(seed);
  const S = { seed, night, time: 40, players: [] };
  S.player = mkPlayer(rng, E / 2, E / 2, { shutT: 41 });
  S.flares = [];
  for (let i = 0; i < 4; i++) S.flares.push({ id: i + 1, x: rng.range(5, E - 5), z: rng.range(5, E - 5), until: 40 + rng.range(0.5, 6), owner: 0, lit: true, kind: 'flare', t0: 40 - rng.range(0, 3), connected: rng() < 0.5 });
  S.sanct = [];
  for (let i = 0; i < 3; i++) S.sanct.push({ id: i + 1, x: 10, z: 10, res: i === 2 ? 0.2 : 30, cap: 40, owner: 0, until: 40 + rng.range(0.5, 5) });
  S.bells = [{ x: 12, z: 14, until: 41.5 }, { x: 20, z: 9, until: 43 }];
  const { G, log } = makeG(S);
  const snaps = [];
  for (let step = 1; step <= 40; step++) {
    G.time += 0.1;
    I.updateAbilities(G, 0.1);
    if (step % 10 === 0) { const out = []; I.flareLights(G, out); snaps.push({ ...proj(G), lights: serialize(out.map((l) => ({ ...l, ref: refName(G, l.ref) }))) }); }
  }
  const fxr = [];
  const P = G.player;
  for (const [kind, args] of [['ring', [P.x + 3, P.z, 2.2, 1, 0.8, 0.4]], ['flashOut', [P.x + 1, P.z, 5]], ['flashOut', [P.x + 40, P.z, 5]], ['sparks', [1, 2, 3, 9, true, 2]],
    ['sparks', [1, 2, 3, 5, false, 2]], ['puff', [1, 2, 3, 4, 0.6, true, 0.4]], ['puff', [1, 2, 3, 3, 1, false, 0.6]], ['burst', [1, 2, 4]], ['addShake', [0.3]], ['nope', [1]], ['groundArc', [1, 2, 3]]]) {
    I.fxEvent(G, kind, ...args);
    fxr.push([kind, G.fx.rng()]);
  }
  AW.openShutter(G, P);
  return { kind: 'abilities', seed, S, snaps, fxr, P: serialize(P), log: serialize(log), rngNext: G.fx.rng() };
}

// ---- needs rules/cards (Cards.num / lv / pnum / abilitySlots / CARD)
function cardsCase(seed) {
  const S = tinkerSpec(seed);
  const { E } = base(seed);
  const rng = makeRng(7300 + seed);
  const P0 = S.players[0];
  S.players = [];
  const classes = [['tinkerer', ['snap_trap', 'snap_trap', 'spare_springs', 'spare_springs', 'decoy_lamp', 'barbed_jaws', 'barbed_jaws', 'barbed_jaws']],
    ['tinkerer', ['snap_trap', 'splice', 'splice', 'splice']], ['arcwright', ['flash', 'flash', 'overcharge']], ['arcwright', ['flash', 'shutter', 'shutter', 'shutter']],
    ['lamplighter', ['flare', 'bell', 'bell', 'bell']], ['lamplighter', ['flare', 'bridge_lamp']], ['keeper', ['oil_flask', 'sanctuary', 'sanctuary', 'sanctuary']], ['keeper', ['oil_flask', 'mend']]];
  classes.forEach(([cls, cards], i) => S.players.push({ ...P0, cd: {}, beam: { ...P0.beam }, stats0: { maxOil: 100 }, id: i, cls, cards, x: E / 2 + rng.range(-8, 8), z: E / 2 + rng.range(-8, 8), oil: 60 + i * 5 }));
  // snuffers on the armed traps' spots (springTrap and Barbed Jaws III)
  let id = 900;
  for (const tr of S.traps) S.enemies.push(mkEnemy(rng, id++, tr.x + 1.5, tr.z, { type: 'snuffer' }));
  // Murk around every player (Flash, Bell, Shutter), and light where the traps get thrown (armed / overclocked)
  let eid = 800;
  for (const P of S.players) for (let k = 0; k < 3; k++) S.enemies.push(mkEnemy(rng, eid++, P.x + rng.range(-5, 5), P.z + rng.range(-5, 5)));
  const PT0 = S.players[0];
  S.lights.push({ x: PT0.x, z: PT0.z, lit: 9, dim: 12, player: false, connected: true, kind: 'lamp' }, { x: PT0.x + 1, z: PT0.z, lit: 9, dim: 12, player: false, connected: true, kind: 'lamp' });
  // every random input the run uses, drawn up front (the Godot test reads them from the case)
  const plan = { traps: [], aims: [] };
  for (let k = 0; k < 7; k++) plan.traps.push([rng.range(-6, 6), rng.range(-6, 6)]);
  for (let k = 0; k < 3 * S.players.length * 2; k++) plan.aims.push([rng.range(-Math.PI, Math.PI), rng.range(-0.5, 0.05)]);
  const { G, log } = makeG(S);
  const res = [];
  // caps and replacements
  const PT = G.players[0];
  for (let k = 0; k < 7; k++) { const t = T.placeTrap(G, PT, PT.x + plan.traps[k][0], PT.z + plan.traps[k][1], 1 + (k % 3)); res.push(['trap', t.id, T.trapCap(PT, 1 + (k % 3)), G.traps.length]); }
  const d1 = T.throwDecoy(G, PT, PT.x + 3, PT.z, 2); const d2 = T.throwDecoy(G, PT, PT.x - 3, PT.z, 3);
  res.push(['decoys', d1.id, d2.id, G.decoys.length, T.burstDecoy(G, d2, 'boss')]);
  res.push(['refund', T.tinkerRefund(G, PT, 'trap'), T.tinkerRefund(G, PT, 'decoy')]);
  // every class: both slots, again (cooldown), time on, again
  let ai = 0;
  for (let round = 0; round < 3; round++) {
    for (const P of G.players) {
      G.player = P;
      for (const slot of [0, 1]) {
        [P.yaw, P.pitch] = plan.aims[ai++];
        const r = I.useAbility(G, P, slot);
        res.push(['use', P.id, slot, r.ok, r.why ?? null, serialize(I.cooldowns(G, P))]);
        G.time += 0.5;
      }
    }
    if (round === 1) for (const P of G.players) P.station = true;
    for (let s = 0; s < 40; s++) { G.time += 0.5; I.updateAbilities(G, 0.5); }
  }
  // springing traps: move the snuffers onto the armed traps
  for (const e of G.enemies) if (e.id >= 900 && G.traps.length) { const tr = G.traps[(e.id - 900) % G.traps.length]; e.x = tr.x; e.z = tr.z; }
  for (let s = 0; s < 4; s++) { G.time += 0.25; T.updateTinker(G, 0.25); }
  res.push(['pick', G.traps.length ? T.pickUpTinker(G, PT, G.traps[0], 'trap') : null, T.pickUpTinker(G, PT, { x: 0, z: 0 }, 'decoy')]);
  return { kind: 'cards', seed, S, plan, res, end: proj(G), log: serialize(log), rngNext: G.fx.rng() };
}

const cases = [];
for (const seed of [1, 2, 3]) cases.push(pureCase(seed), tinkerCase(seed), abilitiesCase(seed), cardsCase(seed));
const file = path.join(outDir, 'classes.json');
writeFileSync(file, JSON.stringify(serialize(cases)));
console.log(`trace classes: ${cases.length} cases -> ${path.relative(root, file)}`);
