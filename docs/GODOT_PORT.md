# Godot port plan: The Lamplighters

Decided 2026-12-21: the game moves from the three.js browser build (`probe/web`) to **Godot 4 (Forward+), desktop
only**. Why: the realistic look (every lamp casting shadows, bounce light, volumetric fog) costs little in Godot and
is out of reach in a browser. The harbour spike (`godot/`, `godot/README.md`) matched the PTR's art direction at
about 2.5 ms a frame.

The web game stays live while the port is built. It is the **reference**: the Godot rules must behave exactly like
`probe/web/src/rules` until the port ships, and only then may the two diverge.

## Where things live

- Branch `godot` (from `ptr`). The Godot project is `godot/`. `probe/web` stays as the reference and keeps its tests.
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

## Open decisions (for the user, later)

- Co-op connection for testers: Steam lobbies, which need a Steam app ID, or a relay or direct IP until then.
- Whether the web game keeps getting gameplay changes during the port. Each change would have to be made twice.
- When `data.json` stops being generated from `data.js` and Godot becomes the source of truth. Suggested: at M3.
