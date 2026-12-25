// v8.12 co-op with the recorded sounds (flag sfx on both machines; run by `npm run test:coop` after coop):
//   - the client hears the Murk's footsteps, voices and presence loop from the replicated state alone (nothing new is
//     sent for them), and a world sound and the Wisp's tell the host's rules make;
//   - personal sounds stay personal: the host's hurt plays only on the host, the client's hurt only on the client;
//   - the client hears its own footsteps.
const { PeerServer } = require('peer');
const { newPage, assert } = require('./lib');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const peerServer = () => new Promise((resolve) => { PeerServer({ port: 0, host: '127.0.0.1', path: '/' }, (srv) => resolve({ close: () => new Promise((r) => srv.close(r)), port: srv.address().port })); });
const started = (page) => page.evaluate(() => ({ ...__game.sfx().started }));
const diff = (a, b) => Object.fromEntries(Object.keys(b).filter((k) => (b[k] || 0) > (a[k] || 0)).map((k) => [k, b[k] - (a[k] || 0)]));

exports.name = 'sfxcoop';
exports.run = async ({ browser, url, log }) => {
  const sig = await peerServer();
  const HASH = `#signal=127.0.0.1:${sig.port}&flags=sfx`;
  const H = await newPage(browser, { width: 480, height: 300 }), C = await newPage(browser, { width: 480, height: 300 });
  try {
    await H.goto(url + HASH); await C.goto(url + HASH); await H.waitForTimeout(1500);
    await H.click('#host-coop');
    await H.waitForFunction(() => /^[A-Z]{5}$/.test(document.getElementById('coop-code').textContent), null, { timeout: 15000 });
    const code = await H.textContent('#coop-code');
    await C.click('#join-coop'); await C.fill('#coop-code-in', code); await C.click('#coop-join-go');
    await H.waitForFunction(() => document.getElementById('coop-players').children.length >= 2, null, { timeout: 20000 });
    await sleep(800);
    await C.click('#cp-coop .cp[data-cls="keeper"]'); await sleep(600);
    await H.click('#coop-start');
    await C.waitForFunction(() => __game.state.phase === 'walk', null, { timeout: 15000 });
    for (const p of [H, C]) await p.waitForFunction(() => { const s = __game.sfx(); return s && s.files > 0 && s.decoded + s.errors.length >= s.files; }, null, { timeout: 60000, polling: 250 });
    for (const p of [H, C]) { const s = await p.evaluate(() => __game.sfx()); assert(!s.errors.length, 'sfx errors: ' + s.errors.join(' | ')); }
    await H.evaluate(() => __game.noRender(true)); await C.evaluate(() => __game.noRender(true));
    await sleep(1000);

    // the client walks; a Gloam and a Wisp come at it on the host (the host stands well away)
    const where = await H.evaluate(() => { const h = __game.state.hearth; __game.teleport(h.x - 30, h.z - 30); __game.teleportPlayer(1, h.x + 6, h.z + 6); return { x: h.x + 6, z: h.z + 6 }; });
    await sleep(600);
    const h0 = await started(H), c0 = await started(C);
    await C.evaluate(() => __game.hold({ moveY: 1 }));
    await H.evaluate((w) => { __game.spawn('gloam', w.x + 4, w.z + 1); __game.spawn('wisp', w.x - 5, w.z + 1); /* v8.15: inside the Hearth square (street districts) */ }, where);
    await sleep(6000);
    await C.evaluate(() => __game.hold({ moveY: -1 }));
    // a world sound near the client and the Wisp's tell, made by the host's world (broadcast)
    await H.evaluate((w) => { window.G.audio.playAt('relight', w.x + 1, w.z + 1); window.G.audio.playAt('wispTell', w.x - 2, w.z + 2); }, where);
    await sleep(4000);
    await C.evaluate(() => __game.hold(null));
    const c1 = await started(C), h1 = await started(H);
    const cd = diff(c0, c1), hd = diff(h0, h1);
    log('client started: ' + JSON.stringify(cd));
    log('host started: ' + JSON.stringify(hd));
    assert(cd.step_player > 0, 'client: no footsteps of its own');
    assert((cd.step_hound || 0) > 0, 'client: no Gloam footsteps from the replicated state');
    assert(Object.keys(cd).some((k) => /^murk_(hound|wisp)_(idle|notice|pain|attack)$/.test(k)), 'client: no Murk voice');
    assert(Object.keys(cd).some((k) => /^loop\/murk_/.test(k)), 'client: no Murk presence loop');
    assert(cd.relight > 0, 'client: did not hear the host world\'s relight');
    assert(cd.murk_wisp_attack > 0, 'client: did not hear the Wisp\'s tell');

    // personal sounds: each player's hurt plays only on their own machine. Clear the Murk first: since v8.11 Gloams
    // always hunt, and a real hit on the host inside the window below read as "host heard the client's hurt".
    await H.evaluate(() => { for (const e of window.G.enemies) e.dead = true; });
    await sleep(600);
    const h2 = await started(H), c2 = await started(C);
    await H.evaluate(() => { const [P0, P1] = window.G.players; window.G.hurtPlayer(3, P0.x + 1, P0.z, 'qa', P0); });
    await sleep(1200);
    const h3 = await started(H), c3 = await started(C);
    assert((diff(h2, h3).hurt || 0) > 0, 'host: its own hurt did not play');
    assert(!diff(c2, c3).hurt, 'client heard the host\'s hurt');
    await H.evaluate(() => { const P1 = window.G.players[1]; window.G.hurtPlayer(3, P1.x + 1, P1.z, 'qa', P1); });
    await sleep(1500);
    const h4 = await started(H), c4 = await started(C);
    assert((diff(c3, c4).hurt || 0) > 0, 'client: its own hurt did not play');
    assert(!diff(h3, h4).hurt, 'host heard the client\'s hurt');
    log('hurt stays personal on both machines');
    for (const p of [H, C]) assert(p.errs.length === 0, 'page errors: ' + p.errs.join(' | '));
  } finally { await H.close(); await C.close(); await sig.close(); }
};
