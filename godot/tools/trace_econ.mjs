// Economy parity traces: runs the WEB rules cards / bar / meta / houses / stations / tutorial in plain Node on fixed
// inputs and writes godot/tests/traces/econ.json. tests/test_econ.gd rebuilds every scenario from the "in" field
// (worlds are regenerated from their seed) and compares its results with "out".
// Usage (repo root): node godot/tools/trace_econ.mjs
// Only paths that need no other group's code are exercised (Chain.poweredAt / reclaimedAt, Player.relightCost and the
// Surges class are avoided): see the notes in each suite.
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
const C = await web('rules/cards.js');
const Bar = await web('rules/bar.js');
const Meta = await web('rules/meta.js');
const Houses = await web('rules/houses.js');
const St = await web('rules/stations.js');
const Tut = await web('rules/tutorial.js');

const clone = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));
const noop = () => undefined;
const sink = (fields = {}) => new Proxy(fields, { get: (t, k) => (k in t ? t[k] : noop) });
// the same particle-jitter draws as sim.mjs / godot/sim/sinks.gd Fx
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
// UI that logs the calls the rules make (test_econ.gd's LogUI does the same)
function makeUi(log) {
  const rec = (name) => (...a) => { log.push([name, ...a]); };
  return { hintShown: new Set(), sticky: null, toast: rec('toast'), hint: rec('hint'), caption: rec('caption'), pulseOil: rec('pulseOil'), persist: rec('persist') };
}

const ids = DATA.cards.map((c) => c.id);
const classes = Object.keys(DATA.classes);

// ------------------------------------------------------------------ cards
function suiteCards() {
  const rng = makeRng(4242);
  const cases = [];
  const randCards = (cls) => {
    const pool = DATA.cards.filter((c) => c.cls === cls || c.cls === 'any');
    const out = C.startCards(cls).slice();
    const n = rng.int(0, 9);
    for (let i = 0; i < n; i++) out.push(rng.pick(pool).id);
    return out;
  };
  const TEAM = ['household', 'long_thread', 'ember_keeper', 'wellspring', 'brass_collars', 'nope'];
  // pure functions on one player
  for (let k = 0; k < 48; k++) {
    const cls = classes[k % classes.length];
    const cards = randCards(cls);
    let team = null;
    if (rng() < 0.6) { team = {}; for (const id of TEAM) if (rng() < 0.6) team[id] = rng.int(0, 3); }
    const solo = rng() < 0.5;
    const P = { id: 0, cls, cards };
    const pn = {};
    for (const c of DATA.cards) for (const key of Object.keys(c.L || {})) pn[c.id + '.' + key] = C.pnum(P, c.id, key);
    cases.push({ name: `cards ${k} ${cls}`, kind: 'one', in: { P, team, solo },
      out: { stats: C.computeStats(cards, cls, team, solo), lv: ids.map((id) => C.lv(P, id)), pnum: pn, lampTypes: C.lampTypes(P), slots: C.abilitySlots(P),
        classOf: C.classOf(P).name, start: C.startCards(cls) } });
  }
  cases.push({ name: 'cards defaults', kind: 'defaults', in: {}, out: { a: C.computeStats(), b: C.computeStats([]), c: C.computeStats(['wide_glass', 'wide_glass', 'lifeline', 'lifeline', 'lifeline'], 'keeper', {}, true),
    d: C.computeStats(['lifeline'], 'keeper', null, false), e: C.computeStats(['tithe_wick', 'tithe_wick'], 'nope'), base: C.baseStats(),
    nums: [C.num('flare', 'nope', 1), C.num('nope', 'x', 1), C.num('flare', 'time', 0), C.num('flare', 'time', 5), C.num('flare', 'cd', 2)],
    card: C.card('flare').name, cardNone: C.card('nope') ?? null, lvNull: C.lv(null, 'flare'), lvIn: C.lvIn(null, 'x'), classNull: C.classOf(null).name, classBad: C.classOf({ cls: 'nope' }).name,
    lampCard: C.LAMP_CARD } });
  // team functions + dealing on 1-3 players
  for (let k = 0; k < 40; k++) {
    const n = 1 + (k % 3);
    const players = [];
    for (let i = 0; i < n; i++) { const cls = rng.pick(classes); players.push({ id: i, cls, cards: randCards(cls), offers: [] }); }
    // waiting offers and dawn drafts that block cards
    for (const P of players) if (rng() < 0.4) P.offers.push({ id: 1, cards: [rng.pick(ids), rng.pick(ids)] });
    for (const P of players) if (rng() < 0.3) P.draft = rng() < 0.5 ? [rng.pick(ids)] : [{ id: rng.pick(ids) }, rng.pick(ids)];
    const G = { seed: 1 + k, night: k % 3, players, player: players[0] };
    if (rng() < 0.5) G.dealN = rng.int(0, 5);
    const lamps = [{ type: 'hearth' }, { type: 'long', owner: 1 }, { type: 'arc', owner: 2 }, { type: 'bell', owner: 0 }, { type: 'mirror', owner: 7 }, { type: 'lamp' }];
    const inG = clone(G);
    const offer = players.map((P) => DATA.cards.map((c) => C.offerable(G, P, c)));
    const deals = [];
    for (let d = 0; d < 3; d++) {
      const P = players[d % n];
      const opts = {};
      if (rng() < 0.4) opts.avoid = [rng.pick(ids), rng.pick(ids)];
      if (rng() < 0.4) { opts.dawn = true; opts.share = rng(); }
      if (rng() < 0.4) opts.guaranteeRare = true;
      const cnt = rng.int(1, 5);
      deals.push({ pi: d % n, n: cnt, opts, ids: C.dealCards(G, P, cnt, opts).map((c) => c.id), dealN: G.dealN });
    }
    const team = {};
    for (const id of TEAM) team[id] = [C.tlv(G, id), C.tnum(G, id, 'slow'), C.tnum(G, id, 'radius'), C.tnum(G, id, 'link')];
    cases.push({ name: `team ${k} (${n}p)`, kind: 'team', in: { G: inG, lamps, deals: deals.map((d) => ({ pi: d.pi, n: d.n, opts: d.opts })) },
      out: { offer, deals, team, lampLv: lamps.map((l) => C.lampLv(G, l)), snuff: [C.snuffSlow(G), C.snuffSlow(G, 'house')], need: C.barNeed(G),
        needP: C.barNeed({ ...G, barPicks: k % 4 }), needSolo: C.barNeed({ player: players[0], barPicks: 1 }) } });
  }
  // snuff slow at every Brass Collars level
  for (let l = 0; l <= 3; l++) {
    const P = { id: 0, cls: 'tinkerer', cards: Array(l).fill('brass_collars') };
    const G = { players: [P], player: P };
    cases.push({ name: `snuffSlow level ${l}`, kind: 'snuff', in: { G: clone(G) }, out: [C.snuffSlow(G), C.snuffSlow(G, 'house'), C.snuffSlow({ player: P })] });
  }
  // applyCard sequences (swaps, lamp unlocks, past level 3)
  for (let k = 0; k < 24; k++) {
    const cls = classes[k % classes.length];
    const P = { id: 0, cls, cards: C.startCards(cls) };
    const pool = DATA.cards.filter((c) => c.cls === cls || c.cls === 'any');
    const seq = [], res = [];
    for (let i = 0; i < 10; i++) {
      const c = rng.pick(pool); seq.push(c.id);
      const r = C.applyCard(P, c);
      res.push({ r, cards: P.cards.slice(), lampType: P.lampType ?? null, slots: C.abilitySlots(P) });
    }
    cases.push({ name: `applyCard ${k} ${cls}`, kind: 'apply', in: { cls, seq }, out: res });
  }
  return cases;
}

// ------------------------------------------------------------------ bar
// Embers are spawned outside the district (nothing walkable within reach), so Chain.poweredAt is never needed.
function suiteBar() {
  const cases = [];
  for (const [seed, cls2] of [[3, 'keeper'], [8, 'lamplighter']]) {
    const world = generateNight(seed, 0, DATA.nights[0]);
    const mk = (id, cls, x, z) => {
      const cards = C.startCards(cls);
      if (cls === 'keeper') cards.push('ember_oil', 'ember_oil');
      return { id, cls, cards, state: 'up', alive: true, x, z, oil: 40, lamps: 1, connLevel: 0, stats0: C.computeStats(cards, cls) };
    };
    const solo = seed === 3;
    const players = solo ? [mk(0, cls2, -20, -20)] : [mk(0, 'arcwright', -20, -20), mk(1, cls2, -20, -20.5)];
    const inPlayers = clone(players);
    const log = [];
    const G = { seed, night: 0, time: 0, world, players, player: players[0], stats: {}, fx: makeFx(), audio: sink(), ui: sink(makeUi(log)), withCtx: (P, fn) => fn() };
    const snap = () => ({
      bar: clone(G.bar), barPicks: G.barPicks, dealN: G.dealN, barSeq: G.barSeq, offerSeq: G.offerSeq, stats: clone(G.stats),
      pickPauseWant: G.pickPauseWant ?? null, offersDirty: G.offersDirty ?? null, cardsDirty: G.cardsDirty ?? null,
      embers: G.barEmbers.map((e) => ({ ...e, grab: e.grab ? e.grab.id : null })),
      players: players.map((P) => ({ id: P.id, offers: clone(P.offers), owed: P.owed, cards: P.cards.slice(), oil: P.oil, lamps: P.lamps, lampType: P.lampType ?? null, canPick: Bar.canPick(P) })),
      log: log.splice(0),
    });
    const out = [];
    Bar.initBar(G); out.push(snap());
    Bar.nightBar(G); out.push(snap());
    Bar.spawnBarEmbers(G, -20, -20, 3, 'qa'); out.push(snap());
    Bar.spawnBarEmbers(G, -20, -20, 0, 'qa');
    G.netRole = 'client'; Bar.spawnBarEmbers(G, -20, -20, 2, 'qa'); delete G.netRole;
    Bar.spawnBarEmbers(G, -25, -18, 2); out.push(snap());
    // land, get pulled in, collected; the bar fills twice (deals, then owed past maxPending)
    G.bar.v = G.bar.need - 2;
    for (let i = 0; i < 12; i++) { G.time += 0.1; Bar.updateBar(G, 0.1); if (i % 3 === 2) out.push(snap()); }
    for (let k = 0; k < 3; k++) { G.time += 1; Bar.barFull(G); out.push(snap()); }
    // picks: not in connected light, out-of-range index, forced, then in light (owed hands dealt)
    const P = players[0];
    const picks = [];
    picks.push(Bar.pickOffer(G, P, 0)?.id ?? null);
    P.connLevel = 1;
    picks.push(Bar.pickOffer(G, P, 5)?.id ?? null);
    picks.push(Bar.pickOffer(G, P, 1, true)?.id ?? null);
    out.push(snap());
    picks.push(Bar.pickOffer(G, P, 2)?.id ?? null);
    P.offers.unshift({ id: 99, cards: ['lamp_crate', 'searing', 'flare'], at: 0 });
    P.lamps = 0;
    picks.push(Bar.pickOffer(G, P, 0, true)?.id ?? null);
    P.state = 'down';
    picks.push(Bar.pickOffer(G, P, 0)?.id ?? null);
    out.push(snap());
    out.push({ picks, fxNext: G.fx.rng() });
    cases.push({ name: `bar seed ${seed} ${solo ? 'solo' : 'co-op'}`, kind: 'bar', in: { seed, players: inPlayers }, out });
  }
  return cases;
}

// ------------------------------------------------------------------ houses
// No G.bar, so the house's embers are not spawned (that needs Chain.poweredAt); discoverHouses only on seen / saved
// houses (anything else needs Chain.reclaimedAt).
function suiteHouses() {
  const cases = [];
  for (const k of [0, 1]) {
    const log = [];
    const mkP = (id, x, z, lamps) => ({ id, x, z, oil: 30, lamps, stats0: { maxOil: 100 + id * 30, maxLamps: 3 + id } });
    const players = [mkP(0, 10, 10, 1), mkP(1, 200, 200, 4)];
    const stats0 = { maxOil: 100, maxLamps: 3, houseLamps: k, teamHouseLamps: k * 2 };
    const houses = [
      { id: 0, name: 'Ashby', state: 'dark', part: 0, lanternX: 12, lanternZ: 12, x: 12, z: 13 },
      { id: 1, name: 'Brand', state: 'dark', part: 1, lanternX: 100, lanternZ: 12, x: 100, z: 13 },
      { id: 2, name: 'Cole', state: 'dark', part: 2, lanternX: 30, lanternZ: 40, x: 30, z: 41 },
      { id: 3, name: 'Dunn', state: 'dark', part: 3, lanternX: 30, lanternZ: 40, x: 30, z: 41, seen: true },
    ];
    const inn = clone({ players, stats0, houses });
    const G = { world: { glass: { setAttr: noop }, houses }, players, player: players[0], stats0, stats: { saved: 0, lost: 0 }, nightStats: { saved: 0, lost: 0 },
      fx: makeFx(), audio: sink(), ui: sink(makeUi(log)) };
    const out = [];
    const snap = () => ({ houses: clone(houses.map((h) => ({ ...h }))), players: clone(players), stats: clone(G.stats), nightStats: clone(G.nightStats), log: log.splice(0) });
    Houses.saveHouse(G, houses[0]); out.push(snap());
    Houses.saveHouse(G, houses[0]); Houses.loseHouse(G, houses[0], 'snuffer'); out.push(snap());
    Houses.loseHouse(G, houses[1], 'snuffer'); out.push(snap());
    Houses.loseHouse(G, houses[2]); out.push(snap());
    houses[1].state = 'dark'; houses[1].seen = true; houses[2].state = 'saved';
    Houses.discoverHouses(G); out.push(snap());
    Houses.discoverHouses({ world: null });
    out.push({ fxNext: G.fx.rng() });
    cases.push({ name: `houses ${k}`, kind: 'houses', in: inn, out });
  }
  return cases;
}

// ------------------------------------------------------------------ stations
function suiteStations() {
  const cases = [];
  for (const [seed, endless] of [[5, true], [6, false], [7, true]]) {
    const world = generateNight(seed, 0, DATA.nights[0]);
    const H = world.hearth, hs = world.houses;
    hs[0].state = 'saved'; hs[0].anchor = true;
    hs[1].state = 'saved'; hs[1].anchor = true; hs[1].res = 10;
    hs[2].state = 'saved';
    hs[3].state = 'saved'; hs[3].anchor = true; hs[3].res = 0.5;
    if (seed !== 6) { world.beacon.progress = 0.5; world.beacon.connected = true; }
    const [d0x, d0z] = St.doorstep(hs[0]);
    const P0 = { id: 0, x: H.x + 1, z: H.z, oil: 20 }, P1 = { id: 1, x: d0x, z: d0z, oil: 30 }, P2 = { id: 2, x: H.x + 20.5, z: H.z, oil: 60 }, P3 = { id: 3, x: H.x - 1, z: H.z + 1, oil: 95 };
    const players = seed === 7 ? [P0] : [P0, P1, P2, P3];
    const sanct = [{ id: 1, x: H.x + 20, z: H.z, res: 30, cap: 40, owner: 0 }];
    const G = { world, players, player: P0, time: 0, stats: {}, fx: makeFx(), phase: 'walk', hearthLampT: seed === 5 ? 12 : 0, sanct,
      stats0: seed === 6 ? { stationHold: 1.5, stationRecover: 2 } : undefined };
    const inn = { seed, endless, players: clone(players), sanct: clone(sanct), stats0: G.stats0 ?? null, hearthLampT: G.hearthLampT, beacon: seed !== 6 };
    const saved = DATA.stations.hearth.endless;
    DATA.stations.hearth.endless = endless;
    const list = () => St.stationList(G).map((s) => { const o = { ...s }; delete o.obj; return o; });
    const out = [];
    out.push({ list: list(), ds: St.doorstep(hs[0]), at: [St.stationAt(G, H.x, H.z)?.kind ?? null, St.stationAt(G, d0x, d0z)?.kind ?? null, St.stationAt(G, sanct[0].x, sanct[0].z, P0)?.kind ?? null, St.stationAt(G, -50, -50)] });
    for (let i = 0; i < 24; i++) {
      G.time += 0.1;
      if (i === 12) { P0.x = H.x + 50; P1.oil = 99.9995; }
      if (i === 16) { P2.x = St.doorstep(hs[3])[0]; P2.z = St.doorstep(hs[3])[1]; }
      const takes = players.map((P) => St.drawStation(G, P, 0.1, 100));
      St.updateStations(G, 0.1);
      St.drawStations(G);
      if (i % 4 === 3) out.push({ i, takes, ps: players.map((P) => ({ oil: P.oil, station: P.station ?? null, dry: P.stationDry ?? null, refilling: P.refilling ?? null, refillT: P.refillT ?? null })), info: St.stationInfo(G), stats: clone(G.stats), fx: G.fx.rng() });
    }
    out.push({ list: list(), fx: G.fx.rng() });
    DATA.stations.hearth.endless = saved;
    cases.push({ name: `stations seed ${seed}${endless ? '' : ' (not endless)'}`, kind: 'stations', in: inn, out });
  }
  cases.push({ name: 'stations no world', kind: 'nostations', in: {}, out: { list: St.stationList({ world: null }) } });
  return cases;
}

// ------------------------------------------------------------------ meta (module state: run in this order)
function suiteMeta() {
  const probes = () => ({ maxCharges: DATA.lamps.maxCharges, drain: DATA.player.oilDrainDark, third: DATA.dawn.thirdChoiceAtSavedShare, hold: DATA.houses.holdTime,
    rare: DATA.dawn.rareWeightBase, size: DATA.nights.map((n) => n.surges.size), every: clone(DATA.nights.map((n) => n.surges.every)),
    pack: DATA.enemies.gloam.pack === undefined ? 'undef' : clone(DATA.enemies.gloam.pack), hasPack: 'pack' in DATA.enemies.gloam, refill: DATA.stations.refillRate, trickle: DATA.player.oilTrickleLit });
  const mids = (a) => a.map((m) => m.id);
  const fin = (o) => ({ ...o, newMilestones: mids(o.newMilestones) });
  const out = [];
  out.push({ step: 'blank', L: clone(Meta.ledger()), ok: Meta.storageOk, unlocked: Meta.pactsUnlocked(), active: mids(Meta.activePacts()), level: Meta.pactLevel(), levelAll: Meta.pactLevel(DATA.pacts),
    earned: [0, 10, 60, 1000].map((t) => mids(Meta.earnedMilestones(t))), earnedNow: mids(Meta.earnedMilestones()), probes: probes() });
  out.push({ step: 'test', r: Meta.applyMeta({ testMode: true }), coop: Meta.applyMeta({ coop: true }), solo: Meta.applyMeta({}), probes: probes() });
  out.push({ step: 'finish test', r: fin(Meta.finishRun({ testMode: true, night: 1, seed: 2, stats: { time: 5 }, runLog: { saved: ['X'], lost: [] } }, true)), L: clone(Meta.ledger()) });
  out.push({ step: 'finish nolog', r: fin(Meta.finishRun({ night: 0, seed: 4, stats: { time: 9.5 } }, false)), L: clone(Meta.ledger()) });
  const G1 = { night: 2, seed: 9, stats: { time: 123.4 }, meta: { level: 3 }, runLog: { saved: ['Ashby', 'Brand'], lost: ['Cole'] },
    world: { tallied: false, houses: [{ state: 'saved', name: 'Dunn' }, { state: 'lost', name: 'Eade' }, { state: 'dark', name: 'Ford' }] } };
  out.push({ step: 'finish win', r: fin(Meta.finishRun(G1, true)), L: clone(Meta.ledger()), runLog: clone(G1.runLog), again: fin(Meta.finishRun(G1, true)) });
  const G2 = { night: 1, seed: 11, stats: { time: 60.5 }, runLog: { saved: Array.from({ length: 12 }, (_, i) => 'H' + (i % 5)), lost: [] } };
  out.push({ step: 'finish loss', r: fin(Meta.finishRun(G2, false)), L: clone(Meta.ledger()) });
  Meta.tallyNight({ world: { tallied: false, houses: [] } });
  Meta.togglePact('surge_fast', true); Meta.togglePact('long_dark', true); Meta.togglePact('gloam_pairs', true); Meta.togglePact('surge_fast', false);
  out.push({ step: 'pacts', L: clone(Meta.ledger()), active: mids(Meta.activePacts()), level: Meta.pactLevel(), unlocked: Meta.pactsUnlocked() });
  out.push({ step: 'apply', r: Meta.applyMeta({}), probes: probes() });
  Meta.togglePact('thin_lamps', true); Meta.togglePact('surge_fast', true);
  out.push({ step: 'apply2', r: Meta.applyMeta({}), probes: probes() });
  out.push({ step: 'apply3', r: Meta.applyMeta({}), probes: probes() });   // no stacking
  out.push({ step: 'restore', r: Meta.applyMeta({ testMode: true }), probes: probes() });
  Meta.forget();
  out.push({ step: 'forget', L: clone(Meta.ledger()), daily: [Meta.dailySeed(new Date(2026, 11, 21)), Meta.dailySeed(new Date(2027, 0, 5))] });
  return [{ name: 'meta ledger + pacts', kind: 'meta', in: {}, out }];
}

// ------------------------------------------------------------------ tutorial
// Steps whose text calls Player.relightCost (relight, grow) are passed through, never current; the surge step (Surges)
// is never reached.
function suiteTutorial() {
  const cases = [];
  // startTutorial variants
  const starts = [];
  for (const v of [{ night: 0 }, { night: 1 }, { night: 0, coop: true }, { night: 0, testMode: true, tutorialInTest: true }, { night: 0, testMode: true, tutorialInTest: false }, { night: 0, done: true }]) {
    const ui = makeUi([]); if (v.done) ui.hintShown.add('tutorialDone');
    const G = { ...v, ui }; delete G.done;
    Tut.startTutorial(G);
    starts.push({ v, tut: clone(G.tut), holds: Tut.tutorialHolds(G) });
  }
  cases.push({ name: 'tutorial start', kind: 'tutstart', in: {}, out: starts });
  for (const touch of [false, true]) {
    const log = [];
    const ui = makeUi(log);
    const lamp = (id, kind, cut) => ({ id, kind, lit: true, cutValue: cut });
    const nodes = [
      { kind: 'street', connected: true, obj: lamp(1, 'street', 2) }, { kind: 'lamp', connected: true, obj: lamp(2, 'planted', 5) },
      { kind: 'street', connected: false, obj: lamp(3, 'street', 9) }, { kind: 'house', connected: true, obj: lamp(4, 'house', 7) },
      { kind: 'street', connected: true, obj: lamp(5, 'street', 5) },
    ];
    const P = { id: 0, cls: touch ? 'keeper' : 'tinkerer', cards: C.startCards(touch ? 'keeper' : 'tinkerer'), oil: 100, lamps: 2, offers: [] };
    const G = { night: 0, phase: 'walk', input: { isTouch: touch }, ui, player: P, players: [P], stats0: { maxOil: 100 },
      stats: { kills: 0, lampsRelit: 0, lampsPlanted: 0, saved: 0 }, world: { streetLamps: [{ lit: false, connected: true }] }, lamps: [], enemies: [],
      chain: { nodes: [], looped: 0, cutCount: 2 }, bar: { v: 3.6, need: 9 }, barPicks: 0 };
    const calls = [];
    const spawnFirst = () => calls.push('first');
    const spawnCutter = (o) => { calls.push('cutter ' + o.id); return { cutterFor: o.id }; };
    Tut.startTutorial(G);
    const out = [];
    const snap = (what) => out.push({ what, tut: clone(G.tut), sticky: G.ui.sticky ?? null, hints: [...ui.hintShown], log: log.splice(0), calls: calls.splice(0), holds: Tut.tutorialHolds(G) });
    const up = (dt, what) => { Tut.updateTutorial(G, dt, spawnFirst, spawnCutter); snap(what); };
    up(1, 'leave');
    P.inMurk = true; up(1, 'oil');
    P.oil = 50; G.world.streetLamps.push({ lit: true, connected: true }); up(1, 'beam');
    up(5, 'beam again');
    G.stats.kills = 1; G.stats.lampsRelit = 1; G.stats.lampsPlanted = 1; up(1, 'ability');
    P.abUsed = 1; G.lamps.push({ connected: true }); G.chain.nodes = nodes; nodes.push({ kind: 'lamp', connected: true, obj: lamp(6, 'planted', 0) }); up(1, 'embers');
    up(1, 'embers again'); P.offers = [{ id: 1, cards: ['flare'] }]; G.barPicks = 1; up(1, 'cards');
    P.offers = []; G.stats.stationRefills = 1; up(1, 'cut');
    nodes[1].obj.lit = false; up(1, 'cut done');
    G.chain.cutCount = 0; up(4, 'loop');
    G.chain.looped = 5; up(1, 'house');
    up(200, 'house later');
    Tut.endTutorial(G); snap('end');
    Tut.endTutorial(G); snap('end again');
    cases.push({ name: `tutorial run ${touch ? 'touch' : 'desk'}`, kind: 'tutrun', in: { touch }, out });
  }
  // the cut with no candidate (cutSkip) and a planted cut lamp picked up
  {
    const log = [];
    const P = { id: 0, cls: 'arcwright', cards: C.startCards('arcwright'), oil: 100, lamps: 0, offers: [] };
    const G = { night: 0, phase: 'walk', input: { isTouch: false }, ui: makeUi(log), player: P, players: [P], stats0: { maxOil: 100 },
      stats: { kills: 1, lampsRelit: 1, lampsPlanted: 1, saved: 0, stationRefills: 0 }, world: { streetLamps: [{ lit: true, connected: true }] }, lamps: [], enemies: [{ dead: false }],
      chain: { nodes: [{ kind: 'street', connected: true, obj: { id: 1 } }], looped: 0 }, barPicks: 2, tut: { i: 9, stepT: 0, t: 500, pressure: false, foeT: 0, surgeOk: false, surgeDone: false, cur: 'station' } };
    const out = [];
    G.stats.stationRefills = 1;
    Tut.updateTutorial(G, 1, noop, null);
    out.push({ tut: clone(G.tut), sticky: G.ui.sticky, log: log.splice(0) });
    const pl = { id: 9, kind: 'planted', lit: true, cutValue: 3 };
    G.tut = { i: 10, stepT: 0, t: 0, pressure: true, foeT: 0, surgeOk: true, surgeDone: false, cur: 'cut', cutLamp: pl };
    Tut.updateTutorial(G, 1, noop, null);
    out.push({ tut: clone(G.tut), sticky: G.ui.sticky, log: log.splice(0) });
    G.tut.cutLamp = pl; G.lamps.push(pl); G.tut.cutDone = false; G.tut.cutCaptioned = false;
    Tut.updateTutorial(G, 1, noop, null);
    out.push({ tut: clone(G.tut), sticky: G.ui.sticky, log: log.splice(0) });
    G.night = 1; Tut.updateTutorial(G, 1, noop, null);
    out.push({ tut: clone(G.tut) });
    cases.push({ name: 'tutorial cut edge cases', kind: 'tutcut', in: {}, out });
  }
  return cases;
}

// meta last: applyMeta changes DATA (restored at its end)
const cases = [...suiteCards(), ...suiteBar(), ...suiteHouses(), ...suiteStations(), ...suiteTutorial(), ...suiteMeta()];
const fix = (v) => JSON.parse(JSON.stringify(v, (k, x) => (x === Infinity ? '<inf>' : x === -Infinity ? '<-inf>' : x)));
const file = path.join(outDir, 'econ.json');
writeFileSync(file, JSON.stringify(fix(cases)));
console.log(`trace econ: ${cases.length} cases -> ${path.relative(root, file)}`);
