// Publish probe/web to GitHub Pages (the gh-pages branch), with cache-busting stamps on every module URL.
//
//   npm run deploy -- [--push] [--skip-tests] [--commit <sha>] [--no-fetch] [--keep-tmp] [--ptr]
//
// --ptr: the PTR (public test realm, branch `ptr`). The build goes into gh-pages ptr/ only (served at /ptr/); the live
// game and every other folder stay as they are. data.js must say CHANNEL = 'ptr' for --ptr, and a build that says
// 'ptr' is refused without it, so a test build can never replace the live game. A live deploy keeps ptr/ (step 7).
//
// Without --push it is a dry run: it builds, stamps and boot-checks the build, stages it on a temp checkout of
// gh-pages and prints the diff stat, but commits and pushes nothing. Steps:
//   1. refuse if probe/web has uncommitted changes (unless --commit names the commit to ship)
//   2. VERSION in data.js must equal the newest changelog.js entry
//   3. npm test (unless --skip-tests; it tests the working tree)
//   4. git archive <commit>:probe/web into a temp dir, drop README.md, add .nojekyll
//   5. cache busting: browsers cache ES modules and Pages sends max-age=600, so players kept running stale JS after
//      deploys. Every .html with an import map gets one entry per src/**/*.js file -> "?v=<VERSION>-<sha>", and its
//      module <script src> and stylesheet links get the same ?v=.
//   6. boot the stamped build in headless Chromium: window.__game appears, no page errors, src requests carry ?v=;
//      and with #flags=sfx every recorded sound in sfx/ fetches (sfx/manifest.json is fetched with ?v=<VERSION> and each
//      file with ?h=<its content hash> by audio/samples.js, so those are cache-busted without stamping)
//   7. replace origin/gh-pages content in a temp worktree (top-level folders the build doesn't have, e.g. preview
//      folders like models/, are kept), commit "Deploy <VERSION> (<sha>)" and push, only with --push.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { readVersions, versionProblem, findVersionFiles, walk } = require('./check-version');

const PROBE = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const opt = (k) => argv.includes(k);
const val = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const PUSH = opt('--push'), SKIP_TESTS = opt('--skip-tests'), NO_FETCH = opt('--no-fetch'), KEEP = opt('--keep-tmp');
const COMMIT_ARG = val('--commit');
const PTR = opt('--ptr');

const ROOT = git(['rev-parse', '--show-toplevel'], PROBE).trim();
const WEB_REL = path.relative(ROOT, path.join(PROBE, 'web')).split(path.sep).join('/');   // "probe/web"

function git(args, cwd = ROOT, opts = {}) { return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20, ...opts }); }
class DeployError extends Error {}
function die(msg) { throw new DeployError(msg); }
const step = (s) => console.log(`\n== ${s}`);

// ---------- cache busting ----------
// Rewrite one HTML file's import map, module scripts and stylesheet links. `srcFiles` are paths relative to the
// deploy root ("src/core/data.js"); `htmlRel` is the HTML file's path relative to the same root.
function stampHtml(html, htmlRel, srcFiles, stamp) {
  const dir = path.posix.dirname(htmlRel);
  const rel = (f) => { const r = path.posix.relative(dir, f); return r.startsWith('.') ? r : './' + r; };
  const local = (u) => !/^([a-z]+:|\/\/|#|data:)/i.test(u);
  const bust = (u) => (local(u) ? u.replace(/[?#].*$/, '') + '?v=' + stamp : u);
  const notes = [];
  let hasMap = false;
  html = html.replace(/(<script\s+type=["']importmap["'][^>]*>)([\s\S]*?)(<\/script>)/i, (m, open, body, close) => {
    hasMap = true;
    const map = JSON.parse(body);
    const imports = {};
    const srcKeys = new Set(srcFiles.map(rel));
    let dropped = 0;
    for (const [k, v] of Object.entries(map.imports || {})) {
      if (srcKeys.has(k) || /^\.\.?\/src\//.test(k)) { dropped++; continue; }   // old hand-written stamps: replaced below
      imports[k] = v;
    }
    for (const f of srcFiles) imports[rel(f)] = rel(f) + '?v=' + stamp;
    map.imports = imports;
    notes.push(`import map: ${srcFiles.length} src modules stamped` + (dropped ? ` (replaced ${dropped} old entries)` : ''));
    const lines = Object.entries(map).map(([k, v]) => k === 'imports'
      ? `  "imports": {\n${Object.entries(v).map(([a, b]) => `    ${JSON.stringify(a)}: ${JSON.stringify(b)}`).join(',\n')}\n  }`
      : `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
    return `${open}\n{\n${lines.join(',\n')}\n}\n${close}`;
  });
  let scripts = 0, links = 0;
  html = html.replace(/<script\b[^>]*\btype=["']module["'][^>]*>/gi, (tag) => tag.replace(/\bsrc=(["'])([^"']+)\1/i, (m, q, u) => { scripts++; return `src=${q}${bust(u)}${q}`; }));
  html = html.replace(/<link\b[^>]*\brel=["']stylesheet["'][^>]*>/gi, (tag) => tag.replace(/\bhref=(["'])([^"']+)\1/i, (m, q, u) => { links++; return `href=${q}${bust(u)}${q}`; }));
  if (scripts || links) notes.push(`${scripts} module script(s), ${links} stylesheet(s) stamped`);
  if (!hasMap && scripts) notes.push('WARNING: module script but no import map, so its imports are NOT cache-busted');
  return { html, hasMap, notes };
}

function stampBuild(dir, stamp) {
  const srcFiles = fs.existsSync(path.join(dir, 'src'))
    ? walk(path.join(dir, 'src')).map((f) => path.relative(dir, f).split(path.sep).join('/')).sort() : [];
  const htmls = walkAll(dir).filter((f) => f.endsWith('.html'));
  for (const f of htmls) {
    const relF = path.relative(dir, f).split(path.sep).join('/');
    const r = stampHtml(fs.readFileSync(f, 'utf8'), relF, srcFiles, stamp);
    fs.writeFileSync(f, r.html);
    console.log(`  ${relF}: ${r.notes.join('; ') || 'nothing to stamp'}`);
  }
  return { srcFiles, htmls: htmls.map((f) => path.relative(dir, f)) };
}
function walkAll(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkAll(p, out); else out.push(p);
  }
  return out;
}

// ---------- boot check ----------
async function verifyBuild(dir, stamp, htmls) {
  const lib = require('../tests/lib');
  const srv = await lib.serve(path.resolve(dir)), browser = await lib.launch();
  const problems = [];
  const pages = [['index.html', '#test', () => !!window.__game]];
  // v8.12: the recorded sounds (flag sfx, files in sfx/): the manifest and every file fetch from the build
  if (fs.existsSync(path.join(dir, 'sfx', 'manifest.json'))) pages.push(['index.html', '#test&flags=sfx', () => { const s = window.__game && __game.sfx(); return !!s && s.files > 0 && s.fetched + s.errors.length >= s.files; }, 120000]);   // slow under swiftshader rendering
  if (htmls.includes('gallery.html')) pages.push(['gallery.html', '', () => !!window.__gallery]);
  if (htmls.includes('harbour.html')) pages.push(['harbour.html', '', () => !!(window.__harbour && window.__harbour.ready)]);
  try {
    for (const [file, hash, ready, timeout = 30000] of pages) {
      const page = await lib.newPage(browser);
      const reqs = [];
      page.on('request', (r) => { const u = new URL(r.url()); if (/\/src\/.*\.js$/.test(u.pathname)) reqs.push(u.pathname + u.search); });
      await page.goto(srv.base + file + hash);
      try { await page.waitForFunction(ready, null, { timeout }); } catch (e) { problems.push(`${file}: did not boot (${ready.toString()} never became true)`); }
      await page.waitForTimeout(1500);
      const unstamped = reqs.filter((u) => !u.endsWith('?v=' + stamp));
      const paths = reqs.map((u) => u.split('?')[0]);
      const dupes = paths.filter((p, i) => paths.indexOf(p) !== i);
      if (page.errs.length) problems.push(`${file}: ${page.errs.join(' | ')}`);
      const sfx = hash.includes('sfx') ? await page.evaluate(() => window.__game && __game.sfx()) : null;
      if (sfx) { if (sfx.errors.length) problems.push(`${file}${hash}: sfx: ${sfx.errors.join(' | ')}`); console.log(`  ${file}${hash}: sfx manifest + ${sfx.fetched}/${sfx.files} files fetched, ${sfx.errors.length} errors`); }
      if (!reqs.length) problems.push(`${file}: no src module requests seen`);
      if (unstamped.length) problems.push(`${file}: unstamped module requests: ${unstamped.join(', ')}`);
      if (dupes.length) problems.push(`${file}: modules loaded twice (stamped and unstamped?): ${[...new Set(dupes)].join(', ')}`);
      console.log(`  ${file}${hash}: ${reqs.length} src module requests, ${reqs.length - unstamped.length} stamped, ${page.errs.length} page errors` +
        (reqs[0] ? `  e.g. ${reqs[0]}` : ''));
      await page.close();
    }
  } finally { await browser.close(); await srv.close(); }
  return problems;
}

// ---------- main ----------
async function main() {
  step('Commit');
  let commit;
  if (COMMIT_ARG) {
    try { commit = git(['rev-parse', '--verify', COMMIT_ARG + '^{commit}']).trim(); } catch { die(`unknown commit ${COMMIT_ARG}`); }
  } else {
    const dirty = git(['status', '--porcelain', '--', WEB_REL]).trim();
    if (dirty) die(`uncommitted changes under ${WEB_REL}:\n${dirty}\nCommit them first (or pass --commit <sha> to ship an existing commit).`);
    commit = git(['rev-parse', 'HEAD']).trim();
  }
  const short = commit.slice(0, 7);
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  console.log(`  shipping ${short} ${git(['log', '-1', '--format=%s', commit]).trim()}  (checked-out branch: ${branch})`);
  const onRemote = git(['branch', '-r', '--contains', commit]).trim();
  if (!onRemote) console.log(`  NOTE: ${short} is not on any remote branch yet. Push the working branch too, so the deployed build has a home.`);

  step('Version');
  const files = git(['ls-tree', '-r', '--name-only', commit, WEB_REL + '/']).trim().split('\n').map((f) => f.slice(WEB_REL.length + 1));
  const vf = findVersionFiles(files);
  const show = (f) => git(['show', `${commit}:${WEB_REL}/${f}`]);
  const vers = readVersions(show(vf.data), show(vf.changelog));
  const vp = versionProblem(vers);
  if (vp) die(vp);
  const VERSION = vers.version, stamp = `${VERSION}-${short}`;
  console.log(`  ${VERSION} (${vf.data}) matches the newest changelog entry; stamp ?v=${stamp}`);
  const ch = /export\s+const\s+CHANNEL\s*=\s*['"`]([^'"`]+)['"`]/.exec(show(vf.data));
  const channel = ch ? ch[1] : 'live';
  if (PTR && channel !== 'ptr') die(`--ptr, but ${vf.data} says CHANNEL '${channel}': only a PTR build goes to /ptr/.`);
  if (!PTR && channel === 'ptr') die(`${vf.data} says CHANNEL 'ptr': this is a test build. Deploy it with --ptr (to /ptr/), never over the live game.`);
  console.log(`  channel: ${channel}${PTR ? ' -> gh-pages ptr/' : ''}`);

  step(SKIP_TESTS ? 'Tests: skipped (--skip-tests)' : 'Tests: npm test');
  if (!SKIP_TESTS) {
    if (commit !== git(['rev-parse', 'HEAD']).trim()) console.log(`  NOTE: npm test runs on the working tree, not on ${short}.`);
    const r = spawnSync('npm', ['test'], { cwd: PROBE, stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) die('npm test failed; nothing was deployed.');
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lamplighters-deploy-'));
  const build = path.join(tmp, 'build'), pages = path.join(tmp, 'gh-pages');
  fs.mkdirSync(build);
  let worktreeAdded = false;
  const cleanup = () => {
    if (worktreeAdded) { try { git(['worktree', 'remove', '--force', pages]); } catch { /* already gone */ } }
    if (!KEEP) fs.rmSync(tmp, { recursive: true, force: true }); else console.log(`  temp files kept in ${tmp}`);
  };
  try {
    step(`Export ${WEB_REL} at ${short}`);
    const tar = execFileSync('git', ['archive', '--format=tar', `${commit}:${WEB_REL}`], { cwd: ROOT, maxBuffer: 512 << 20 });
    execFileSync('tar', ['-x', '-C', build], { input: tar });
    fs.rmSync(path.join(build, 'README.md'), { force: true });
    fs.writeFileSync(path.join(build, '.nojekyll'), '');
    console.log(`  ${walkAll(build).length} files`);

    step('Cache busting');
    const { htmls } = stampBuild(build, stamp);

    step('Boot check (headless Chromium on the stamped build)');
    const problems = await verifyBuild(build, stamp, htmls);
    if (problems.length) die('the stamped build failed its boot check; nothing was deployed:\n  ' + problems.join('\n  '));
    console.log('  OK');

    step('gh-pages');
    if (!NO_FETCH) git(['fetch', 'origin', 'gh-pages'], ROOT, { stdio: ['ignore', 'pipe', 'inherit'] });
    else console.log('  (--no-fetch: using the local origin/gh-pages, which may be behind)');
    git(['worktree', 'add', '--detach', pages, 'origin/gh-pages'], ROOT, { stdio: 'pipe' });
    worktreeAdded = true;
    let kept = [];
    if (PTR) {
      // only ptr/ changes; the .nojekyll at the site root already covers it
      if (fs.existsSync(path.join(pages, 'ptr'))) git(['rm', '-rq', '--', 'ptr'], pages);
      fs.rmSync(path.join(build, '.nojekyll'), { force: true });
      fs.cpSync(build, path.join(pages, 'ptr'), { recursive: true });
      git(['add', '-A', '--', 'ptr'], pages);
      console.log('  PTR: replacing ptr/ only; the live game is untouched');
    } else {
      const top = git(['ls-tree', '--name-only', 'HEAD'], pages).trim().split('\n').filter(Boolean);
      const buildTop = new Set(fs.readdirSync(build));
      kept = top.filter((n) => !buildTop.has(n) && fs.statSync(path.join(pages, n)).isDirectory());
      const remove = top.filter((n) => !kept.includes(n));
      if (remove.length) git(['rm', '-rq', '--', ...remove], pages);
      fs.cpSync(build, pages, { recursive: true });
      git(['add', '-A'], pages);
    }
    if (kept.length) console.log(`  kept preview folders not in the build: ${kept.join(', ')}`);
    const stat = git(['diff', '--cached', '--stat', 'HEAD'], pages).trim();
    const message = `Deploy ${PTR ? 'PTR ' : ''}${VERSION} (${short})`;
    if (!stat) { console.log('  gh-pages already has exactly this build; nothing to deploy.'); cleanup(); return; }
    console.log(stat.split('\n').map((l) => '  ' + l).join('\n'));
    if (!PUSH) {
      console.log(`\nDRY RUN: would commit "${message}" on top of origin/gh-pages (${git(['rev-parse', '--short', 'HEAD'], pages).trim()}) and push it to origin gh-pages.`);
      console.log('Run again with --push to deploy (only after the user has OK\'d it).');
    } else {
      git(['commit', '-qm', message], pages);
      git(['push', 'origin', 'HEAD:gh-pages'], pages, { stdio: 'inherit' });
      console.log(`\nDeployed ${VERSION} (${short}) to gh-pages.`);
    }
    if (PTR) console.log(`\nNext:
  - The PTR is at https://codename-jamo.github.io/Lumenfall/ptr/ (title screen shows "${VERSION}"; Pages takes a few
    minutes). No artifact update: the claude.ai copy is the live game only.`);
    else console.log(`\nNext:
  - Players see "${VERSION}" on the title screen. Pages can take a few minutes to rebuild; the ?v=${stamp} stamps make
    browsers fetch the new modules as soon as they get the new index.html (itself cached up to 10 minutes).
  - Update the claude.ai artifact copy (slug 4eac7240-afab-420f-bc59-8c85c5e1687f) with the changed files:
    see .claude/skills/ship-web-build/SKILL.md.`);
    cleanup();
  } catch (e) { cleanup(); throw e; }
}

module.exports = { stampHtml };
if (require.main === module) {
  main().catch((e) => {
    if (e instanceof DeployError) console.error(`\ndeploy: ${e.message}`); else console.error(e);
    process.exit(1);
  });
}
