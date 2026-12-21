# probe/web reorganisation (v8.7 → v8.8 groundwork)

**Status: done.** Steps 0–3 are merged into `lamplighters`. The resulting layout and rules are in
`docs/ARCHITECTURE.md`; this file stays as the record of how it was done. One deviation: the layout file stayed
`rules/world.js` (layout only now), not `rules/layout.js`.

Goal: the same game, easier to change. **No gameplay change**: `npm test` (golden fingerprints of seeded bot runs)
must stay green after every step, and `npm run test:full` before each merge.

## Target layout (`probe/web/src/`)

| Folder | Holds | May import |
| --- | --- | --- |
| `core/` | `data.js`, `flags.js`, `changelog.js`, `rng.js` + pure math from `util.js` | nothing outside `core/` |
| `rules/` | the simulation: `run`, `chain`, `light`, `nav`, `lamps`, `houses`, `bar`, `cards`, `meta`, `stations`, `surge`, `player` (movement, oil, beam), `layout` (district generation, from `world.js`) | `core/`, `rules/` (never `three`, `view/`, `ui/`, `audio/`, the DOM) |
| `rules/enemies/` | `index.js` (spawn, shared update, damage, targeting) + one file per enemy: `wisp.js`, `gloam.js`, `snuffer.js`, `lampEater.js` | as `rules/` |
| `rules/classes/` | `index.js` (ability runner, cooldowns, card hooks) + one file per class: `lamplighter.js`, `keeper.js`, `arcwright.js`, `tinkerer.js` (its kit, from `tinker.js` / `abilities.js`) | as `rules/` |
| `view/` | everything drawn: `shaders`, `fx`, `worldView` (meshes from `world.js`), `houseModels`, `props`, `skyline`, `avatars`, `viewmodel` (the lantern in your hand, from `player.js`), `enemyView`, `lampView`, `surgeView`, `chainView`, `barView` | anything |
| `view/models/` | `rig.js`, `avatarModels.js`, `enemyModels.js` (v9 models, behind the `newModels` flag in v8.8) | `three`, `view/` |
| `ui/` | `ui.js`, `hud82.js`, `guide.js`, `input.js` | anything |
| `audio/` | `audio.js`, `music.js` | `core/` |
| `net/` | `net.js` | anything |
| `main.js` | boot and the frame loop only; QA hooks move to `qa.js` | anything |

Rules talk to the view only through what is already injected on `G` (`G.fx.*`, `G.audio.*`, `G.ui.toast`): no
imports. A test enforces "rules never import three/view/ui/audio". Payoff: the rules run in plain Node (balance sims
without a browser, much faster), and visual work (the v9 models) can't change gameplay by accident.

## Steps

0. **Foundations (lead, done first):** committed test tooling `probe/tests/` (`npm test`, `npm run test:full`,
   `npm run test:coop`), golden baseline, feature flags (`src/flags.js`). Two determinism fixes were needed for the
   golden test: `G.time` restarts at 0 each run (it carried the title-screen time into Hearth flicker, a rule input),
   and the render path no longer rebuilds the gameplay light list between sim steps (`uploadLights`).
1. **Folders (lead, mechanical, done):** `git mv` files into the folders above and fix import paths; `util.js` split into `core/math.js` (RNG, hashing, math) and `view/geom.js` (three.js helpers). Mixed files sit where their rules part stays (`rules/world.js`, `rules/lamps.js`...) until step 2 moves their drawing code out.
2. **Splits (parallel agents, one worktree each; each owns its files):**
   - **A, enemies:** `enemies.js` → `rules/enemies/*` + `view/enemyView.js`.
   - **B, classes and player:** `abilities.js`, `tinker.js`, `player.js` → `rules/classes/*`, `rules/player.js`, `view/viewmodel.js`.
   - **C, world and lights:** `world.js` → `rules/layout.js` + `view/worldView.js`; drawing out of `lamps.js`, `chain.js`, `bar.js`, `surge.js` into `view/*View.js`.
   - **D, process (no game code):** deploy script (version/changelog check, cache-busting `?v=` on module URLs,
     gh-pages publish), the `ship-web-build` and `playtest-feedback` skills, a `CLAUDE.md` for this branch.
   Agents may edit import lines in files they don't own (the lead resolves those at merge) and nothing else there.
3. **Integrate (lead):** merge A–D one at a time (golden + smoke + co-op after each), then slim `main.js`
   (`qa.js`), add the import-rule test, the worktree helper, and `docs/ARCHITECTURE.md`. **Done:** the import rule is
   part of `npm run check`; the helper is `npm run wt -- add|list|remove <name>`.

## Rules for agents
- Work only in your worktree and branch (`agent/<name>`); commit there; never push `gh-pages`.
- Move code, don't rewrite it: same statements in the same order, so floating-point results don't change.
- Run `npm test` (from `probe/`) before every commit. A golden mismatch means gameplay changed: find out why;
  never re-record the baseline.
- Keep `window.__game` (the QA hooks) working: the tests and the balance bot drive the game through it.
