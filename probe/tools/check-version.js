// Fast pre-flight checks, no browser:  node tools/check-version.js   (first step of `npm test`)
//   1. VERSION in src/**/data.js equals the newest entry's `v` in src/**/changelog.js
//   2. every .js under probe/web/src (as ES modules) and probe/tests (as CommonJS) parses.
//   3. architecture: src/core/** imports only core/; src/rules/** imports only core/ and rules/ (never three, view/,
//      ui/, audio/, net/) and uses no browser globals; and every rules/core module loads in plain Node (no browser),
//      with a district generated for each night. This is what keeps gameplay testable without rendering.
// Exit code 0 = pass. deploy.js reuses readVersions/versionProblem on a commit's files.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const PROBE = path.resolve(__dirname, '..');
const WEB = path.join(PROBE, 'web');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

// VERSION and the newest changelog `v`, from file texts (layout-independent: callers find the files).
function readVersions(dataText, changelogText) {
  const v = /export\s+const\s+VERSION\s*=\s*['"`]([^'"`]+)['"`]/.exec(dataText);
  const c = /CHANGELOG\s*=\s*\[\s*\{[^}]*?\bv\s*:\s*['"`]([^'"`]+)['"`]/s.exec(changelogText);
  return { version: v && v[1], newest: c && c[1] };
}
function versionProblem({ version, newest }) {
  if (!version) return 'could not find `export const VERSION = ...` in data.js';
  if (!newest) return 'could not find the first CHANGELOG entry\'s `v:` in changelog.js';
  if (version !== newest) return `VERSION in data.js is ${version} but the newest changelog.js entry is ${newest}.\n` +
    `  Add a changelog entry for ${version} at the top of CHANGELOG (player-facing, one line per change), or fix VERSION.`;
  return null;
}
// Paths (relative to probe/web) of data.js and changelog.js among a list of relative file paths.
function findVersionFiles(relFiles) {
  const pick = (name) => relFiles.filter((f) => f.startsWith('src/') && path.posix.basename(f) === name);
  const data = pick('data.js'), log = pick('changelog.js');
  if (data.length !== 1 || log.length !== 1) throw new Error(`expected one src/**/data.js and one src/**/changelog.js, found ${data.length} and ${log.length}`);
  return { data: data[0], changelog: log[0] };
}

// node --check needs care: a plain `node --check file.js` that contains `import` silently passes syntax errors on
// Node 22 (module syntax detection), so ES modules are checked through stdin with --input-type=module.
function syntaxErrors() {
  const bad = [];
  const check = (file, esm) => {
    const r = esm ? spawnSync(process.execPath, ['--input-type=module', '--check'], { input: fs.readFileSync(file), encoding: 'utf8' })
      : spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (r.status !== 0) bad.push(`${path.relative(PROBE, file)}: ${(r.stderr || '').split('\n').filter((l) => /Error/.test(l))[0] || 'syntax error'}\n${(r.stderr || '').split('\n').slice(0, 3).join('\n')}`);
  };
  const web = walk(path.join(WEB, 'src')), tests = walk(path.join(PROBE, 'tests')), tools = walk(__dirname);
  for (const f of web) check(f, true);
  for (const f of [...tests, ...tools]) check(f, /\.mjs$/.test(f));
  return { bad, count: web.length + tests.length + tools.length };
}

// 3. architecture rule: rules and core never reach the browser, the renderer, the UI, sound or the network.
// (reaching the browser through `globalThis.x`, guarded so plain Node degrades gracefully, is allowed: meta.js storage)
const BROWSER = /(?<![.\w])(document|window|localStorage|requestAnimationFrame|navigator|location)\s*[.[(]/;
function architectureProblems() {
  const src = path.join(WEB, 'src'), bad = [];
  for (const area of ['core', 'rules']) {
    for (const f of walk(path.join(src, area))) {
      const text = fs.readFileSync(f, 'utf8'), rel = path.relative(src, f).split(path.sep).join('/');
      for (const m of text.matchAll(/^\s*import\s[^;]*?from\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gm)) {
        const spec = m[1] || m[2] || m[3];
        const target = spec.startsWith('.') ? path.relative(src, path.resolve(path.dirname(f), spec)).split(path.sep).join('/') : spec;
        const ok = area === 'core' ? target.startsWith('core/') : (target.startsWith('core/') || target.startsWith('rules/'));
        if (!ok) bad.push(`${rel} imports ${spec}: ${area}/ may only import ${area === 'core' ? 'core/' : 'core/ and rules/'} (no three, view/, ui/, audio/, net/)`);
      }
      text.split('\n').forEach((line, i) => { const code = line.replace(/\/\/.*$/, ''); if (BROWSER.test(code)) bad.push(`${rel}:${i + 1} uses a browser global: ${line.trim().slice(0, 80)}`); });
    }
  }
  // load every rules/core module in plain Node and generate the three nights' districts
  const files = [...walk(path.join(src, 'core')), ...walk(path.join(src, 'rules'))].map((f) => require('url').pathToFileURL(f).href);
  const script = `const fs=${JSON.stringify(files)}; for (const f of fs) await import(f);
    const { generateNight } = await import(${JSON.stringify(require('url').pathToFileURL(path.join(src, 'rules/world.js')).href)});
    const { DATA } = await import(${JSON.stringify(require('url').pathToFileURL(path.join(src, 'core/data.js')).href)});
    for (let n = 0; n < DATA.nights.length; n++) { const w = generateNight(3, n, DATA.nights[n]); if (!w.houses.length || !w.streetLamps.length) throw new Error('empty district, night ' + (n + 1)); }`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  if (r.status !== 0) bad.push(`rules/core do not load in plain Node: ${(r.stderr || '').split('\n').filter((l) => /Error|at file/.test(l)).slice(0, 3).join(' | ')}`);
  return { bad, count: files.length };
}

function main() {
  const rel = walk(path.join(WEB, 'src')).map((f) => path.relative(WEB, f).split(path.sep).join('/'));
  const files = findVersionFiles(rel);
  const vers = readVersions(fs.readFileSync(path.join(WEB, files.data), 'utf8'), fs.readFileSync(path.join(WEB, files.changelog), 'utf8'));
  const problems = [];
  const vp = versionProblem(vers);
  if (vp) problems.push(vp);
  const { bad, count } = syntaxErrors();
  problems.push(...bad);
  const arch = architectureProblems();
  problems.push(...arch.bad);
  if (problems.length) { console.log('check-version: FAIL\n' + problems.map((p) => '  ' + p).join('\n')); return 1; }
  console.log(`check-version: ${vers.version} matches the changelog; ${count} JS files parse; ${arch.count} rules/core modules load in Node and import only rules/core`);
  return 0;
}

module.exports = { readVersions, versionProblem, findVersionFiles, walk };
if (require.main === module) process.exit(main());
