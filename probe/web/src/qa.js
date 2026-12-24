// QA hooks: window.__game drives the game from tests and the balance bot
// (tests/*.js, tests/bot.js). Main-local state comes in through ctx.
import { musicInfo } from './audio/music.js';
import { DATA } from './core/data.js';
import { barFull, canPick, dealOffer, pickOffer, spawnBarEmbers } from './rules/bar.js';
import { CARD, applyCard, snuffSlow } from './rules/cards.js';
import { poweredAt } from './rules/chain.js';
import { aimPoint, cooldowns, useAbility } from './rules/classes/index.js';
import { pinEnemy, placeTrap, throwDecoy, trapPower } from './rules/classes/tinkerer.js';
import { spawnEnemy, startWatch, watcherCount } from './rules/enemies/index.js';
import { saveHouse } from './rules/houses.js';
import { plantLamp, relightStreetLamp, snuffStreetLamp } from './rules/lamps.js';
import { levelAt, linkBlocked } from './rules/light.js';
import { fieldTo, pathDist, stepAlong } from './rules/nav.js';
import { relightCost, relightCostFor } from './rules/player.js';
import { computeAllStats, depthOf, setPlayerClass, startNight, startStand, updateRun } from './rules/run.js';
import { stationInfo } from './rules/stations.js';
import { endTutorial } from './rules/tutorial.js';
import { firstRoundInfo, firstRoundGoto, continueFirstRound } from './rules/firstRound.js';
import { feedbackUrl, runStats } from './ui/guide.js';
import { teamDawn, teamTick } from './qaTeam.js';

export function installQA(ctx) {
  const { G, STEP, makeSinks, afterPick, leaveToTitle, startFirstRound, leaveFirstRound, chooseCoopClass, coopStart, enterPlay, markPicked, net, pause, pickCard, realAudio, renderCoop, renderNow, renderer, setMusicVol, setVolume, showCoop, simStep, startRun, getPixelRatio } = ctx;
  window.__game = {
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
        oilCost: relightCost(G), pickups: G.pickups.map((p) => ({ x: p.x, z: p.z, from: p.from })), mapRotate: !!G.ui.mapRotate,
        reclaimed: ch.reclaimed,
        surge: { nextIn: G.surge.cur ? 0 : G.surge.nextT, active: !!G.surge.cur, phase: G.surge.cur ? G.surge.cur.phase : null, count: G.surge.count, marker: G.surge.marker() },
        depth: W ? depthOf(G) : 0,
        beacon: W ? { progress: W.beacon.progress, lit: W.beacon.lit, x: W.beacon.x, z: W.beacon.z, useX: W.beacon.useX, useZ: W.beacon.useZ, connected: !!W.beacon.connected } : null,
        hearth: W ? { x: W.hearth.x, z: W.hearth.z } : null, districtSize: W ? W.E : 0,
        lightAtPlayer: G.lightLevelAtPlayer, cards: G.cards.slice(), draft: (G.draft || []).map((c) => c.id),
        stats: { ...G.stats }, nightTime: G.nightStats.time, fps: G.fps, time: G.time, drawCalls: renderer.info.render.calls, pixelRatio: getPixelRatio(),
        coop: G.coop ? { role: G.netRole, players: G.players.length, localId: G.local.id, state: P.state, downT: P.downT } : null,
        // v8
        oilGauge: G.vm.gaugeState ? { ...G.vm.gaugeState } : null,
        station: P.station ? { kind: P.station, dry: !!P.stationDry, refilling: !!P.refilling } : null,
        oilCap: DATA.player.maxOil * DATA.player.oilTrickleCap, atCap: !!P.atCap,
        watchers: G.enemies.filter((e) => !e.dead && (e.state === 'watch' || e.state === 'scatter')).length,
        embers: W ? { embers: W.streetLamps.filter((l) => !l.lit && l.ember).length, dimOnly: W.streetLamps.filter((l) => l.lit && l.dimOnly).length } : null,
        surgeStage: { hush: !!G.surge.hush, quiet: !!(G.surge.quiet && G.surge.quiet(G)), drag: G.surge.drag || 0, flicker: G.surge.lastFlicker || 0 },
      };
    },
    start(seed = 1) { startRun(seed); G.input.exitLock(); },
    leaveToTitle() { leaveToTitle(); },   // v8.9: the pause menu's Main menu -> Leave (solo: back to the title; co-op: leaves the game)
    teleport(x, z) { G.player.x = x; G.player.z = z; renderNow(); },
    look(yaw, pitch = G.player.pitch) { G.player.yaw = yaw; G.player.pitch = pitch; renderNow(); },
    lookAt(x, z, pitch = -0.1) { G.player.yaw = Math.atan2(-(x - G.player.x), -(z - G.player.z)); G.player.pitch = pitch; renderNow(); },
    setPaused(b) { G.paused = !!b; G.manualStep = !!b; },
    step(dt = 1 / 60) { const n = Math.max(1, Math.round(dt / STEP)); if (G.botTeam) teamTick(G, n * STEP); for (let i = 0; i < n; i++) simStep(STEP, i === 0); renderNow(n * STEP); return this.state; },
    // v8.13 balance: an n-player co-op run on this page, players 1..n-1 bot-driven (qaTeam.js). Call after start(seed).
    botTeam(n = 2, classes = null, seed = G.seed) {
      const cl = classes || ['lamplighter', 'arcwright', 'keeper', 'tinkerer'];
      G.coop = n > 1; G.botTeam = n > 1;
      G.roster = Array.from({ length: n }, (_, i) => ({ id: i, remote: i > 0, cls: i === 0 ? G.player.cls : cl[i % cl.length] }));
      startRun(seed); G.input.exitLock();
      for (const P of G.players) if (P.remote) { makeSinks(P); P.net = { b: 0, u: 0, s: 0, my: 0, pl: 0, cy: 0 }; }
      return { players: G.players.map((P) => P.cls), coopScale: G.coopScale, murkHp: G.murkHp, bossHp: G.bossHp };
    },
    team() { return G.players.map((P) => ({ id: P.id, x: +P.x.toFixed(1), z: +P.z.toFixed(1), oil: +P.oil.toFixed(0), state: P.state })); },
    god(b = true) { G.god = !!b; },
    hold(inputs) { G.forceInput = inputs ? { moveX: 0, moveY: 0, ...inputs } : null; },
    spawn(type, x, z) { const e = spawnEnemy(G, type, x, z); e.rise = 1; return G.enemies.length; },
    plant(x, z, type = 'lamp') { plantLamp(G, x, z, type); },
    setOil(v) { G.player.oil = v; },
    relight(i) { relightStreetLamp(G, G.world.streetLamps[i]); },
    saveHouse(i) { saveHouse(G, G.world.houses[i]); },
    houseInfo() { return G.world.houses.map((h) => ({ id: h.id, name: h.name, x: h.x, z: h.z, lanternX: h.lanternX, lanternZ: h.lanternZ, lightX: h.lightX, lightZ: h.lightZ, state: h.state, connected: !!h.connected, anchor: !!h.anchor, seen: !!h.seen })); },
    streetLampInfo() { return G.world.streetLamps.map((l) => ({ id: l.id, x: l.x, z: l.z, lit: l.lit, connected: !!l.connected, gutter: l.gutterT || 0, cutValue: l.cutValue || 0, kind: l.kind, looped: !!(l.lit && l.looped), exposed: !!(l.lit && l.exposed) })); },
    // the chain of light: every source with its link radius and state; links drawn on the ground
    // nodes: every source (root = Hearth or anchored house; looped = two ways home; exposed = one lost link/lamp cuts it off);
    // links: count (kept for old callers); linkList: [i, j, bridge] for links between connected lights (indices into nodes)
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
    pickups() { return G.pickups.map((p) => ({ x: p.x, z: p.z, from: p.from })); },
    mapRotate(on) { if (on !== undefined) G.ui.setMapRotate(!!on); return !!G.ui.mapRotate; },
    mapArrow() { return G.ui.mapArrow ? { ...G.ui.mapArrow } : null; },
    poweredAt(x, z) { return poweredAt(G, x, z); },
    reclaimed() { return G.chain.reclaimed; },
    surgeTimer() { return G.surge.cur ? { active: true, phase: G.surge.cur.phase, t: G.surge.cur.t } : { active: false, nextIn: G.surge.nextT }; },
    forceSurge() { G.surge.force(G); return this.surgeTimer(); },
    // nav: the next point to walk toward (tx, tz) from the player, around the blocks; path distance in metres
    navNext(tx, tz, fx = G.player.x, fz = G.player.z) { const nav = G.world.nav, f = fieldTo(nav, tx, tz, G.time, 1.0); const [x, z] = stepAlong(nav, f, fx, fz); return { x, z, d: pathDist(nav, f, fx, fz) }; },
    pathDist(ax, az, bx, bz) { const nav = G.world.nav, f = fieldTo(nav, bx, bz, G.time, 1.0); return pathDist(nav, f, ax, az); },
    reach() { return G.world.reach; },
    pickCard(i = 0) { if (G.coop) { teamDawn(G); this.coopPick(i); return; } if (G.draft && G.draft[i]) pickCard(G.draft[i]); },
    skipTo(phase) {
      const W = () => G.world;
      if (phase === 'night2' || phase === 'night3') { startNight(G, phase === 'night2' ? 1 : 2); enterPlay(false); }
      else if (phase === 'walk') { startNight(G, G.night); enterPlay(false); }
      else if (phase === 'stand' || phase === 'boss' || phase === 'dawn') {
        if (phase === 'boss' && G.night !== 2) { startNight(G, 2); enterPlay(false); }
        const b = W().beacon; G.player.x = b.useX; G.player.z = b.useZ;
        G.player.yaw = Math.atan2(-(b.x - b.useX), -(b.z - b.useZ));
        startStand(G);
        if (phase !== 'stand') { W().beacon.progress = 1; updateRun(G, 0); }
        if (phase === 'boss') { G.phaseT = 10; updateRun(G, 0); }
        if (phase === 'dawn') { G.phaseT = 10; updateRun(G, 0); }
      } else if (phase === 'win') { G.phase = 'win'; G.onEnd(true); }
      else if (phase === 'lose') { G.onSnuffed(); G.phaseT = 10; updateRun(G, 0); }
      renderNow();
      return G.phase;
    },
    tutorial(on = true) { G.tutorialInTest = !!on; G.ui.hintShown.delete('tutorialDone'); startNight(G, 0); enterPlay(false); renderNow(); return this.tutorialState(); },
    tutorialState() { return G.tut ? { step: G.tut.i, id: G.tut.cur, pressure: G.tut.pressure, hint: G.ui.sticky, t: G.tut.t } : null; },
    endTutorial() { endTutorial(G); },
    // ---- v8.10 the First Round tutorial (flag firstRound; #test-firstround starts in it)
    // firstRound(): where it is: { beat 1-11, id, step, caption, mark (the target), cutSeen, loopHeld, log, lamps A-K, ... }
    firstRound() { return firstRoundInfo(G); },
    frGoto(id) { return firstRoundGoto(G, id); },   // v8.16: jump the First Round to a step (tests)
    // v8.17: press on through an info card (as a click / Space / Enter does; force skips the 0.35 s guard). true if it moved on
    frContinue(force = true) { const r = continueFirstRound(G, force); renderNow(0); return r; },
    startFirstRound(then = 'title') { startFirstRound(then); G.input.exitLock(); return firstRoundInfo(G); },
    skipFirstRound() { leaveFirstRound(G.fr && G.fr.then === 'run' ? 'run' : 'title'); return { phase: G.phase, fr: !!G.fr, title: !document.getElementById('title').classList.contains('hidden') }; },
    // the continue screen ("You're ready"); press its buttons: 'run' | 'title' | 'again'
    frScreen() { return !document.getElementById('frdone').classList.contains('hidden'); },
    frPress(b = 'run') { document.getElementById(b === 'run' ? 'fr-go' : b === 'title' ? 'fr-title' : 'fr-again').click(); return { phase: G.phase, fr: !!G.fr }; },
    // ---- the opening scene (flag intro): introAt(t) stops its clock and draws that moment; introStep(dt) moves it on
    playIntro() { G.intro.play(() => G.ui.screen('title')); G.intro.manual = true; return G.intro.info(); },
    introAt(t) { G.intro.manual = true; G.intro.seek(t); renderNow(); return G.intro.info(); },
    introStep(dt) { G.intro.manual = true; for (let i = 0; i < Math.round(dt * 20); i++) { G.intro.t += 0.05; G.intro.frame(0); } renderNow(); return G.intro.info(); },
    introInfo() { return G.intro.info(); },
    frCaption() { const h = document.getElementById('hint'); return { text: h.textContent, shown: Number(h.style.opacity) > 0 }; },
    hintText() { return document.getElementById('hint').style.opacity > 0 ? document.getElementById('hint').textContent : ''; },
    feedbackUrl: () => feedbackUrl(G), runStats: () => runStats(G),
    pause() { pause(); return G.paused; },
    render: renderNow,
    // ---- co-op (v7)
    net() { return { ...net.info(), lastDrop: net.lastDrop || null, lost: net.lostWhy || null }; },
    players() {
      return G.players.map((P) => ({ id: P.id, name: P.name, x: +P.x.toFixed(2), z: +P.z.toFixed(2), yaw: +P.yaw.toFixed(3), oil: +P.oil.toFixed(1), state: P.state,
        alive: P.alive, downT: +(P.downT || 0).toFixed(1), reviveP: +(P.reviveP || 0).toFixed(2), lamps: P.lamps, beamOn: !!P.beamOn,
        local: P === G.local, remote: !!P.remote, replica: !!P.replica, cards: (P.cards || []).slice(), color: P.color, cls: P.cls, y: +(P.y || 0).toFixed(2), offers: (P.offers || []).map((o) => o.cards.slice()), interact: P.interact && P.interact.target ? { kind: P.interact.target.kind, label: P.interact.target.label, p: +(P.interact.progress || 0).toFixed(2) } : null }));
    },
    hostGame() { realAudio.init(); showCoop('host'); return net.host().then((c) => { renderCoop(); return c; }); },
    // v8.2 class: get, or set (solo: also re-kits the player now; co-op lobby: use coopClass)
    class(c) {
      if (c === undefined) return G.player.cls || G.cls;
      if (!DATA.classes[c]) return null;
      G.cls = c;
      if (G.world && !G.coop) { setPlayerClass(G, G.player, c); renderNow(); }
      return G.player.cls;
    },
    // host QA: re-kit a co-op player with another class mid-run (synced to the clients with the cards)
    qaSetClass(id, c) { const P = G.players.find((Q) => Q.id === id); if (!P || G.netRole === 'client' || !DATA.classes[c]) return null; setPlayerClass(G, P, c); G.cardsDirty = true; return P.cards.slice(); },
    coopClass(c) { chooseCoopClass(c); renderCoop(); return true; },
    lobby() { return (net.lobby || []).map((p) => ({ ...p })); },
    joinGame(code) { realAudio.init(); showCoop('join'); return net.join(code).then((ok) => { if (ok && !G.qaNoAutoClass) net.send({ k: 'cls', c: G.cls }); renderCoop(); return ok; }); },
    coopStart(seed) { coopStart(seed); G.input.exitLock(); return G.phase; },
    setPlayerOil(id, v) { const P = G.players.find((Q) => Q.id === id); if (P) { P.oil = v; if (v <= 0 && P.alive) G.onSnuffed(P); } return P ? P.state : null; },
    coopPick(i = 0) { const P = G.local; if (G.netRole === 'client') { const c = G.draft && G.draft[i]; if (c) { net.send({ k: 'pick', id: c.id }); markPicked(c.id); } } else if (P.draft && P.draft[i] && !P.pick) { P.pick = P.draft[i]; markPicked(P.pick.id); afterPick(); } },
    noRender(b = true) { G.qaNoRender = !!b; },
    // ---- v8
    stations() { return stationInfo(G); },
    embers() { return G.world.streetLamps.filter((l) => l.ember || l.dimOnly).map((l) => ({ id: l.id, x: l.x, z: l.z, lit: !!l.lit, ember: !!l.ember, dimOnly: !!(l.lit && l.dimOnly), connected: !!l.connected })); },
    watchers() { return G.enemies.filter((e) => !e.dead && (e.state === 'watch' || e.state === 'scatter')).map((e) => ({ id: e.id, type: e.type, state: e.state, x: +e.x.toFixed(2), z: +e.z.toFixed(2), watchT: +(e.watchT || 0).toFixed(1), commitAt: e.commitAt })); },
    watcherCount() { return watcherCount(G); },
    watch(type, x, z) { const e = spawnEnemy(G, type, x, z); e.rise = 1; startWatch(G, e, G.player); return e.id; },
    oilGauge() { return G.vm.gaugeState ? { ...G.vm.gaugeState } : null; },
    partnerArcs() { return G.avatars.info(); },
    events(name = 'reclaim') { if (!G.qaEvents) { G.qaEvents = { reclaim: { n: 0, gained: 0 } }; G.on('reclaim', (d) => { G.qaEvents.reclaim.n++; G.qaEvents.reclaim.gained += d.gained; }); } return G.qaEvents[name]; },
    snuff(i, ember = true) { const l = G.world.streetLamps[i]; l.cutValue = 0; l.gutterT = 0; snuffStreetLamp(G, l, ember); return { lit: l.lit, ember: !!l.ember }; },
    setReservoir(kind, id, v) { const o = kind === 'hearth' ? G.world.hearth : G.world.houses.find((h) => h.id === id); if (o) o.res = v; return !!o; },
    teleportPlayer(id, x, z) { const P = G.players.find((Q) => Q.id === id); if (P) { P.x = x; P.z = z; if (P.net) P.net.t = undefined; } return !!P; },
    levelAt(x, z) { return levelAt(G, x, z); },
    // ---- v8.2
    bar() { return G.bar ? { v: G.bar.v, need: G.bar.need, picks: G.barPicks || 0, embers: (G.barEmbers || []).length, full: !!(G.bar.full && G.time - G.bar.full < 2.5) } : null; },
    barEmbers() { return (G.barEmbers || []).map((e) => ({ id: e.id, x: +e.x.toFixed(2), z: +e.z.toFixed(2), tx: +(e.tx ?? e.x).toFixed(2), tz: +(e.tz ?? e.z).toFixed(2), why: e.why, t: +(e.t || 0).toFixed(2), lit: G.world ? poweredAt(G, e.tx ?? e.x, e.tz ?? e.z) : 0 })); },
    spawnEmbers(x, z, n = 1) { spawnBarEmbers(G, x, z, n, 'qa'); return (G.barEmbers || []).length; },
    fillBar(n) { if (!G.bar) return null; if (n === undefined) n = G.bar.need - G.bar.v; G.bar.v += n; if (G.bar.v >= G.bar.need) barFull(G); return this.bar(); },
    offers(id) { const P = id === undefined ? G.local || G.player : G.players.find((Q) => Q.id === id); return P ? { offers: (P.offers || []).map((o) => o.cards.slice()), owed: P.owed || 0, canPick: canPick(P), pause: G.pickPause ? +G.pickPause.t.toFixed(2) : 0 } : null; },
    deal(id) { const P = id === undefined ? G.local || G.player : G.players.find((Q) => Q.id === id); if (!P || G.netRole === 'client') return null; const o = dealOffer(G, P); return o ? o.cards.slice() : null; },
    pick(i = 0, force = false) {
      const P = G.local || G.player;
      if (G.netRole === 'client') { if (!P.offers || !P.offers.length) return null; const id = P.offers[0].cards[i]; net.send({ k: 'cpick', i }); return id || null; }
      const c = pickOffer(G, P, i, force); if (c) renderNow(); return c ? c.id : null;
    },
    ability(slot = 0) {
      const P = G.local || G.player;
      if (G.netRole === 'client') { net.send({ k: 'ab', s: slot }); return { ok: true, sent: true }; }
      const r = useAbility(G, P, slot); renderNow(); return r;
    },
    cooldowns(id) { const P = id === undefined ? G.local || G.player : G.players.find((Q) => Q.id === id); return P ? cooldowns(G, P) : null; },
    aimPoint(range = 12) { return aimPoint(G, G.player, range); },
    flares() { return (G.flares || []).map((f) => ({ id: f.id, x: f.x, z: f.z, left: +(f.until - G.time).toFixed(2), connected: !!f.connected })); },
    sanctuaries() { return (G.sanct || []).map((q) => ({ id: q.id, x: q.x, z: q.z, res: +q.res.toFixed(1), cap: q.cap, owner: q.owner, left: +(q.until - G.time).toFixed(1) })); },
    pickupLamp(i = null) {
      // your nearest planted lamp (or own[i]) and the pickup prompt you see right now (stand beside it and hold({use:true}) to lift it)
      const P = G.player, own = G.lamps.filter((l) => (l.owner || 0) === (P.id || 0));
      const l = i === null ? own.sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0] : own[i];
      if (!l) return null;
      return { x: l.x, z: l.z, cutValue: l.cutValue || 0, label: P.interact.target && P.interact.target.kind === 'pickup' ? P.interact.target.label : null };
    },
    giveCard(id, n = 1) { const P = G.player, c = CARD[id]; if (!c) return null; for (let i = 0; i < n; i++) applyCard(P, c); computeAllStats(G); G.cardsDirty = true; return P.cards.slice(); },
    losBlocked(x1, z1, x2, z2) { return linkBlocked(G.world, x1, z1, x2, z2); },
    qaPickPause(b = true) { G.qaPickPause = !!b; },
    snuffMarks() { return [...(G.snuffMarks || new Map()).values()].filter((m) => G.time - m.t < 0.6).map((m) => ({ x: m.x, z: m.z, f: +m.f.toFixed(2) })); }, // v8.5
    pickPaused() { return !!G.pickPause; },
    jump() { if (G.forceInput) G.forceInput.jump = true; else G.forceInput = { moveX: 0, moveY: 0, jump: true }; return true; },
    playerY(id) { const P = id === undefined ? G.player : G.players.find((Q) => Q.id === id); return P ? +(P.y || 0).toFixed(3) : null; },
    coopState() { return { players: G.players.map((P) => ({ id: P.id, cls: P.cls, cards: P.cards.slice(), offers: (P.offers || []).map((o) => o.cards.slice()), y: +(P.y || 0).toFixed(2), oil: +P.oil.toFixed(1), lamps: P.lamps })), bar: this.bar(), flares: this.flares() }; },
    audioInit() { realAudio.init(); return !!realAudio.ctx; },   // test mode never starts the audio on its own
    // v8.12 flag sfx: the recorded sounds' loading and play counts (null without the flag)
    sfx() { return realAudio.smp ? realAudio.smp.info() : null; },
    sfxCoverage() { return realAudio.smp ? realAudio.smp.coverage() : null; },
    volume(v) { if (v !== undefined) setVolume(v); return realAudio.vol; },
    // v8.8 spectator view: who the camera follows (null = your own eyes) and where the camera is
    spectate() { const c = G.camera.position; return { ...G.spectate.info(), watching: G.watching ? G.watching.id : null, camX: +c.x.toFixed(2), camY: +c.y.toFixed(2), camZ: +c.z.toFixed(2) }; },
    specKey(k) { G.specQ = k; },   // 'next' (click) or 'toggle' (V)
    musicStyle(m) { if (m) G.setMusicStyle(m); return G.musicMode; },   // v8.8 'full' | 'ambient' | 'off'
    music(v, on) { if (v !== undefined && v !== null) setMusicVol(v); if (on !== undefined) G.noMusic = !on; return musicInfo(); }, // MUSIC HOOK (QA)
    // ---- v8.7 the Tinkerer (tinker.js). Host-side state; on a co-op client these read the snapshot copies.
    traps() { return (G.traps || []).map((t) => ({ id: t.id, x: t.x, z: t.z, power: t.power, owner: t.owner, left: t.until ? +(t.until - G.time).toFixed(1) : null })); },
    decoys() { return (G.decoys || []).map((d) => ({ id: d.id, x: d.x, z: d.z, f: +(d.hold ? d.p / d.hold : d.f || 0).toFixed(2), owner: d.owner })); },
    splices() { return (G.splices || []).map((q) => ({ id: q.id, ax: q.ax, az: q.az, bx: q.bx, bz: q.bz, left: +(q.until - G.time).toFixed(1), l3: !!q.l3, bConnected: q.b ? !!q.b.connected : null })); },
    pinned() { return G.enemies.filter((e) => !e.dead && e.pinUntil > G.time).map((e) => ({ id: e.id, type: e.type, x: +e.x.toFixed(2), z: +e.z.toFixed(2), left: +(e.pinUntil - G.time).toFixed(2) })); },
    placeTrap(x, z, level = 1) { if (G.netRole === 'client') return null; const t = placeTrap(G, G.player, x, z, level); return { id: t.id, x: t.x, z: t.z, power: t.power }; },
    placeDecoy(x, z, level = 1) { if (G.netRole === 'client') return null; const d = throwDecoy(G, G.player, x, z, level); return { id: d.id, x: d.x, z: d.z }; },
    pinEnemy(id, secs = 2) { const e = G.enemies.find((q) => q.id === id); return e ? pinEnemy(G, e, secs) : false; },
    trapPower(x, z) { return trapPower(G, x, z); },
    snuffSlow(kind = 'lamp') { return snuffSlow(G, kind); },
    surgeWarn() { return G.surge.warnTime(G); },
    relitCost(i) { const l = G.world.streetLamps[i]; return l ? relightCostFor(G, l) : null; },
    lampWire(i = 0) { const l = G.lamps.filter((q) => q.type === 'tripwire')[i]; return l ? { x: l.x, z: l.z, to: l.wireTo ? { x: l.wireTo.x, z: l.wireTo.z } : null } : null; },
  };
}
