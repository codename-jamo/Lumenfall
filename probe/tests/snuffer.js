// The stuck Snuffer (v8.8). Where two buildings touch (a seam narrower than a Murk), clampWalkable used to push a Murk
// whose centre got inside one box straight into the other and back every step, so it stayed inside the wall for good.
// For a few seeded districts: put a Snuffer just inside each seam, step 2 s, and check it is back on walkable ground and
// moving. Also: a Snuffer sent at a dark house across a block snuffs it (it reaches its target).
const { newPage, openGame, assert } = require('./lib');
exports.name = 'snuffer';
exports.run = async ({ browser, url, log }) => {
  const page = await newPage(browser, { width: 320, height: 200 });
  await openGame(page, url, '#test-seed-1');
  await page.waitForFunction(() => __game.state.phase === 'walk');
  const r = await page.evaluate(async () => {
    const g = __game, G = window.G, w = await import('./src/rules/world.js');
    const out = { seams: 0, stuck: [], houses: 0, housesLost: 0 };
    // the case the balance bot found (seed 5, night 2): a Snuffer at (65.69, 89.5), inside a row of touching houses
    const night = (seed, k) => { g.start(seed); g.setPaused(true); g.noRender(true); g.god(true); if (k) { g.skipTo(k === 1 ? 'night2' : 'night3'); g.setPaused(true); g.god(true); } g.teleport(G.world.hearth.x, G.world.hearth.z); };
    const trySeam = (seed, k, x, z) => {
      night(seed, k); g.spawn('snuffer', x, z); const e = G.enemies.at(-1); g.step(2); out.seams++;
      if (!w.walkableAt(G.world, e.x, e.z, 0.05)) out.stuck.push({ seed, night: k + 1, x: +x.toFixed(1), z: +z.toFixed(1), at: [+e.x.toFixed(2), +e.z.toFixed(2)] });
    };
    trySeam(5, 1, 65.69, 89.5);
    for (const seed of [1, 2, 3]) for (const k of [0, 1, 2]) {
      night(seed, k);
      const S = G.world.solids, cand = [];
      for (const a of S) for (const b of S) {
        if (a === b) continue;
        const gap = b.x0 - a.x1, zo = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
        if (gap > -0.05 && gap < 0.9 && zo > 3) cand.push([a.x1 - 0.3, (Math.max(a.z0, b.z0) + Math.min(a.z1, b.z1)) / 2]);
      }
      for (const [x, z] of cand.slice(0, 3)) trySeam(seed, k, x, z);
    }
    for (const seed of [1, 2, 3, 4, 5]) {
      g.start(seed); g.setPaused(true); g.noRender(true); g.god(true);
      // a dark house 30-50 m away, on the far side of a block from where the Snuffer starts
      const W2 = G.world, H = W2.houses.filter((h) => { const d = Math.hypot(h.x - W2.hearth.x, h.z - W2.hearth.z); return d > 35 && d < 70; }).slice(0, 1);
      for (const h of H) {
        g.start(seed); g.setPaused(true); g.noRender(true); g.god(true); g.teleport(W2.hearth.x, W2.hearth.z);
        // start: the walkable cell 12-25 m away (straight line) that is FURTHEST to walk (round the block)
        const nav = W2.nav, n = await import('./src/rules/nav.js'), f = n.bfs(nav, [n.nearestWalkable(nav, h.x, h.z)]);
        let c = -1, best = -1;
        for (let k = 0; k < f.length; k++) { if (f[k] === 65535) continue; const d = Math.hypot(n.cellX(nav, k) - h.x, n.cellZ(nav, k) - h.z); if (d >= 12 && d <= 25 && f[k] > best) { best = f[k]; c = k; } }
        const b = h.b, back = [n.cellX(nav, c), n.cellZ(nav, c), best];
        for (const o of G.world.houses) if (o.id !== h.id) o.state = 'lost';   // the only target it can pick
        g.spawn('snuffer', n.cellX(nav, c), n.cellZ(nav, c));
        out.houses++; out.walk = (out.walk || []).concat(best);
        for (let i = 0; i < 900 && G.world.houses[h.id].state === 'dark'; i++) g.step(0.1);   // v8.15: 90 s (street districts: walks up to ~230 m)
        if (G.world.houses[h.id].state === 'lost') out.housesLost++;
        else { const e = G.enemies.find((q) => q.type === 'snuffer' && !q.dead); out.miss = (out.miss || []).concat([{ seed, h: [h.x, h.z], b: [b.x, b.z, b.w, b.d, b.rot], start: back, e: e && [+e.x.toFixed(1), +e.z.toFixed(1), e.target && e.target.kind, e.target && +e.target.x.toFixed(1), e.target && +e.target.z.toFixed(1), e.state, +e.snuffT.toFixed(1)] }]); }
      }
    }
    return out;
  });
  if (r.miss) log('missed: ' + JSON.stringify(r.miss));
  log(`seams tried ${r.seams}, still inside a wall after 2 s: ${r.stuck.length}${r.stuck.length ? ' ' + JSON.stringify(r.stuck.slice(0, 3)) : ''}; dark houses round a block (walk ${r.walk}) snuffed ${r.housesLost}/${r.houses} within 90 s`);
  assert(page.errs.length === 0, page.errs.join(' | '));
  assert(r.seams > 0, 'no building seams found to test');
  assert(r.stuck.length === 0, 'a Snuffer stayed stuck inside a building');
  assert(r.housesLost === r.houses, 'a Snuffer never reached the dark house it went for');
  await page.close();
};
