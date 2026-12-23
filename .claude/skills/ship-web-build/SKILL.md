---
name: ship-web-build
description: Ship a new version of The Lamplighters browser game (probe/web) to players. Use when the user says deploy, ship, release, push it live, make it live, put it online, update the online game, update the gallery, update GitHub Pages, or asks why players still see the old version (stale cache). Covers the VERSION bump and changelog entry, tests, the gh-pages deploy script with cache busting, and updating the claude.ai artifact copy.
---

# Ship a web build

The deploy is a script: `probe/tools/deploy.js`. Don't hand-type gh-pages git chains or `?v=` stamps.

## 1. Version and changelog
- Bump `VERSION` in `src/data.js` (or `src/core/data.js` after the reorg). Patch for fixes (v8.7.1), minor for features (v8.8).
- Add an entry with the same `v`, today's `date` and a short `title` at the **top** of `CHANGELOG` in `changelog.js`
  (newest first). Write for players: what changed and what it means for them, one line each. No file names or internals.
- Skip both for a preview-only change (e.g. the model gallery), which still ships with the current VERSION.

## 2. Commit and test (from `probe/`)
- Commit on the working branch (`lamplighters`, or the branch the user named). Not on `gh-pages`.
- `npm test`. Its first step (`npm run check`) fails if VERSION and the changelog disagree or a file doesn't parse.
  Never re-record the golden baseline to make a deploy pass.

## 3. Dry run, then deploy
- `npm run deploy`: refuses a dirty `probe/web`, checks the version, runs `npm test`, exports the commit, stamps
  every module and stylesheet URL with `?v=<VERSION>-<sha>`, boots the stamped build in headless Chromium, and shows the
  gh-pages diff stat. Add `--skip-tests` only if `npm test` just passed on the same commit.
- Show the user the version and the diff summary and **ask before deploying**. Only after they OK it:
  `npm run deploy -- --push`. Push the working branch as well (`git push origin lamplighters`) so the shipped commit
  exists upstream.
- To ship an older commit: `--commit <sha>`.

The push also posts the version and the changelog entry to Discord `#announcements` (GitHub Action on gh-pages,
source `probe/tools/announce/`). The changelog title and notes are what testers read there.

## 4. Update the claude.ai artifact copy
The game is also on claude.ai as an artifact (slug `4eac7240-afab-420f-bc59-8c85c5e1687f`).
- `list_files` on it first, then `publish_files` with `mode: "patch"`, `slug`, `base_version` from `list_files`/
  `get_artifact`, and one entry per changed file under `probe/web` (`as` = path relative to `probe/web`, e.g.
  `src/data.js`; `path` = absolute path). Find them with `git diff --name-only <last shipped sha> HEAD -- probe/web`.
  Include `index.html` if it changed. Don't upload `README.md`.
- Tell the user the copy was **"updated"** (never "published": it stays private unless they share it).

## 5. Verify and report
- GitHub Pages can't be fetched from a cloud container. The deploy script's boot check of the stamped build is the
  verification: quote its line (`index.html#test: N src module requests, N stamped, 0 page errors`).
- Tell the user the version string players will see on the title screen. Pages takes a few minutes to rebuild, and
  `index.html` itself can be cached for up to 10 minutes. After that the stamps force fresh modules.
- If a tester still sees old behaviour after 10+ minutes, have them check the version on the title screen first.
