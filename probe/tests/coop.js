// Co-op: a host and a client in two browsers over a local PeerJS signaling server (no internet needed).
// Checks: lobby class choice (one class per player), the run starts on both, the shared ember bar, card offers that
// don't overlap, a client's ability shows on the host, a client's jump shows on the host, a client picks up its trap (v8.9), a guttering client's spectator camera follows the host (v8.8), the host leaving from the pause menu ends the game
// for the client with a message (v8.9), no page errors.
const { PeerServer } = require('peer');
const { newPage, assert } = require('./lib');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function peerServer() {
  return new Promise((resolve) => {
    const s = PeerServer({ port: 0, host: '127.0.0.1', path: '/' }, (srv) => resolve({ port: srv.address().port, close: () => new Promise((r) => srv.close(r)) }));
  });
}

exports.name = 'coop';
exports.run = async ({ browser, url, log }) => {
  const sig = await peerServer();
  const SIG = `#signal=127.0.0.1:${sig.port}`;
  const H = await newPage(browser), C = await newPage(browser);
  try {
    await H.goto(url + SIG); await C.goto(url + SIG); await H.waitForTimeout(1500);
    await H.click('#host-coop');
    await H.waitForFunction(() => /^[A-Z]{5}$/.test(document.getElementById('coop-code').textContent), null, { timeout: 15000 });
    const code = await H.textContent('#coop-code');
    await C.click('#join-coop'); await C.fill('#coop-code-in', code); await C.click('#coop-join-go');
    await H.waitForFunction(() => document.getElementById('coop-players').children.length >= 2, null, { timeout: 20000 });
    await sleep(800);
    // lobby: the host's class is taken for the client; picking it is refused; Keeper works
    await C.evaluate(() => __game.coopClass('lamplighter')); await sleep(600);
    const dup = await H.evaluate(() => __game.lobby().map((p) => p.cls || null));
    assert(dup.filter((c) => c === 'lamplighter').length <= 1, `two players got the same class: ${dup}`);
    await C.click('#cp-coop .cp[data-cls="keeper"]'); await sleep(800);
    const lobby = await H.evaluate(() => __game.lobby().map((p) => p.cls));
    assert(lobby.includes('keeper'), `client could not pick Keeper: ${lobby}`);
    log(`lobby ${JSON.stringify(lobby)}`);
    await H.evaluate(() => { document.getElementById('seed').value = '5'; });
    await H.click('#coop-start');
    await C.waitForFunction(() => __game.state.phase === 'walk', null, { timeout: 15000 });
    await sleep(2000);
    await H.evaluate(() => __game.god(true));
    // v8.13 "character is spinning in multiplayer" (#33): the client's night starts from a network message, so the browser
    // refuses its pointer lock; that used to switch on the edge-turning fallback and the view spun whenever the cursor
    // rested near a screen edge. Now it waits for a click instead (and says so).
    const ci = await C.evaluate(() => ({ noLock: window.G.input.noLock, needClick: window.G.input.needClick, locked: window.G.input.locked }));
    await C.mouse.move(640, 360); await sleep(150); await C.mouse.move(1272, 360, { steps: 4 }); await sleep(150);
    const yawE0 = await C.evaluate(() => window.G.player.yaw); await sleep(1500);
    const yawE1 = await C.evaluate(() => window.G.player.yaw);
    const prompt = await C.evaluate(() => { const e = document.getElementById('lockprompt'); return !!e && !e.classList.contains('hidden'); });
    await C.mouse.move(640, 360);
    log(`client lock after a network start: ${JSON.stringify(ci)}, prompt ${prompt}; cursor at the edge 1.5 s: yaw ${yawE0.toFixed(2)} -> ${yawE1.toFixed(2)}`);
    assert(!ci.noLock, 'a refused network-started pointer lock switched the client to edge turning');
    assert(Math.abs(yawE1 - yawE0) < 0.01, `client view turns on its own with the cursor at the screen edge: ${yawE0} -> ${yawE1}`);
    assert(ci.locked || prompt, 'no "click to look around" prompt while the client waits for a click');
    // ...and teammates' yaw replicates the short way round across +-pi: the host turns through it, both screens draw it
    const turn = [];
    for (let i = 0; i < 24; i++) {
      const w = Math.atan2(Math.sin(2.5 + i * 0.07), Math.cos(2.5 + i * 0.07));
      await H.evaluate((w) => { window.G.player.yaw = w; }, w); await sleep(60);
      turn.push(await C.evaluate(() => { const a = window.G.avatars.map.get(0); return a ? a.g.rotation.y : null; }));
    }
    const wrapA = (d) => Math.atan2(Math.sin(d), Math.cos(d));
    let maxStep = 0; for (let i = 3; i < turn.length; i++) if (turn[i] !== null && turn[i - 1] !== null) maxStep = Math.max(maxStep, Math.abs(wrapA(turn[i] - turn[i - 1])));
    log(`host turned through +-pi: client-drawn avatar yaw ${turn.filter((_, i) => i % 6 === 0).map((v) => v === null ? '-' : v.toFixed(2)).join(' ')}, max step ${maxStep.toFixed(2)} rad`);
    assert(turn[turn.length - 1] !== null && turn[turn.length - 1] < -1.5 && maxStep < 0.6, `teammate avatar yaw across +-pi: max step ${maxStep}, last ${turn[turn.length - 1]} (should have crossed to about -2.3)`);
    // v8.8 team scaling: two lamplighters = Murk caps / surges x1.7 and health x1.1 (DATA.coop)
    // v8.9: the Lamp-Eater's own factor x1.5 (DATA.enemies.lampEater.hpPerExtraPlayer)
    // v8.13 (co-op harder): caps / surges x1.8, health x1.2, the Lamp-Eater x2
    const sc = await H.evaluate(() => [window.G.coopScale, window.G.murkHp, window.G.bossHp]);
    assert(Math.abs(sc[0] - 1.8) < 1e-6 && Math.abs(sc[1] - 1.2) < 1e-6 && Math.abs(sc[2] - 2) < 1e-6, `team scaling for 2 players: ${sc}`);
    const hh = await H.evaluate(() => __game.state.hearth);
    // shared bar: embers the client collects fill the bar on both screens
    await H.evaluate((h) => __game.teleport(h.x + 8, h.z + 8), hh);
    const before = await H.evaluate(() => __game.bar());
    await H.evaluate((h) => __game.spawnEmbers(h.x - 6, h.z - 6, 2), hh);
    await sleep(1800);
    const ems = await H.evaluate(() => __game.barEmbers());
    for (const e of ems) { await Promise.all([C.evaluate((e) => __game.teleport(e.x, e.z), e), H.evaluate((e) => __game.teleportPlayer(1, e.x, e.z), e)]); await sleep(700); }
    await sleep(800);
    const hostBar = await H.evaluate(() => __game.bar()), clientBar = await C.evaluate(() => __game.bar());
    log(`bar ${JSON.stringify(before)} -> host ${JSON.stringify(hostBar)}, client ${JSON.stringify(clientBar)}`);
    assert(JSON.stringify(hostBar) !== JSON.stringify(before), 'client ember pickup did not fill the shared bar');
    // a full bar deals both players, with no card in both hands
    await H.evaluate(() => __game.fillBar()); await sleep(1200);
    const offers = await H.evaluate(() => [__game.offers(0), __game.offers(1)]);
    const o0 = (offers[0].offers[0] || []), o1 = (offers[1].offers[0] || []);
    assert(o0.length && o1.length, `both players should be offered cards: ${JSON.stringify(offers)}`);
    assert(!o0.some((x) => o1.includes(x)), `offers overlap: ${o0} / ${o1}`);
    // a client's ability shows on the host (client as Lamplighter throws a Flare)
    await H.evaluate(() => { __game.qaSetClass(1, 'lamplighter'); __game.qaSetClass(0, 'keeper'); }); await sleep(1200);
    const spot = await H.evaluate(() => { const L = __game.streetLampInfo(), h = __game.state.hearth; const l = L.filter((q) => !q.lit && Math.hypot(q.x - h.x, q.z - h.z) > 30).sort((a, b) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z))[0]; const W = window.G.world, wk = (x, z) => W.nav.walk[Math.floor(z) * W.nav.n + Math.floor(x)];   // v8.15: open ground by the lamp, facing open street (street districts are not a grid)
      const near = [[2, 2], [-2, 2], [2, -2], [-2, -2], [0, 2], [2, 0], [0, -2], [-2, 0]].map(([a, b]) => [l.x + a, l.z + b]).find(([x, z]) => wk(x, z)) || [l.x, l.z];
      let look = [near[0] + 6, near[1]]; for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, p = [near[0] + Math.cos(a) * 6, near[1] + Math.sin(a) * 6]; if ([1, 2, 3, 4, 5, 6].every((t) => wk(near[0] + Math.cos(a) * t, near[1] + Math.sin(a) * t))) { look = p; break; } }
      return { x: near[0], z: near[1], lx: look[0], lz: look[1] }; });
    await Promise.all([C.evaluate((s) => { __game.teleport(s.x, s.z); __game.lookAt(s.lx, s.lz, -0.2); }, spot), H.evaluate((s) => __game.teleportPlayer(1, s.x, s.z), spot)]);
    await sleep(1500);
    await C.evaluate(() => __game.ability(0)); await sleep(1000);
    const flares = await H.evaluate(() => __game.flares());
    assert(flares.length > 0, 'the host does not see the client\'s Flare');
    // a client's jump shows on the host
    await C.evaluate(() => __game.jump());
    let maxY = 0; for (let i = 0; i < 8; i++) { await sleep(90); maxY = Math.max(maxY, await H.evaluate(() => __game.playerY(1))); }
    await C.evaluate(() => __game.hold(null));
    assert(maxY > 0.2, `client jump not seen on the host (max y ${maxY})`);
    log(`offers ok, flare seen, jump ${maxY.toFixed(2)} m`);
    // v8.9 a client picks up their own Snap Trap (hold E): it goes on both screens, the prompt reached the client
    await H.evaluate(() => __game.qaSetClass(1, 'tinkerer')); await sleep(1200);
    await C.evaluate(() => __game.ability(0)); await sleep(1000);
    const trap = await H.evaluate(() => (window.G.traps || []).find((t) => t.owner === 1));
    assert(trap, 'the host does not see the client\'s Snap Trap');
    assert(await C.waitForFunction(() => (window.G.traps || []).length > 0, null, { timeout: 5000 }).then(() => true, () => false), 'the client does not see its own trap');
    await Promise.all([C.evaluate((t) => { __game.teleport(t.x + 0.6, t.z); __game.lookAt(t.x, t.z, -0.6); }, trap), H.evaluate((t) => __game.teleportPlayer(1, t.x + 0.6, t.z), trap)]);
    await sleep(1000);
    const tlabel = await C.evaluate(() => { const t = window.G.player.interact.target; return t ? t.label : ''; });
    const cdOf = () => H.evaluate(() => { const G = window.G, P = G.players.find((q) => q.id === 1); return P.cd.snap_trap - G.time; });
    const cd0 = await cdOf();
    await C.evaluate(() => __game.hold({ use: true }));
    await sleep(3000);   // the hold is 0.6 s (Tinkerer) of game time; headless runs slow under load
    await C.evaluate(() => __game.hold(null));
    await sleep(800);
    const left = await Promise.all([H.evaluate(() => (window.G.traps || []).length), C.evaluate(() => (window.G.traps || []).length)]);
    const cd1 = await cdOf();
    log(`trap pickup: prompt "${tlabel}", traps left host ${left[0]}, client ${left[1]}, cooldown ${cd0.toFixed(1)} -> ${cd1.toFixed(1)} s`);
    assert(cd1 < cd0 - 3, `no cooldown refund: ${cd0} -> ${cd1}`);
    assert(/trap/i.test(tlabel), `client prompt for its trap: "${tlabel}"`);
    assert(left[0] === 0 && left[1] === 0, `trap not picked up on both screens: ${left}`);
    // v8.8 fog of war: a house the CLIENT walks up to shows as found on both screens; a far one stays hidden on both
    const fh = await H.evaluate(() => { const h = __game.state.hearth, I = __game.houseInfo().filter((q) => !q.seen && q.state === 'dark').sort((a, b) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z)); return { near: I[0], far: I[I.length - 1] }; });
    await Promise.all([C.evaluate((q) => __game.teleport(q.lightX, q.lightZ), fh.near), H.evaluate((q) => __game.teleportPlayer(1, q.lightX, q.lightZ), fh.near)]);
    await sleep(1500);
    const seenH = await H.evaluate((ids) => ids.map((i) => __game.houseInfo()[i].seen), [fh.near.id, fh.far.id]);
    const seenC = await C.evaluate((ids) => ids.map((i) => __game.houseInfo()[i].seen), [fh.near.id, fh.far.id]);
    log(`fog: house found by the client: host ${seenH[0]}, client ${seenC[0]}; far house: host ${seenH[1]}, client ${seenC[1]}`);
    assert(seenH[0] && seenC[0] && !seenH[1] && !seenC[1], 'fog of war (house found) did not replicate');
    // v8.8 spectator view: a guttering client's camera follows the standing host (behind them, a few metres off)
    await H.evaluate(() => __game.setPlayerOil(1, 0));
    await C.waitForFunction(() => __game.spectate().watching === 0, null, { timeout: 20000 });
    await sleep(600);
    const sp = await C.evaluate(() => __game.spectate()), hp = await H.evaluate(() => __game.players().find((p) => p.id === 0));
    const camD = Math.hypot(sp.camX - hp.x, sp.camZ - hp.z);
    assert(camD < 6 && sp.camY > 1.5, `spectating client camera not near the host: ${JSON.stringify(sp)} host ${hp.x.toFixed(1)},${hp.z.toFixed(1)}`);
    await C.evaluate(() => __game.specKey('toggle')); await sleep(400);
    assert((await C.evaluate(() => __game.spectate())).watching === null, 'V did not return the client to its own view');
    log(`spectator: client camera ${camD.toFixed(1)} m from the host, V returns to own view`);
    // v8.9 the host leaves from the pause menu (Main menu -> Leave): the game ends for the client with a clear message
    await H.evaluate(() => __game.pause()); await sleep(300);
    await H.click('#leave'); await H.click('#leave-yes');
    await C.waitForFunction(() => !document.getElementById('coop').classList.contains('hidden') && /host left/i.test(document.getElementById('coop-error').textContent), null, { timeout: 20000 });
    log(`host left: client sees "${await C.textContent('#coop-title')}: ${await C.textContent('#coop-error')}"`);
    await sleep(1000);   // the host page reloads to its title
    const errs = [...H.errs.map((e) => 'host ' + e), ...C.errs.map((e) => 'client ' + e)].filter((e) => !/peer|WebSocket|ERR_/i.test(e));
    assert(errs.length === 0, errs.join(' | '));
  } finally {
    await H.close(); await C.close(); await sig.close();
  }
};
