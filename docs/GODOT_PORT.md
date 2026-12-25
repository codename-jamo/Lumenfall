# Godot port plan: The Lamplighters

Decided 2026-12-21: the game moves from the three.js browser build (`probe/web`) to **Godot 4 (Forward+), desktop
only**. Why: the realistic look (every lamp casting shadows, bounce light, volumetric fog) costs little in Godot and
is out of reach in a browser. The harbour spike (`godot/`, `godot/README.md`) matched the PTR's art direction at
about 2.5 ms a frame.

The web game stays live while the port is built. It is the **reference**: the Godot rules must behave exactly like
`probe/web/src/rules` until the port ships, and only then may the two diverge.

**Exception: `GODOT_TUNING`** in `godot/core/game_data.gd` lists the few values the user has OK'd to differ (applied on
top of `data.json`, which stays a pure export of the web data). The parity tests call `GameData.web_parity()` first,
so they still compare against the web values. So far: the Gloam runs at 3.2 m/s (web 2.2), decided 2026-12-23
because its rigged hound looked like slow motion.

## Where things live

- Branch `godot` (from `ptr`, on GitHub since 2026-12-23). The Godot project is `godot/`. `probe/web` stays as the
  reference and keeps its tests. Since 2026-12-23 the web game is **Live** and this Godot game is the **PTR**.
- A fresh clone runs as is (`godot --path godot`): the files generated from the web game (the harbour kit and its
  textures, the first-person arm and lantern, the sound bank) are committed, the binaries through Git LFS. The tools
  that make them (`kit_to_json.mjs`, `vm_to_json.mjs`, `render_audio.mjs`) are only needed when the web side changes.
- Language: **GDScript**, with the standard Godot build (no .NET). It is a desktop game, so C# would also work, but
  GDScript keeps the tooling headless and simple, and JS translates to it almost line by line.
- Layout (mirrors `probe/web/src`):

| Folder | Holds |
| --- | --- |
| `godot/core/` | `data.json` (generated from `core/data.js` while the web build is the source of truth), `game_data.gd` (loads it), `rng.gd` (mulberry32, `hashSeed`), `gmath.gd` (clamp, lerp, angleWrap...) |
| `godot/rules/` | The simulation, one `.gd` per web rules file, the same function names in snake_case. Plain `RefCounted` / static functions: no nodes, no rendering, no input. |
| `godot/sim/` | `game_state.gd` (the `G` dictionary and its hooks), `sim_step.gd` (`simStep` from `main.js`) |
| `godot/view/`, `godot/ui/`, `godot/audio/`, `godot/net/` | Everything the player sees, hears and touches. View code reads `G` and never changes it. |
| `godot/tests/` | Headless tests, including the parity traces |
| `godot/tools/` | Node and shell tools: kit and data conversion, traces, shots |

## The rule that makes the port safe: parity traces

The web rules are deterministic: with the same seed, the same 1/60 s steps and the same inputs, a run ends in the
same state. So every ported piece is proved the same way:

1. `godot/tools/trace.mjs` runs the **web** rules in plain Node, with stub hooks, a seed and a scripted input
   sequence, and writes snapshots of the rules state to `godot/tests/traces/<name>.json`.
2. `godot/tests/test_parity.gd` runs the **Godot** rules with the same seed and inputs and compares snapshot by
   snapshot. Numbers compare to 1e-6 relative, and the first difference is reported with its path, such as
   `enemies[3].x at t=41.2`.

Translation conventions:
- Game state stays **dictionaries and arrays** (`G.player.x` works on a GDScript Dictionary), so each rules file
  translates line for line. Typed classes can replace hot spots later, once parity holds.
- All numbers are floats (JSON numbers load as floats). Write `x / 2.0`, never `x / 2`, because int/int is integer
  division in GDScript.
- `a || b` defaults become `d.get("k", b)`. `undefined` checks become `has()`.
- JS iteration order is insertion order, and Godot dictionaries keep insertion order too. Keep the same order
  wherever the RNG is drawn.
- Hooks the rules call (`G.fx`, `G.audio`, `G.ui`, `G.view`) are objects with no-op methods by default. The view
  installs real ones.

## Milestones

| # | Milestone | Done when |
| --- | --- | --- |
| M0 | Look spike (harbour) | Done: `godot/README.md` |
| M1 | Rules foundation: data, RNG and math; world and nav generation; the light field | `generateNight` parity for every night of seeds 1–5, light rule parity, unit tests pass |
| M2 | The whole simulation: player, lamps, chain, houses, enemies, classes, cards, bar, stations, surge, run, meta, tutorial, plus `simStep` | Seeded full-run traces (the bot's policy, every class) match Node to the end of the run |
| M3 | Playable solo: the district built from `world` with the realistic kit, player controller, lantern and beam, lamps, Murk, HUD, cards, dawn and end screens | A full night can be played start to finish. The trace still matches with a recorded input |
| M4 | Sound: the synthesised effects and music, ported (AudioStreamGenerator) or rendered to samples | Every `G.audio` call makes its sound |
| M5 | Co-op: host-authoritative over Godot's multiplayer (ENet), intents up and snapshots down as `net.js` does; then Steam lobbies (GodotSteam) | Two instances play a night together; a headless co-op smoke test passes |
| M6 | Art: Blender/MPFB models for avatars and the Murk, and the rest of the district kit | The gallery models replaced |
| M7 | Release: Windows export, headless bot and golden runs in CI, a playtest build, feedback link | A downloadable build goes to testers |

M1 and M2 are pure translation work and split well across parallel agents, one rules file each, every agent proving
its file with a trace. M3 onward needs the lead.

## Status

- **M1 done (2026-12-21).** `core/` (game_data, rng, gmath), `rules/world.gd`, `rules/nav.gd`, `rules/light.gd`.
  `tests/test_parity.gd`: world + nav for seeds 1–5 x 3 nights (whole layout, walk grid hash, BFS sums, path steps,
  reachability) and the light field (2,400 samples, 1,800 occlusion segments, solo and co-op): 22/22 match.
  `tests/test_core.gd`: RNG stream, hashSeed, String(number), Math.round against Node values. The comparer is
  self-checked, and a deliberate one-character break in world.gd fails every world case.
- Run: `node godot/tools/export_data.mjs && node godot/tools/trace.mjs`, then
  `godot --headless --path godot -s res://tests/test_parity.gd` (about 1.5 s).
- Found while porting: GDScript `%` has no `%g`; `String.num` is used for JS `String(number)`. A new `class_name`
  needs `godot --headless --import` before scripts run with `-s` see it.
- Next: M2, the rest of `rules/` and `simStep`, with a full-run trace (bot inputs, state fingerprint every second).

- **M3 playable (2026-12-23), not yet played by hand.** `play/play.tscn` is the main scene: the title, a run, dawn
  drafts, the end screen. `play/district_view.gd` builds the night's district from the Drowned Coast kit (one
  MultiMesh per kit part; window glass and lamp flames switch state through `world.glass`, as on the web);
  `enemy_view.gd` the Murk silhouettes; `fx_view.gd` the real `G.fx` (same rng draws as `Sinks.Fx`) and
  `chain_view.gd` the links, called through `G.viewStep`; `hud.gd` + `ui/` the HUD and screens; `viewmodel.gd`
  the first-person lantern, fist and sleeve in its own SubViewport (Lamplighter and Keeper: the PTR's baked PBR sets;
  Arc-wright and Tinkerer: the older vertex-coloured set, as on the web), heat needle, oil gauge, beam cone.
  Converters: `tools/kit_to_json.mjs`, `tools/vm_to_json.mjs`. `tools/web_shot.mjs` shoots the web game from the
  same spot for comparisons. Shot options on play.gd: `--seed --class --view=yaw,pitch --replay=<trace> --at=<s>
  --skip=<phase> --house=i [--saved] --pos=x,z --beam --screen=<title|pause|dawn|end|tray|pickpause>`.
  Still to do in M3: hand-play a night; the web district's own street-lamp and house-front models (the Godot town
  uses the kit's wall lantern on an iron post); co-op screens are M5.
- **M4 sound (2026-12-23).** Godot's scripting is too slow to synthesise the web's WebAudio graph live and there is no
  native toolchain here, so `tools/render_audio.mjs` runs the web's own `audio.js` / `music.js` in headless Chromium
  (OfflineAudioContext) and records every one-shot (a few takes of the random ones), the ambience and beam beds as
  seamless loops, and the score's instrument notes into `audio/bank/` (committed like the kit since 2026-12-23: re-run it
  when the web's sounds change, then `godot --headless --import` and commit). `play/audio_view.gd` is G.audio: the web's method names, rate gates and gains,
  positional sounds as 3D players at the web's distance gain, the beds driven per frame as `update()` drives them
  (wind and gusts, the surge hush, nearest lamps panned, beam heat, the low-oil heartbeat, the stand's machine, the Murk
  choir). `play/music_view.gd` is `music.js`'s conductor line for line (seeded mulberry32, moods, chords, phrases,
  grids, stingers, ducking, the Ambient bed, default Ambient); held notes, drone and dread cluster are oscillator
  loops shaped per frame, layers are buses with the street echo and room as bus effects. Checked by ear-free
  measurement: `play.gd --rec=x.wav` records Godot's mix, `tools/web_audio_rec.mjs` the web's live mix; title (both
  music modes) and the start of a night match the web within about 1 dB overall and per band. Volume, Music and
  Music style are on the title and pause screens, remembered in `user://settings.cfg` (`play/settings.gd`; shot runs
  leave them alone; `--music=` still overrides). Not yet: co-op's partnerDown.
- **M5 co-op (2026-12-23), first pass.** `sim/net.gd` is `net.js` over Godot's ENet instead of PeerJS / WebRTC: the
  same messages, snapshot rows and string encodings, host-authoritative, 20 Hz both ways, the client's interpolation
  and Murk replicas. A game is found by the host's address (shown on its Host screen; default UDP port 24565): same
  machine or LAN as is, the internet with that port forwarded or over a LAN overlay such as Tailscale. Steam lobbies
  can replace the transport later. `sim/coop.gd` is main.js's co-op glue (the host's per-player context and sinks,
  GUTTERING news, the lobby start, everyone's own dawn pick, the client's start / dawn / night / end);
  `sim/net_sinks.gd` is generated by `tools/gen_net_sinks.py` (main.js's Proxies, spelled out). The play layer adds
  Host co-op / Join co-op on the title, the lobby with the one-per-class pick, the co-op pause, dawn and end
  variants, teammates on the minimap, the Tab team overlay, and `play/avatars_view.gd` (the v7 teammate figure; the
  rigged class figures wait for M6). Proven by `tests/test_coop.gd` (a host and a client in one process over real
  ENet: lobby, class pick, start, moves both ways, Murk and lamps, GUTTERING and revive, the dawn draft, leaving;
  26 checks) and two windows on one machine (`--host --autostart` and `--join=127.0.0.1`). Not yet: Steam,
  relay / NAT traversal, a hand-played session between two machines.
## Catching up with Live (2026-12-23: v8.9.4 -> v8.11; 2026-12-25: -> v8.15, -> v8.18)

The PTR follows Live's rules. To catch up after Live ships gameplay changes:
1. Merge `origin/lamplighters` into `godot` (the web code is the reference; conflicts are usually only `data.js`
   VERSION/CHANNEL, `flags.js`, `changelog.js`).
2. `node godot/tools/export_data.mjs`, then every trace tool (`trace.mjs`, `trace_enemies.mjs`, `trace_player.mjs`,
   `trace_chain.mjs`, `trace_classes.mjs`, `trace_econ.mjs`), the two run traces in Chromium
   (`NODE_PATH=<ptr worktree>/probe/node_modules OUT=godot/tests/traces/run_<cls>_3.json node godot/tools/browser_check.mjs <cls> 3 300 10`;
   the last argument is steps of 0.1 s) and the First Round play-through (`node godot/tools/trace_fr.mjs`).
3. Run the tests: whatever fails points at the rules to port. `git diff <old base> origin/lamplighters -- probe/web/src/rules`
   lists them. Port line for line, then the screens.

v8.11 brought: the Murk AI (string-pulled paths, prowling watchers, the Gloam's sidestep, sliding separation) and the
First Round tutorial (`rules/first_round.gd`, `World.authored_district`, `play/ui/first_round_ui.gd`, the Tutorial
button, the "You're ready" screen). `core/flags.gd` holds the web flags the rules read (`--flags=-firstRound` turns
the tutorial off). `run_firstround.json` is the tutorial played by the web test's driver; `test_run.gd` replays it.

### 2026-12-25: v8.11 -> v8.15 (street districts)

Merged Live up to v8.15 (`b3e0d28`).
- Street districts (`rules/streets.gd`, a line-for-line port of `streets.js`; `World._street_night` behind the
  `streets` flag, on by default; `--flags=-streets` brings back the grid). Angled terraces are oriented solids; the
  backs of the terraces are solid yard cells (`world.yard`); `world.blockMap` replaces the grid's block rects (chain
  block fill, `block_at`, the minimap). `nav.look_ahead` handles off-grid cells; `clamp_walkable` snaps out of yards.
- Speed: the web build places buildings by brute force (~3.7 s a district in GDScript). `_place_buildings` skips a
  frontage step or a depth when a corner every candidate shares is clearly blocked (`_corner_blocked`, with margins
  that keep the answer the same) and `_box_ok` runs its pure checks cheapest first: 0.4-1.6 s a district, and
  `test_parity -- world` still matches all 15 districts exactly.
- v8.12-v8.14 rules: the First Round fixes (read time per caption, the Snuffer only rises and snuffs while you watch,
  hold-E fill captions, the lightBurns / lowOil / down steps), the Lamp-Eater's co-op scaling, the Snuffer's `hold`,
  oil posts (`atPost`), `e.burnT` / `e.killedBy`. The story lines (`G.ui.story`) are not shown yet: the Godot UI has
  no story panel, so the calls are guarded.
- View: `district_view.gd` draws the yard walls (row runs), the winding canal (water runs, kerbs along both banks,
  railed bridges) and the square bollards; the minimap draws blocks from `blockMap` and the open squares as shapes.
- Tools: `sim.mjs` skips `G.intro` (the web opening scene) in snapshots; `trace_fr.mjs` waits out a step's read time
  like the web test. Traces re-recorded: the four run traces and the four boss traces (seed 3) in Chromium, and the
  First Round. The `_full` and `_window` traces (local, ignored by git) were grid-era and were removed.

### 2026-12-25: v8.15 -> v8.18 (the First Round rewrite)

Merged Live up to v8.18 (`18bb93b`). Core rules did not change (the Node traces only moved with `data.json`); the
work is the tutorial.
- `rules/first_round.gd` rewritten from v8.18 `firstRound.js`: 44 steps, info cards that pause the world
  (`fr_paused`, `continue_first_round`, CARD_MIN / HINT_AFTER), the HUD tour (`spot` / `hud`), the light-levels card,
  the walls of Murk that hold the route (`WALLS`, lifted by step, `_keep_behind_walls`), the locked beacon and house,
  `frShield` foes only the beam or a burst can hurt, and `first_round_goto` (qa `frGoto`). `sim_step` runs the
  frozen tutorial update while a card is up; replays know `frContinue` and `frGoto`. `player.gd`: `lamp.frKeep`,
  `h.locked`, `b.locked`.
- `play/ui/first_round_ui.gd`: the card (title, text, rows, the rings diagram, "Click or press Space"), the spotlight
  (veil with a cut-out, round for the lantern's gauge projected through the viewmodel camera, arrow and label), the
  pulsing HUD outline. A left click, Space or Enter on a card continues it in `_input`, so it never beams or jumps.
- `play/murk_wall_view.gd` + `shaders/tide.gdshader`: the walls as three layers of the surge's smog wall; a lifting
  wall sinks and fades. The oil gauge has the v8.16 dark plate (`gauge_plate.gdshader`) and deeper fill; the pause
  screen's field guide has Light in the third column.
- `--frstep=<id>` (with `--firstround`) jumps to a tutorial step for shots.
- Not ported yet: the v8.18 street band score (`audio/music.js`, a new set of synthesised period instruments). The
  Godot score plays recorded web voices (`tools/render_audio.mjs`), so it needs those voices re-rendered and the new
  conductor ported; the PTR keeps the v8.15 score until then.
- Traces: `run_firstround` re-recorded (3928 calls, all 44 steps); the four run and four boss traces re-recorded in
  Chromium and all match.

## Releasing the PTR (M7)

- Versions are the Godot PTR's own (`PTR 0.1.0`), in `godot/release/changelog.json`, newest first. The title and pause
  screens show `PTR <v> · rules <web version>`. Send feedback (title, pause) opens a GitHub issue labelled `ptr`.
- `node godot/tools/release.mjs` exports the `Windows PTR` preset (`godot/export_presets.cfg`, one exe with the pack
  embedded) and zips it with a README to `Builds/godot-ptr/LumenfallPTR-v<v>-win64.zip`. Needs Godot 4.8's export
  templates. `--publish` also tags `ptr-v<v>` (from a clean tree), pushes the tag and creates a GitHub pre-release
  with the zip.
- The release fires `.github/workflows/ptr-release.yml` (on this branch, since a release runs the tagged commit's
  workflow), which posts the changelog entry and the download link to Discord with `.github/ptr-announce.mjs`, through
  the same `DISCORD_WEBHOOK_URL` secret as the web game's announcer. Check the text with
  `RELEASE_TAG=ptr-v<v> DRY_RUN=1 node .github/ptr-announce.mjs`.
- Export filters: JSON data files are included by name (`include_filter`); the traces and `tools/` are left out.

## M2: how the simulation port is proven

- `godot/tools/sim.mjs`: the web rules plus `main.js`'s `G` and `simStep` glue, headless in Node, with the QA hooks
  the balance bot uses. It runs `probe/tests/bot.js` unmodified through a fake Playwright page.
- `godot/tools/browser_check.mjs` proves the headless sim against the real game: it replays every QA call the Node
  bot made inside Chromium and compares the full rules state at each checkpoint. All four classes match for 300 s
  (seed 3, a snapshot every second); a 900 s run matches too. Needs playwright on NODE_PATH (the ptr worktree's
  `probe/node_modules` has it).
- Exact golden hashes cannot match across engines: Chromium 161's V8 and Node's V8 already differ in the last bits
  of up to 18% of `atan2` / `sin` / `exp` results, and Godot's C library will differ again. So parity is replay plus
  tolerance (1e-6 relative), never fingerprints.
- `node godot/tools/trace.mjs run` writes `godot/tests/traces/run_<cls>_<seed>.json` (~7 MB each; only `run_keeper_3` and
  `run_lamplighter_3`, the routine check, are committed, the rest are git-ignored):
  every QA call plus a state snapshot every second. `godot/tests/test_run.gd` replays them on `godot/sim/game.gd`
  and stops at the first field that differs.
- `godot/tests/check_compile.gd` loads every script (exit 0 = all compile).

### Reference traces come from Chromium, not Node (2026-12-22)

- Godot's maths library matches **Chromium's**, not Node's. Measured on 20,000 inputs each:

  | Function | Godot vs Chromium | Godot vs Node |
  |---|---|---|
  | sin / cos | 7 / 12 | 669 / 662 |
  | atan2 | 8 | 3,602 |
  | exp / log | 2 / 5 | 1,905 / 659 |
  | acos / asin / atan / tan | 1,567 / 1,324 / 1,224 / 899 | 168 / 462 / 79 / 793 |

  The rules call sin/cos/atan2 ~100 times and acos/atan/tan 4 times, so Chromium is the reference: Node only drives
  the bot and records its calls; `browser_check.mjs` with `OUT=` replays them in the real game and writes the trace
  with Chromium's states (`ref: "chromium"`).
- `GMath.hypot` is V8's `Math.hypot` bit for bit (normalise, Kahan-sum, sqrt, scale). `sqrt(x*x + y*y)` differed
  from it on 41% of inputs and was the main source of drift.
- Godot's JSON parser misreads ~14% of doubles by one bit. Recorded inputs (and snapshots with `EXACT=1`) carry
  non-integer numbers as `"#<16 hex digits>"`, NaN and Infinity included; `test_run.gd` decodes them.
- The recorder keeps the bot's occasional `NaN` aim (`structuredClone`, not a JSON round-trip, which made it `null`).
- `main.js onEnd` -> `ui.showEnd` -> `Meta.finishRun` changes rules state (the last night's tally), so both headless
  sims call `finishRun` on end.
- Tools: `test_run.gd -- <trace> --tol=1e-12 --keep-going` lists every drifting checkpoint;
  `RUNS=window CLS= SEED= FROM= TO= EVERY=1 [SKIP=boss] [EXACT=1] node godot/tools/trace.mjs run` records one window
  per step; `RUNS=boss` starts the bot at the Lamp-Eater (qa `skipTo`); `RUNS=full` records whole runs;
  `tools/noise_check.mjs` replays a run with 1-ulp noise in Node's trig functions (a control for drift).

## Port conventions (M2)

Every rules module is one GDScript file with the `class_name` its stub has (`godot/rules/**`, generated from the
web exports). Translate line for line, every function, including the private helpers.

1. **Names.** Functions are static and snake_case of the JS name (`updateChain` -> `Chain.update_chain`), with the
   same parameters in the same order and the same defaults. Exported value constants keep their names
   (`Cards.CARD`, `Player.KEEP`). `class Surges` is an instantiable class: JS fields become properties with the
   same names, methods are snake_case. Re-exports stay as forwarding functions (`Classes.free_flash`).
2. **Data keys keep their JS names exactly** (`P.connLevel`, `lamp.gutterT`). Every JS object is a Dictionary,
   every JS array an Array. The snapshots compare these keys: write a key exactly when JS writes it. Extra keys
   are ignored; a key JS has that Godot lacks fails (unless JS holds null there).
3. **Numbers** in state are floats (`0.0`). Watch int/int division. `Math.round` -> `GMath.js_round` (halves up),
   `Math.hypot(a, b)` -> `GMath.hypot`, `x | 0` -> `float(int(x))`, `%` on floats -> `fmod`, `+x.toFixed(n)` ->
   `JS.fixed(x, n)`, `String(n)` and template literals with numbers -> `JS.str(n)`.
4. **Truthiness and missing keys.** `d.k` that may be undefined -> `d.get("k")`; `if (x)` -> `JS.truthy(x)`;
   `x || d` -> `JS.or_(x, d)`; `x ?? d` -> `JS.nn(x, d)`; `d.k || 0` -> `JS.num(d, "k")`; `!!d.k` -> `JS.flag(d, "k")`.
5. **Identity.** GDScript `==`, `Array.has`, `find`, `erase` compare Dictionaries and Arrays by value. For JS `===`,
   `includes`, `indexOf`, `splice(indexOf(x), 1)` on objects use `JS.same`, `JS.has`, `JS.idx`, `JS.remove`.
6. **Sorting** is stable in JS and not in GDScript: `arr.sort(cmp)` -> `JS.sort(arr, cmp)` (cmp returns a number).
7. **Order.** Dictionaries keep insertion order like JS objects, except that JS puts integer-like keys first,
   ascending. Watch objects keyed by numbers or ids. `Set` -> Dictionary of `true`; `Map` -> Dictionary.
8. **RNG.** `makeRng(hashSeed(a, b))` -> `Rng.new(GMath.hash_seed([a, b]))`; `r()` -> `r.next()`, `r.range` ->
   `r.range_`, `r.int` -> `r.int_`, `r.sign()`, `r.pick`, `r.weighted`. Every draw in the same order.
9. **Hooks** (`godot/sim/sinks.gd`): `G.fx`, `G.audio`, `G.ui`, `G.view`, `G.worldView` keep the JS method names
   (`G.audio.playAt(...)`, `G.ui.toast(...)`); add a missing method to the sink rather than dropping the call.
   `G.fx.rng()` -> `G.fx.rng.next()`. Keep every `G.fx.rng` draw and every `fx.ember / sparks / puff / burst` call,
   in order: they draw from the effects stream, which the rules also read. `G.ui.hintShown` is a Dictionary set.
   `if (G.audio.x)` -> `G.audio.has_method("x")`.
10. **Functions on G** (`G.damageEnemy`, `G.hurtPlayer`, `G.spawnNear`, `G.startStand`, `G.onSnuffed`, `G.onDawn`,
    `G.computeAllStats`...) are Callables: `G.damageEnemy(e, a)` -> `G.damageEnemy.call(e, a)`. Functions stored
    in data (ability definitions) are Callables too.
11. **Other files.** Call other modules by their stub names even while they are stubs. Never edit a file outside
    your group. If a stub's name or arity looks wrong, report it instead.

## Open decisions (for the user, later)

- Co-op connection for testers: Steam lobbies, which need a Steam app ID, or a relay or direct IP until then.
- Whether the web game keeps getting gameplay changes during the port. Each change would have to be made twice.
- When `data.json` stops being generated from `data.js` and Godot becomes the source of truth. Suggested: at M3.
