// Minimap orientation: facing the beacon, W moves the player arrow up the map and D moves it right.
// (v5 shipped a mirrored map before this check existed.)
const { newPage, openGame, assert } = require('./lib');
exports.name = 'mapcheck';
exports.run = async ({ browser, url, log }) => {
  const p = await newPage(browser);
  await openGame(p, url, '#test');
  await p.evaluate(() => { __game.start(1); __game.god(true); });
  const B = await p.evaluate(() => __game.state.beacon);
  const arrow = () => p.evaluate(() => { const cv = document.getElementById('minimap'), c = cv.getContext('2d'), d = c.getImageData(0, 0, cv.width, cv.height).data; let sx = 0, sy = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] === 255 && d[i + 1] === 246 && d[i + 2] === 220) { const q = i / 4; sx += q % cv.width; sy += Math.floor(q / cv.width); n++; } return n ? { x: sx / n, y: sy / n } : null; });
  await p.evaluate((B) => __game.lookAt(B.x, B.z, 0), B);
  const moved = {};
  for (const key of ['KeyD', 'KeyW']) {
    await p.evaluate(() => __game.step(0.3)); const a0 = await arrow();
    await p.keyboard.down(key); for (let i = 0; i < 10; i++) await p.evaluate(() => __game.step(0.1)); await p.keyboard.up(key);
    await p.evaluate(() => __game.step(0.3)); const a1 = await arrow();
    assert(a0 && a1, 'player arrow not found on the minimap');
    moved[key] = { dx: a1.x - a0.x, dy: a1.y - a0.y };
  }
  log(JSON.stringify(moved));
  assert(moved.KeyD.dx > 2, `D should move the arrow right: ${JSON.stringify(moved.KeyD)}`);
  assert(moved.KeyW.dy < -2, `W should move the arrow up: ${JSON.stringify(moved.KeyW)}`);
  assert(p.errs.length === 0, p.errs.join(' | '));
  await p.close();
};
