// Builds the Godot PTR for Windows and, with --publish, releases it on GitHub (which posts it to Discord).
//   node godot/tools/release.mjs              build Builds/godot-ptr/LumenfallPTR-v<v>-win64.zip, publish nothing
//   node godot/tools/release.mjs --publish    also tag ptr-v<v>, push the tag, create the GitHub pre-release
// The version and notes are the top entry of godot/release/changelog.json: add an entry there first.
// Needs Godot 4.8 with its export templates installed (Editor > Manage Export Templates, or the .tpz), gh logged in.
// GODOT=<path to Godot_v4.8-stable_win64_console.exe> overrides the default WinGet location.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PROJ = path.join(ROOT, 'godot');
const REPO = 'codename-jamo/Lumenfall';
const publish = process.argv.includes('--publish');
const GODOT = process.env.GODOT || path.join(os.homedir(),
  'AppData/Local/Microsoft/WinGet/Packages/GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe/Godot_v4.8-stable_win64_console.exe');
const TAR = 'C:/Windows/System32/tar.exe';   // Windows' bsdtar writes zips (Git Bash's tar can't)

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opts });
const die = (m) => { console.error('release: ' + m); process.exit(1); };

const log = JSON.parse(fs.readFileSync(path.join(PROJ, 'release/changelog.json'), 'utf8'));
const top = log.releases[0];
const v = top.v, tag = `ptr-v${v}`;
if (!/^\d+\.\d+\.\d+$/.test(v)) die(`version "${v}" is not x.y.z`);
const fourPart = `${v}.0`;

if (publish) {
  if (run('git', ['status', '--porcelain']).trim()) die('commit everything first: the release is built from a clean tree');
  if (run('git', ['tag', '--list', tag]).trim() || run('git', ['ls-remote', '--tags', 'origin', tag]).trim())
    die(`${tag} already exists: add a new entry at the top of godot/release/changelog.json`);
}
if (!fs.existsSync(GODOT)) die(`no Godot at ${GODOT} (set GODOT=...)`);

// Export, with the version stamped into the exe's file properties for this build only.
const presets = path.join(PROJ, 'export_presets.cfg');
const original = fs.readFileSync(presets, 'utf8');
const name = `LumenfallPTR-v${v}`;
const outDir = path.join(ROOT, 'Builds/godot-ptr', name);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const exe = path.join(outDir, 'LumenfallPTR.exe');
try {
  fs.writeFileSync(presets, original
    .replace(/^application\/file_version=.*$/m, `application/file_version="${fourPart}"`)
    .replace(/^application\/product_version=.*$/m, `application/product_version="${fourPart}"`));
  console.log(`Exporting PTR ${v} ...`);
  run(GODOT, ['--headless', '--path', PROJ, '--export-release', 'Windows PTR', exe], { stdio: ['ignore', 'inherit', 'inherit'] });
} finally {
  fs.writeFileSync(presets, original);
}
// The game data sits beside the exe in LumenfallPTR.pck: antivirus tends to flag an unsigned exe with a pack embedded
const pck = exe.replace(/\.exe$/, '.pck');
if (!fs.existsSync(exe) || !fs.existsSync(pck) || fs.statSync(pck).size < 50e6) die('the export made no exe + pck (or a tiny pck): check the Godot output above');

const howTo = [
  'How to play: unzip the whole folder anywhere and run LumenfallPTR.exe (keep LumenfallPTR.pck next to it: it holds the game).',
  'Windows may say it protected your PC (the build is not signed):',
  'click "More info", then "Run anyway". Co-op: one player hosts, the others join with the host\'s IP address',
  '(port 24565 UDP, forwarded on the host\'s router for play over the internet). Send feedback is on the title and pause screens.',
];
fs.writeFileSync(path.join(outDir, 'README.txt'),
  `The Lamplighters PTR ${v} (${top.date}): ${top.title}\r\n\r\n${top.notes.map((n) => '- ' + n).join('\r\n')}\r\n\r\n${howTo.join('\r\n')}\r\n`);
const zip = path.join(ROOT, 'Builds/godot-ptr', `${name}-win64.zip`);
fs.rmSync(zip, { force: true });
run(TAR, ['-a', '-c', '-f', zip, '-C', path.dirname(outDir), name]);
const mb = (fs.statSync(zip).size / 1e6).toFixed(0);
console.log(`Built ${path.relative(ROOT, zip)} (${mb} MB)`);

const notes = `${top.notes.map((n) => '- ' + n).join('\n')}\n\n${howTo.join(' ')}\n`;
if (!publish) { console.log('Not published (add --publish). Release notes:\n\n' + notes); process.exit(0); }

// an annotated tag needs a git identity; this PC may have none (commits pass one each time)
let who = '';
try { who = run('git', ['config', 'user.name']).trim(); } catch { /* none set */ }
run('git', [...(who ? [] : ['-c', 'user.name=Claude', '-c', 'user.email=noreply@anthropic.com']), 'tag', '-a', tag, '-m', `PTR ${v}: ${top.title}`]);
run('git', ['push', 'origin', tag], { stdio: ['ignore', 'inherit', 'inherit'] });
const notesFile = path.join(outDir, '..', `${name}-notes.md`);
fs.writeFileSync(notesFile, notes);
const url = run('gh', ['release', 'create', tag, zip, '--repo', REPO, '--verify-tag', '--prerelease',
  '--title', `PTR ${v}: ${top.title}`, '--notes-file', notesFile]).trim();
console.log(`Released ${url}\nThe ptr-release workflow posts it to Discord.`);
