// Murk movement (v8.11): the "Gloams just stop" complaint, as a test. The balance bot plays a few seeds while every Murk
// is sampled each 0.1 s step; a Murk moving slower than 30% of its speed is "still", and each still moment gets a reason
// (winding up, snuffing, trapped, in your beam...). Fails when:
//   - Gloams stand still for no reason beyond NO_REASON s per run (v8.10.2: about 1 s per 6 min, mostly standing up after the rise; v8.11: about 0.1 s),
//   - any watcher stands still longer than WATCH_STILL s at a time, or waits longer than WATCH_TOTAL s before attacking,
//   - any Murk is stalled against a wall longer than STALL s.
// Plus a scripted case: three watcher Wisps around you while you stand in the Hearth's light (their spots are lit).
const { newPage, assert } = require('./lib');
const { runBot } = require('./bot');

const RUNS = [{ seed: 1, maxT: 360 }, { seed: 2, maxT: 360 }];
const NO_REASON = 0.8, WATCH_STILL = 1.5, WATCH_TOTAL = 25, STALL = 2;

// in the page: wrap __game.step and sample the Murk after every step
function sampler() {
  const iv = setInterval(() => {
    const g = window.__game, G = window.G; if (!g || !G || g.__murkWrapped) return; g.__murkWrapped = true; clearInterval(iv);
    const S = window.__murk = { gloamNoReason: 0, watchStillMax: 0, watchTotalMax: 0, stallMax: 0, watchers: 0, gloamWatchers: 0, gloamSamples: 0, worst: null };
    const tracks = new Map();
    const orig = g.step.bind(g);
    g.step = function (dt) {
      const r = orig(dt);
      if (G.phase !== 'walk' && G.phase !== 'stand' && G.phase !== 'boss') return r;
      const P = G.player;
      for (const e of G.enemies) {
        if (e.dead || e.rise < 1 || e.type === 'lampEater') continue;
        let tr = tracks.get(e); if (!tr) tracks.set(e, tr = { still: 0, stall: 0, watch: 0, counted: false, meant: false, lastSp: 0 });
        const watching = e.state === 'watch' || e.state === 'scatter';
        if (watching) { tr.watch += dt; if (!tr.counted) { tr.counted = true; S.watchers++; if (e.type === 'gloam') S.gloamWatchers++; } S.watchTotalMax = Math.max(S.watchTotalMax, tr.watch); }
        if (e.type === 'gloam') S.gloamSamples++;
        const sp = Math.hypot(e.vx, e.vz), lastSp = tr.lastSp; tr.lastSp = sp;
        if (sp > 0.3 * e.D.speed) { tr.still = 0; tr.stall = 0; tr.meant = false; continue; }
        tr.still += dt;
        const dP = Math.hypot(P.x - e.x, P.z - e.z);
        // a still moment with a reason: meant (tells, wind-ups, snuffing, traps, bells), slowed (beam, gutter), or a stall
        const meant = e.state === 'windup' || e.state === 'tell' || e.pinUntil > G.time || e.stunUntil > G.time
          || (e.type === 'snuffer' && e.target && Math.hypot(e.target.x - e.x, e.target.z - e.z) < 1.6)
          || (e.goal && Math.hypot(e.goal.x - e.x, e.goal.z - e.z) < 2.6)
          || (e.pullUntil > G.time && Math.hypot(e.pullX - e.x, e.pullZ - e.z) < 1.5)
          || dP < (e.D.attackRange || 1.2) + 0.6;
        if (meant) tr.meant = true;
        if (watching) { S.watchStillMax = Math.max(S.watchStillMax, tr.still); continue; }
        if ((e.stallT || 0) > 0) { tr.stall += dt; if (tr.stall > S.stallMax) { S.stallMax = tr.stall; S.worst = { t: +G.time.toFixed(1), type: e.type, x: +e.x.toFixed(1), z: +e.z.toFixed(1) }; } continue; }
        if (meant || e.beamed || e.gutter > 0) continue;
        if (tr.meant && sp > lastSp + 0.05) continue;   // setting off again after a meant stop
        if (e.type === 'gloam') { S.gloamNoReason += dt; if (!S.nrAt || S.gloamNoReason > S.nrAt[0]) S.nrAt = [+S.gloamNoReason.toFixed(1), G.world.nightIndex + 1, +e.x.toFixed(1), +e.z.toFixed(1), e.state]; }
      }
      return r;
    };
  }, 20);
}

exports.name = 'murk';
exports.run = async ({ browser, url, log }) => {
  const fails = [];
  for (const { seed, maxT } of RUNS) {
    const page = await newPage(browser, { width: 320, height: 200 });
    await page.addInitScript(sampler);
    const r = await runBot(page, url, { seed, policy: 'careful', cls: 'lamplighter', patch: { __maxT: maxT } });
    const S = await page.evaluate(() => window.__murk);
    await page.close();
    if (S.nrAt) log(`  (last no-reason Gloam still: night ${S.nrAt[1]} at ${S.nrAt[2]}, ${S.nrAt[3]}, ${S.nrAt[4]})`);
    log(`seed ${seed}, ${maxT} s: Gloams still for no reason ${S.gloamNoReason.toFixed(1)} s (${S.gloamSamples} samples), watchers ${S.watchers} (Gloams ${S.gloamWatchers}), longest watcher stand ${S.watchStillMax.toFixed(1)} s, longest wait ${S.watchTotalMax.toFixed(1)} s, longest stall ${S.stallMax.toFixed(1)} s`);
    if (r.errors.length) fails.push(`seed ${seed}: page errors ${r.errors.slice(0, 2).join(' | ')}`);
    if (S.gloamNoReason > NO_REASON) fails.push(`seed ${seed}: Gloams stood still for no reason ${S.gloamNoReason.toFixed(1)} s (max ${NO_REASON})`);
    if (S.gloamWatchers) fails.push(`seed ${seed}: ${S.gloamWatchers} Gloam watchers (Gloams always hunt since v8.11)`);
    if (S.watchStillMax > WATCH_STILL) fails.push(`seed ${seed}: a watcher stood still ${S.watchStillMax.toFixed(1)} s (max ${WATCH_STILL})`);
    if (S.watchTotalMax > WATCH_TOTAL) fails.push(`seed ${seed}: a watcher waited ${S.watchTotalMax.toFixed(1)} s (max ${WATCH_TOTAL})`);
    if (S.stallMax > STALL) fails.push(`seed ${seed}: a Murk was stalled against a wall ${S.stallMax.toFixed(1)} s (max ${STALL}) ${JSON.stringify(S.worst)}`);
  }
  // scripted: you stand at the Hearth (lit ground all round), three watcher Wisps come at you from the dark
  const page = await newPage(browser, { width: 320, height: 200 });
  await page.goto(url + '#test-seed-1');
  await page.waitForFunction(() => window.__game && __game.state.phase === 'walk');
  const w = await page.evaluate(() => {
    const g = __game; g.start(1); g.setPaused(true); g.noRender(true); g.god(true); g.step(0.1);
    for (const e of G.enemies) e.dead = true;
    const H = G.world.hearth; g.teleport(H.x, H.z - 3); g.step(0.5);
    const ids = [[12, 0], [-10, 6], [3, -13]].map(([dx, dz]) => g.watch('wisp', H.x + dx, H.z - 3 + dz));
    const tr = {}; for (const id of ids) tr[id] = { still: 0, stillMax: 0, watch: 0, committed: null };
    for (let i = 0; i < 300; i++) {
      g.hold(null); g.step(0.1);
      for (const id of ids) {
        const e = G.enemies.find((q) => q.id === id), t = tr[id];
        if (!e || e.dead || t.committed !== null) continue;
        if (e.state !== 'watch' && e.state !== 'scatter') { t.committed = +(i * 0.1).toFixed(1); continue; }
        t.watch += 0.1;
        t.still = Math.hypot(e.vx, e.vz) < 0.3 * e.D.speed ? t.still + 0.1 : 0; t.stillMax = Math.max(t.stillMax, t.still);
      }
    }
    return Object.values(tr);
  });
  await page.close();
  log(`scripted watchers at the Hearth: ${w.map((t) => `stood ${t.stillMax.toFixed(1)} s max, attacked after ${t.committed ?? '>30'} s`).join('; ')}`);
  for (const [i, t] of w.entries()) {
    if (t.stillMax > WATCH_STILL) fails.push(`scripted watcher ${i}: stood still ${t.stillMax.toFixed(1)} s`);
    if (t.committed === null || t.committed > WATCH_TOTAL) fails.push(`scripted watcher ${i}: still watching after ${t.committed ?? 30} s`);
  }
  assert(fails.length === 0, fails.join('\n  '));
};
