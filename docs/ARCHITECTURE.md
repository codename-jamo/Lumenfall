# The Lamplighters (probe/web): how the code is laid out

A Three.js browser game with no build step. It uses ES modules and an import map, and `three` is vendored in `probe/web/vendor/`.
The **rules** (the simulation) are kept apart from everything that draws, plays sound, or handles input. Visual work therefore can't change gameplay, and the rules also run in plain Node.

## Folders (`probe/web/src/`)

| Folder | Holds | May import |
| --- | --- | --- |
| `core/` | `data.js` (all tuning numbers: classes, enemies, cards, nights), `flags.js` (feature flags), `changelog.js`, `math.js` (seeded RNG, hashing, clamp/lerp) | `core/` only |
| `rules/` | The simulation: `run` (run and night flow, stats), `world` (district layout from a seed), `chain`, `light`, `nav`, `lamps`, `houses`, `bar`, `cards`, `meta` (saved unlocks), `stations`, `surge`, `player`, `tutorial` (the old night 1 taught street), `firstRound` (the First Round tutorial: its hand-made layout, night data and beat script, flag `firstRound`). `world.authoredDistrict(layout)` builds a district from a hand-made layout instead of a seed | `core/`, `rules/` |
| `rules/enemies/` | `index.js` (spawning, shared update, damage, targeting, watchers, steering: `nav.lookAhead` string-pulls along the flow field, separation slides round neighbours) plus one file per enemy: `wisp`, `gloam`, `snuffer`, `lampEater` | as `rules/` |
| `rules/classes/` | `index.js` (ability runner, cooldowns, card hooks) plus one file per class: `lamplighter`, `keeper`, `arcwright`, `tinkerer` | as `rules/` |
| `view/` | Everything drawn: `worldView`, `lampView`, `chainView`, `barView`, `surgeView`, `murkWall` (v8.16: the First Round's walls of Murk), `enemyView`, `tinkerView`, `viewmodel` (the lantern in your hand), `lowOilFx` (v8.13: the low-oil pulse the vignette and gauge share), `fx`, `shaders`, `geom` (three.js helpers), `houseModels`, `props`, `skyline`, `avatars`, `gallery` (the model gallery page), `aiDebug` (flag `aidebug`: Murk state labels and steering lines) | anything |
| `view/models/` | The v9 models: `rig`, `avatarModels`, `enemyModels`, behind the `newModels` flag | `three`, `view/` |
| `ui/` | `ui` (screens, toasts), `hud82` (the HUD), `guide` (help, feedback link), `input`, `firstRound` (the tutorial's step bar, Skip button, target marker, oil-gauge callout, and since v8.17 its click-to-continue info cards, the HUD tour's spotlight and the light-levels diagram) | anything |
| `audio/` | `audio` (sound effects, synthesised), `samples` (v8.12, flag `sfx`: the recorded sounds in `probe/web/sfx/`, played in place of the synth ones once they decode, plus footsteps and Murk voices worked out from `G.players` / `G.enemies`), `music` | `core/` |
| `net/` | `net.js`: PeerJS co-op. The host simulates; clients send intents and draw snapshots. | anything |
| `main.js` | Boot, the frame loop, screens, and the co-op glue | anything |
| `qa.js` | `window.__game`, the QA hooks that tests and the balance bot drive the game through | anything |
| `qaTeam.js` | v8.13 QA only: bot-driven co-op teammates for balance runs (`__game.botTeam(n)`, `runBot({ team })`) | anything |

## The one rule: rules never reach out

- `rules/` and `core/` import only `rules/` and `core/`. They never import `three`, `view/`, `ui/`, `audio/` or `net/`.
- They use no bare browser globals. Where a browser feature is optional, use the guarded form, `globalThis.localStorage?.…` or `globalThis.location ? … : …`.
- Rules reach the outside only through hooks that `main.js` injects on the game state `G`:
  - `G.fx.*`: sparks, puffs, arcs, shake. `G.fx.rng` is the visual RNG, kept separate from the gameplay RNG.
  - `G.audio.*`: sounds.
  - `G.ui.*`: toast, caption, hint, banner, flash.
  - `G.view.*` (`addLamp`, `removeLamp`, `uploadLights`): mesh bookkeeping for things the rules create.
- View code reads `G` every frame and draws it. `syncVisuals()` in `main.js` calls `drawEnemies`, `syncLampMeshes`, `G.surgeView.sync`, `G.worldView`, and so on. View code may keep its own state, but it must not change gameplay state.
- **Determinism:** with the same seed and the same 0.1 s steps, a run gives the same rules state. The view must not draw from the gameplay RNG. It may call `syncVisuals` between steps, so it must not rebuild gameplay lists.

`npm run check` enforces the first two points. It parses every file, checks that rules/core import only rules/core and use no bare browser globals, and loads every rules/core module in plain Node, running `generateNight` for each night.

## Tests (`probe/`)

| Command | Runs |
| --- | --- |
| `npm test` | `check`, then `smoke` (the game boots in four modes), `mapcheck` (controls), the `snuffer` check, the quick `golden` check (seed 3, 300 s, every class), `firstround` (a bot plays the whole First Round tutorial through `window.__game`, then tests Skip), `murk` and `sfx`. About 1–2 min. |
| `npm run test:firstround` | Only the First Round bot. `--shots[=DIR]` saves a screenshot of every beat |
| `npm run test:full` | Full golden check (seeds 3/11/27, up to 2400 s each, every class). About 10 min on an idle machine. Run it before merging. |
| `npm run test:coop` | Two browsers through an in-process PeerJS server: join, class pick, bar, offers, flare, jump; then `sfxcoop` (the recorded sounds in co-op) |
| `npm run test:sfx` | The recorded sounds (`tests/sfx.js`, also in `npm test`): files load and decode, loops are seamless, every key is mapped, calls start recordings, ducking and the heartbeat |
| `npm run golden:record` | Re-records the baseline. **Only when gameplay is meant to change**, and say so in the commit. |

**Golden check.** The balance bot (`tests/bot.js`) plays each class on fixed seeds. Every 20 sim seconds it takes a fingerprint of the rules state and compares it with `tests/golden/baseline.json`. "same" means gameplay did not change. A mismatch means something did: find out why before re-recording.

## Adding things

- **A tuning change:** edit `core/data.js`. The golden check will flag it, which is expected. Re-record, and add a changelog entry.
- **An enemy:** add `rules/enemies/<name>.js` (behaviour), register it in `rules/enemies/index.js`, add its numbers to `core/data.js`, and add its look in `view/enemyView.js`.
- **A class:** add `rules/classes/<name>.js` and register it in `rules/classes/index.js`. Put its data in `core/data.js` (`classes`), its first-person look in `view/viewmodel.js`, and its avatar in `view/avatars.js`.
- **A visual-only change:** work in `view/`. The golden check must stay "same".
- **Behind a flag:** use `flag('name')` from `core/flags.js`. Defaults live in `FLAGS`; turn flags on with `#flags=name` in the URL.
- **A sound:** add a method to `audio/audio.js` (the synth version) and call it from the rules as `G.audio.name()`, or `G.audio.playAt('name', x, z)` for a world sound. A world sound co-op clients should hear goes in `BROADCAST` in `main.js`. With a recording, convert it (`probe/tools/sfx/README.md`) and add a handler in `audio/samples.js`; the synth method stays the fallback.
- **A new QA hook:** add it in `qa.js`. Values local to `main.js` come in through the `installQA({...})` call.

## Working in parallel

`npm run wt -- add <name>` creates a worktree on branch `agent/<name>` with `npm install` already run. The other commands are `npm run wt -- list` and `npm run wt -- remove <name>`.
- Each agent works and commits only in its own worktree, and runs `npm test` before each commit.
- **Never use `git stash`.** The stash is shared by every worktree.
- The lead merges branches one at a time, running `npm test` and `npm run test:coop` after each. `test:full` runs before pushing.
- Several agents at once slow the tests about 3×, and the co-op test can flake under that load. Rerun it once before suspecting a bug.

## Shipping

`npm run deploy` checks that the version matches the changelog and runs the tests. It builds from a commit, stamps every module URL with `?v=<version>-<sha>` so browsers pick up new code, and boots the build headless. `--push` publishes it to `gh-pages`, and is run only once the user has OK'd the deploy. See `.claude/skills/ship-web-build/`.

## Known leftovers

- Rules still call `G.world.glass.setAttr` (`run`, `houses`, `lamps`, `net`). A Node-only sim needs a stub for it.
- `drawTinker` is still called from the sim step, and enemy meshes are created lazily on first draw.
- `main.js` still holds the co-op host/client glue (around 250 lines). It is a candidate for `net/coop.js`.
