// The First Round tutorial (v8.10, flag firstRound): a bot plays the whole scripted street through window.__game, as a
// player would (walking on the nav grid, looking, holding E / the beam, right-click planting, picking a card), and
// checks every beat comes in order, the Snuffer's cut really cuts the lights past the gap (and they come back), the loop
// holds through the second strike, the player never goes down, and it ends on the continue screen. Then: skipping.
// Screenshots of every beat: --shots[=DIR] (default the system temp dir, firstround/).
const path = require('path');
const fs = require('fs');
const os = require('os');
const { newPage, openGame, assert } = require('./lib');

exports.name = 'firstround';
exports.run = async ({ browser, url, log, args = [] }) => {
  const shotArg = args.find((a) => a.startsWith('--shots'));
  const shotDir = shotArg ? (shotArg.split('=')[1] || path.join(os.tmpdir(), 'firstround')) : null;
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

  // ---------------------------------------------------------------- the full play-through
  const page = await newPage(browser, { width: 1280, height: 720 });
  await openGame(page, url, '#test-firstround');
  await page.waitForFunction(() => __game.firstRound() && __game.state.phase === 'walk');
  await page.evaluate(() => { __game.setPaused(true); __game.noRender(true); });
  const shot = async (name) => {
    if (!shotDir) return;
    // face the beat's target (as a player would when reading the caption), then draw
    await page.evaluate(() => { const m = (__game.firstRound() || {}).mark; if (m) __game.lookAt(m.x, m.z, -0.12); __game.noRender(false); __game.render(0.3); __game.render(0.3); });
    await page.screenshot({ path: path.join(shotDir, name + '.png') });
    await page.evaluate(() => __game.noRender(true));
  };
  // one bot step in the page: walk toward the current target, do what the beat asks
  const drive = (maxSec) => page.evaluate((maxSec) => {
    const g = __game, G = window.G;
    const st = () => g.firstRound();
    const P = () => G.player;
    const out = { minOil: 1e9, downs: 0, phases: [] };
    const tick = (inp, dt = 0.1) => { g.hold(inp); g.step(dt); const p = P(); out.minOil = Math.min(out.minOil, p.oil); if (!p.alive || G.phase === 'snuffed') out.downs++; };
    // walk toward (x, z) along the nav grid until within r m (or t s pass)
    const walk = (x, z, r = 1.2, t = 20, extra = {}) => {
      for (let k = 0; k < t * 10; k++) {
        const p = P(); if (Math.hypot(x - p.x, z - p.z) <= r) return true;
        const n = g.navNext(x, z);
        const tx = Math.hypot(x - p.x, z - p.z) < 3 ? x : n.x, tz = Math.hypot(x - p.x, z - p.z) < 3 ? z : n.z;
        g.lookAt(tx, tz, -0.15);
        tick({ moveY: 1, ...extra });
      }
      return false;
    };
    const holdUse = (lx, lz, t = 4, y = -0.1) => { for (let k = 0; k < t * 10; k++) { g.lookAt(lx, lz, y); tick({ use: true }); } };
    const id0 = st().id;
    const t0 = G.time;
    while (G.time - t0 < maxSec) {
      const s = st();
      if (!s || s.done || G.phase === 'frDone' || G.phase === 'frEnd') break;
      if (s.id !== id0) break;
      if (s.ready) { tick({}, 0.25); continue; }   // done: the caption is still being read (v8.14)
      const m = s.mark, L = s.lamps;
      const nearLamp = (k) => { const l = L[k]; const p = P(); const a = Math.atan2(p.x - l.x, p.z - l.z); return [l.x + Math.sin(a) * 1.4, l.z + Math.cos(a) * 1.4]; };
      const relight = (k) => { const [x, z] = nearLamp(k); walk(x, z, 0.9); holdUse(L[k].x, L[k].z, 2.5, 0.25); };
      switch (s.id) {
        case 'leave': walk(m.x, m.z, 1.0, 10); tick({}, 0.5); break;
        case 'relightA': relight('A'); break;
        case 'relightB': relight('B'); break;
        case 'relightC': relight('C'); break;
        case 'beam': {
          const e = G.enemies.find((q) => !q.dead && q.type === 'wisp');
          if (!e) { tick({}); break; }
          g.lookAt(e.x, e.z, -0.05); tick({ beam: true }, 0.05);
          break;
        }
        case 'ability': g.ability(0); tick({}, 0.3); break;
        case 'plant': {
          // stand 2 m short of the amber spot, facing it, and right-click (lamps land DATA.lamps.plantDistance ahead)
          const d = G.data.lamps.plantDistance, p = P();
          const a = Math.atan2(p.x - m.x, p.z - m.z);
          walk(m.x + Math.sin(a) * d, m.z + Math.cos(a) * d, 0.4);
          g.lookAt(m.x, m.z, -0.3); tick({ plantPressed: true }); tick({}, 0.5);
          break;
        }
        case 'bridge': relight('E'); break;
        case 'snuffer': { const c = L.C; walk(c.x - 3, c.z - 4, 1); g.lookAt(c.x, c.z, 0.1); tick({}, 0.2); break; }
        case 'cut': relight('C'); break;
        case 'loop': { const k = ['F', 'G', 'H', 'I'].find((q) => !(L[q].lit && L[q].connected)); if (k) relight(k); else tick({}, 0.3); break; }
        case 'strike': { const c = L.C; walk(c.x - 3, c.z - 4, 1); g.lookAt(c.x, c.z, 0.1); tick({}, 0.2); break; }
        case 'house': { const h = s.house; walk(h.lanternX - 1.2, h.lanternZ - 0.6, 0.6); holdUse(h.lanternX, h.lanternZ, 3, 0); break; }
        case 'embers': { if (m) walk(m.x, m.z, 0.3, 4); else tick({}, 0.2); break; }
        case 'card': { const p = P(); if ((p.connLevel || 0) < 1 && s.station) walk(s.station.x, s.station.z, 0.6, 6); g.pick(0); tick({}, 0.2); break; }
        case 'station': walk(m.x, m.z, 0.4, 10); tick({}, 0.5); break;
        case 'beaconLamp': relight('J'); break;
        case 'surge': {
          const foes = G.enemies.filter((q) => !q.dead);
          const J = L.J;
          if (Math.hypot(P().x - J.x, P().z - J.z) > 5) { walk(J.x - 2, J.z - 3, 1.5, 3); break; }
          if (!foes.length) { tick({}, 0.2); break; }
          const p = P(); foes.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
          g.lookAt(foes[0].x, foes[0].z, -0.05); tick({ beam: P().heat < 0.85 }, 0.05);
          break;
        }
        case 'beacon': {
          if (m && m.kind !== 'beacon') { const k = 'J'; relight(k); break; }
          const b = G.world.beacon; walk(b.useX, b.useZ, 0.6); holdUse(b.x, b.z, 2, 0); break;
        }
        case 'stand': {
          const b = G.world.beacon, foes = G.enemies.filter((q) => !q.dead);
          if (Math.hypot(P().x - b.x, P().z - b.z) > 6) { walk(b.useX, b.useZ, 1); break; }
          if (foes.length) { const f = foes[0]; g.lookAt(f.x, f.z, -0.05); tick({ beam: P().heat < 0.85 }, 0.1); }
          else tick({}, 0.25);
          break;
        }
        default: tick({}, 0.25);   // info steps move on by themselves
      }
    }
    g.hold(null);
    out.after = st();
    out.phase = G.phase;
    return out;
  }, maxSec);

  const seen = [];
  let minOil = 1e9, downs = 0, info = await page.evaluate(() => __game.firstRound());
  const want = ['goal', 'leave', 'oil', 'relightA', 'linked', 'district', 'relightB', 'relightC', 'rings', 'beam', 'lightBurns', 'levels', 'levelsOil', 'ability', 'plant', 'bridge', 'lampsMore', 'snuffer', 'cut',
    'loop', 'strike', 'loopsProtect', 'house', 'saved', 'embers', 'card', 'lowOil', 'down', 'station', 'beaconLamp', 'surge', 'beacon', 'stand'];
  let cutShot = false, sawFill = false, burned = null, unseen = null, ticked = false;
  // v8.14: facing away from lamp C, the scripted Snuffer neither rises nor snuffs, and the edge arrow shows; facing it, it does
  const lookAway = (k) => page.evaluate((k) => {
    const g = __game, G = window.G, c = g.firstRound().lamps.C, p = G.player;
    const sn = () => G.enemies.filter((e) => !e.dead && e.type === 'snuffer').map((e) => +(e.snuffT || 0).toFixed(3)).join(',');
    let s1 = null;
    for (let i = 0; i < 60; i++) { g.lookAt(p.x - (c.x - p.x), p.z - (c.z - p.z), -0.1); g.hold({}); g.step(0.1); if (i === 5) s1 = sn(); }
    const s2 = sn();
    g.noRender(false); g.render(0.1); g.render(0.1); const fm = document.getElementById('frmark'), edge = fm.classList.contains('edge') && !fm.classList.contains('hidden'); g.noRender(true);
    const s = g.firstRound();
    return { k, id: s.id, lit: s.lamps.C.lit, snuffers: G.enemies.filter((e) => !e.dead && e.type === 'snuffer').map((e) => ({ hold: !!e.hold, snuffT: +(e.snuffT || 0).toFixed(2) })), paused: s1 === s2, edge, caption: s.caption };
  }, k);
  for (let guard = 0; guard < 80; guard++) {
    if (!info || info.done) break;
    if (!seen.includes(info.id)) {
      seen.push(info.id);
      await shot(`${String(info.beat).padStart(2, '0')}-${String(seen.length).padStart(2, '0')}-${info.id}`);
    }
    if (info.id === 'snuffer' || info.id === 'strike') {
      // walk the bot to the lamp's street first (the snuffer case does), then turn away for 6 s
      if (info.id === 'strike') await page.evaluate(() => { const g = __game, G = window.G, c = g.firstRound().lamps.C; for (let k = 0; k < 300 && Math.hypot(G.player.x - (c.x - 3), G.player.z - (c.z - 4)) > 1; k++) { const n = g.navNext(c.x - 3, c.z - 4); g.lookAt(n.x, n.z, -0.1); g.hold({ moveY: 1 }); g.step(0.1); } g.hold(null); });
      const a = await lookAway(info.id);
      log(`facing away at ${info.id}: ${JSON.stringify(a)}`);
      if (info.id === 'snuffer') unseen = a;
      assert(a.id === info.id && a.lit, `${info.id}: the middle lamp went out while the player looked away`);
      assert(a.paused && a.snuffers.every((e) => e.hold), `${info.id}: a Snuffer worked out of sight: ${JSON.stringify(a.snuffers)}`);
      assert(a.edge, `${info.id}: no edge arrow while the target was behind the player`);
      if (shotDir && info.id === 'snuffer') { await page.evaluate(() => { __game.noRender(false); __game.render(0.3); __game.render(0.3); }); await page.screenshot({ path: path.join(shotDir, '05-11b-edge-arrow.png') }); await page.evaluate(() => __game.noRender(true)); }
    }
    if (info.id === 'beam') {
      // v8.14: hold fire by lamp C and let the first Wisp come into the light: it burns, and the caption says so
      const w = await page.evaluate(() => {
        const g = __game, G = window.G, out = { burnCap: null, burnLabel: null };
        for (let k = 0; k < 120; k++) {
          const e = G.enemies.find((q) => !q.dead && q.type === 'wisp'); if (!e) break;
          g.lookAt(e.x, e.z, -0.05); g.hold({}); g.step(0.1);
          const s = g.firstRound();
          if (s.id === 'beam' && /burning/.test(s.caption)) { out.burnCap = s.caption; out.burnLabel = s.mark && s.mark.label; break; }
        }
        g.hold(null);
        return out;
      });
      log(`the first Wisp in the lamp's light: ${JSON.stringify(w)}`);
      assert(w.burnCap && /Burning/.test(w.burnLabel || ''), 'beat 3: the light burning the first Wisp was not called out');
      if (shotDir) { await page.evaluate(() => { __game.noRender(false); __game.render(0.3); __game.render(0.3); }); await page.screenshot({ path: path.join(shotDir, '03-07b-wisp-burning.png') }); await page.evaluate(() => __game.noRender(true)); }
    }
    if (info.id === 'relightA') {
      // "charging": half a hold, then let go: the caption says what is happening
      const c = await page.evaluate(() => {
        const g = __game, G = window.G, A = g.firstRound().lamps.A, out = {};
        for (let k = 0; k < 300 && Math.hypot(G.player.x - A.x, G.player.z - A.z) > 1.4; k++) { const n = g.navNext(A.x, A.z); g.lookAt(n.x, n.z, -0.1); g.hold({ moveY: 1 }); g.step(0.1); }
        for (let k = 0; k < 4; k++) { g.lookAt(A.x, A.z, 0.25); g.hold({ use: true }); g.step(0.1); }
        out.holding = g.firstRound().caption; out.fill = g.firstRound().fill;
        g.noRender(false); g.render(0.1); g.render(0.1); g.noRender(true);
        g.hold({}); g.step(0.1); g.step(0.1);
        out.released = g.firstRound().caption; out.fill2 = g.firstRound().fill;
        g.hold(null);
        return out;
      });
      log(`charging: ${JSON.stringify(c)}`);
      sawFill = c.fill === 'filling' && c.fill2 === 'paused' && /ring fills/.test(c.holding) && /Not yet/.test(c.released);
      assert(sawFill, `relightA: no hold-E feedback: ${JSON.stringify(c)}`);
      if (shotDir) { await page.evaluate(() => { const g = __game, A = g.firstRound().lamps.A; g.lookAt(A.x, A.z, 0.25); g.hold({ use: true }); g.step(0.1); g.hold(null); g.noRender(false); g.render(0.3); g.render(0.3); }); await page.screenshot({ path: path.join(shotDir, '02-03b-charging.png') }); await page.evaluate(() => __game.noRender(true)); }
    }
    const r = await drive(info.id === 'surge' || info.id === 'stand' ? 60 : 45);
    if (r.after && r.after.id === 'lightBurns' && burned === null) burned = r.after.burned;
    if (r.after && r.after.ready && /^\u2714/.test(r.after.caption || '')) ticked = true;
    minOil = Math.min(minOil, r.minOil); downs += r.downs;
    // beat 5: a frame of the cut (the lights past the gap flickering teal)
    if (!cutShot && r.after && r.after.id === 'cut') { cutShot = true; await page.evaluate(() => { __game.step(1.5); }); await shot('05-cut-flicker'); }
    if (r.after && r.after.id === info.id && !r.after.done) {
      const dbg = await page.evaluate(() => ({ p: [window.G.player.x, window.G.player.z, window.G.player.oil], it: __game.state.player.interact, planted: __game.state.lamps, links: __game.chainInfo().linkList, lamps: __game.firstRound().lamps }));
      throw new Error(`stuck on step ${info.id}: ${r.after.caption} ${JSON.stringify(dbg)}`);
    }
    info = r.after;
    if (r.phase === 'frDone' || r.phase === 'frEnd') break;
  }
  await shot('11-zz-ready');
  // the stand's "You're ready" plays 3 s, then the continue screen
  await page.evaluate(() => { for (let i = 0; i < 40 && window.G.phase !== 'frEnd'; i++) __game.step(0.1); });
  const end = await page.evaluate(() => ({ fr: __game.firstRound(), screen: __game.frScreen(), phase: window.G.phase, alive: window.G.player.alive, downs: window.G.stats.downs || 0 }));
  await shot('12-continue-screen');
  const order = end.fr.log.map((e) => e.id);
  const beats = end.fr.log.map((e) => e.beat);
  log(`steps: ${order.join(' > ')}`);
  log(`tutorial time ${end.fr.t.toFixed(0)} s (game time); min oil ${minOil.toFixed(1)}; cut seen at ${end.fr.cutAt} s; loop held: ${end.fr.loopHeld}; first Wisp burned by the light: ${burned}`);
  // v8.14: no caption is replaced before it could be read (2.5 s at least, longer for longer lines)
  const durs = end.fr.log.slice(1).map((e, i) => [end.fr.log[i].id, +(e.t - end.fr.log[i].t).toFixed(2)]);
  log(`step times: ${durs.map(([id, d]) => `${id} ${d}`).join(', ')}`);
  for (const [id, d] of durs) assert(d >= 2.5 - 0.11, `step ${id} lasted only ${d} s: too short to read`);
  assert(page.errs.length === 0, page.errs.join(' | '));
  assert(JSON.stringify(order) === JSON.stringify([...want, 'done']), `steps out of order: ${order.join(',')}`);
  for (let i = 1; i < beats.length; i++) assert(beats[i] >= beats[i - 1], 'beats went backwards');
  assert(new Set(beats).size === 11, `expected 11 beats, saw ${[...new Set(beats)].join(',')}`);
  assert(end.fr.cutSeen, 'beat 5: the Snuffer\u2019s strike never cut off the lights past the gap');
  assert(end.fr.lamps.E.lit && end.fr.lamps.E.connected, 'beat 5: lamp E was not brought back');
  assert(end.fr.loopHeld === true, 'beat 6: the loop did not hold through the second strike');
  assert(downs === 0 && end.downs === 0 && end.alive, 'the player went down in the tutorial');
  assert(minOil >= 10 - 1e-6, `oil went under the floor: ${minOil}`);
  assert(end.screen && end.phase === 'frEnd', `did not end on the continue screen (phase ${end.phase})`);
  // continue -> the normal run starts (night 1, no tutorial)
  const go = await page.evaluate(() => { const r = __game.frPress('run'); const s = __game.state; return { ...r, night: s.night, phase: s.phase, world: window.G.world.authored || null }; });
  assert(go.phase === 'walk' && !go.fr && go.night === 1 && !go.world, `continue did not start night 1: ${JSON.stringify(go)}`);
  log('continue -> night 1 of a normal run');
  await page.close();

  // ---------------------------------------------------------------- v8.16: walls of Murk, the beacon lock, the ember step
  const p3 = await newPage(browser, { width: 1280, height: 720 });
  await openGame(p3, url, '#test-firstround');
  await p3.waitForFunction(() => __game.firstRound() && __game.state.phase === 'walk');
  const gate = await p3.evaluate(() => {
    const g = __game, G = window.G; g.setPaused(true); g.noRender(true);
    const wall = (id) => g.firstRound().walls.find((w) => w.id === id).active;
    // run north up the street past lamp B, sprinting, for 4 s
    const run = () => { G.player.x = 29.5; G.player.z = 30; let maxZ = -1e9; for (let i = 0; i < 40; i++) { G.player.yaw = Math.PI; G.player.pitch = 0; g.hold({ moveY: 1, sprint: true }); g.step(0.1); maxZ = Math.max(maxZ, G.player.z); } g.hold(null); return +maxZ.toFixed(2); };
    const out = { before: { wall: wall('toC'), maxZ: run(), hits: g.firstRound().wallHits, toast: [...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent).join(' | ') } };
    // the beacon can't be lit before its step: stand at its foot and hold E
    const b = G.world.beacon;
    G.player.x = b.useX; G.player.z = b.useZ;
    let saw = null;
    for (let i = 0; i < 30; i++) { g.lookAt(b.x, b.z, 0); g.hold({ use: true }); g.step(0.1); saw = saw || g.state.player.interact; }
    g.hold(null);
    out.beacon = { locked: g.firstRound().beaconLocked, interact: saw, phase: G.phase };
    // the step that needs the street: the wall lifts and the same run goes through
    g.frGoto('relightC');
    out.after = { wall: wall('toC'), maxZ: run(), id: g.firstRound().id };
    out.walls = g.firstRound().walls.filter((w) => w.active).map((w) => w.id);
    // the beacon's step unlocks it
    g.frGoto('beacon');
    G.player.x = b.useX; G.player.z = b.useZ; g.lookAt(b.x, b.z, 0); g.hold({}); g.step(0.1); g.hold(null);
    out.beacon2 = { locked: g.firstRound().beaconLocked, interact: g.state.player.interact };
    return out;
  });
  log(`walls of Murk / beacon lock: ${JSON.stringify(gate)}`);
  assert(gate.before.wall && gate.before.maxZ < 33.5 && gate.before.hits > 0, `the Murk wall north of lamp B did not stop the run ahead: ${JSON.stringify(gate.before)}`);
  assert(/Murk is too thick/.test(gate.before.toast), 'no "The Murk is too thick" line at the wall');
  assert(gate.beacon.locked && gate.beacon.interact !== 'beacon' && gate.beacon.phase === 'walk', `the beacon could be used before its step: ${JSON.stringify(gate.beacon)}`);
  assert(!gate.after.wall && gate.after.maxZ > 38, `the wall did not lift for its step: ${JSON.stringify(gate.after)}`);
  assert(!gate.beacon2.locked && gate.beacon2.interact === 'beacon', `the beacon step did not unlock the beacon: ${JSON.stringify(gate.beacon2)}`);
  if (shotDir) {
    // the wall from the street, close up
    await p3.evaluate(() => { const g = __game, G = window.G; g.frGoto('relightB'); G.player.x = 29.5; G.player.z = 27; g.look(Math.PI, 0.05); g.hold({ moveY: 1 }); for (let i = 0; i < 30; i++) { G.player.yaw = Math.PI; g.step(0.1); } g.hold(null); g.noRender(false); g.render(0.3); g.render(0.3); });
    await p3.screenshot({ path: path.join(shotDir, 'murk-wall.png') });
  }
  assert(p3.errs.length === 0, p3.errs.join(' | '));
  await p3.close();

  // #35 "the ember despawned and I couldn't continue": the house's embers all picked up before beat 8 set the bar to them
  const p4 = await newPage(browser, { width: 960, height: 540 });
  await openGame(p4, url, '#test-firstround');
  await p4.waitForFunction(() => __game.firstRound() && __game.state.phase === 'walk');
  const emb = await p4.evaluate(() => {
    const g = __game, G = window.G; g.setPaused(true); g.noRender(true);
    g.frGoto('saved'); G.barEmbers.length = 0;   // as if every ember was grabbed while the save caption was read
    for (let i = 0; i < 80 && g.firstRound().id !== 'embers'; i++) g.step(0.1);
    for (let i = 0; i < 5; i++) g.step(0.1);
    const out = { id: g.firstRound().id, embers: G.barEmbers.length, need: G.bar.need, v: G.bar.v, respawns: g.firstRound().emberRespawns, mark: !!g.firstRound().mark };
    // pick them up one by one (walking into them), and the cards come
    for (let k = 0; k < 12 && g.firstRound().id === 'embers' && !g.firstRound().ready; k++) {
      const e = G.barEmbers[0]; if (!e) { g.step(0.2); continue; }
      G.player.x = e.x; G.player.z = e.z; g.step(0.1); g.step(0.1);
    }
    for (let i = 0; i < 60 && g.firstRound().id === 'embers'; i++) g.step(0.1);
    out.next = g.firstRound().id; out.offers = (G.player.offers || []).length;
    return out;
  });
  log(`embers gone before beat 8: ${JSON.stringify(emb)}`);
  assert(emb.id === 'embers' && emb.embers >= emb.need - emb.v && emb.embers > 0 && emb.respawns > 0 && emb.mark, `the ember step had nothing to pick up: ${JSON.stringify(emb)}`);
  assert(emb.next === 'card' && emb.offers > 0, `the ember step soft-locked: ${JSON.stringify(emb)}`);
  assert(p4.errs.length === 0, p4.errs.join(' | '));
  await p4.close();

  // ---------------------------------------------------------------- skipping
  const p2 = await newPage(browser, { width: 960, height: 540 });
  await openGame(p2, url, '#test-firstround');
  await p2.waitForFunction(() => __game.firstRound() && __game.state.phase === 'walk');
  const sk = await p2.evaluate(() => {
    const g = __game; g.setPaused(true); g.step(1);
    const before = g.firstRound();
    // Esc -> the pause menu shows "Skip tutorial"
    g.pause();
    const btn = document.getElementById('skip-tut'), shown = !btn.classList.contains('hidden');
    btn.click();
    const after = { fr: !!window.G.fr, title: !document.getElementById('title').classList.contains('hidden'), phase: window.G.phase, done: window.G.ui.hintShown.has('tutorialDone') };
    // the Tutorial button on the title starts it again; skipping from there goes back to the title
    document.getElementById('play-tut').click(); g.setPaused(true);
    const again = g.firstRound();
    const r2 = g.skipFirstRound();
    // an auto-started tutorial (from Play solo) skips into night 1
    g.startFirstRound('run'); g.setPaused(true);
    const r3 = g.skipFirstRound(); const s3 = g.state;
    return { before: before.id, shown, after, again: again && again.id, r2, r3, night: s3.night, phase3: s3.phase, world3: window.G.world.authored || null };
  });
  log(`skip: ${JSON.stringify(sk)}`);
  assert(p2.errs.length === 0, p2.errs.join(' | '));
  assert(sk.shown, 'the pause menu has no Skip tutorial button in the tutorial');
  assert(!sk.after.fr && sk.after.title && sk.after.done, 'Skip tutorial (from #test-firstround) did not return to the title and mark it done');
  assert(sk.again === 'goal' && !sk.r2.fr && sk.r2.title, 'the Tutorial button / skip back to the title failed');
  assert(!sk.r3.fr && sk.phase3 === 'walk' && sk.night === 1 && !sk.world3, 'skipping an auto-started tutorial did not start night 1');
  await p2.close();
};
