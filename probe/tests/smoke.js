// Smoke: the game boots on the title screen and the main QA hashes, starts a run and simulates 30 s with no errors.
const { newPage, openGame, assert } = require('./lib');
exports.name = 'smoke';
exports.run = async ({ browser, url, log }) => {
  for (const hash of ['', '#test', '#test-tutorial', '#seed-42']) {
    const page = await newPage(browser);
    await openGame(page, url, hash);
    await page.evaluate(() => __game.start());
    const s = await page.evaluate(() => { const s = __game.step(30); return { phase: s.phase, night: s.night, oil: s.oil, nodes: __game.chainInfo().nodes.length }; });
    log(`${hash || '(title)'}: ${JSON.stringify(s)}`);
    assert(s.night === 1 && s.nodes > 0, `${hash}: bad state after 30 s ${JSON.stringify(s)}`);
    assert(page.errs.length === 0, `${hash}: ${page.errs.join(' | ')}`);
    await page.close();
  }
};
