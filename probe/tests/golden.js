// Golden test: proves a change did not alter gameplay. The balance bot plays fixed seeds as each class with fixed
// 0.1 s steps; every 20 sim seconds the rules state (positions, oil, enemies, chain, houses, cards...) is fingerprinted.
// The fingerprints must match tests/golden/baseline.json exactly. Visual-only and sound-only changes keep it green.
//   node tests/run.js golden            check (quick set)
//   node tests/run.js golden --full     check the full set (whole runs, more seeds)
//   node tests/run.js golden --record   re-record the baseline (only when a gameplay change is intended!)
const fs = require('fs');
const path = require('path');
const { newPage, assert } = require('./lib');
const { runBot } = require('./bot');

const FILE = path.join(__dirname, 'golden', 'baseline.json');
const CLASSES = ['lamplighter', 'keeper', 'arcwright', 'tinkerer'];
const SETS = {
  quick: { seeds: [3], maxT: 300 },
  full: { seeds: [3, 11, 27], maxT: 2400 },
};
exports.name = 'golden';
exports.run = async ({ browser, url, log, args }) => {
  const set = args.includes('--full') ? 'full' : 'quick', record = args.includes('--record');
  const { seeds, maxT } = SETS[set];
  const base = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
  const got = {}, fails = [];
  for (const seed of seeds) for (const cls of CLASSES) {
    const key = `${set}:${cls}:${seed}`;
    const page = await newPage(browser, { width: 320, height: 200 });
    const t0 = Date.now();
    const r = await runBot(page, url, { seed, cls, trace: 20, patch: { __maxT: maxT } });
    await page.close();
    got[key] = r.trace.map((x) => x.join(' '));
    assert(r.errors.length === 0, `${key}: page errors ${r.errors.slice(0, 3).join(' | ')}`);
    const want = base[key];
    let note = 'recorded';
    if (!record) {
      if (!want) note = 'NO BASELINE (run with --record)';
      else {
        const i = want.findIndex((w, k) => w !== got[key][k]);
        const n = Math.max(want.length, got[key].length);
        if (i >= 0 || want.length !== got[key].length) { const at = i >= 0 ? i : Math.min(want.length, got[key].length); note = `DIFFERS at checkpoint ${at}: want "${want[at]}" got "${got[key][at]}"`; fails.push(`${key} ${note}`); }
        else note = `same (${n} checkpoints)`;
      }
    }
    log(`${key}: ${r.end.end}${r.end.night ? ' night ' + r.end.night : ''}, ${((Date.now() - t0) / 1000).toFixed(0)} s wall, ${note}`);
  }
  if (record) { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify({ ...base, ...got }, null, 1) + '\n'); log(`baseline written: ${FILE}`); return; }
  assert(fails.length === 0, `gameplay changed:\n  ${fails.join('\n  ')}`);
  assert(Object.keys(got).every((k) => base[k]), 'missing baseline entries (run with --record on the unchanged code)');
};
