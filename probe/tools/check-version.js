// Fast pre-flight checks, no browser:  node tools/check-version.js   (first step of `npm test`)
//   1. VERSION in src/**/data.js equals the newest entry's `v` in src/**/changelog.js
//   2. every .js under probe/web/src (as ES modules) and probe/tests (as CommonJS) parses.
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

function main() {
  const rel = walk(path.join(WEB, 'src')).map((f) => path.relative(WEB, f).split(path.sep).join('/'));
  const files = findVersionFiles(rel);
  const vers = readVersions(fs.readFileSync(path.join(WEB, files.data), 'utf8'), fs.readFileSync(path.join(WEB, files.changelog), 'utf8'));
  const problems = [];
  const vp = versionProblem(vers);
  if (vp) problems.push(vp);
  const { bad, count } = syntaxErrors();
  problems.push(...bad);
  if (problems.length) { console.log('check-version: FAIL\n' + problems.map((p) => '  ' + p).join('\n')); return 1; }
  console.log(`check-version: ${vers.version} matches the changelog; ${count} JS files parse`);
  return 0;
}

module.exports = { readVersions, versionProblem, findVersionFiles, walk };
if (require.main === module) process.exit(main());
