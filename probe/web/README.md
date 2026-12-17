# The Lamplighters: web design probe

A playable first-person probe of `docs/LAMPLIGHTERS.md`, built to answer one question cheaply:
**is the Reclaim loop fun?** Walk out of the last lit Hearth into a dark district, relight dead lamps into a
chain of light, save households, carry the chain to the great beacon, and hold it while the Murk surges back.
Rules: `docs/LAMPLIGHTERS.md` ("The rules (Reclaim core)"). Three.js r187 (vendored), plain ES modules, no build step,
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
| Right mouse or Q | LAMP | Plant a lamp (limited charges). In the dark a preview ring shows where: amber = it will join your chain, teal = it would start cut off |
| R or mouse wheel | TYPE | Switch lamp type (once you've drafted a second type) |
| Hold E (or F) | Hold USE | Relight a street lamp, save a house, light the beacon |
| M | | Bigger minimap |
| H | | Cycles: normal (light chip + controls strip) / + test HUD (oil and oil rate, heat, light, chain, surge timer, fps) / clean |
| Esc / P | II button | Pause: field guide (district map, chain rules, light tiers, Murk you've met, your lamps, houses, controls), kill-rule toggle, look speed, volume, Send feedback |

If mouse capture is refused (sandboxed host, or Chrome's short re-lock cooldown after Esc), the probe falls back to
plain mouse movement plus **edge turning** (hold the cursor in the outer 10% of the screen) and the left/right arrows,
and asks for capture again on your next click. The game pauses when the window loses focus or the tab is hidden.

## The rules as built (v5, Reclaim core)

- **The district** (`src/world.js`): each night is a seeded 6x6 grid of blocks (19 m blocks, 7 m streets, some 3 m
  alleys), 163 m across. The **Hearth** (a brazier on its own square) sits on the south edge; the **great beacon** on a
  square deep on the far side. Night 1 has a plaza with a fountain; nights 2 and 3 have a canal with bridges; night 3
  ends at the harbour: the beacon is the lighthouse, with the sea to the north. Dead street lamps stand at every crossing
  and street midpoint (~12.6 m apart, 14/20/20% broken = gaps), 11/12/13 houses with dark windows. Every generated
  district is checked for reachability from the Hearth on the nav grid (`src/nav.js`; a failure logs a console warning).
- **The chain of light** (`src/chain.js`): the Hearth, lit street lamps, planted lamps, saved houses and the beacon are
  nodes. Two nodes link when their Dim rings touch (distance <= dimA + dimB + 0.4 m). Everything reachable from the
  Hearth is **connected**: it burns steadily and is drawn with marching amber dashes (dark under-stroke so they read on
  Lit ground). A lit lamp that is not connected is **cut off**: its ring flickers teal, it shrinks, and it dies after
  10 s unless you reconnect it (relight the broken link or plant a lamp across the gap). Saved houses never die; cut off
  they shrink to 55%. Relighting a lamp that doesn't touch the chain starts it cut off, so you relight outward.
  `poweredAt(x, z)` is the hook future traps/sockets will read.
- **Reclaimed ground**: nav cells within 1.35x the Dim radius of connected sources. The ground there turns warm brown
  (no smog, stronger cobbles); the Murk's ground is teal smog with crawling tendrils. The minimap shows it per cell
  and per block (teal -> amber); the HUD shows "District reclaimed N%".
- **Light levels** Dark, Dim, Lit, Blazing, unchanged. **Blazing = Lit light from two or more different owners
  overlapping.** Your glow and your beam share one owner (you), so they never make Blazing together.
- **Oil = health = your glow ring = your leash.** It drains 2.25/s outside connected light (a full lantern lasts ~44 s
  in the dark), 1.2/s in cut-off light, holds in connected Dim, refills 7/s in connected Lit and 10/s in connected
  Blazing. Your own glow never counts. Hits cost oil. The light chip names where you stand: Murk / Cut off / Dim / Lit /
  Blazing. In the boss fight the lit lighthouse holds your oil.
- **Lamps**: start with 3 charges (max 3). Saving a house gives full oil, +1 charge and a new light in the chain.
  **No soft-lock:** with no charges left, stand in the Hearth's light for 15 s and it spares you one.
- **Street lamps**: hold E for 1 s to relight (free). Lit 4.8 m, Dim 7 m.
- **The Hearth** is safe but burns lower: after 150 s it shrinks 10% a minute down to 55% (caption: "Waiting won't bring
  dawn: only the lit beacon does"). Camping never wins a night.
- **Roaming Murk** spawn in the dark (never on reclaimed ground) 12-26 m from you along the streets, more often, more at
  once and tougher the deeper you are (distance from the Hearth); slower while you stand in connected light. They
  path around blocks on the nav grid.
- **Surges** (`src/surge.js`): first at 150/100/90 s on nights 1/2/3, then every 90-120 s. Each picks one of your three
  furthest connected lamps (the frontier), announces 5 s early (a low horn, an edge-of-screen "SURGE in N" marker, a teal
  swell rising on the horizon in that direction, a teal vignette), then 4/7/8 Murk (+2/+2/+3 per surge) roll in from
  34-48 m out in the dark at that lamp. Murk touching the lamp snuff it over 5 Murk-seconds (beamed ones don't count; a
  teal arc shows progress). **A surge takes one lamp at most**; after that it hunts you, and if it can't reach you it
  sinks back into the Murk after 12 s. A frontier lamp lost cuts off whatever hung beyond it.
- **Snuffers** go for the link whose loss would cut off the most lights (articulation-point value from the chain),
  shown with a teal tether and a closing ring.
- **The beacon**: hold E at it, then stay inside its ring for ~30 s while the final surge comes from every side.
  **The bar only fills while the beacon is connected** (the bar says so when it isn't). Lit beacon = dawn.
- **Dawn**: pick 1 of 2 cards; 3 if you saved 40% of the night's houses, 4 at 80%. The banner and end screen show the
  reclaimed share. Cards show real now -> after numbers.
- **Night 3**: the beacon is the harbour lighthouse; lighting it wakes the **Lamp-Eater** (drinks lamps to heal, only
  Blazing light hurts it). The lighthouse refills your lamps when it appears and hands you one more every 20 s.

## Onboarding (night 1 taught district, first run per browser)

All in `src/guide.js`; every word in `DATA.guide` / `DATA.hints` (`src/data.js`). One lesson at a time on the hint line:
leave the Hearth -> oil is your leash (watch the ring) -> relight a lamp that touches the chain (connected) -> beam the
first Murk -> plant a lamp that joins the chain -> save a house -> a taught surge (forced, announced, done when it ends)
-> the beacon (only fills while connected). Normal spawns and surges wait for the lessons (or 120 s). Captions name
each new thing the first time it happens: Lit, Dim, Blazing, the Murk's ground, connected, cut off, surge, reclaimed,
the Hearth burning low. The pause screen is the field guide with the big district map and the chain rules.

## Design A/B: kill rule

Title screen or pause menu: **Beam sears** (default) vs **Overlap only** (the beam can't finish an enemy outside
Blazing). Also `DATA.killRule` in `src/data.js`.

## Tuning

**Every number lives in `src/data.js`**: district (grid, block, street, alley, lamp spacing), chain (link slack, gutter
time, cut-off house scale, reclaimed halo), Hearth (radii, shrink), oil, lamps, street lamps, houses, beacon, Murk
spawning, surges, enemies, per-night spawn/surge/stand tables, the dawn draft, cards, pacts, text and palette.

## What to look for in a playtest (the gates in `docs/LAMPLIGHTERS.md`)

1. Solo, 10 minutes: are you grinning?
2. Can you tell how hurt you are with no HUD (ring + lantern only)?
3. Does pushing into the dark feel tense, and does taking ground back feel good (the map turning amber)?
4. Did a surge or a cut chain make you change plans?
5. Fun log: every laugh, yell and moment of confusion.

These are also the questions in the Send feedback issue. Watch whether testers read the amber links and the teal
cut-off flicker without being told, whether they plant lamps to bridge gaps, and whether surges send them back.

## Files

| File | What |
| --- | --- |
| `index.html` | Title, HUD overlay (minimap, surge marker), screens, touch controls, import map |
| `style.css` | Overlay styles |
| `fonts/` | Cinzel (banner and titles), SIL Open Font License (`fonts/CINZEL_OFL.txt`), from `@fontsource/cinzel` 5.3.1 |
| `icon.svg` | Favicon |
| `src/data.js` | All tuning |
| `src/main.js` | Boot, renderer, fixed 60 Hz simulation, QA hooks |
| `src/world.js` | Seeded district generation (grid, alleys, plaza, canal, harbour), merged meshes, walkable space |
| `src/nav.js` | 1 m nav grid, BFS distance fields, steering, reachability check |
| `src/chain.js` | The chain of light: links, connected/cut off, guttering, critical links, frontier, reclaimed ground, link drawing |
| `src/surge.js` | Surges: schedule, target, announce, release, smog swell |
| `src/light.js` | Gameplay light field (Dark/Dim/Lit/Blazing) |
| `src/shaders.js` | Quantised light shader (reclaimed vs Murk ground, cut-off rings), enemies, smog, particles, beam |
| `src/player.js` | Movement, oil leash, heat, beam, planting + preview, interaction, the lantern viewmodel |
| `src/enemies.js` | Wisp, Gloam, Snuffer, Lamp-Eater; nav steering; surge snuffing; damage, Blazing bursts |
| `src/lamps.js` | Planted and street lamps, light-source list (with connected flags), halos |
| `src/houses.js` | Saving and losing households |
| `src/run.js` | Nights, spawning by depth, Hearth spare lamp, beacon stand, boss, dawn draft, stats |
| `src/ui.js` | HUD, minimap and big map, surge marker, hints, draft and end screens |
| `src/guide.js` | Onboarding: taught night, captions + light chip, card now->after, field guide, feedback link |
| `src/audio.js` | WebAudio synthesis (lantern, beam, bursts, bells, surge horn, Murk choir) |
| `src/input.js` | Keyboard/mouse with pointer lock, touch stick and buttons |
| `src/fx.js` | Particles, halos, ribbons (links, telegraphs), screen shake |

## QA hooks

`window.__game` exposes `state` (phase, night, seed, player incl. `inMurk`, `connLevel`, `oilRate`, `plantPreview`,
oil, heat, lamps with `connected`/`gutter`, street lamps lit/connected, houses, enemies (with `surge`), `chain`
{connected, cut, reclaimed, hearthScale, frontier}, `reclaimed`, `surge` {nextIn, active, phase, count, marker},
`depth`, beacon incl. `useX/useZ/connected`, hearth, fps) and helpers: `setPaused(bool)`, `step(seconds)`
(deterministic fixed steps), `teleport(x, z)`, `look(yaw, pitch)`, `lookAt(x, z, pitch)`,
`skipTo('walk'|'stand'|'dawn'|'night2'|'night3'|'boss'|'win'|'lose')`, `god(bool)`,
`hold({moveX, moveY, beam, use, sprint, plantPressed})`, `spawn(type, x, z)`, `plant(x, z, type)`, `setOil(v)`,
`relight(id)`, `saveHouse(i)`, `houseInfo()`, `streetLampInfo()` (id, lit, connected, gutter, cutValue),
`chainInfo()` (nodes, links, reclaimed, block fractions), `poweredAt(x, z)` (0/1/2: none, connected Dim, connected Lit),
`reclaimed()`, `surgeTimer()`, `forceSurge()`, `navNext(tx, tz[, fromX, fromZ])`, `pathDist(ax, az, bx, bz)`, `reach()`,
`pickCard(i)`, `noRender(bool)`, `pause()`, `tutorial(bool)`, `tutorialState()`, `endTutorial()`, `hintText()`,
`feedbackUrl()`, `runStats()`. `state.stats.dmgBy` splits damage taken by source.

## Balance (v5, bot runs)

A scripted bot plays at fixed steps (no rendering). "Careful": follows the nav route Hearth -> beacon, relights the
dead lamp nearest the route's dark edge that would join the chain, plants a lamp just past the edge when there is none,
saves dark houses near the chain, defends surge targets within 40 m, goes back to connected light before its oil can't
cover the walk, waits at the Hearth for a spare lamp when out of lamps and no house is near, and kites the Lamp-Eater
around the lighthouse planting lamps. "Rush" skips houses and surges. "Camp" stays at the Hearth.

| Policy | Seeds | Won | Lost night 1 / 2 / 3 | Stuck (40 min cap) |
| --- | --- | --- | --- | --- |
| Careful | 36 | 20 (56%) | 2 / 4 / 8 | 2 |
| Rush | 12 | 9 (75%) | 0 / 0 / 1 | 2 |
| Camp | 6 | 0 (never reaches dawn) | - | 6 (12 min on night 1) |

Careful bot, median night length: night 1 4.4 min (2.4-19), night 2 5.3 min, night 3 (wins) 6.6 min; 43% of houses
saved, ~29% of the district reclaimed at dawn, ~2 surges per night. Night 3 is the hardest (most deaths, mostly the
Lamp-Eater). The rush bot wins more because houses mainly pay off in cards, which the bot picks blindly (see the
report's "tune first").
