#!/usr/bin/env node
// Separate checkouts for parallel agents.
//   npm run wt -- add <name> [base]   new worktree on branch agent/<name> (from base, default HEAD), npm install done
//   npm run wt -- list
//   npm run wt -- remove <name>       refuses if the worktree has uncommitted changes
// Worktrees live in $LUMENFALL_WT or <repo>/../lumenfall-worktrees/<name>.
// Rule for agents: never use `git stash` (the stash is shared by every worktree of the repo).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const git = (args, opts = {}) => (execFileSync('git', args, { encoding: 'utf8', ...opts }) || '').trim();
const repo = git(['rev-parse', '--show-toplevel']);
const root = process.env.LUMENFALL_WT || path.join(path.dirname(repo), 'lumenfall-worktrees');
const [cmd, name, base = 'HEAD'] = process.argv.slice(2);

function die(msg) { console.error('worktree: ' + msg); process.exit(1); }
function checkName() {
  if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) die('give a name: lowercase letters, digits and dashes');
}

if (cmd === 'add') {
  checkName();
  const dir = path.join(root, name), branch = 'agent/' + name;
  if (existsSync(dir)) die(dir + ' already exists');
  const hasBranch = git(['branch', '--list', branch]) !== '';
  git(['worktree', 'add', ...(hasBranch ? [dir, branch] : ['-b', branch, dir, base])], { stdio: 'inherit' });
  execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: path.join(dir, 'probe'), stdio: 'inherit' });
  console.log(`worktree: ${dir} on ${branch}${hasBranch ? ' (existing branch)' : ' from ' + base}`);
  console.log('worktree: work and commit only there; run `npm test` from probe/ before each commit; never `git stash`.');
} else if (cmd === 'remove') {
  checkName();
  const dir = path.join(root, name);
  if (!existsSync(dir)) die(dir + ' does not exist');
  if (git(['status', '--porcelain'], { cwd: dir }) !== '') die(dir + ' has uncommitted changes; commit or discard them first');
  git(['worktree', 'remove', dir], { stdio: 'inherit' });
  console.log(`worktree: removed ${dir} (branch agent/${name} kept; delete it with git branch -d once merged)`);
} else if (cmd === 'list') {
  console.log(git(['worktree', 'list']));
} else {
  die('usage: npm run wt -- add <name> [base] | list | remove <name>');
}
