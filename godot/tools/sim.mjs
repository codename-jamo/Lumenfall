// Headless web simulation: the WEB rules (probe/web/src/rules) plus main.js's G and simStep glue, with the view, audio,
// UI and input stubbed out, and the QA hooks (window.__game) the balance bot drives. No browser, no three.js.
//   runBot({ seed, cls, maxT, record }) runs probe/tests/bot.js unmodified through a fake Playwright page.
//   record: { every: N } logs every QA call the bot makes (for the Godot replay) and a state snapshot every N steps.
// Proven against the browser by `node godot/tools/sim.mjs golden`: the bot's golden fingerprints must equal
// probe/tests/golden/baseline.json (recorded in Chromium).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(root, 'probe/web/src');
const src = (p) => pathToFileURL(path.join(SRC, p)).href;
const web = (p) => import(src(p));

const { DATA } = await web('core/data.js');
const { makeRng } = await web('core/math.js');
const { Surges } = await web('rules/surge.js');
const { levelAt, linkBlocked } = await web('rules/light.js');
const { buildLights, updateLamps, updatePickups } = await web('rules/lamps.js');
const { updateEnemies, damageEnemy, doBurst, spawnEnemy } = await web('rules/enemies/index.js');
const { updatePlayer, hurtPlayer, makePlayer } = await web('rules/player.js');
const { updateChain, makeChain, updateCascade, poweredAt } = await web('rules/chain.js');
const { CARD } = await web('rules/cards.js');
const { useAbility, updateAbilities, freeFlash, cooldowns } = await web('rules/classes/index.js');
const { updateBar, pickOffer, canPick } = await web('rules/bar.js');
const { newRun, startNight, startStand, updateRun, draftChoices, takeCard, computeStats, setPlayerClass, depthOf } = await web('rules/run.js');
const { updateStations, drawStations, stationInfo } = await web('rules/stations.js');
const { fieldTo, pathDist, stepAlong } = await web('rules/nav.js');
const { relightCost } = await web('rules/player.js');
const { finishRun } = await web('rules/meta.js');
const { frPaused, updateFirstRound, continueFirstRound, firstRoundGoto } = await web('rules/firstRound.js');

// ---- stubs: any method is a no-op; a few fields the rules read are real
const noop = () => undefined;
const sink = (fields = {}) => new Proxy(fields, { get: (t, k) => (k in t ? t[k] : noop) });

export function makeGame() {
  // view/fx.js draws particle jitter from a seeded stream that the rules also read (G.fx.rng): keep every draw, drop the drawing
  const r = makeRng(777);
  const fx = sink({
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
  const ui = sink({ hintShown: new Set(), sticky: null, mapRotate: false });
  const input = sink({ isTouch: false, enabled: false });
  const G = {
    data: DATA,
    phase: 'title', phaseT: 0, paused: false, time: 0, fps: 60, god: false,
    seed: 1, night: 0, testMode: false,
    lights: [], beam: { on: false, ox: 0, oz: 0, dx: 0, dz: 1, range: 15, cos: 0.96 },
    lamps: [], enemies: [], pendingBursts: [], pickups: [], cards: [], unlockedLamps: ['lamp'],
    world: null, player: makePlayer(), stats0: computeStats([]), chain: makeChain(),
    stats: { saved: 0, lost: 0, kills: 0, bursts: 0, crits: 0, overheats: 0, lampsRelit: 0, lampsPlanted: 0, damageTaken: 0, time: 0 },
    nightStats: { saved: 0, lost: 0, houses: 0, time: 0 },
    lightLevelAtPlayer: 0, forceInput: null,
  };
  G.listeners = {};
  G.on = (name, fn) => { (G.listeners[name] || (G.listeners[name] = [])).push(fn); return () => { G.listeners[name] = G.listeners[name].filter((f) => f !== fn); }; };
  G.emit = (name, data) => { for (const fn of G.listeners[name] || []) fn(data); };
  G.players = [G.player]; G.local = G.player; G.player.beam.P = G.player; G.beam = G.player.beam;
  G.player.cards = G.cards; G.player.unlocked = G.unlockedLamps; G.player.stats0 = G.stats0;
  G.fx = fx;
  // the view builds the district's meshes and hangs the lamp-glass instancer on the world; the rules only write to it
  G.worldView = sink({ show: (w) => { w.glass = { setAttr: noop }; }, hide: noop });
  G.surge = new Surges();
  G.surgeView = sink();
  G.view = { addLamp: noop, removeLamp: noop, uploadLights: noop };
  G.input = input; G.ui = ui; G.audio = sink(); G.audioOut = G.audio; G.vm = sink();
  G.damageEnemy = (e, a, s) => damageEnemy(G, e, a, s);
  G.hurtPlayer = (a, x, z, s, P) => hurtPlayer(G, a, x, z, s, P);
  G.spawnNear = (t, x, z) => spawnEnemy(G, t, x, z);
  G.startStand = () => startStand(G);   // solo only here
  G.onSnuffed = (P = G.player) => {
    if (G.fr) { P.oil = Math.max(P.oil, 10); return; }   // the First Round tutorial can't snuff you (its oil floor)
    if (!P.alive || !['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase)) return;
    G.stats.downs = (G.stats.downs || 0) + 1;
    P.alive = false; P.oil = 0; P.glowR = 0; P.litR = 0; P.beamOn = false;
    G.phase = 'snuffed'; G.phaseT = 0;
  };
  G.onDawn = () => { G.draft = draftChoices(G); };
  const pickCard = (card) => { if (G.phase !== 'dawn') return; takeCard(G, card); G.draft = null; startNight(G, G.night + 1); G.paused = false; };
  G.onEnd = (won) => { finishRun(G, won); };   // main.js onEnd -> ui.showEnd -> Meta.finishRun (tallies the last night)
  G.withCtx = (P, fn) => fn();
  G.freeFlash = (P) => freeFlash(G, P);
  G.hudPick = (i) => { if (G.pickPause) pickOffer(G, G.player, i, true); };
  G.onCardTaken = () => { if (G.pickPause) G.pickPause = null; };

  // ---- main.js simStep, solo host, without the view calls (drawLinks, drawTinker: view only; updateGuide: UI only)
  const STEP = 1 / 60;
  const PLAYING = ['walk', 'stand', 'boss', 'bossIntro', 'dawnT', 'snuffed', 'frDone'];
  const ACT = ['walk', 'stand', 'boss', 'bossIntro'];
  function simStep(dt, first) {
    let inp = {};
    if (G.forceInput) inp = { ...inp, ...G.forceInput, lookX: first ? (G.forceInput.lookX || 0) : 0, lookY: first ? (G.forceInput.lookY || 0) : 0, plantPressed: first && G.forceInput.plantPressed, cyclePressed: false };
    if (G.forceInput && G.forceInput.plantPressed && first) G.forceInput.plantPressed = false;
    if (G.forceInput) {
      const F = G.forceInput;
      inp.jump = first && !!F.jump; inp.ab = first && F.ab ? F.ab.slice() : [false, false]; inp.pick = first && F.pick !== undefined ? F.pick : -1;
      if (first) { F.jump = false; F.ab = null; F.pick = undefined; }
    }
    G.lastInput = inp;
    // v8.17 the First Round (solo only): an info card pauses the world until the player clicks on (main.js simStep)
    if (G.fr && frPaused(G) && G.netRole !== 'client') { updateFirstRound(G, dt, true); drawStations(G); return; }
    G.time += dt;
    if (!G.world) return;
    if (PLAYING.includes(G.phase)) updateChain(G, dt);
    buildLights(G);
    if (PLAYING.includes(G.phase)) {
      if (ACT.includes(G.phase)) { updatePlayer(G, dt, inp); playerIntents(G.player, inp); }
      else for (const P of G.players) { P.beam.on = false; P.beamOn = false; }
      updateEnemies(G, dt);
      updateLamps(G, dt);
      updatePickups(G, dt);
      updateBar(G, dt);
      updateCascade(G);
      updateStations(G, dt);
      updateAbilities(G, dt);
      if (G.phase === 'walk' || G.phase === 'stand') G.surge.update(G, dt);
      updateRun(G, dt);
      drawStations(G);
      for (const b of G.pendingBursts) b.t -= dt;
      const ready = G.pendingBursts.filter((b) => b.t <= 0);
      G.pendingBursts = G.pendingBursts.filter((b) => b.t > 0);
      for (const b of ready) doBurst(G, b);
      if (G.pickPauseWant && G.players.length < 2) {
        const P = G.player;
        if (!P.offers.length || P.offers[0].id !== G.pickPauseWant) G.pickPauseWant = null;
        else if (canPick(P) && (!G.testMode || G.qaPickPause)) { G.pickPause = { t: DATA.bar.soloPauseTime, id: G.pickPauseWant }; G.pickPauseWant = null; }
      }
    }
  }
  function playerIntents(P, inp) {
    const acts = [];
    if (inp.ab) { if (inp.ab[0]) acts.push({ k: 'ab', s: 0 }); if (inp.ab[1]) acts.push({ k: 'ab', s: 1 }); }
    if (inp.pick !== undefined && inp.pick >= 0) acts.push({ k: 'cpick', i: inp.pick });
    for (const m of acts) {
      if (m.k === 'ab') useAbility(G, P, m.s | 0);
      else if (m.k === 'cpick') { if (!P.offers || !P.offers.length) continue; if (!canPick(P)) { if (!P.pickDeniedT || G.time - P.pickDeniedT > 1.5) P.pickDeniedT = G.time; continue; } pickOffer(G, P, m.i | 0); }
    }
  }
  const startRun = (seed) => { G.paused = false; G.bossDeadT = 0; newRun(G, seed); G.phaseT = 0; };

  // ---- the QA hooks the bot uses (qa.js, same expressions)
  const qa = {
    get state() {
      const P = G.player, W = G.world, ch = G.chain;
      return {
        phase: G.phase, night: G.night + 1, seed: G.seed, paused: G.paused,
        player: { x: P.x, z: P.z, y: +(P.y || 0).toFixed(3), cls: P.cls, yaw: P.yaw, pitch: P.pitch, alive: P.alive, inMurk: !!P.inMurk, connLevel: P.connLevel || 0, oilRate: P.oilRate || 0,
          plantPreview: P.plantPreview ? { ...P.plantPreview } : null, interact: P.interact.target ? P.interact.target.kind : null },
        oil: P.oil, glowRadius: P.glowR, heat: P.heat, overheated: P.lock > 0, beamOn: P.beamOn, lampCharges: P.lamps, lampType: P.lampType,
        lamps: G.lamps.map((l) => ({ type: l.type, x: l.x, z: l.z, connected: !!l.connected, gutter: l.gutterT || 0 })),
        streetLamps: W ? { lit: W.streetLamps.filter((l) => l.lit).length, connected: W.streetLamps.filter((l) => l.lit && l.connected).length, total: W.streetLamps.length } : null,
        houses: W ? { saved: W.houses.filter((h) => h.state === 'saved').length, lost: W.houses.filter((h) => h.state === 'lost').length, total: W.houses.length } : null,
        runHouses: { saved: G.stats.saved, lost: G.stats.lost },
        enemyCount: G.enemies.filter((e) => !e.dead).length,
        enemies: G.enemies.filter((e) => !e.dead).map((e) => ({ id: e.id, type: e.type, x: +e.x.toFixed(2), z: +e.z.toFixed(2), hp: +e.hp.toFixed(1), level: e.lvl, surge: !!e.surge })),
        chain: { connected: ch.connectedCount, cut: ch.cutCount, reclaimed: ch.reclaimed, hearthScale: ch.hearthScale, frontier: ch.frontier.length,
          bridges: ch.bridges, looped: ch.looped, exposed: ch.exposedCount, roots: ch.roots.length, lastRelink: ch.lastRelink, lastCut: ch.lastCut },
        oilCost: relightCost(G), pickups: G.pickups.map((p) => ({ x: p.x, z: p.z, from: p.from })), mapRotate: false,
        reclaimed: ch.reclaimed,
        surge: { nextIn: G.surge.cur ? 0 : G.surge.nextT, active: !!G.surge.cur, phase: G.surge.cur ? G.surge.cur.phase : null, count: G.surge.count, marker: G.surge.marker() },
        depth: W ? depthOf(G) : 0,
        beacon: W ? { progress: W.beacon.progress, lit: W.beacon.lit, x: W.beacon.x, z: W.beacon.z, useX: W.beacon.useX, useZ: W.beacon.useZ, connected: !!W.beacon.connected } : null,
        hearth: W ? { x: W.hearth.x, z: W.hearth.z } : null, districtSize: W ? W.E : 0,
        lightAtPlayer: G.lightLevelAtPlayer, cards: G.cards.slice(), draft: (G.draft || []).map((c) => c.id),
        stats: { ...G.stats }, nightTime: G.nightStats.time, fps: G.fps, time: G.time,
        station: P.station ? { kind: P.station, dry: !!P.stationDry, refilling: !!P.refilling } : null,
        oilCap: DATA.player.maxOil * DATA.player.oilTrickleCap, atCap: !!P.atCap,
        surgeStage: { hush: !!G.surge.hush, quiet: !!(G.surge.quiet && G.surge.quiet(G)), drag: G.surge.drag || 0, flicker: G.surge.lastFlicker || 0 },
      };
    },
    start(seed = 1) { startRun(seed); },
    frContinue(force = true) { return continueFirstRound(G, force); },   // v8.17 (qa.js)
    frGoto(id) { return firstRoundGoto(G, id); },
    look(yaw, pitch = G.player.pitch) { G.player.yaw = yaw; G.player.pitch = pitch; },
    setPaused(b) { G.paused = !!b; G.manualStep = !!b; },
    step(dt = 1 / 60) { const n = Math.max(1, Math.round(dt / STEP)); for (let i = 0; i < n; i++) simStep(STEP, i === 0); return this.state; },
    hold(inputs) { G.forceInput = inputs ? { moveX: 0, moveY: 0, ...inputs } : null; },
    houseInfo() { return G.world.houses.map((h) => ({ id: h.id, name: h.name, x: h.x, z: h.z, lanternX: h.lanternX, lanternZ: h.lanternZ, lightX: h.lightX, lightZ: h.lightZ, state: h.state, connected: !!h.connected, anchor: !!h.anchor, seen: !!h.seen })); },
    streetLampInfo() { return G.world.streetLamps.map((l) => ({ id: l.id, x: l.x, z: l.z, lit: l.lit, connected: !!l.connected, gutter: l.gutterT || 0, cutValue: l.cutValue || 0, kind: l.kind, looped: !!(l.lit && l.looped), exposed: !!(l.lit && l.exposed) })); },
    chainInfo() {
      const ch = G.chain, idx = new Map(ch.nodes.map((n, i) => [n.key, i]));
      return { nodes: ch.nodes.map((n) => ({ kind: n.kind, key: n.key, id: n.kind === 'street' ? n.obj.id : n.kind === 'house' ? n.obj.id : undefined, x: n.x, z: n.z, r: n.r,
          connected: n.connected, cutValue: n.obj.cutValue || 0, root: !!n.root, looped: !!n.looped, exposed: !!n.exposed })),
        links: ch.links.length,
        linkList: ch.links.filter((L) => L[2]).map((L) => [idx.get(L[0].key), idx.get(L[1].key), !!L[3]]),
        bridges: ch.bridges, looped: ch.looped, exposed: ch.exposedCount,
        roots: ch.roots.map((n) => ({ kind: n.kind, x: n.x, z: n.z, id: n.kind === 'house' ? n.obj.id : undefined })),
        reclaimed: ch.reclaimed, hearthScale: ch.hearthScale, blocks: ch.blockFrac.slice() };
    },
    oilCost() { return relightCost(G); },
    poweredAt(x, z) { return poweredAt(G, x, z); },
    navNext(tx, tz, fx = G.player.x, fz = G.player.z) { const nav = G.world.nav, f = fieldTo(nav, tx, tz, G.time, 1.0); const [x, z] = stepAlong(nav, f, fx, fz); return { x, z, d: pathDist(nav, f, fx, fz) }; },
    pathDist(ax, az, bx, bz) { const nav = G.world.nav, f = fieldTo(nav, bx, bz, G.time, 1.0); return pathDist(nav, f, ax, az); },
    pickCard(i = 0) { if (G.draft && G.draft[i]) pickCard(G.draft[i]); },
    class(c) { if (c === undefined) return G.player.cls || G.cls; if (!DATA.classes[c]) return null; G.cls = c; if (G.world) setPlayerClass(G, G.player, c); return G.player.cls; },
    noRender() {},
    stations() { return stationInfo(G); },
    embers() { return G.world.streetLamps.filter((l) => l.ember || l.dimOnly).map((l) => ({ id: l.id, x: l.x, z: l.z, lit: !!l.lit, ember: !!l.ember, dimOnly: !!(l.lit && l.dimOnly), connected: !!l.connected })); },
    barEmbers() { return (G.barEmbers || []).map((e) => ({ id: e.id, x: +e.x.toFixed(2), z: +e.z.toFixed(2), tx: +(e.tx ?? e.x).toFixed(2), tz: +(e.tz ?? e.z).toFixed(2), why: e.why, t: +(e.t || 0).toFixed(2), lit: G.world ? poweredAt(G, e.tx ?? e.x, e.tz ?? e.z) : 0 })); },
    offers() { const P = G.local || G.player; return { offers: (P.offers || []).map((o) => o.cards.slice()), owed: P.owed || 0, canPick: canPick(P), pause: G.pickPause ? +G.pickPause.t.toFixed(2) : 0 }; },
    pick(i = 0, force = false) { const c = pickOffer(G, G.local || G.player, i, force); return c ? c.id : null; },
    ability(slot = 0) { return useAbility(G, G.local || G.player, slot); },
    cooldowns() { return cooldowns(G, G.local || G.player); },
    losBlocked(x1, z1, x2, z2) { return linkBlocked(G.world, x1, z1, x2, z2); },
    levelAt(x, z) { return levelAt(G, x, z); },
    skipTo(phase) {
      const W = () => G.world, enterPlay = () => { G.paused = false; };
      if (phase === 'night2' || phase === 'night3') { startNight(G, phase === 'night2' ? 1 : 2); enterPlay(); }
      else if (phase === 'walk') { startNight(G, G.night); enterPlay(); }
      else if (phase === 'stand' || phase === 'boss' || phase === 'dawn') {
        if (phase === 'boss' && G.night !== 2) { startNight(G, 2); enterPlay(); }
        const b = W().beacon; G.player.x = b.useX; G.player.z = b.useZ;
        G.player.yaw = Math.atan2(-(b.x - b.useX), -(b.z - b.useZ));
        startStand(G);
        if (phase !== 'stand') { W().beacon.progress = 1; updateRun(G, 0); }
        if (phase === 'boss') { G.phaseT = 10; updateRun(G, 0); }
        if (phase === 'dawn') { G.phaseT = 10; updateRun(G, 0); }
      }
      return G.phase;
    },
  };
  // boot in test mode (main.js: #test-seed-N)
  // In the browser the boot run plays live frames until the bot pauses it; newRun keeps G.lights from the last of them,
  // which the bot's first queries read (poweredAt). One frame reproduces that (the count doesn't matter: newRun resets the rest).
  const boot = (seed) => { G.testMode = true; G.tutorialInTest = false; newRun(G, seed); simStep(STEP, true); };
  return { G, qa, boot, simStep };
}

// ---- rules-state snapshot for the Godot comparison: all of G except views, stubs, static layout and UI-only fields.
// Kept as source text so the browser checker (browser_check.mjs) evaluates the very same function inside the page.
export const SNAPSHOT_SRC = `(G) => {
  const SKIP_G = new Set(['data', 'intro', 'fx', 'ui', 'audio', 'audioOut', 'view', 'input', 'worldView', 'surgeView', 'vm', 'listeners', 'scene', 'camera',
    'renderer', 'feet', 'capT', 'capKey', 'puffRings', 'lastInput', 'forceInput', 'players', 'local', 'beam', 'cards', 'unlockedLamps', 'stats0', 'qaEvents',
    'fps', 'slowT', 'hitStop', 'avatars', 'spectate', 'paused', 'manualStep', 'qaNoRender',
    'lightLevelAtPlayer', 'musicMode', 'net', 'fogMurk', 'specQ', 'watching', 'skyWorld', 'skyDir', 'trayRead', 'netRole', 'coop']);
  const SKIP_W = new Set(['buildings', 'blocks', 'solids', 'solidHash', 'nav', 'obstacles', 'water', 'alleys', 'viewRng', 'glass', 'bridges', 'plazaBlock', 'plaza', 'fountain', '_skyStacks', 'group', 'sea']);
  const SKIP_K = new Set(['part', '_d', 'mesh', 'obj3d', 'mat']);   // fields the view writes onto rules objects (glass index, light sort key)
  const seen = new Set();
  const ser = (v) => {
    if (typeof v === 'number') return v === Infinity ? '<inf>' : v === -Infinity ? '<-inf>' : Number.isNaN(v) ? '<nan>' : v;
    if (v === null || typeof v !== 'object') return typeof v === 'function' || v === undefined ? undefined : v;
    if (seen.has(v)) return '<ref>';
    seen.add(v);
    if (v instanceof Map || v instanceof Set) return '<map>';
    if (ArrayBuffer.isView(v)) return '<typed>';
    if (v.isObject3D || v.isMaterial || v.isBufferGeometry) return '<view>';
    if (Array.isArray(v)) return v.map((x) => { const s = ser(x); return s === undefined ? null : s; });
    const o = {};
    for (const k of Object.keys(v)) { if (SKIP_K.has(k)) continue; const s = ser(v[k]); if (s !== undefined) o[k] = s; }
    return o;
  };
  if (G.world) for (const k of SKIP_W) if (G.world[k] && typeof G.world[k] === 'object') { seen.add(G.world[k]); for (const x of Object.values(G.world[k])) if (x && typeof x === 'object') seen.add(x); }
  for (const k of SKIP_G) if (G[k] && typeof G[k] === 'object') seen.add(G[k]);
  seen.add(G);   // objects that keep a G reference (Surges) show it as '<ref>'
  const out = {};
  for (const k of Object.keys(G)) {
    if (SKIP_G.has(k)) continue;
    if (k === 'world' && G.world) {
      const w = {};
      for (const wk of Object.keys(G.world)) { if (SKIP_W.has(wk)) continue; const s = ser(G.world[wk]); if (s !== undefined) w[wk] = s; }
      out.world = w; continue;
    }
    const s = ser(G[k]); if (s !== undefined) out[k] = s;
  }
  return out;
}`;
export const snapshot = (0, eval)(SNAPSHOT_SRC);

// first differences between two snapshots (paths), numbers to 1e-9 relative
export function diffSnap(a, b, path = '', out = [], max = 20, tol = +(process.env.TOL || 1e-9)) {
  if (out.length >= max) return out;
  if (typeof a === 'number' && typeof b === 'number') { if (a !== b && Math.abs(a - b) > tol * Math.max(1, Math.abs(a), Math.abs(b))) out.push(`${path}: ${a} vs ${b}`); return out; }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') { if (a !== b) out.push(`${path}: ${JSON.stringify(a)?.slice(0, 80)} vs ${JSON.stringify(b)?.slice(0, 80)}`); return out; }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push(`${path}: array vs object`); return out; }
  if (Array.isArray(a) && a.length !== b.length) out.push(`${path}: length ${a.length} vs ${b.length}`);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (!(k in a)) { out.push(`${path}.${k}: missing vs ${JSON.stringify(b[k])?.slice(0, 60)}`); continue; }
    if (!(k in b)) { out.push(`${path}.${k}: ${JSON.stringify(a[k])?.slice(0, 60)} vs missing`); continue; }
    diffSnap(a[k], b[k], `${path}.${k}`, out, max, tol);
    if (out.length >= max) break;
  }
  return out;
}

// ---- the bot (probe/tests/bot.js, unmodified) through a fake page
const require = createRequire(import.meta.url);
export async function runBot({ seed = 1, cls = 'lamplighter', policy = 'careful', maxT = 2400, trace = 0, record = null, skip = null } = {}) {
  const game = makeGame();
  const { G, qa, boot } = game;
  const calls = [], snaps = [];
  let steps = 0;
  if (globalThis.__wrapQA) globalThis.__wrapQA(qa);   // debug hook (bot_diff.mjs)
  // skip: jump straight to a phase (qa.js skipTo) right after the bot starts its run, e.g. 'boss' for the Lamp-Eater
  if (skip) { const s0 = qa.start; qa.start = function (seed) { s0.call(this, seed); qa.skipTo(skip); }; }   // the bot starts twice (before and after its patch)
  if (record) {
    const MUT = ['start', 'class', 'look', 'hold', 'pickCard', 'pick', 'ability', 'navNext', 'pathDist', 'setPaused', 'skipTo'];
    for (const m of MUT) { const f = qa[m]; qa[m] = function (...a) { calls.push([m, ...structuredClone(a)]); return f.apply(this, a); }; }   // structuredClone, not a JSON round-trip: that turns the bot's occasional NaN aim into null
    const fstep = qa.step;
    qa.step = function (dt) {
      calls.push(['step', dt]);
      const r = fstep.call(this, dt);
      steps++;
      if (steps % record.every === 0 && steps >= (record.from || 0)) snaps.push({ call: calls.length, step: steps, state: snapshot(G) });
      return r;
    };
  }
  const page = {
    on: noop,
    async goto(url) { const m = url.match(/seed-(\d+)/); boot(m ? Number(m[1]) : 1); },
    async waitForFunction() {},
    async evaluate(fn, arg) {
      globalThis.__game = qa;
      let code = fn.toString().replace(/import\('\.\/src\/core\/data\.js'\)/g, `import('${src('core/data.js')}')`);
      const f = (0, eval)(`(${code})`);
      return f(arg);
    },
  };
  const { runBot: webBot } = require(path.join(root, 'probe/tests/bot.js'));
  const r = await webBot(page, 'node:', { seed, policy, cls, trace, patch: { __maxT: maxT } });
  return { ...r, calls, snaps, G };
}

// ---- CLI: `node godot/tools/sim.mjs golden [--full]` checks the headless sim against the browser baseline
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd = 'golden', ...rest] = process.argv.slice(2);
  if (cmd === 'golden') {
    const base = JSON.parse(readFileSync(path.join(root, 'probe/tests/golden/baseline.json'), 'utf8'));
    const set = rest.includes('--full') ? 'full' : 'quick';
    const SETS = { quick: { seeds: [3], maxT: 300 }, full: { seeds: [3, 11, 27], maxT: 2400 } };
    let bad = 0;
    for (const seed of SETS[set].seeds) for (const cls of ['lamplighter', 'keeper', 'arcwright', 'tinkerer']) {
      const key = `${set}:${cls}:${seed}`, t0 = Date.now();
      const r = await runBot({ seed, cls, trace: 20, maxT: SETS[set].maxT });
      const got = r.trace.map((x) => x.join(' ')), want = base[key];
      const i = want ? want.findIndex((w, k) => w !== got[k]) : 0;
      const ok = want && i < 0 && want.length === got.length;
      if (!ok) bad++;
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${key}: ${r.end.end}${r.end.night ? ' night ' + r.end.night : ''}, ${got.length} checkpoints, ${((Date.now() - t0) / 1000).toFixed(1)} s` +
        (ok ? '' : want ? ` - differs at ${i < 0 ? Math.min(want.length, got.length) : i}: want "${want[i]}" got "${got[i]}"` : ' - no baseline'));
    }
    process.exit(bad ? 1 : 0);
  }
}
