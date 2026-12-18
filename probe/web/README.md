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
| Esc / P | II button | Pause: field guide (district map, chain rules, light tiers, Murk you've met, your lamps, houses, controls), kill-rule toggle, look speed, volume, "Map turns with you", Send feedback |

If mouse capture is refused (sandboxed host, or Chrome's short re-lock cooldown after Esc), the probe falls back to
plain mouse movement plus **edge turning** (hold the cursor in the outer 10% of the screen) and the left/right arrows,
and asks for capture again on your next click. The game pauses when the window loses focus or the tab is hidden.

## The rules as built (v6, Reclaim core)

v6 keeps the Reclaim direction. It makes laying the chain a decision, makes collapse the price of a thin line rather
than bad luck, and makes the chain the visual star. Changes from v5 are marked **(v6)**.

- **The district** (`src/world.js`): each night is a seeded 6x6 grid of blocks (19 m blocks, 7 m streets, some 3 m
  alleys), 163 m across. The **Hearth** (a brazier on its own square) sits on the south edge; the **great beacon** on a
  square deep on the far side. Night 1 has a plaza with a fountain; nights 2 and 3 have a canal with bridges; night 3
  ends at the harbour: the beacon is the lighthouse, with the sea to the north. Dead street lamps stand at every crossing
  and street midpoint (~12.6 m apart, 14/20/20% broken = gaps), 11/12/13 houses with dark windows. Every generated
  district is checked for reachability from the Hearth on the nav grid (`src/nav.js`; a failure logs a console warning).
- **The chain of light** (`src/chain.js`): the Hearth, lit street lamps, planted lamps, saved houses and the beacon are
  nodes. Two nodes link when their Dim rings touch (distance <= dimA + dimB + 0.4 m). **Roots (v6)**: the Hearth, plus
  every saved house the chain has reached this night (an **anchor**). Everything reachable from a root is
  **connected**. A lit lamp that is not connected is **cut off**: its ring flickers teal, it shrinks, and it dies after
  **20 s (v6, was 10)** unless you reconnect it. Relighting a lamp that doesn't touch the chain starts it cut off.
  `poweredAt(x, z)` is the hook future traps/sockets will read.
- **Loops protect (v6)**: the chain graph is analysed with Tarjan's bridge / articulation-point search, with every root
  merged into one virtual root (so two roots count as two ways home). A **bridge** is a link whose loss cuts something
  off; a light is **looped** when no single lost link or lamp (other than itself) can cut it off, and **exposed**
  otherwise. Each lamp's `cutValue` is how many lights its loss would cut off. On the ground, links on a loop are solid,
  bright gold with a marching highlight; bridge links are thin, flickering amber dashes; cut-off links are teal. The
  minimap uses the same code (thick gold / thin flickering amber dashes / teal). First loop: a caption explains it.
- **Anchors (v6)**: a saved house becomes a root the first time your chain reaches it, for the rest of the night. It
  reads as an anchor: a deep orange double ring on its doorstep with embers rising, a big warm glow at the door lantern,
  and a warm disc + ring on the map. A saved house the chain hasn't reached yet is just a light (it never dies; its ring
  is 55% while unreached).
- **Relighting costs oil (v6)**: holding E on a dead street lamp costs `streetLamps.relightCost` (15) oil, paid when
  the relight completes. You need more than the cost to start (it can never snuff you). The prompt shows the cost
  ("Relight the street lamp · 15 oil"), warns when the lamp won't touch the chain ("won't touch the chain (starts cut
  off)"), and when you can't afford it says "Relighting needs 15 oil · you have 9" (teal ring, a denied buzz, no
  progress). A "−15 oil" tick shows by the light chip.
- **Lamp charges (v6)**: start with 3 (max 3). Saving a house gives full oil, +1 charge. A planted lamp that burns out
  cut off **drops its charge as a pickup** where it stood (a bobbing glow + ring; + on the map): walk over it.
  **No soft-lock**: the v5 "wait 15 s at the Hearth" is gone. Instead, while you carry no charges and none is waiting,
  the Hearth kindles a spare lamp pickup on its square every 40 s; you have to walk back for it. The Hearth was chosen
  over houses because it is always there and always connected; every house can end up saved or lost.
- **Relink cascade and blackout (v6)**: when a cut-off section reconnects, its lights re-ignite in a rolling wave outward
  from the link that joined it (graph distance, `chain.cascadeHop` = 0.08 s per hop). Each light flares brighter for
  0.6 s (shader ring + halo + sparks; its links flash white-gold) with a rising pentatonic chime (`audio.relinkChime`).
  Until the wave reaches a light it stays dim. When a section is cut, a descending tone plays (`audio.cutTone`) and the
  cut lights dip dark in a wave outward from the break. All sound goes through the existing limiter + soft clip
  (ceiling -1 dBFS); chimes are gated to one per 35 ms.
- **Reclaimed ground**: nav cells within 1.35x the Dim radius of connected sources. The ground there turns warm brown;
  the Murk's ground is teal smog. The minimap shows it per cell and per block; the HUD shows "District reclaimed N%".
- **Light levels** Dark, Dim, Lit, Blazing, unchanged. **Blazing = Lit light from two or more different owners
  overlapping.** Your glow and your beam share one owner (you).
- **Oil = health = your glow ring = your leash.** It drains 2.25/s outside connected light, 1.2/s in cut-off light,
  holds in connected Dim, refills 7/s in connected Lit and 10/s in connected Blazing. Hits cost oil. In the boss fight
  the lit lighthouse holds your oil.
- **The light chip (v6)** answers two questions only: **▲ Refilling / ▼ Draining / ■ Holding / ● Full** (amber vs teal
  tint, with a short reason: connected light, outside your chain, cut-off light) and, only while you stand in Blazing,
  a bright **BURST ZONE** tag (beam x3, kills burst). The Dark/Dim/Lit/Blazing names live in the pause field guide.
- **Street lamps**: hold E for 1 s to relight (15 oil). Lit 4.8 m, Dim 7 m.
- **The Hearth** is safe but burns lower: after 150 s it shrinks 10% a minute down to 55%. Camping never wins a night.
- **Roaming Murk** spawn in the dark (never on reclaimed ground) 12-26 m from you along the streets, more often, more at
  once and tougher the deeper you are; slower while you stand in connected light.
- **Surges** (`src/surge.js`): first at 150/100/90 s on nights 1/2/3, then every 90-120 s. **(v6)** Each picks one of
  your `surge.targetPool` furthest connected lamps, weighted toward the ones whose loss cuts off the most
  (`1 + cutWeight x cutValue`), and **telegraphs it**: during the 5 s warning the target lamp gets a pulsing teal ring,
  a teal pillar and its links pulse teal, in the world and on the minimap (fainter while the wave rolls). Then the wave
  rolls in from 34-48 m out. A surge takes one lamp at most, then hunts you.
- **Snuffers** go for the lamp whose loss would cut off the most lights (`cutValue`), shown with a teal tether and a
  closing ring. Looped lights have cutValue 0, so loops leave them little to cut. **(v6 bug fix)**: in v5 a Snuffer
  re-picked its target every 1.2 s and reset its snuff progress each time, so with a 2.4 s snuff time it never snuffed a
  lamp. v6 only resets progress when the target changes. This makes Snuffers real for the first time. Snuff time is now 3.0 s on a
  lamp, and at most `murk.maxSnuffers` (2) are out at once (extra spawns become Wisps).
- **The beacon**: hold E at it, then stay inside its ring for ~30 s while the final surge comes from every side.
  The bar only fills while the beacon is connected.
- **Dawn**: pick 1 of 2 cards; 3 if you saved 40% of the night's houses, 4 at 80%.
- **Night 3**: the beacon is the harbour lighthouse; lighting it wakes the **Lamp-Eater**.

## Minimap

North-up by default (beacon side at the top). The map's x axis is mirrored on purpose (`X = S - x*k` in `drawMap`):
facing the beacon, screen-right is your right. **"Map turns with you" (v6)**: a pause-screen toggle (Off/On, remembered
in this browser via `localStorage` in try/catch; never read in `#test` mode) turns the corner map so your facing is up
and centres it on you, with an **N** marker on the edge and the beacon clamped to the edge when off-map. House, beacon
and N glyphs stay upright (positions go through the transform, glyphs don't). The pause map always stays north-up.
Verified with real key input (Playwright `keyboard.down`): north-up facing the beacon, W moves the arrow up and D right;
with the turning map on, W moves you up and D right relative to the map in 6 different facings.

## Onboarding (night 1 taught district, first run per browser)

All in `src/guide.js`; every word in `DATA.guide` / `DATA.hints` (`src/data.js`). One lesson at a time on the hint line:
leave the Hearth -> oil is your leash -> relight a lamp that touches the chain (costs 15 oil) -> beam the first Murk ->
plant a lamp that joins the chain -> **(v6) grow: relight a line until 4 lights are linked -> the taught cut: a single
Snuffer rises beside the middle lamp whose loss cuts off the most (it can't be hurt until it lands) and snuffs it;
caption "Your chain broke — the lights past the break have 20 s. Relight the gap or build a loop." (done when the cut
section is relinked or has burned out) -> loops: "LOOPS PROTECT ..." (done at 4 looped lights or 30 s)** -> save a house
(anchor) -> a taught surge (the target ringed in teal) -> the beacon. Captions name each new thing the first time it
happens, including (v6) loops and anchors.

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
| `src/chain.js` | The chain of light: roots (Hearth + anchors), links, connected/cut off, Tarjan bridges / loops / cut values, guttering + dropped charges, relink cascade and blackout wave, frontier, reclaimed ground, link drawing |
| `src/surge.js` | Surges: schedule, target (weighted by cut value), announce, target telegraph, release, smog swell |
| `src/light.js` | Gameplay light field (Dark/Dim/Lit/Blazing) |
| `src/shaders.js` | Quantised light shader (reclaimed vs Murk ground, cut-off rings), enemies, smog, particles, beam |
| `src/player.js` | Movement, oil leash, heat, beam, planting + preview, interaction, the lantern viewmodel |
| `src/enemies.js` | Wisp, Gloam, Snuffer, Lamp-Eater; nav steering; surge snuffing; damage, Blazing bursts |
| `src/lamps.js` | Planted and street lamps, light-source list (with connected flags, cascade flare), halos, pickups |
| `src/houses.js` | Saving and losing households |
| `src/run.js` | Nights, spawning by depth, the Hearth's spare-lamp pickup, beacon stand, boss, dawn draft, stats |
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

**v6 additions**: `state.chain` adds `bridges`, `looped`, `exposed`, `roots` (count), `lastRelink`
{t, count, hops, x, z}, `lastCut` {t, count}; `state.oilCost`, `state.pickups`, `state.mapRotate`.
`chainInfo()` nodes add `key`, `id`, `root`, `looped`, `exposed`, and it returns `linkList` ([i, j, isBridge] between
connected lights, indices into `nodes`), `bridges`, `looped`, `exposed`, `roots` [{kind, x, z, id}].
`streetLampInfo()` adds `looped`/`exposed`; `houseInfo()` adds `anchor`. New: `oilCost()`, `pickups()`,
`mapRotate(on)` (returns the current setting), `mapArrow()` (the minimap arrow: screen position, direction, and its
position relative to the Hearth on the map, for orientation tests). `relight(i)` stays free (QA); the player pays.

## Balance (v6, bot runs)

A scripted bot plays at fixed 0.1 s steps (no rendering) through the `window.__game` hooks. "Careful": follows the nav
route Hearth -> beacon, relights (paying 15 oil) the dead lamp nearest the dark edge that would join the chain, plants
just past the edge, closes a loop round a block once 4+ lights hang on a single thread, picks up dropped charges and the
Hearth's spare, saves dark houses near the chain, defends surge targets within 70 m, tops up its oil in connected light,
and kites the Lamp-Eater. "Rush" skips houses, loops and surges and only defends within 35 m. "Camp" stays at the Hearth.
Seeds 101-124 (careful), 101-112 (rush), 101-104 (camp), default data:

| Policy | Seeds | Won | Lost night 1 / 2 / 3 | Stuck (40 min sim cap) |
| --- | --- | --- | --- | --- |
| Careful | 24 | 9 (38%; 64% of runs that ended) | 2 / 2 / 1 | 10 |
| Rush | 12 | 0 (0%) | 7 / 2 / 2 | 1 |
| Camp | 4 | 0 (never reaches dawn) | - | 4 (12 min on night 1) |

Careful bot: median night 5.7 min (night 1 5.7, night 2 7.2, night 3 wins 5.6 + a 46 s Lamp-Eater fight), 5 of 45
nights over 12 min; ~40% of houses saved, ~28% of the district reclaimed at dawn, ~20 looped lights at dawn, ~10 lights
guttered out per run. The rush bot loses ~37 guttered lights per run: long single threads get cut by Snuffers and surges.
An earlier 12-seed batch (seeds 1-12) with the same data gave careful 58% (7/12, 3 stuck), rush 38% (3/8).

The "stuck" runs are mostly the bot, not a soft-lock: it follows one fixed route and keeps trying to plant or relight on
a frontier point it can't extend, instead of going round. A player would branch out. Treat careful wins as a lower bound.

v6 also fixed a v5 bug: Snuffers re-picked their target every 1.2 s and reset their snuff timer, so they never actually
put a lamp out. With working Snuffers, `murk.maxSnuffers` 2 and `enemies.snuffer.snuffTimeLamp` 3.0 s were the settings
that kept careful in range. Off by default (knobs kept in `data.js`): `murk.snufferHuntRange` (Snuffers spawn near the
weakest link; 30 m made rush 0% but nights ~13 min) and `chain.burnoutMurk` (a burned-out cut-off lamp releases Murk; too
punishing). Tune first: `murk.maxSnuffers`, `snuffTimeLamp`, `streetLamps.relightCost` / `player.oilRegenLit`
(`oilRegenLit` 9 changed nothing measurable), `surge.cutWeight`.
