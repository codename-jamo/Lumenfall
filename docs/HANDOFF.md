# Handoff: where things stand (2026-12-25)

Read this after `CLAUDE.md` when starting a new session. Update it when you stop.

## Live
- **Live**: https://codename-jamo.github.io/Lumenfall/ (gh-pages; check `core/data.js` VERSION on `lamplighters` for what is built). The model gallery preview is at `/models/gallery.html` there.
- Working branch is `lamplighters`. `main` is the dormant Unity project.

## v8.18: live (2026-12-25): a Victorian street band (#32)
- `audio/music.js` re-voiced: harmonium, barrel organ (sour pipes, uneven crank), church organ, fiddle/cello, pizzicato,
  church and hand-bells. Chorale voice-leading over hand-written phrase pools; 72 BPM, 3/4 waltz title/calm, 4/4
  tension (dread > 0.64 in, < 0.56 out), surge, boss; C major hymn + bell changes at dawn; out-of-tune organ on lose.
  API, ducking, drivers and MAX_VOICES unchanged; golden same. Ambient stays the default (tune-free chorale, far-off
  organ now and then). QA: `musicInfo()` adds section/phrase/bar/cpuMs.
- Before/after renders were in the cloud scratchpad (not kept). Nobody has listened yet: check sour pipes, hand-bell
  brightness, boss low end, waltz mood; Ambient calm and lose are ~1.3 LU quieter than before.
- Brief for recorded tracks: `docs/MUSIC_BRIEF.md` (user to generate; then build a blending player behind a flag).
- Deployed gh-pages 7c06b86 (announce OK); claude.ai copy updated (1798158473-7836).
- Follow-up: a cheap automated test that music sections change (title, walk, forced surge).

## v8.17: live (2026-12-24): a tutorial that waits for you (#37)
- Info steps are paused click-to-continue cards (`__game.frContinue()` for bots); action steps need the real action
  with hints, never timeouts. HUD tour = 7 spotlight cards; light-levels card with diagram; first-link card; beacon
  stand card + "Back inside the ring!" (tutorial stand 15 s).
- Bugs fixed: snuffed-lamp relight now remembered (`T.cSnuffed`) and the bridge lamp is kept (`lamp.frKeep`); free-lamp
  refill removed (297 plants); `house.locked` until its step; feedback button on "You're ready" (`#fb-frdone`);
  tutorial Murk only die to beam/burst (`e.frShield`).
- Deployed gh-pages 955d0b6 (announce OK); claude.ai copy updated (1798151823-5600).
- Rough edges: light-levels card overlaps the minimap ~30 px at 1280 wide; map card mentions M on touch.

## v8.16: live (2026-12-24): tutorial round 2 (#34-#36), oil gauge plate, pause screen fit
- First Round: ember soft-lock fixed (`keepEmbers`, target >= 3); beacon locked until its step; 15 Murk walls
  (`WALLS` in `rules/firstRound.js`, drawn by `view/murkWall.js`; hard-coded to the authored 3x3 tutorial map, update
  them if that map changes); caption top-left on desktop; 6 new info steps (goal, district, rings, levels, levelsOil,
  lampsMore) with HUD highlights; tutorial ~214 s bot time. QA: `__game.frGoto(id)`.
- Oil gauge has a dark plate; pause screen lays out from the top (scrolls at <=1366x768). Story line no longer overlaps
  the embers bar (desktop HUD rows moved down).
- Changelog carries one line for the unannounced v8.14 changes. Deployed gh-pages 849143b (announce OK); claude.ai copy
  updated (1798132332-0b61).
- Still open from #34/#36: control remapping, more lamps in solo, lamp colour per upgrade; #32 Victorian music.

## v8.14: live inside v8.15 (2026-12-24): First Round fixes (#24, #26), quicker oil by a lit lamp (#32)
- Deployed by the PC session as part of v8.15 (streets), gh-pages 0f8072c. The Discord post only carried the v8.15
  notes, so the v8.14 tutorial/oil notes were never announced. claude.ai copy updated to v8.15 (1798125289-39ec).
- First Round: every step has a read time (1.2 s + 0.3 s/word, min 2.5 s); scripted Snuffers wait until lamp C is in
  sight and pause while you look away (`e.hold`, tutorial only); hold-E captions; Wisp burn callout (`e.burnT`,
  `e.killedBy`); two going-down steps; bigger edge arrow on the side edges. Tutorial ~181 s (was 118).
- Oil: within `oilPostRadius` 2.5 m of a connected lit lamp the trickle is `oilTricklePost` 5/s (was 1.5), same cap
  (half, 3/4 Blazing). Golden re-recorded for this.
- Leftover: the v8.12.3 story line at the top overlaps the Embers bar label.

## v8.13: live (2026-12-24): harder co-op, tougher co-op boss, co-op spin fix, low-oil warning (#30-#33)
- Spin (#33): a network-started night asked for pointer lock without a click; the refusal switched on edge-turning
  (`input.noLock`), so the client's view spun with the cursor near an edge. Now `requestLock(false)` just shows
  "Click to look around". Regression check in `tests/coop.js`. Known: that first click also fires the beam briefly.
- Co-op scaling (solo golden unchanged): `coop.scalePerExtraPlayer` 0.7->0.8, `coop.hpPerExtraPlayer` 0.1->0.2,
  `lampEater.hpPerExtraPlayer` 0.5->1.0 (3p: 6000 HP), +1 boss wisp / +3 phase-2 wisps per extra player, lamp drink
  heal x bossHp; revive hold 3 s, 25 oil after revive, self-revive 18 s. Bot-team numbers (`__game.botTeam(n)`,
  `src/qaTeam.js`) rest on seeds 42 and 25362 only: 3p boss ~85 s -> ~330-400 s, still wins. **Needs a real 3p playtest.**
- Low oil: `view/lowOilFx.js` (`#lowoil` vignette pulses with the heartbeat under 25 oil, red rim + red gauge under 10);
  `samples.js` `lowOilDuck` ducks footsteps (to x0.3) and Murk beds/voices (to x0.65); heartbeat over own steps at
  k=1 now 19.5 dB (was 6.6). `mixProbe` in `tests/sfx.js` asserts it.
- Deployed gh-pages 6cf1bdf (announce OK); claude.ai copy updated (1798094309-034d).

## v8.12.3: opening scene + story text (2026-12-24, PC session)

## Opening scene: released in v8.12.3, flag `intro` ON by default (2026-12-24, feedback #26)
- Plays on the first solo Play after the release, once per player (returning players too), before First Round, or from the "Opening scene" button on the title.
  Off: `#flags=-intro`. About 29 s to its prompt; Skip / Esc at any time. It ends on "Click or press any key" because the browser needs a fresh
  gesture to capture the mouse. After Esc the browser refuses capture until the next click (the game's normal fallback).
- `view/introScene.js` is a world of its own, drawn instead of the game's; each frame is a pure function of the clock.
  `ui/intro.js` has captions, sound cues, skip. Lines: `DATA.story.opening`. QA: `__game.playIntro()`, `introAt(t)`.
  `tests/intro.js` (in `npm test`; `--shots` saves every shot). No rules changed.
- The user watched it and approved it.
- Co-op players and invite links never get it by themselves.

## Story text: released in v8.12.3
- Lines from `docs/LORE.md`: title screen, one per night, key moments, win / lose. Text in `DATA.story` (core/data.js), shown by
  `G.ui.story(id)` in its own slot under the night banner (`#story`), so it never queues with hints. Text only, no rules changed.

## v8.12.2: live (2026-12-24): recorded sounds ON by default (`#flags=-sfx` for synth); wind-up telegraphs and the
Lamp-Eater's wind-up growl are positional (playAt, ref 14 m).

## Feedback #24-#33 (triaged 2026-12-24)
- Web, done in v8.13: co-op view "spinning" (#33); co-op too easy + boss too easy (#32, #33:
  3 players won 36/36, 100%); low-oil warning: own footsteps drown the heartbeat, add visual cue (#30, #31).
- Web, next: tutorial (#24, #26): text waits for you, intro/story reason, Snuffer snuffs out of sight, "charging the lamp"
  unclear, teach going down, first Wisp burned by lamp light reads as random, edge arrow may be too subtle.
  Also: oil refill next to a lit lamp slow (#32); music "more Victorian" (#32).
- Godot PTR (PC session; #27, #28, #31): glowing power-line links, lit vs dim readability, down timer, spectator mode,
  bug: can't advance after someone dies, maximized window cut off, controls screen / remap, Hearth lamp cooldown display.

## v8.12.1: live (2026-12-24): louder recorded sounds (playtest: "enemy sounds quiet, heartbeat quiet")
- `samples.js` MURK_K 2 -> 3.5; recorded heartbeat g p*2 -> p*4.5; recorded choir/whisper beds now get the low-oil duck
  (recorded beds bypass `amb`); pour bed 0.045 -> 0.13, whistle 0.045 -> 0.072. Wind-up telegraphs still non-positional
  (offered to make positional; user hasn't decided).
- Class concept-art prompts for ChatGPT were given in chat (from avatars.py looks + class data).

## v8.12: live (2026-12-24): recorded sounds preview (`#flags=sfx`, off by default)
- All 373 recordings from the godot branch (`godot/audio/override/`, ChatGPT-made, see `art/audio/README.md` there)
  converted to MP3 in `probe/web/sfx/` (5.2 MB) by `probe/tools/sfx/convert.mjs`; played by `audio/samples.js`, synth is
  the fallback for anything not loaded. Footsteps, per-creature voices and presence loops are new to the web.
- `probe/web/sfx/.gitattributes` turns off the repo-wide `*.mp3` LFS rule. Keep it, or Pages ships LFS pointers.
- Heartbeat: v8.9.5 synth knock layer kept on top of the recorded lub-dub (one take was 10 dB weaker above 150 Hz).
- Before making `sfx` the default: user listening pass; pour (-9 dB) and whistle (-4 dB) are quieter than synth; Murk
  voices x2 as in Godot; decoded memory ~140 MB (lazy decode or mono beds for phones); Firefox/Safari untested;
  telegraphs and the big growl are still non-positional. Tests: `tests/sfx.js` (npm test), `tests/sfxcoop.js` (test:coop).

## v8.11: live (2026-12-24): Murk AI ("The Murk moves better")
- Gloams always hunt; watching is Wisp-only. Watchers pace the dark edge (`darkSpot`), never freeze, attack after at most
  `DATA.watchers.maxWait` 22 s or 1.2 s with no dark spot. Murk walk during the last 40% of their rise; separation
  slides round neighbours; scatter bug fixed; `nav.lookAhead` (string-pulling) + `clearPath`; Gloams sidestep between swings.
- `#flags=aidebug`: labels and steering lines over the Murk (host/solo only). `tests/murk.js` is in `npm test`.
- Bot balance (seeds 1-6 x 4 classes): damage taken +17%, wins/losses unchanged, left untuned. If players find it
  harder: lower `DATA.enemies.gloam.attackDamage` or Gloam spawn weight.
- Known: a watcher with no dark spot charges into the light (no slink-away/despawn yet). Frame cost unchanged (~2.2 ms median, 20 Murk).
- Playwright in this container needs `NODE_PATH=/opt/node22/lib/node_modules`.

## v8.10.2: live (2026-12-23): First Round tutorial ON by default
- New players get it on first Play solo; Tutorial button on the title. Old night 1 lesson only with `#flags=-firstRound`.
- Next release: delete the `firstRound` flag, the old 15-step path in `rules/tutorial.js` and `#test-tutorial`.

## v8.10.1: live (2026-12-23): LEVEL UP callout + card hand footer, hints move aside while the hand is up

## v8.10: live (deployed 2026-12-23, gh-pages and the claude.ai copy): First Round tutorial preview
- Scripted 11-step tutorial level behind flag `firstRound` (off): `rules/firstRound.js`, `ui/firstRound.js`,
  `authoredDistrict` in `rules/world.js`; `#test-firstround`; bot `tests/firstround.js` (in `npm test`).
- Next: playtest it (`#flags=firstRound`), then make it the default and delete the old 15-step `rules/tutorial.js` path.
- Rough edges: tutorial relight costs 8 and oil floors at 10 (easier than a real night); leftover HUD chips (burst zone,
  refilling) still show; a toast can overlap the marker label; touch captions untested on a device.

## v8.9.5: live (deployed 2026-12-23, gh-pages and the claude.ai copy; sound, from feedback #22 and #23)
- Low-oil heartbeat was 40–58 Hz only (inaudible on laptops/headsets): added a 110–175 Hz triangle body and a 500–900 Hz
  knock per beat; under 10 oil a guttering crackle, ambience down to 60 %, and a `lowOil` music duck cue (music.js DUCK).
  Measured offline: energy above 150 Hz up about 15 dB.
- `hurt()` is now bright and rising (slap, hissed breath, glass chink; centroid about 140 -> 1260 Hz); every kill ends on a
  short falling metal ping. Golden unchanged (sound only). Needs a human listen.

## Discord announcements (2026-12-23)
Every push to gh-pages runs `.github/workflows/announce.yml` there (source `probe/tools/announce/`): main deploys and
PTR deploys post the newest changelog entry to Discord `#announcements` via the repo secret `DISCORD_WEBHOOK_URL`.
The PC session's PTR deploys are covered too, as long as their commit message starts `Deploy PTR v...`.

## Playtest notes for the PTR (realistic look, `ptr` branch, owned by the PC session)
- #23 (v8.9.4-ptr.7): liked the new graphics and music. Asked for **darker / spookier** (much brighter than the old look)
  and **cobblestone roads**.
- Same report, design items for later: fast travel back to far attacks (suggested teleport through houses; idea: travel
  between lit lamps); Lamplighter flare rarely used; wants more lamps or giving lamps to a partner.

## v8.9: live (deployed 2026-12-21, gh-pages and the claude.ai copy; on top of the PC session's Blender models v8.8.2–v8.8.6)
See `docs/V8_9_PLAN.md` and the v8.9 changelog entry. Golden re-recorded (house refill change). Heartbeat needs a human listen.

## v8.8.1: live (deployed 2026-12-21, gh-pages and the claude.ai copy)
v8.8.1 = v8.8 plus positional co-op sound (`Audio.playAt(name, x, z, ...)`, listener `G.local`; team alerts stay global). Not yet heard by a human.

All four branches are merged: cards-ui, models, world, coop-audio. `VERSION` is v8.8 with a changelog entry, the new
models are on by default (`#flags=-newModels` turns them off), and the golden baseline was re-recorded.
`npm test` and `npm run test:coop` pass.
- **Deployed** with `npm run deploy -- --push` after the user OK'd it; the claude.ai copy was updated (all files replaced for the new layout).
- **Balance (bot, seeds 1–3 × 4 classes, solo):** v8.7 won 0/12, average night reached 2.3. v8.8 won 2/12, average
  night 2.8, with about 65% of the run in Blazing. That is a little easier; let playtests decide. The knobs are
  `light.enemyDamageTaken[2]` and `enemies.lampEater.nonBlazingDamage`.
- **Needs human ears:** the Ambient music style (the new default), wind loudness, and whether the creaks read as creaks.

Leftovers noted by the agents:
- The enemy "gutter" state (`e.gutter`) is now dead code.
- The Keeper's refusal messages hard-code 6 m and 10 m.
- A teal cut-off ring shows under a downed teammate.
- The model CPU cost (`rig.aim` allocations) could be trimmed for phones.
- Oil Blazing (two placed lights) is not the same as visual Blazing (lantern + lamp); the HUD chip says when the
  faster refill applies.

## Next: art in Blender (run on the user's PC; Blender is installed there)
The cloud session can't reach the PC. Art work happens in a Claude Code session on the PC itself.

Gallery feedback (issue #18):
- The Wisp and the Lamp-Eater look much better.
- **The Gloam is the weakest model.**
- The Lamp-Eater is going the right way but could be better.

First task: **rework the Gloam**, then polish the Lamp-Eater.

Today the models are built in code: `probe/web/src/view/models/enemyModels.js`, `avatarModels.js` and `rig.js`, which merge primitives into one skinned mesh per model. The gallery is `probe/web/gallery.html`. Branch from `lamplighters`.

Suggested approach for the PC session:
1. Check Blender from the command line (`blender --version`). Script it headless (`blender -b -P script.py`) to model, render previews (look at them), and export **glTF (.glb)**. glTF loads in three.js now and in Unity or Godot later.
2. three.js has no GLTFLoader vendored yet. Vendor `examples/jsm/loaders/GLTFLoader.js` (and `utils/BufferGeometryUtils.js` if needed) from the same three r187 release into `probe/web/vendor/`, and add them to the import map.
3. Keep the same bones and animation hooks the code models use (see `rig.js` and `createEnemyModel`), so `view/enemyView.js` can swap a .glb Gloam in behind a flag (`#flags=gltfGloam`) without touching the rules.
4. Budget: about 1,200 triangles for a Gloam, with 100+ enemies on screen late at night. Show the user before/after renders, and update the online gallery via `npm run deploy` only after they OK it.

## Open decisions for the user
- Is the game too easy after v8.8? Decide from playtests.
- Bigger ideas for later (v8.9 or the city map): faster travel (a zipline between lampposts?), giving lamps to a partner, more Ledger options.
- The engine move (Unity or Godot) is a checkpoint after playtests and the itch.io release. The rules/view split makes porting easier.
