// One test command.  node tests/run.js [test ...] [--full] [--record]
//   no test names: smoke, mapcheck, snuffer, golden (quick), firstround, intro, murk, sfx.  --full also runs coop, sfxcoop and the full golden set.
//   Always starts with tools/check-version.js (VERSION = newest changelog entry, every JS file parses), which fails fast.
const lib = require('./lib');
const ALL = { smoke: './smoke', mapcheck: './mapcheck', snuffer: './snuffer', golden: './golden', coop: './coop', firstround: './firstround', intro: './intro', murk: './murk', sfx: './sfx', sfxcoop: './sfxcoop' };
(async () => {
  if (require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, '..', 'tools', 'check-version.js')], { stdio: 'inherit' }).status !== 0) {
    console.log('FAIL check-version (fix it before the browser tests run)'); process.exit(1);
  }
  const argv = process.argv.slice(2), args = argv.filter((a) => a.startsWith('--')), full = args.includes('--full');
  let names = argv.filter((a) => !a.startsWith('--'));
  if (!names.length) names = full ? ['smoke', 'mapcheck', 'snuffer', 'golden', 'firstround', 'intro', 'murk', 'sfx', 'coop', 'sfxcoop'] : ['smoke', 'mapcheck', 'snuffer', 'golden', 'firstround', 'intro', 'murk', 'sfx'];
  const srv = await lib.serve(), browser = await lib.launch();
  const results = [];
  for (const n of names) {
    if (!ALL[n]) { console.log(`unknown test ${n}`); results.push([n, false]); continue; }
    const t = require(ALL[n]), t0 = Date.now();
    const log = (s) => console.log(`  [${n}] ${s}`);
    try { await t.run({ browser, url: srv.url, base: srv.base, args, log, lib }); results.push([n, true]); console.log(`PASS ${n} (${((Date.now() - t0) / 1000).toFixed(0)} s)`); }
    catch (e) { results.push([n, false]); console.log(`FAIL ${n}: ${e.message}`); }
  }
  await browser.close(); await srv.close();
  const bad = results.filter((r) => !r[1]);
  console.log(bad.length ? `\n${bad.length} of ${results.length} failed` : `\nall ${results.length} passed`);
  process.exit(bad.length ? 1 : 0);
})();
