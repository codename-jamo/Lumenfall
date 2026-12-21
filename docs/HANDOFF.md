# Handoff: where things stand (2026-12-21)

Read this after `CLAUDE.md` when starting a new session. Update it when you stop.

## Live
- **v8.7 is live**: https://codename-jamo.github.io/Lumenfall/ (gh-pages). The model gallery preview is at `/models/gallery.html` there.
- Working branch is `lamplighters`. `main` is the dormant Unity project.

## v8.8 in progress (`docs/V8_8_PLAN.md`)
Four parallel branches, each finished or nearly finished. **Not yet merged into `lamplighters`.**

| Branch | State | What |
| --- | --- | --- |
| `agent/cards-ui` | done, pushed | Card wording with real numbers; ONLY YOU / WHOLE TEAM labels; grouped card lists; descriptions in the co-op tray; kill rule removed; HUD overlap at 1280 px fixed; new Send-feedback questions. Golden same. |
| `agent/models` | done, pushed | v9 models in the game behind `#flags=newModels` (enemies, teammates, first-person lanterns). Flag off = unchanged. Golden same. |
| `agent/world` | done, pushed | Fog of war for houses on the map; oil gauges at stations; stuck-snuffer fix plus `tests/snuffer.js`; Hearth refill 12 → 24/s; lantern + lamp Blazing; Blazing refills faster. **Golden differs on purpose.** |
| `agent/coop-audio` | in progress (cloud session) | Spectator view while down; solo easier / co-op harder; Music Full / Ambient / Off; music-gap fix. |

**Merge steps (lead):**
1. Merge the branches into `lamplighters` one at a time: cards-ui, models, world, coop-audio. Expected conflicts are in `core/data.js`, `main.js`, `net/net.js`, `ui/ui.js`, `index.html`, `style.css`, `README.md`, `tests/run.js` and `tests/coop.js`.
2. Run `npm test` and `npm run test:coop`.
3. Re-check balance with the bot. World alone took the bot from 0/12 to 5/12 wins; with "solo easier" on top, the game may now be too easy. The knobs are `light.enemyDamageTaken[2]` and `enemies.lampEater.nonBlazingDamage`.
4. Run `npm run golden:record` once (gameplay changed on purpose), bump `VERSION` to v8.8, and write the changelog entry.
5. Run `npm run deploy` (a dry run). Push with `npm run deploy -- --push` **only after the user OKs it**.

Leftovers noted by the agents:
- The enemy "gutter" state (`e.gutter`) is now dead code.
- The Keeper's refusal messages hard-code 6 m and 10 m.
- A teal cut-off ring shows under a downed teammate.
- The model CPU cost (`rig.aim` allocations) could be trimmed for phones.

## Next: art in Blender (run on the user's PC; Blender is installed there)
The cloud session can't reach the PC. Art work happens in a Claude Code session on the PC itself.

Gallery feedback (issue #18):
- The Wisp and the Lamp-Eater look much better.
- **The Gloam is the weakest model.**
- The Lamp-Eater is going the right way but could be better.

First task: **rework the Gloam**, then polish the Lamp-Eater.

Today the models are built in code: `probe/web/src/view/models/enemyModels.js`, `avatarModels.js` and `rig.js`, which merge primitives into one skinned mesh per model. The gallery is `probe/web/gallery.html`. The models branch is `agent/models`; branch from it or from `lamplighters` once it is merged.

Suggested approach for the PC session:
1. Check Blender from the command line (`blender --version`). Script it headless (`blender -b -P script.py`) to model, render previews (look at them), and export **glTF (.glb)**. glTF loads in three.js now and in Unity or Godot later.
2. three.js has no GLTFLoader vendored yet. Vendor `examples/jsm/loaders/GLTFLoader.js` (and `utils/BufferGeometryUtils.js` if needed) from the same three r187 release into `probe/web/vendor/`, and add them to the import map.
3. Keep the same bones and animation hooks the code models use (see `rig.js` and `createEnemyModel`), so `view/enemyView.js` can swap a .glb Gloam in behind a flag (`#flags=gltfGloam`) without touching the rules.
4. Budget: about 1,200 triangles for a Gloam, with 100+ enemies on screen late at night. Show the user before/after renders, and update the online gallery via `npm run deploy` only after they OK it.

## Open decisions for the user
- Is the game too easy after v8.8? Decide from playtests.
- Bigger ideas for later (v8.9 or the city map): faster travel (a zipline between lampposts?), giving lamps to a partner, more Ledger options.
- The engine move (Unity or Godot) is a checkpoint after playtests and the itch.io release. The rules/view split makes porting easier.
