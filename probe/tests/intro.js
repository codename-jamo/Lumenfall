// The opening scene (flag intro): off by default; with the flag it plays once before a new player's first run, says every
// line in order, holds the game still behind it, can be skipped or answered, is remembered, and can be replayed.
// Screenshots of every shot: --shots[=DIR] (default the system temp dir, intro/).
const path = require('path');
const fs = require('fs');
const os = require('os');
const { newPage, openGame, assert } = require('./lib');

exports.name = 'intro';
exports.run = async ({ browser, url, log, args = [] }) => {
  const shotArg = args.find((a) => a.startsWith('--shots'));
  const shotDir = shotArg ? (shotArg.split('=')[1] || path.join(os.tmpdir(), 'intro')) : null;
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const info = (p) => p.evaluate(() => __game.introInfo());
  const hidden = (p, id) => p.evaluate((id) => document.getElementById(id).classList.contains('hidden'), id);
  const open = async (hash) => { const p = await newPage(browser, { width: 960, height: 540 }); await openGame(p, url, hash); await p.evaluate(() => __game.noRender(true)); return p; };

  // flag off: no button, Play goes straight in
  let p = await open('#flags=-intro');
  assert(await hidden(p, 'play-intro'), 'the title shows "Opening scene" with the flag off');
  await p.click('#start');
  assert(!(await info(p)).on, 'the scene played with the flag off');
  assert(!p.errs.length, p.errs.join('\n')); await p.close();

  // a new player: Play, the whole scene, answer the prompt, then the first run
  p = await open('#flags=intro');
  await p.click('#start');
  await p.evaluate(() => { G.intro.manual = true; });
  let i = await info(p);
  assert(i.on && await hidden(p, 'title'), 'Play did not start the opening scene');
  const before = await p.evaluate(() => JSON.stringify([G.phase, G.time, G.fr ? 1 : 0]));
  const said = [];
  for (let t = 0; t < 31; t += 0.5) { i = await p.evaluate(() => __game.introStep(0.5)); if (i.captionOn && said[said.length - 1] !== i.caption) said.push(i.caption); }
  const lines = await p.evaluate(async () => (await import('./src/core/data.js')).DATA.story.opening.map((l) => l.text));
  assert(JSON.stringify(said) === JSON.stringify(lines), 'captions: ' + JSON.stringify(said));
  assert(i.prompting && i.on, 'the scene does not wait at its prompt');
  assert(before === await p.evaluate(() => JSON.stringify([G.phase, G.time, G.fr ? 1 : 0])), 'the game moved behind the scene');
  if (shotDir) for (const t of [4, 8.5, 13, 16, 21.5, 25.3, 30]) { await p.evaluate((t) => { __game.noRender(false); __game.introAt(t); __game.noRender(true); }, t); await p.screenshot({ path: path.join(shotDir, t + '.png') }); }
  await p.evaluate(() => __game.introAt(30));
  await p.mouse.click(480, 270);
  i = await info(p);
  assert(!i.on && await hidden(p, 'intro') && await p.evaluate(() => G.phase !== 'title' && G.input.enabled), 'answering the prompt did not start the run');
  log(`${said.length} captions in order; the prompt starts the run`);

  // remembered: the next visit goes straight in; the title button replays it, and Esc skips back to the title
  await p.reload(); await p.waitForFunction(() => !!window.__game); await p.evaluate(() => __game.noRender(true));
  await p.click('#play-intro');
  assert((await info(p)).on, 'the replay button did nothing');
  await p.keyboard.press('KeyQ'); assert((await info(p)).on, 'an ordinary key skipped the scene');
  await p.keyboard.press('Escape');
  assert(!(await info(p)).on && !(await hidden(p, 'title')), 'Esc did not skip back to the title');
  await p.click('#start');
  assert(!(await info(p)).on, 'the scene played a second time by itself');
  assert(!p.errs.length, p.errs.join('\n')); await p.close();
  log('remembered, replayed from the title, skipped with Esc');
};
