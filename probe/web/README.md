# The Lamplighters: web design probe

A playable first-person probe of `docs/LAMPLIGHTERS.md`, built to answer one question cheaply:
**is the solo route + Tide + lantern loop fun?** Three.js r187 (vendored), plain ES modules, no build step,
no network fetches, all sound synthesised. It is not the product; Unity stays the engine.

## Run it locally

```
cd probe/web
python3 -m http.server 8000
# open http://localhost:8000/
```

A server is needed because browsers block ES modules from `file://`. Any static server works.

URL hash options (only `#name` hashes pass through the claude.ai artifact host):

| Hash | Does |
| --- | --- |
| `#seed-123` | Pre-fills the seed (or type it on the title screen) |
| `#overlap` | Starts with the "Overlap only" kill rule selected |
| `#test` | QA mode: skips the title, seed 1, deterministic, no saved hint state, **no night 1 tutorial** (so bots play the normal night). `#test-seed-7` for another seed |
| `#test-tutorial` | QA mode with the night 1 taught street switched on |

## Controls

| Desktop | Touch | Action |
| --- | --- | --- |
| WASD, up/down arrows | Left thumb stick | Walk (A/D strafe) |
| Mouse (click to capture), left/right arrows | Drag on the right half | Look / turn |
| Shift | Push the stick to its edge | Sprint |
| Hold left mouse (or Space) | Hold BEAM | Lantern beam: sears, slows and shoves; builds heat |
| Right mouse or Q | LAMP | Plant a lamp (limited charges) |
| R or mouse wheel | TYPE | Switch lamp type (once you've drafted a second type) |
| Hold E (or F) | Hold USE | Relight a street lamp, save a house, light the beacon |
| H | | Cycles: normal (light chip + controls strip) / + test HUD (oil, heat, light, Tide, fps) / clean (no chip, strip or test HUD) |
| Esc / P | II button | Pause: field guide (light tiers, Murk you've met, your lamps, the house/Tide rule, controls), kill-rule toggle, look speed, volume, Send feedback |

If mouse capture is refused (sandboxed host, or Chrome's short re-lock cooldown after Esc), the probe falls back to
plain mouse movement plus **edge turning** (hold the cursor in the outer 10% of the screen) and the left/right arrows,
and asks for capture again on your next click. The game pauses when the window loses focus or the tab is hidden.

## The rules as built

- **Light levels** Dark, Dim, Lit, Blazing. **Blazing = Lit light from two or more different owners overlapping.**
  Your glow and your beam share one owner (you), so they never make Blazing together. Every planted lamp, street lamp,
  saved house and the beacon is its own owner. Glow + lamp, lamp + lamp, lamp ring + your beam = Blazing.
  This mirrors `Assets/_Lumenfall/Scripts/Lighting/BlazingRule.cs`.
- **The ground and walls are drawn by the same rule** (GLSL in `src/shaders.js`, gameplay in `src/light.js`):
  flat colour bands with dashed rings at band edges. What you see on the cobbles is what the game uses.
- **Oil = health = your glow ring.** Hits shrink the ring and dim/flicker the lantern glass. No health bar (H shows numbers for testing).
- **Beam** builds heat (~3.3 s from cold to overheat, 1.5 s lock), never costs oil. In Blazing it crits (x3) and a beam
  kill bursts in a white flash that damages and can chain to nearby enemies. **Walls block it** (2D test against building
  footprints and the lighthouse).
- **Lamps**: start with 2 charges. Saving a house gives full oil and +1 charge.
- **Street lamps**: relight for free; they refill oil (outside the Tide) and hold back the Tide. Once the Tide swallows
  one it keeps a pocket of light that shrinks over ~20 s, then dies for the night.
- **Houses**: still dark when the Tide reaches them (or a Snuffer gets them, or dawn comes) = lost. **Each lost house
  adds one Murk to that night's beacon stand** ("the lost come back as Murk", shown at the stand).
- **The Tide** advances from the start, speeds up, catches up hard if you get more than 28 m ahead, drains oil in its
  dark, snuffs planted lamps that are not in Blazing light, and spawns Murk out of itself. Blazing lamps inside it gutter
  and burn out after ~12 s. **Inside the Tide no light refills your oil** (Lit/Blazing only stop the Tide's drain), so
  there is no safe bunker. A teal vignette and a hint warn you when it is within ~10-15 m.
- **Night 1 onboarding (first run only)**: see "Onboarding" below. Without the tutorial (it's done, or `#test`): no Murk
  until you have walked 14 m (or 32 s pass), then the spawn rate ramps up over a minute.
- **Beacon stand**: hold E at the beacon, then stay inside its ring (drawn on the ground) for ~30 s while waves come
  from every side.
- **Dawn draft**: pick 1 of 2 cards; 3 if you saved 40% of the night's houses, 4 at 80%; saving every house guarantees
  a rare card, and more houses saved also weights the offer toward rare cards.
- **Night 3** ends at the harbour lighthouse with the **Lamp-Eater**: it drinks planted lamps to heal and grow, and only
  takes damage while it stands in Blazing light (bait it into a lamp ring and beam it). It comes from the land side and
  walks around the lighthouse rather than through it.

## Onboarding (v4, from playtest feedback: "I had no idea what was going on")

All of it is in `src/guide.js`; every word is in `DATA.guide` / `DATA.hints` (`src/data.js`). Hint state is per browser
(`localStorage` key `lamplighters.hints`; clear site data to see it all again).

- **Night 1 is a taught street** (first run in this browser). One lesson at a time on the hint line, and it stays up until
  done: walk, relight the first street lamp, *then* the first Murk appears, beam it, plant a lamp, stand in the overlap
  (Blazing), save a house (reward spelled out), the Tide, reach the beacon. Normal spawns wait and the Tide creeps (x0.35)
  until you have relit + burned + planted, or 90 s pass (`DATA.guide.tutorialMaxHold`); then the night-1 ramp starts.
- **Light taught in the world**: the first time you stand in Lit / Blazing, enter the Tide, or see Murk in your Dim band,
  a caption names it and says what it does. Captions take turns with the lesson (the lesson always gets 4 s between them).
- **Light chip** (bottom-left, live): swatch + word + one line for the band under your feet. Your ring + beam are one owner,
  so alone they show as **Lit**, never Blazing.
- **Controls strip** (bottom-centre, desktop, night 1 only; always in the pause field guide): move, look, beam, plant (with
  charges), use, switch lamp (once you own 2 types). Touch: LAMP shows charges, TYPE shows the current lamp and pulses when it
  first appears.
- **Oil and heat explained once**: below 60% oil, and on the first overheat.
- **Dawn cards**: plain one-line effect, a "now → after" line from the real stats (e.g. `Beam reach 12 m → 15.6 m`,
  `Lamp charges 2 → 3`, `New lamp: Arc lamp. Zaps the nearest Murk within 8 m every 1.1 s`), a kind label, and a line
  above saying why you got this many cards and how many houses the next card needs.
- **Send feedback** (title, pause, end): a plain link to a pre-filled GitHub issue (labelled `feedback`): the 5 playtest
  gate questions with blank lines, then a `<details>` block of run stats (seed, kill rule, night, houses, time, damage by
  source, cards, pact level, fps, user agent). Trimmed to stay under 6000 characters. Nothing is sent automatically, no token.
  Mirrors `Assets/_Lumenfall/Scripts/Core/FeedbackLink.cs`.

## Design A/B: kill rule

Title screen or pause menu: **Beam sears** (default: the beam can kill, Blazing crits and bursts) vs **Overlap only**
(the beam still sears, slows and shoves, but cannot finish an enemy outside Blazing). Also `DATA.killRule` in `src/data.js`.

## Tuning

**Every number lives in `src/data.js`**: player, lantern, beam, heat, lamps and lamp types, street lamps, houses,
beacon, enemies, Tide speed per night, spawn rates, the dawn draft, all 15 cards, hint text and the palette.
You don't need to read the rest of the code to tune it.

## What to look for in a playtest (the gates from the spec)

1. **Solo, 10 minutes: are you grinning?** A full run is 3 nights of roughly 3–5 minutes each plus the boss.
2. **Can you tell how hurt you are with no HUD?** Ask the tester "how much oil do you have?" three times during play;
   check the answer with H. 3 of 3 right = pass. Cues: ring radius on the ground, lantern glass brightness/flicker, dark
   vignette and a whining valve below ~30%.
3. **Does the beam feel active?** Play one night on each kill rule and ask which felt better and why.
4. **Did saving a house change what you did mid-run?** Watch for detours into alleys and planting lamps to protect a
   route; ask afterwards.
5. **Fun log:** write down every moment the tester laughed or yelled (and every moment they were confused).

Useful things to watch: does the tester read the dashed rings? Do they discover Blazing (lamp next to lamp, or beaming
into a lamp ring) without being told twice? Does the Tide feel scary or just annoying? Do they ever overheat?

## Files

| File | What |
| --- | --- |
| `index.html` | Title, HUD overlay, screens, touch controls, import map |
| `style.css` | Overlay styles |
| `fonts/` | Cinzel (banner and titles), SIL Open Font License (`fonts/CINZEL_OFL.txt`), from `@fontsource/cinzel` 5.3.1 |
| `icon.svg` | Favicon (a local file so a strict CSP doesn't log a blocked `data:` icon) |
| `src/data.js` | All tuning |
| `src/main.js` | Boot, renderer, fixed 60 Hz simulation, QA hooks |
| `src/light.js` | Gameplay light field (Dark/Dim/Lit/Blazing) |
| `src/shaders.js` | Quantised light shader (ground, walls, glass), enemies, Tide, particles, beam |
| `src/world.js` | Seeded street generation, merged meshes, walkable space |
| `src/player.js` | Movement, oil, heat, beam, planting, interaction, the lantern viewmodel |
| `src/enemies.js` | Wisp, Gloam, Snuffer, Lamp-Eater, damage, Blazing bursts |
| `src/lamps.js` | Planted and street lamps, light-source list, halos |
| `src/houses.js` | Saving and losing households |
| `src/tide.js` | The Tide's movement and visuals |
| `src/run.js` | Nights, spawning, beacon stand, boss, dawn draft, stats |
| `src/ui.js` | HUD, hints, route strip, draft and end screens |
| `src/guide.js` | Onboarding: night 1 tutorial, light captions + chip, card now→after, field guide, feedback link |
| `src/audio.js` | WebAudio synthesis (lantern hiss, beam, bursts, bells, Tide choir) |
| `src/input.js` | Keyboard/mouse with pointer lock, touch stick and buttons |
| `src/fx.js` | Particles, halos, ground flashes, screen shake |

## QA hooks

`window.__game` exposes `state` (player position, oil, heat, lamps, houses saved/lost, night, phase, enemies, Tide,
fps, draw calls) and helpers: `setPaused(bool)`, `step(seconds)` (deterministic fixed steps), `teleport(x, z)`,
`look(yaw, pitch)`, `lookAt(x, z)`, `skipTo('walk'|'stand'|'dawn'|'night2'|'night3'|'boss'|'win'|'lose')`, `god(bool)`,
`hold({moveX, moveY, beam, use, sprint, plantPressed})` for scripted input, `spawn(type, x, z)`, `plant(x, z, type)`,
`setTide(s)`, `routePoint(s, lateral)`, `houseInfo()`, `streetLampInfo()`, `pickCard(i)`, `noRender(bool)`,
`pause()`, `tutorial(bool)` (restart night 1 with the taught street on/off), `tutorialState()`, `endTutorial()`, `hintText()`,
`feedbackUrl()`, `runStats()`.
`state.stats.dmgBy` splits damage taken by source (wisp, gloam, boss).

## Balance (v2, bot runs)

A scripted bot (greedy = detours for houses) played 24 seeds per setting at fixed steps. v1 numbers: the bot won 12/12
and a rush that saved no houses won too. v2: greedy bot wins 14/24 (58%), with 8 of its 10 deaths on night 3; a less
greedy bot wins 9/24; a rush that saves no houses reaches the Lamp-Eater with 35 houses lost and dies there; standing
still on night 1 lasts ~51 s. "Overlap only" is still much harder (0/24; most deaths on night 1).
QA's suggested numbers were applied except where they made the bot lose every run (0/24): beam dps 28 (QA 24), cool
0.35/s (QA 0.3), Gloam hp 100 (QA 120), night 2 spawns every 2.4 s, max 11 (QA 1.7 s, 14), night 3 every 2.0 s, max 13
(QA 1.4 s, 18), stand intervals 1.25/1.1 s (QA 1.1/0.95), Lamp-Eater 2000 hp at 2.0 m/s (QA 2500, 2.4).
