# The Lamplighters: web design probe

A playable first-person probe of `docs/LAMPLIGHTERS.md`, built to answer one question cheaply:
**is the Reclaim loop fun?** Walk out of the last lit Hearth into a dark district, relight dead lamps into a
chain of light, save households, carry the chain to the great beacon, and hold it while the Murk surges back.
Rules: `docs/LAMPLIGHTERS.md` ("The rules (Reclaim core)"). Three.js r187 (vendored), plain ES modules, no build step,
no network fetches (except online co-op signaling, only when you pick co-op, and the recorded sounds behind the `sfx`
flag), all sound synthesised by default. It is not the
product; Unity stays the engine.

## Run it locally

```
cd probe/web
python3 -m http.server 8000
# open http://localhost:8000/
```

A server is needed because browsers block ES modules from `file://`. Any static server works.

## Tests

From `probe/` (Node 18+; Playwright with Chromium, preinstalled in Claude's cloud sessions; on a PC:
`npm i -D playwright && npx playwright install chromium`), after `npm install`:

| Command | Does |
| --- | --- |
| `npm test` | version/syntax check (`npm run check`), smoke (boots on 4 URLs, 30 s of play, no errors), minimap orientation, golden (quick), firstround (a bot plays the whole First Round tutorial, pressing on through every info card, and tests Skip; v8.17: cards hold the game still until a click / Space (the click never fires the beam), the first Wisp lives through 20 s of lamplight without the beam, the Q step waits 40 s for Q with a hint, no free lamps, the bridging lamp stays, the house is locked until its step, relighting the snuffed lamp counts even when relit early, the surge only dies to the beam, Send feedback on the end screen; v8.14: the hold-E feedback, the first Wisp's burn callout, and that a Snuffer neither rises nor snuffs while the player looks away, with the edge arrow showing), v8.16: the walls of Murk block running ahead and lift, the beacon stays locked until its step, and the ember step can't soft-lock; intro (the opening scene: captions, prompt, skip, replay), murk (the bot plays 2 seeds x 6 min: fails if Gloams stand still for no reason, a watcher stands still over 1.5 s or waits over 25 s, or a Murk is stalled against a wall over 2 s; ~25 s) |
| `npm run check` | only the fast check: `VERSION` = newest changelog entry, every JS file parses |
| `npm run test:full` | the above + 2-browser co-op over a local signaling server + the full golden set (~30 min) |
| `npm run test:coop` | co-op only: `coop`, then `sfxcoop` (v8.12: two browsers with `#flags=sfx`; the client hears the Murk's footsteps, voices and loops from the replicated state, a broadcast world sound and a Wisp's tell; each player's hurt plays only on their own machine) |
| `npm run test:sfx` | v8.12 recorded sounds only (tests/sfx.js, also part of `npm test`): with the flag off no `sfx/` file is fetched; with `#flags=sfx` the manifest (with `?v=`) and all 373 files load and decode, loops are seamless at their loop points, every manifest key is mapped, a short play starts recordings for a sampled set of calls, the beds, footsteps, Murk voices and a presence loop with no synth fallbacks, the music still ducks under a recorded cue, and the low-oil heartbeat keeps its energy above 150 Hz |
| `npm run test:firstround` | First Round only. `node tests/run.js firstround --shots[=DIR]` also saves a screenshot of every beat |
| `npm run test:murk` | Murk movement only (tests/murk.js) |
| `node tests/run.js <names...>` | any of `smoke`, `mapcheck`, `snuffer`, `golden`, `coop`, `firstround`, `intro`, `murk`, `sfx`, `sfxcoop` |
| `npm run serve` | serve the game locally and print the URL |
| `npm run deploy [-- --push]` | build, cache-bust and boot-check the GitHub Pages build; dry run unless `--push` (see Releasing) |

**Golden** (`tests/golden.js`): the balance bot (`tests/bot.js`) plays fixed seeds as every class with fixed steps
and fingerprints the rules state every 20 sim seconds; the fingerprints must match `tests/golden/baseline.json`.
Green = gameplay unchanged (visual, sound and UI work keeps it green). When a change is *meant* to alter gameplay,
re-record with `npm run golden:record` in the same commit and say so in the commit message.

URL hash options (only `#name` hashes pass through the claude.ai artifact host):

| Hash | Does |
| --- | --- |
| `#seed-123` | Pre-fills the seed (or type it on the title screen) |
| `#test` | QA mode: skips the title, seed 1, deterministic, no saved hint state, **no night 1 tutorial** (so bots play the normal night). `#test-seed-7` for another seed |
| `#test-tutorial` | QA mode with the old night 1 taught street switched on (only with `#flags=-firstRound`) |
| `#test-firstround` | QA mode that turns the `firstRound` flag on and starts the **First Round** tutorial at once (Skip goes to the title). QA hooks: `__game.firstRound()`, `startFirstRound()`, `skipFirstRound()`, `frGoto(id)`, `frContinue()` (v8.17: press on through an info card) |
| `#flags=aidebug` | AI debug view (flag `aidebug`, off by default; view only): a label over each Murk with its type and what it is doing (`gloam · hunt`, `gloam · between swings`, `wisp · watch`, `snuffer · → lamp 12`, `· path` when it follows the nav field, `· stalled` in red) and a thin line to the point it steers at (amber: straight, teal: along the nav field) |
| `#flags=firstRound` | Preview of the First Round tutorial (flag `firstRound`, off by default). It is a short, hand-made solo level that plays by itself on your first Play (until you finish or skip it), can be skipped at any time (the Skip button, or Esc and then Skip tutorial), and is replayed from the **Tutorial** button on the title screen. While the flag is on, the old night 1 taught street is not shown |
| `#flags=-streets` | (v8.15) The old 6x6 grid district instead of the street network (flag `streets`, on by default). Street districts (`src/rules/streets.js`): a winding high street north from the Hearth that leaves the district on the far side from the beacon, side streets, back streets, lanes and courts, a market square, a winding canal with 2-3 bridges on canal nights; the beacon hides in a north corner behind one or two crooked back streets, and a layout is kept only if the walk to the beacon is at least 1.45x the straight line with no straight stretch over 55 m |
| `#flags=-intro` | Turns off the opening scene (flag `intro`, on by default). It plays once, before your first solo Play, and from the **Opening scene** button on the title. Skip or Esc ends it. QA hooks: `__game.playIntro()`, `introAt(seconds)`, `introStep(dt)`, `introInfo()` |
| `#flags=sfx` | (v8.12) Recorded sound effects (flag `sfx`, off by default): the recordings made for the Godot build play in place of the synthesised sounds, plus footsteps and Murk voices. See "v8.12: recorded sounds" below |
| `#join-ABCDE` | Invite link: opens straight into joining co-op game `ABCDE` |
| `#signal=host:port[/path][,secure]` | Co-op: use your own PeerJS signaling server instead of the public one (e.g. `#signal=127.0.0.1:9000`); combine with a join code as `#join-ABCDE&signal=...` |

## Controls

| Desktop | Touch | Action |
| --- | --- | --- |
| WASD, up/down arrows | Left thumb stick | Walk (A/D strafe) |
| Mouse (click to capture), left/right arrows | Drag on the right half | Look / turn |
| Shift | Push the stick to its edge | Sprint |
| Space | JUMP | (v8.2) Jump: a ~1 m hop; synced in co-op |
| Hold left mouse | Hold BEAM | Lantern beam: sears, slows and shoves; builds heat |
| Q / F (or mouse side buttons 4 / 5) | The two ability buttons | (v8.2) Use ability 1 / ability 2 (from your class and cards; a ring shows the cooldown) |
| Right mouse | LAMP | Plant a lamp (limited charges). In the dark a preview ring shows where: amber = it will join your chain, teal = it would start cut off ("blocked by a building" when a wall is in the way) |
| R or mouse wheel | TYPE | Switch lamp type (once you own a second lamp card) |
| Hold E | Hold USE | Relight a street lamp, save a house, light the beacon, revive, pick up your own planted lamp (1.5 s) |
| 1 / 2 / 3 (X: later) | Tap a mini card | (v8.2) Take a card from the tray (only while you stand in connected light) |
| Hold C | Tap the tray heading | (v8.9) Read the offered hand large in the middle of the screen (full text, ONLY YOU / WHOLE TEAM); the night keeps running and 1 / 2 / 3 still take a card |
| Tab (hold) | | (v8.2, co-op) Team overlay: everyone's class, abilities and cards |
| Click / V | BEAM / USE | (v8.8, co-op, while guttering or out) Spectator view: click = next teammate, V = your own view / watch again; moving takes a guttering player back to their own eyes |
| M | | Big map (the corner minimap grows; the houses line and co-op team bars move down under it) |
| H | | Cycles: normal (light chip + controls strip) / + test HUD (oil and oil rate, heat, light, chain, surge timer, fps) / clean |
| Esc / P | II button | Pause: field guide (district map, chain rules, light tiers, Murk you've met, your lamps, houses, controls), your cards (co-op: everyone's) grouped ONLY YOU / WHOLE TEAM and by kind, look speed, volume, Minimap Small / Large (v8.9), "Map turns with you", Send feedback, Main menu (v8.9, asks first) |

If mouse capture is refused (sandboxed host, or Chrome's short re-lock cooldown after Esc), the probe falls back to
plain mouse movement plus **edge turning** (hold the cursor in the outer 10% of the screen) and the left/right arrows,
and asks for capture again on your next click. The game pauses when the window loses focus or the tab is hidden.

## v8.18: a Victorian street band (feedback #32)

The score (`src/audio/music.js`) is rewritten with period instruments and harmony. Same API, same adaptive drivers
(warmth, dread, brightness, the surge envelope), same ducking under cues, same Full / Ambient / Off setting.
- **Instruments (all synthesised)**: harmonium / reed organ (one reed wave per note, slightly detuned, through a nasal
  formant pair and a slow bellows swell, plus a breath of air), its bass reeds (follow the bass in Full, a tonic pedal in
  Ambient), a street barrel organ (flute + octave pipes with a chiff, cranked slightly unevenly, a tremulant and a few
  sour, wavering pipes; the `far` copy is muffled, panned and mostly echo), a church organ (principal + reed stop), a
  lone fiddle / cello (bowed saw, scoop, soft attack, vibrato fading in), pizzicato, church bells and hand-bells. The
  music box is kept for stingers. The glass voices and the A/Bb phrygian cluster are gone.
- **Harmony**: A minor home, C major for light and dawn. Functional progressions from hand-written phrase pools (open
  phrases end on the dominant, close ones on the tonic), voice-led by a small chorale voicer: secondary dominants (A7,
  E7, C7, B7), diminished sevenths, the Neapolitan (Bb/D) and German sixth for menace, plagal Amen cadences.
- **One tempo, 72 BPM.** Title and calm night: a 3/4 waltz (phrases A, A2, B in C major, B2 back home; the tune is
  "the lamplighter's round" rewritten as a waltz). In a walk the barrel organ plays on some phrases (more in the light,
  never two running); otherwise the harmonium holds the chords over a pizzicato bass. Dread above 0.64 (back below 0.56)
  switches to tension, 4/4: a fiddle (or cello deep in the dark) over a creeping pizzicato bass (root, fifth, a chromatic
  step into the next bar). A surge: running low strings in eighths (warning, with one high held fiddle note) then
  sixteenths (rolling, with diminished arpeggios and timpani). Boss: church organ march over pedal tones, low string
  eighths, timpani, a toll every phrase, and the round in the low reed stop. Dawn / victory: an original hymn tune in C
  with a plagal Amen, then hand-bells ringing rounds, Queens and Tittums. Lose: the barrel organ winds down (slower,
  sagging out of tune, out of air), then a low chord and the toll. Beacon stand: one chord per beacon bell (Am E7 F Dm
  C/E G7, landing on the C major beacon stinger), an organ arpeggio locked to the pistons.
- **Ambient** (still the default, still no tune): the bass reeds on an A pedal, a slow harmonium chorale (a chord
  every two bars; dim7 / Neapolitan phrases as danger rises), low strings bowing tremolando on the chord that swell with
  danger and surges, creaks, knocks, the Murk's breath, distant tolls (hand-bell rounds at dawn) and, every few chorale
  phrases when it is calm, four bars of the barrel organ round a corner. Stingers stay bells only.
- **CPU**: the low strings and the far-organ chain are unplugged while silent. `music()` adds `section`, `phrase`,
  `bar`, `notes` (notes started per instrument) and `cpuMs` (main-thread ms per conductor call).

## v8.17: a First Round that waits for the player (feedback #37)

Gameplay outside the tutorial is unchanged (golden "same"). The playtester's lesson: timed lines don't work, so every
teaching step now waits for the player, either a click to continue or the real action.

**Two kinds of step** (`rules/firstRound.js` STEPS, `ui/firstRound.js`)
- **Info cards** (`card: true`, 23 of them): the game pauses behind a card (`frPaused(G)`; `main.js` `simStep` then only
  runs the tutorial's clock, its markers and the drawn links: no Murk, oil, timers or surge move) until the player clicks,
  taps, or presses Space / Enter (`continueFirstRound`, at least 0.35 s after the card appeared so the click that finished
  an action can't also dismiss the next card). `bindFirstRoundInput` catches that click / key in the capture phase, so it
  never fires the beam or jumps; on desktop the click also asks for mouse capture. The card shows "Paused" and
  "Click or press Space to continue" ("Tap to continue" on touch). Cards about something in the world sit top left and leave
  the world undimmed; the rest sit top centre over a light veil. The read timers (`readTime`) are gone.
- **Actions**: done only by the real action, never by a timeout. After `hintAfter` s (15 by default; 10 for the first
  Wisp, 30 for the loop) the caption turns into a plainer hint. A done action shows a tick for 0.8 s.
- Solo only (the tutorial never runs in co-op); a real pause (Esc) still opens the pause screen over a card.

**HUD tour** (after the first relight): seven paused cards, each dimming the screen except a cut-out spotlight round one HUD
element (`#frspot`, a box-shadow cut-out; the oil gauge is found by projecting the lantern's gauge), with an arrow and a label
on the side facing the middle of the screen (`#frcallout`; beside the element for the corners) and the card moved clear of
both: oil gauge, map (M opens the big map; touch: the pause menu's Minimap size), district reclaimed, ember bar, lamps,
ability slots Q / F, light chip. The ability and planting cards spotlight their slots again.

**Explained**: the first link (a card points at the link from lamp A to the Hearth, traced brighter on the ground, with the
map outlined); light levels on their own card with a rings diagram (Dark, Dim edge, Lit inside, Blazing where your
lantern's core meets a lamp's) and one line each for the Murk and your oil, numbers from `DATA` (drain 2.25/s, beam x2 in
Lit, x3 in Blazing, Lit refills to half, two cores to 3/4); the beacon card (stay inside its ring while it fills: 15 s here,
30 s on a real night; step out and it stops; burn the Murk), then the stand caption shows the percentage and says "Back
inside the ring!" when you leave it (the stand bar is outlined).

**Flow** (43 steps, 11 beats): goal, leave, oil, relightA, linked, the tour (7), relightB, relightC, rings, levels, wisp
(card), beam, beamDone, abilityCard, ability (Q), plantCard, plant, bridge, lampsMore, snuffer, cut, loop, strike,
loopsProtect, house, saved, embers, card, lowOil, down, station, beaconLamp, surgeCard, surge, beaconCard, beacon, stand.
Bot time 153 s of game time (incl. ~0.5 s per card; was 214 s with read timers). `lightBurns`, `district`, `levelsOil`
became cards or folded into the tour and the levels card.

**Bugs from #37**
- *Stuck after relighting the snuffed lamp.* Two causes, both reproduced: (1) the "cut" step needed `T.cutSeen` (the lamps
  past the gap seen flickering during that step), but the Snuffer step's 2.5 s read time let the player relight the lamp
  before "cut" began, so the flicker never happened inside it; (2) the "cut" step also needed the lamps past the gap
  connected, and the step before ("lampsMore") invited the player to pick up their lamps: picking up the one on the amber
  spot cut lamp E off for good. Now the lamp going out is latched (`T.cSnuffed`) from the Snuffer step on, and "cut" is done
  once it is lit and linked again, by any means, at any time; the lamp planted on the spot is kept (`lamp.frKeep`:
  `rules/player.js` offers no pick-up, holding E says "Leave this lamp: it holds the gap").
- *Infinite lamps (297 planted).* The plant step handed a lamp back whenever you had none and none sat on the spot, and
  planting has a 0.4 s cooldown and no place rule, so planting anywhere else was an endless loop. Removed: you have your real
  lamps; out of them, the caption and marker send you to take one back with E (the real rule).
- *House saved early.* `house.locked` (set in `setupFirstRound`, cleared by the `house` step); `rules/player.js` offers no
  save while it is set. Holding E there says "Not yet — close the loop first." (beacon: "Not yet — the beacon is
  the last lesson.").
- *First Wisp and surge Murk died without the beam.* The Wisp came into Blazing (lamp core + lantern core: 10 burn/s, a
  Wisp has 20 HP) and the surge Wisps burned the same way while they hit you at lamp J (reproduced: all four `killedBy`
  "burn"). Tutorial Murk now carry `e.frShield` (`rules/enemies/index.js` `damageEnemy`: only `beam` and `burst` hurt
  them; never set outside the tutorial). The first Wisp rises ~6 m ahead of you, in view, already risen for the paused card.
- *No feedback button at the end.* `#fb-frdone` on the "You're ready" screen, filled like the others (`refreshFeedbackLinks`).

QA: `__game.frContinue(force = true)`; `firstRound()` adds `card`, `paused`, `hintOn`, `continues`, `cSnuffed`, `lockHits`,
`houseLocked`, `surgeKills` (drops `readT`, `burned`).

## v8.16: First Round gating and lessons, caption top left, oil gauge plate, pause fit (feedback #35, #36)

Gameplay outside the tutorial is unchanged (golden "same").

**First Round** (`rules/firstRound.js`, `ui/firstRound.js`, `view/murkWall.js`; checked first that the tutorial street,
which is still the authored 3 x 3 grid district, builds and plays the same after v8.15's street districts)
- **Ember soft-lock** (#35, "the ember despawned and I couldn't continue"). Embers never expire (`DATA.bar.life` 0); the
  real bug: the house's 3 embers could all be picked up while the save caption was still being read, and beat 7 -> 8 then
  set the bar to *the embers left* (none) with `need` 1: nothing could fill it. Now `need` is at least
  `DATA.bar.embers.house`, and while the ember step waits `keepEmbers` keeps enough embers on the ground to fill the bar
  (at the saved house's warm ring, or by the player), pulling back any that drifted behind a wall. `fr.emberRespawns`.
- **Beacon locked until its step** (#35): `W.beacon.locked` (set in `setupFirstRound`, cleared by the `beacon` step);
  `rules/player.js` offers no beacon interaction while it is set (never set outside the tutorial).
- **Walls of Murk** (#36, "nothing stopped them skipping steps"): `WALLS` in `rules/firstRound.js`, 15 segments across
  the streets (building face to face). 7 lift as the route opens (north of lamp B at `relightC`, past C at `plant`, past
  the broken post at `bridge`, round the block at `loop`, the beacon square at `beaconLamp`); 8 close the side streets
  off the route until the tutorial ends. Walking into one keeps you 0.55 m from it with a small shove back and a toast
  "The Murk is too thick. Finish here first." (every 3.5 s at most; `fr.wallHits`). They stop only the player (the Murk
  walks through) and never re-arm, so nobody can be shut in. Drawn as short stretches of the surge's smog wall
  (`tideMaterial`, 3 layers) that sink and fade when they lift.
- **New lines** (#35, #36): `goal` (link lamps from the Hearth to the beacon, then light it), `district` (district
  reclaimed), `rings` (rings that touch link; the lamps' rings are traced on the ground), `levels` (Dim / Lit / Blazing),
  `levelsOil` (dark drains, Dim holds, Lit refills to half), `lampsMore` (pick yours back up with E; saved houses give
  one). `lightBurns` names Blazing, `bridge` says the ring bridges the gap, `stand` says the beacon brings dawn. 33 steps,
  still 11 beats; the bot's tutorial time 181 -> 214 s.
- **HUD tour**: a step's `hud` lights that element with a pulsing gold outline (`.fr-hl`): minimap (`goal`), district
  reclaimed (`district`), light chip (`levelsOil`), ability slots (`ability`), lamps (`plant`, `lampsMore`), ember bar
  (`embers`). The oil gauge keeps its own callout (`leave`, `oil`, `lowOil`, `down`).
- **Caption top left** (#35): on desktop the caption (`#hint` while `body.fr-on`) sits under the TUTORIAL chip on a dark
  plate, 19 px, at most min(420 px, 34vw) wide; touch keeps its old spot. The story line narrows to stay clear of it.
- QA: `__game.frGoto(id)` jumps to a step; `firstRound()` adds `hud`, `walls`, `wallHits`, `emberRespawns`, `beaconLocked`.
  `tests/firstround.js` adds the wall (blocked, then lifted), the beacon lock, and the ember soft-lock.

**Screens**
- **Story line vs the ember bar**: story `top` 75 -> 74 (two lines fit above), ember bar 94 -> 116, stand bar 116 -> 140,
  boss bar 150 -> 172, toasts 170 -> 202 (desktop; touch unchanged).
- **Pause screen** (#36, top cut off at 2560x1305): `#pause` now lays out from the top (`justify-content: flex-start`, as
  `#dawn`), so a tall guide scrolls instead of clipping its header; the Light section moved to the short third column,
  and screens up to 1150 px tall use tighter rows. Fits 2560x1305 and 1920x1080; 1366x768 and 1280x720 scroll.
- **Oil gauge** (#36, "blends in with the Blazing light"): a dark plate behind the arc (`gaugePlateMaterial`, a wider
  ring sector), a crisper and more opaque track, a deeper fill (`uCol` squared) with a pale core line, and the rest
  opacity when full and steady 0.45 -> 0.75 (`DATA.player.gaugeRestAlpha`). Teammates' arcs keep their class colours.

## v8.14: First Round fixes, quicker oil by the lamps (feedback #24, #26, #32)

**Oil by the lamp post** (#32, "regaining oil standing next to a lit lamp is slow"). Why it was slow: connected Lit
light trickled oil back at only 1.5/s (`oilTrickleLit`), the same anywhere in a lamp's 5.4 m Lit core, and nothing at
all above half (`oilTrickleCap` 0.5, by design since v8). From 20 to 50 oil that was 20 s of standing still. Now, within
`DATA.player.oilPostRadius` (2.5 m) of a **connected, lit lamp with a Lit core** (a street lamp or a planted lamp; not
dim-only embers, not houses, the Hearth or the beacon, which are stations or never matter) the trickle runs at
`oilTricklePost` 5/s: 20 to 50 in 6 s. The cap is unchanged (half; 3/4 in Blazing), so stations are still the only way
back to full. `P.atPost` (rules/player.js `nearPost`); the light chip says "By the lamp: refilling quickly, to half".
Bot, seeds 1-6 x 4 classes, 2400 s cap (noisy: a change this size reshuffles every run): wins 4 -> 5 of 24, losses
(oil-outs) 6 -> 7, runs that hit the cap 14 -> 12, time below 25 oil 0.4% -> 0.3%, station refills per run 22 -> 26,
time the bot waits at a lamp for the trickle 4.2 s -> 0.9 s per run. Damage taken in finished runs went up (160 -> 290
per run, 4.9 -> 9.4 per minute), mostly two Keeper runs; the bot spends less time waiting and more time fighting.
Golden re-recorded.

**First Round** (`rules/firstRound.js`, `ui/firstRound.js`; #24, #26)
- Captions wait for the player: a step moves on only after its caption has been up `readTime` (1.2 s + 0.3 s a word,
  at least 2.5 s), even when the player already did it; a done step shows a tick until then. Its `onDone` runs at once
  (the scripted Snuffer dissolves as soon as its lamp is out). Info steps last at least their read time too.
- The scripted Snuffers (beats 5 and 6) rise only once the player can see lamp C (`playerSees`: within 30 m, within 40
  degrees of where they face, no building in between), and their snuff pauses while the player looks away (`e.hold`,
  read by `rules/enemies/snuffer.js`; never set outside the tutorial). The caption says "turn and watch it" until then.
  Normal play is unchanged: Snuffers out of sight are part of the game (the toast and the minimap mark show them).
- "Charging the lamp": the first relight says that lamps burn your oil and to hold E; while the ring fills it says
  "keep holding: your oil pours in as the ring fills", let go early and "Not yet! Hold E until the ring is full" (also
  for saving the house). `T.fill` reads `P.interact.progress`.
- New info step `lightBurns` after the first Wisp. While it burns in Blazing light (lamp core + lantern core) the caption
  and its marker say "burning in the lamp's light" (`e.burnT`, set by `damageEnemy` for `burn`; `e.killedBy`).
- New info steps `lowOil` and `down` before the station refill (oil held at 20 so the heartbeat plays; `G.fr.holdOil`
  stops the light trickle and station draws meanwhile, and the chip says so): at 0 oil your
  lantern gutters out; alone that ends the run; in co-op you go down, then crawl into lamplight or a friend holds E.
  (Solo has no getting back up except the Keeper's Second Wind.)
- The edge arrow (target off screen) is a 48 px ringed arrow that glows in and out, with its label on a dark plate; a
  target behind the player shows on the left or right edge (angle clamped to 99 degrees), never at the bottom over the
  caption.

## v8.13: harder co-op, a tougher co-op boss, the spinning fix, the low-oil warning

**Co-op scaling** (`DATA.coop`, `rules/run.js` `teamScales`; solo is untouched: every change below needs 2+ players)

| | solo | 2 players | 3 players | 4 players |
| --- | --- | --- | --- | --- |
| Murk caps and surge sizes (`G.coopScale`, 1 + 0.8 per extra; was 0.7) | x0.85 | x1.8 (was 1.7) | x2.6 (was 2.4) | x3.4 (was 3.1) |
| Murk health (`G.murkHp`, 1 + 0.2 per extra; was 0.1) | x1 | x1.2 | x1.4 (was 1.2) | x1.6 |
| Lamp-Eater health (`G.bossHp`, 1 + 1.0 per extra; was 0.5) | 2000 | 4000 (was 3000) | 6000 (was 4000) | 8000 |
| Wisps per Lamp-Eater spawn (2 + `coopWisps` 1 per extra) | 2 | 3 | 4 | 5 |
| Wisps in its phase 2 roar ring (4 + `coopPhase2Wisps` 3 per extra) | 4 | 7 | 10 | 13 |
| Lamp it drinks heals (`drinkHeal` x `G.bossHp` with `coopDrinkScale`) | 120 | 240 | 360 | 480 |

- **Reviving costs more** (`DATA.coop`): hold E for 3 s (was 2), the revived player wakes with 25 oil (was 35), and
  lying in connected Lit light gets you up on your own in 18 s (was 12). The reviver still pays 20 oil.
- **Why** (#32, #33): a 3-player team on v8.12 won all three nights (seed 25362, 26 min) with 36/36 houses, 100%
  reclaimed and 6 downs / 6 revives; both testers said too easy and the boss needs to be harder to kill.
- **Measured** with the balance bot plus bot-driven teammates (`__game.botTeam(n)`, `src/qaTeam.js`: players 2..n
  follow the bot in formation, beam the nearest Murk, revive, refill, take cards and use abilities; a team that sticks
  together, so it measures fighting strength more than map control). Seeds 25362 / 42, Lamplighter bot, v8.12 -> v8.13:
  see the v8.13 commit and the handoff report for the table. Solo golden fingerprints are unchanged.

**The spinning view in co-op** (#33, `ui/input.js`, `main.js` `enterPlay`): a co-op night (and a client's first night)
starts from a network message, not a click, so the browser refuses the pointer lock. That refusal used to switch on the
"lock refused" fallback, where the cursor near a screen edge turns you, so the view spun whenever the cursor rested near
an edge. A lock asked for without a click (`requestLock(false)`) that is refused now only shows **Click to look
around** (`#lockprompt`); the click captures the mouse. Edge turning is only for a refusal of a lock you clicked for
(`noLock`). `tests/coop.js` checks it (client cursor at the edge for 1.5 s: yaw unchanged) and that a teammate turning
through ±π is drawn the short way round on the other screen.

**Low-oil warning** (#30, #31, #22, #23; local player only)
- Screen edges (`#lowoil`, `ui/ui.js`, `view/lowOilFx.js`): they start closing in at 35 oil as before; below the heartbeat
  threshold (25 oil) they darken further and beat with the heartbeat (timed from `audio.hbT`, the game clock without
  audio); under 10 oil an ember-red rim joins them. The centre stays clear (no full-screen flash). DOM overlay, so it
  is the same with `post` on and off.
- Oil gauge (`view/viewmodel.js`, `gaugeMaterial` `uPulse`): under 10 oil the empty track glows ember red, the fill
  burns red-white and the gauge swells slightly on each beat.
- Mix (`audio/samples.js` `lowOilDuck`): below 25 oil footsteps (yours and teammates') duck x0.7 -> x0.3 at 0 oil, the
  Murk's footsteps, voices and presence loops x0.9 -> x0.65 (telegraphs and attack calls are not ducked); the recorded
  heartbeat goes from x4.5 to x(4.5 + 1.5k). `tests/sfx.js` renders the mix offline: heartbeat over your footsteps above
  150 Hz at k=0.5 / k=1 went from 1.6 / 6.0 dB to 9.3 / 18.7 dB.

## v8.12: recorded sounds (flag `sfx`, off by default)

Add `#flags=sfx` to the address. The recorded sound effects made for the Godot build (godot branch,
`godot/audio/override/`, sources in its `art/audio/README.md`) then play in place of the synthesised ones.
- **Files:** `sfx/` holds 373 mono MP3s (LAME VBR `-q:a 5`, 5.2 MB) and `sfx/manifest.json`, all made by
  `probe/tools/sfx/convert.mjs` (its README says how to re-make them). MP3 because every browser's `decodeAudioData`
  takes it, including Safari and Firefox on Linux, which can't decode AAC without system codecs. Loops hold their first
  0.2 s again at the end and play from 0.1 s in, so they loop sample-exact whatever padding a browser's MP3 decoder
  leaves at the start.
- **Loading** (`src/audio/samples.js`): 1.2 s after boot the manifest (`sfx/manifest.json?v=<VERSION>`) and the files
  (`?h=<content hash>`, so a changed file is never served stale) are fetched in the background, 6 at a time, and decoded
  once the audio has started. Nothing waits for them: every sound plays its synth version until its recording has
  decoded, and for good if a file fails to load.
- **Mapping:** every `G.audio.*` sound with a recording (player, abilities and traps, district and night, menu and
  cards, boss phase plus the Lamp-Eater's roar, Murk telegraphs and deaths) and the beds (wind, howl, whisper, choir,
  lamp, pour, the beam's hum and whistle, and the beam at heats 0 / 50 / 100 crossfaded by heat). Names, rate gates,
  levels and distance gain follow the Godot build (`godot/play/audio_view.gd`): a random take, never the last one twice;
  pitch and volume jitter only on footsteps; Murk sounds x2 (Godot's playtest lift). Positional sounds use the same
  distance gain and pan as the synth (`spatial` / `playAt`); personal and UI sounds stay on the machine they belong to.
- **New with the flag (Godot only until now):** footsteps (yours and teammates' one per 1.65 m walked; Gloams,
  Snuffers and the Lamp-Eater by their own stride; Wisps float), each Murk's voice (a cry when it first comes for you
  within 14 m, mutters every few seconds while near, a yelp when the beam catches it or it loses health, its attack cry
  on a Gloam's or the Lamp-Eater's wind-up, a Wisp's tell and a Snuffer starting on a lamp, its own death sound) and the
  presence loops of the nearest 6 Murk within 22 m. At most 16 footsteps, 8 voices and 40 other recordings play at once.
  All of it is worked out from `G.players` / `G.enemies`, which co-op clients already get in snapshots: nothing new is
  sent. The one new rules call: a Wisp's tell is now `playAt('wispTell', x, z)` (it was a call to a sound that didn't exist).
- **Low-oil heartbeat:** the recorded lub-dub replaces the low thumps; the v8.9.5 audible body and knock stay on top,
  because one of the three recorded beats has about 10 dB less energy above 150 Hz than the synth beat (the other two
  match it). With the knock on top every take has 1.5 to 4 dB more than the synth beat had (tests/sfx.js measures each
  take every run).
- **Credits:** the recorded sounds were generated with ChatGPT (2026-12-23; see `art/audio/README.md` on the godot
  branch).

## v8.9: from playtests (changes on top of v8.8 below)

**Rules**

- **The Hearth never runs dry** (`DATA.stations.hearth.endless`, `src/rules/stations.js`): its oil is unlimited (was a
  150 reservoir recovering 1.5/s). Standing in its ring always refills you to full at 24/s (12/s with the Thin oil
  pact). Its gauge above the brazier is one unbroken gold column with light flowing up it under an infinity loop (no
  cells), its ground ring stays full with a bead of light running round it, and its map ring is always full. Anchored
  houses and the beacon keep their reservoirs; Wellspring's reservoir size and refill speed apply to them only.
- **Houses refill in about a minute** (`DATA.stations.house.recover` 1.67/s, was 1.0): an anchored house's 100-oil
  reservoir comes back from empty in ~60 s (was 100 s) while nobody draws on it (Wellspring still multiplies it).
- **The boss scales with the team** (`DATA.enemies.lampEater.hpPerExtraPlayer` 0.5, `rules/run.js` `teamScales` ->
  `G.bossHp`; v8.13: 1.0, see above): in co-op the Lamp-Eater's health is x(1 + 0.5 per extra player) instead of the general Murk x(1 + 0.1):
  2000 solo, 3000 for two, 4000 for three, 5000 for four (was 2200 / 2400 / 2600). Its health bar and phase 2 (at half)
  use the scaled maximum. A player leaving mid-fight scales a live boss down by the same share (its health % stays).
- **Pick up your own traps** (`src/rules/player.js` interact, `src/rules/classes/tinkerer.js` `pickUpTinker`,
  `DATA.abilities.pickupRefund` 0.5): hold E on your own Snap Trap or Decoy Lamp, like a planted lamp (same hold, 0.6 s
  for the Tinkerer, and the same "no Murk within 4 m" rule). It folds up (a trap frees its slot) and takes half of that
  ability's full cooldown off what is left of it (the prompt says how much: "Pick up your trap · cooldown −6 s").
  Host-authoritative: a client's E reaches the host like a lamp pickup; the trap goes on every screen.

**Screen and sound**
- **Low-oil heartbeat** (`src/audio/audio.js` `heartbeat`): below `DATA.player.lowOil` (25) your own lantern plays a soft,
  low lub-dub (sine thumps 58->40 Hz and 52->37 Hz through a lowpass, with a breath of lowpassed brown noise). It beats
  about 48 a minute just under 25 oil and quickens to about 105 at 0 (gap 1.25 - 0.68 k s, k = how far below 25),
  getting a little louder, and stops once you are back above 25. It is always YOUR lantern (`G.local`), never a
  teammate's. It replaced the thin valve whine and the sputter pops, which ducked the music; the Ambient score's own
  pulse no longer reacts to low oil (it still beats under surges, the stand and the boss).
- **Main menu from the pause screen** (`src/main.js` `leaveToTitle`): **Main menu** asks "Leave this run?" (Leave /
  Stay). Solo: back to the title in place (a fresh title backdrop via `newRun`, music follows the phase back to the
  title theme, the next Play starts a clean run). Co-op: the host leaving ends the game for everyone (clients get the
  DISCONNECTED screen, "The host left the game."); a client leaving drops just them (the others see "NAME left the
  game" and play on, and the leaver's teammates drop them from their team list). The leaver's page reloads to the
  title. QA: `__game.leaveToTitle()`; `tests/coop.js` checks the host leaving.
- **Hold C to read your cards** (`src/ui/hud82.js`): co-op keeps the mouse captured, so the tray couldn't be hovered.
  While a hand is offered, holding **C** shows it large in the middle of the screen (the same big cards as the solo
  pause, full text and ONLY YOU / WHOLE TEAM) on a dark panel; the night keeps running and 1 / 2 / 3 still take a card,
  also while C is held. The tray heading says "Hold C to read". C was free (not bound in `ui/input.js` or `main.js`).
  Touch: tap the tray's heading to open / close the big view; tapping a card still takes it.
- **Bigger minimap, and a setting**: the corner minimap is 250 px by default (was 170). Pause menu: **Minimap Small /
  Large** (Small = the old 170 px; remembered in this browser as `lamplighters.minimap`). The map size is one CSS
  variable, `--mm` on `#hud` (`style.css`); touch and narrow screens keep 130 px.
- **The big map (M) no longer covers teammates' oil bars**: it is `min(420px, 55vh, 50vw - 160px)` (clear of the ember
  bar), and the houses line and the co-op team bars stack under it (`#hud.mapbig`), at 1280x720, 1920x1080 and 1024x768.

## v8.8: world, map and light (changes on top of v8.7 below)

- **Fog of war on the maps** (`src/rules/houses.js` `discoverHouses`, `DATA.houses.discoverRange` 18): a house shows
  on the minimap and the pause map only once it is **found**: a standing lamplighter came within 18 m of its door with
  no building in the way, or the ground in front of it was reclaimed. Saved houses always show; a lost house you never
  found stays hidden. Streets, street lamps, the Hearth and the beacon still show from the start. Co-op: discovery is
  shared and host-owned (the house chars in the snapshot: `e` = found dark, `m` = found lost). QA: `houseInfo()[i].seen`.
- **Station oil you can see** (`src/rules/stations.js` `drawGauges`, `DATA.stations.gaugeCell` 20 / `gaugeRange` 40):
  every refill station near you (within 40 m) has an upright gauge: beside an anchored house's door, above the Hearth's
  brazier, at the lit beacon's hold spot. One cell per 20 oil (a house's 100 = 5 cells; v8.9: the Hearth's is endless): amber =
  oil left (the top cell fills partly), dark = spent, teal = dry; the cell being drawn flickers while someone refills.
  The ground ring and the map ring still show the same reservoir.
- **Faster refill at the Hearth** (`DATA.stations.hearth.rateMul` 2): standing in the Hearth's ring refills 24 oil/s
  (was 12, still the rate at anchored houses and the beacon); empty to full in about 4 s. (v8.9: its oil is endless.)
- **Lantern + lamp Blazing is back** (`src/light.js` `sample()` and the shader's `lightField`, which match): a spot is
  Blazing where the Lit cores of two placed lights overlap (as in v8.2) **or where a lantern's Lit core (any player's
  glow) overlaps one placed light's Lit core**. In practice: stand in a lamp's bright light and the ground where your
  core and its core overlap turns Blazing (beam x3, kills burst, Murk burn). The beam alone never counts, and lanterns
  without a placed light never do (two players side by side are Lit). Co-op: every standing player's glow counts, on
  the host (rules) and on each screen (each client uploads every player's glow); a guttering player has no Lit core.
  This supersedes v8.2's "Rarer Blazing" below.
- **Blazing refills oil faster** (`src/player.js`, `DATA.player.oilTrickleBlazing` 1.5 -> 4.0, new
  `oilTrickleCapBlazing` 0.75): where the Lit cores of **two connected placed lights** overlap at your feet, light
  trickles your oil back at 4/s (Lit: 1.5/s) and up to 75% (Lit stops at half). Your own lantern doesn't count for oil:
  it always covers your own feet, so counting it would make every lamp's core a fast refill and stations pointless.
  So a lamp planted to overlap another light's core is now also a field refill point: noticeable (25 -> 75 in 12.5 s
  standing still) but capped below full, so stations (12/s, 24/s at the Hearth, to full) still matter. The chip says
  "Two lights overlap: refilling faster, to 3/4".
- **The stuck Snuffer** (`src/rules/enemies/index.js`, `snuffer.js`; check: `npm test` runs `tests/snuffer.js`). Causes
  found with the balance bot and a stuck-Murk monitor: (1) **inside a house**: where houses touch (a seam narrower than
  a Murk, common in rows), `clampWalkable` pushed a Murk whose centre was inside one box into the next box and back,
  every step, so it stayed inside the wall for good (it gets there e.g. from a surge or group spawn whose spread puts it
  in a facade). Now a Murk whose centre ends up inside a building, the water or an obstacle is put on the nearest
  walkable cell. (2) **pacing**: Snuffers re-picked their target every 1.2 s by straight-line distance, so two lights on
  opposite sides of a block (or two lights whose cut value kept changing) made one walk back and forth on one street.
  Now they score targets by walking distance (one BFS each re-pick; unreachable targets are skipped) and keep their
  current target unless another beats it by `enemies.snuffer.keepTarget` (1.5 = 10 m of walking). (3) A Snuffer with
  nothing to snuff lurks round you on walkable ground (the lurk point could sit inside a house). (4) Any Murk whose
  straight line to its target clips a building corner the 1 m nav grid missed, and stalls there, follows the nav field.

## v8.7: the Tinkerer, a 4th class (changes on top of v8.2 below)

Design: `docs/TINKERER.md` (deviations: `docs/CARDS_DRAFT.md`, "As built in v8.7"). Code: `src/tinker.js` (traps,
decoy, splices, their drawing), the two lamps in `src/lamps.js` (`updateSpring`, `updateTripwire`), the pinned state
and decoy targeting in `src/enemies.js`, extra chain links in `src/chain.js` (`extraLinks`). The class's display name
is one value, `DATA.classes.tinkerer.name`; every UI string reads it.

- **4 players, 4 classes**: `DATA.classOrder` is keeper, lamplighter, arcwright, tinkerer; the title and the co-op
  lobby show four class cards (2 x 2 on touch), and a 4-player lobby can start with one of each.
- **Handy** (class bonus, `classes.tinkerer.bonus.set`): relighting a street lamp that was lit earlier tonight costs
  10 oil (not 20) and is 40% faster; restoring an ember is free; picking up your own lamp takes 0.6 s and works with
  Murk as close as 4 m.
- **Traps are control, not damage.** A Snap Trap is armed only inside connected Lit light (or a Lamplighter's flare);
  cold traps are grey. Two or more connected Lit lights over it (Blazing) overclock it: pins x1.5. The first Murk
  (never the Lamp-Eater) to step on it is **pinned**: it can't move, strike or snuff (snuff progress pauses), and
  copper jaws ring its feet. At most 4 traps (per player: the card's cap + Spare Springs) and 1 decoy; traps fold
  up after 90 s and at dawn.
- **Decoy Lamp**: Snuffers within 20 m pick it before any lamp; surge Murk whose target lamp is within 25 m switch to
  it (and go back to their lamp after it bursts); the Lamp-Eater lunges at it first, which wastes the lunge (no drink,
  no heal). Snuffing it takes 4/6/8 s (any number of Murk), then it bursts.
- **Splice**: aim at a cut-off light (25 degree cone); a brass wire runs to the nearest connected light within range
  with line of sight. It is an extra chain link (it reconnects everything past it) until it runs out or either end
  goes dark. It never makes light or Blazing.
- **Snuff slowdowns** stack to at most x2.5 (`abilities.snuffSlowCap`).
- **Ember bar**: +25% per extra player (was +35%), so a 4-player team gets about one more hand a run.
- **3 new "any" cards** (Fleet Boots, Oilskin Tank, Wide Lens): 4 in the any pool, so with 4 players each can own one.

## v8.2: classes, the ember bar and cards (changes on top of v8 and the older rules below)

Design: `docs/CARDS_DRAFT.md` (its "Decisions" section). Every number is in `src/data.js` (`classes`, `abilities`,
`bar`, `cards`); card logic in `src/cards.js`, the bar in `src/bar.js`, abilities in `src/abilities.js`, the new HUD
in `src/hud82.js`.

- **Classes** (`DATA.classes`): pick one before the run (solo: four cards on the title above Play; co-op: in the lobby,
  one player per class, the class shows beside each name, and the host can't start until everyone has chosen). The
  last choice is remembered in this browser (`localStorage`, guarded). `#test` is always Lamplighter unless a hook
  sets it (`class(c)`).

  | Class | Bonus | Starts with | Base lamp | Rare lamp |
  | --- | --- | --- | --- | --- |
  | Keeper (the medic, orange) | Oil tank 130 | Oil Flask | Hearth Lamp: its Lit light trickles you past half (60%) | Bell Lamp |
  | Lamplighter (the builder, gold) | +1 lamp charge, relights 25% faster | Flare | Long Lamp: bigger ring, links from further | Furnace Lamp |
  | Arc-wright (the fighter, blue) | Beam +20% damage | Flash | Arc Lamp: zaps the nearest Murk, smaller ring | Mirror Post |
  | Tinkerer (the fixer, copper #d9603b, v8.7) | Handy: re-relights 10 oil and 40% faster, embers restore free, fast lamp pickup | Snap Trap | Spring Lamp: a steam puff shoves Murk out of its Lit ring | Tripwire Post |

  Each class plants its own lamp type (its card starts at level 1); a rare lamp card adds a second type (R switches).
  In co-op a planted lamp's post carries a band in its owner's colour.
- **The ember bar** (shared in co-op, host-owned): the first time you take something back — a street lamp's first
  relight (1 ember), a house saved (3), each beacon step (1) — embers burst out and drift 2-5 m into the dark
  (preferring unlit ground). Walk into them (they pull in from 2.4 m). Kills and relighting the same lamp again give
  nothing. A full bar (9, then +2.5 per fill, +25% per extra player since v8.7) deals every player 3 cards; ~6 bar fills a run.
  The bar is the slim strip at the top; it pulses and says CARDS! when full.
- **Cards** (`DATA.cards`, 44 of them since v8.7; table below): each has levels 1-3 (a card you already own comes back as its next
  level; level 3 adds a twist), a **YOU** or **TEAM** tag (shown as ONLY YOU / WHOLE TEAM since v8.8; see below), and a class (four cards, Wide Glass and the v8.7 three, are for anyone).
  Dealing: 3 cards from your class + any, weighted toward cards you own (x3), rares x0.6; co-op players' hands never
  overlap, and an "any" card someone takes leaves the pool. Ability slots: two (Q, F); a third ability offers a swap
  (the swapped card keeps its level). **The tray**: your hand shows bottom-left as 3 mini cards; press 1/2/3 (or tap)
  — only while you stand in connected light, otherwise it reads "step into the light to choose". Solo pauses for up
  to 6 s when a hand arrives (1/2/3, X = later); co-op never pauses. At most 2 hands wait; more bar fills queue.
  **Dawn** still deals 2 / 3 / 4 cards (and a rare when every house is saved) on the dawn screen, with levels, tags,
  pips and now -> after lines. Taking a card toasts (solo) or posts team news (co-op).
- **Abilities** (12 since v8.7, three per class; table below): Q/F, mouse side buttons, or the two touch buttons. A ring on the
  slot shows the cooldown and the name sits above it; denied uses say why (no target, no charge, on cooldown).
  Each has its own sound and effect and a solo version (e.g. Oil Flask: solo it's a flask you drink, refilled at
  stations; co-op it pours into the teammate you look at for half the cost).
- **Pick up your own planted lamp**: hold E on it for 1.5 s; you get the charge back. Not with Murk within 8 m (the
  prompt says so). If the lamp is holding other lights on the chain the prompt warns "it holds N lights".
- **Links need line of sight** (`src/light.js` `linkBlocked`, `DATA.chain.linkNeedsLOS`): a building between two lights
  stops them linking. The plant preview and the relight prompt say "blocked by a building". Reachability still passes.
- **Rarer Blazing** (`src/light.js` `sample()`, the shader's `lightField`): Blazing = the Lit cores of **two or more
  placed lights** overlap (planted lamps, street lamps, houses, the beacon, the Hearth, a flare). Your lantern (glow and
  beam) never counts: it only makes a spot Lit. To keep fights winnable, plain **Lit now doubles beam damage**
  (`light.enemyDamageTaken` Lit 1.25 -> 2.0) and placed lights' Lit cores grew 0.6 m (lamp 5.0, street 5.4). The
  Lamp-Eater is still hurt only in Blazing: plant a lamp in the lighthouse's light. Captions, field guide and hints
  say so.
- **Jump** (`DATA.player.jumpHeight` 1.0, `gravity` 22): Space hops ~0.95 m for ~0.6 s; mid-air you pass over
  low obstacles (the ones not marked `tall`: the Hearth brazier, the fountain, a non-harbour beacon base); tall ones and
  houses still block. Honest note: those low obstacles are 3.4-4.4 m wide, so one hop (~2.6 m walking) lands you on
  them and you are pushed back off; today the jump is mostly feel. Synced in co-op (snapshot y; teammates see it).
- **Taught night 1** adds three steps: your class ability (Q), embers, and taking a card. Field guide controls updated.

**Card wording (v8.8).** Every card face says what changes, with its numbers, from the data: `text` / `twist` take
`{name}` placeholders (numbers from `DATA.abilities` or a `DATA` path), and `say` gives one line per level key
("Flare burns 8 s -> 10 s", "Your sprint speed +10% -> +20%"); `ui/guide.js` renders them (`cardText`, `cardDelta`). The
tag reads **ONLY YOU** (your lantern, your lamps, your abilities) or **WHOLE TEAM** (every player); `who: 'team'` shows
WHOLE TEAM on Oil Flask and Lifeline, whose numbers are yours but which help teammates. The co-op tray shows the
description too (small, the full text as tooltip). The card list (Tab overlay, pause, end screen) groups each player's
cards into ONLY YOU / WHOLE TEAM columns, then abilities (with Q / F), lamps and passives; All cards groups by kind.
The table below is the v8.7 summary; the data is the source of truth.

**Cards as built** (L1 / L2 / L3; twist = level 3 extra):

| Card | Class | Kind | Tag | Does | Levels | Twist |
| --- | --- | --- | --- | --- | --- | --- |
| Oil Flask | Keeper (start) | ability | YOU | Pour oil into the teammate you look at (6 m), costs you half; solo: a flask you drink, refilled at stations | 25/35/45 oil, cd 30/25/20 s | splashes other teammates within 4 m |
| Mend | Keeper | ability | TEAM | A cut-off light within 10 m lasts longer, or restore a dim-only lamp free | +10/15/20 s, cd 25/22/18 | mends every cut-off light within 6 m |
| Sanctuary | Keeper | ability | TEAM | A 20 s refill ring paid from your oil (holds more than it costs) | pool 40/55/70 for 16/22/28, cd 45/40/35 | lasts 30 s |
| Lifeline | Keeper | passive | YOU | Teammates within 4 m refill from your light (to 75%); solo: light refills you past half | 1.5/2.5/3.5 /s; solo cap 60/70/80% | |
| Wellspring | Keeper | passive | TEAM | Stations hold more and recover faster (not the Hearth: endless since v8.9) | x1.3/1.6/1.9, x1.5/2/2.5 | |
| Ember Oil | Keeper | passive | YOU | Each ember you grab gives oil | 5/8/12 | |
| Second Wind (rare) | Keeper | passive | YOU | Solo: once a night at 0 oil you get back up; co-op: reviving costs less | 35/50/70 oil; revive x0.5/0.35/0.2 | co-op also gets the save |
| Household Lamps | Keeper | passive | TEAM | Saved houses light more street; each saved gives every player a lamp | radius x1.2/1.4/1.6; 1/1/2 lamps | |
| Hearth Lamp (base) | Keeper | lamp | YOU | Your lamps' Lit trickles past half | cap 60/70/80%, 1.5/2.2/3 /s | |
| Bell Lamp (rare) | Keeper | lamp | YOU | Rings and pulls Murk into its light | 16/20/24 m | Murk in its ring at half speed |
| Flare | Lamplighter (start) | ability | TEAM | Throw a flare 12 m: Lit patch that links the chain (temporary bridge) | 8/10/12 s, cd 35/30/25 | |
| Bridge Lamp | Lamplighter | ability | YOU | Throw one of your lamps far; links from further. Uses a charge | 12/16/20 m, +2/3/4 m link, cd 8/7/6 | |
| Bell | Lamplighter | ability | TEAM | Ring where you aim: Murk pulled to it | 15/18/20 m, 4/5/5 s, cd 30/26/22 | Murk pulled into Lit are stunned |
| Long Thread | Lamplighter | passive | TEAM | Every light links from further | +1/2/3 m | each lamp survives one Snuffer a night |
| Ember Keeper | Lamplighter | passive | TEAM | Cut-off lights last longer | +10/20/30 s | relinked embers come back full |
| Loopwright (rare) | Lamplighter | passive | TEAM | Closing a loop pulses along it, burning Murk | 30/50/70 | surges can't snuff looped lamps |
| Lamp Crate | Lamplighter | passive | YOU | More lamp charges | +1/2/3 | |
| Tithe Wick | Lamplighter | passive | YOU | Relights cost less and are faster | 15/10/5 oil, x1.25/1.5/1.75 | |
| Long Lamp (base) | Lamplighter | lamp | YOU | Bigger ring, links further | ring x1/1.1/1.2, +1/1.5/2 m | |
| Furnace Lamp (rare) | Lamplighter | lamp | YOU | Sets its ring on fire | 9/13/18 dps | Dim edge burns too (half) |
| Flash | Arc-wright (start) | ability | YOU | Burst round you: knockback + burn; watchers scatter | 5/6/7 m, 30/45/60, cd 20/17/14 | |
| Overcharge | Arc-wright | ability | YOU | 5 s beam that never overheats and hits harder | x1.5/1.75/2, cd 40/35/30 | |
| Shutter | Arc-wright | ability | YOU | Close the lantern: no drain, Murk lose you, next beam x2 (press again to open) | 4/5/6 s, cd 30 | |
| Searing Mantle | Arc-wright | passive | YOU | Beam damage and reach | x1.25/1.5/1.75, x1.15/1.3/1.45 | |
| Cold Brass | Arc-wright | passive | YOU | Beam longer before overheating | x1.3/1.6/1.9 | overheating sets off a free Flash |
| Chain Flash (rare) | Arc-wright | passive | YOU | Blazing kill bursts bigger | x1.25/1.5/1.75 | each burst sets off one more |
| Ward Coils | Arc-wright | passive | TEAM | Lamps you beamed in the last 20 s shock Snuffers on them | 15/25/35 dps | surge Murk snuffing them shocked too |
| Hunter's Eye | Arc-wright | passive | TEAM | Snuffers (L2: + watchers) on everyone's minimap | | Snuffers outlined through buildings |
| Arc Lamp (base) | Arc-wright | lamp | YOU | Lamps zap the nearest Murk | 20/26/32 every 1.1/0.9/0.75 s, 8/9/10 m | zap jumps to a second Murk |
| Mirror Post (rare) | Arc-wright | lamp | YOU | Beam it: your beam splits onto nearby Murk | 2/3/4 targets | |
| Snap Trap | Tinkerer (start) | ability | YOU | Throw a trap (10 m); first Murk on it is pinned and hurt (Gloams half as long). Armed only in connected Lit, x1.5 pin in Blazing; 90 s | pin 2/2.5/3 s, 25/40/55, up to 2/3/3 out, cd 14/12/10 | a Murk killed while pinned bursts like a Blazing kill |
| Splice | Tinkerer | ability | TEAM | Wire a cut-off light to the nearest connected one: reconnected for a while | 18/22/26 m, 15/20/25 s, cd 30/25/20 | the wire shocks Murk that cross it (20, once per 2 s each) |
| Decoy Lamp | Tinkerer | ability | TEAM | Clockwork fake lamp: Snuffers (20 m), surges (target within 25 m) and the boss's lunge go for it; bursts when snuffed (5 m) | holds 4/6/8 s, 40/60/80, cd 40/35/30 | the burst pins for 2 s |
| Brass Collars | Tinkerer | passive | TEAM | Lamps take longer to snuff (all slowdowns cap at x2.5) | x1.3/1.6/2.0 | houses too |
| Barbed Jaws | Tinkerer | passive | TEAM | Pinned, tripped or stunned Murk take more damage from everyone | x1.3/1.5/1.7 | pins last twice as long on Snuffers |
| Linesman's Map | Tinkerer | passive | TEAM | Cut-off lamps show their burn-out timer on the map; surges announced earlier | +2/3/4 s | Snuffers' next target marked on the map |
| Spare Springs | Tinkerer | passive | YOU | More traps out; trap and decoy cooldowns shorter | +1/1/2, x0.85/0.75/0.65 | |
| Salvage (rare) | Tinkerer | passive | YOU | Your lamp that burns out comes back to you; picking up your lamp refunds oil | 10/15/20 oil | a picked-up lamp leaves a free Snap Trap |
| Spring Lamp (base) | Tinkerer | lamp | YOU | Murk entering its Lit ring get a steam puff that shoves them out; no damage; never the boss | 4/5/6 m, every 4/3.2/2.5 s | a puffed Snuffer loses its snuff progress |
| Tripwire Post (rare) | Tinkerer | lamp | YOU | Lit 3 m; a wire to your nearest lamp within 10 m stuns crossers 1 s and hurts them (once per 3 s each) | 20/30/40 | the wire links the chain |
| Wide Glass | any | passive | YOU | Bigger ring round you at the same oil | x1.15/1.3/1.45 | |
| Fleet Boots (v8.7) | any | passive | YOU | Faster sprint | x1.1/1.2/1.3 | |
| Oilskin Tank (v8.7) | any | passive | YOU | Bigger oil tank (ring grows with it) | +10/20/30 | |
| Wide Lens (v8.7) | any | passive | YOU | Wider beam | x1.15/1.3/1.45 | |

## v8: the dark bites back (changes on top of the v6/v7 rules below)

Why: a co-op playtest won easily. Light refilled oil all the time, so there was no reason to fear the dark; nobody
could read how hurt they were; redoing burned-out lamps was a chore; and two lanterns side by side made Blazing
everywhere. v8 fixes those. Every number is in `src/data.js`.

- **Light holds oil, it doesn't heal** (`src/player.js`, `DATA.player`). Connected Dim holds your oil. Connected Lit or
  Blazing trickles it back at 1.5/s (`oilTrickleLit` / `oilTrickleBlazing`), but **only up to half** (`oilTrickleCap`
  0.5). Outside your chain it still drains 2.25/s (1.2/s in cut-off light). Hits still cost oil.
- **Refill stations** (`src/stations.js`, `DATA.stations`): the **Hearth** and every **anchored house** (a saved house
  your chain has reached). Stand in the station's inner ring (Hearth 3.6 m, doorstep 2.1 m) and you refill 12/s from
  the station's own **reservoir** (Hearth 150, house 100; recovers 1.5/s and 1.0/s while nobody draws on it; v8.9: the Hearth's is endless, houses 1.67/s). The
  ring on the ground is the reservoir: a bright amber arc that empties clockwise; dry = a teal ring. The Hearth's
  flame and an anchor's doorstep glow burn lower as their reservoir empties. Stations are ringed on the minimap with
  the same arc. In co-op the reservoirs are shared (the host owns them; snapshots carry them).
  **The lit beacon is a station during the stand** (at its hold spot, 2.6 m ring, reservoir 120, recovers 2/s,
  only while the chain reaches it): without it the stand drained bots to death far from any other station.
- **Saving a house gives +50 oil** (`houses.oilRefill`; was full), +1 lamp, and once reached, a station.
- **Dawn** refills everyone fully (a new night is a fresh start).
- **Relighting costs 20 oil** (`streetLamps.relightCost`; was 15).
- **Anti-drag** (`DATA.surge.drag*`): a night that runs past 12 min (`dragAfter`) grows its surges a step every 2 min
  (`dragEvery`): each step +35% surge size and 30% shorter gaps (never under 35 s), at most 6 steps (`dragMax`; without
  a cap a 40-minute bot night had 300+ Murk alive). The first step shows a caption.
- **Blazing needs a placed light** (superseded in v8.2: now two placed Lit cores; see above) (`src/light.js` `sample()`, the shader's `lightField`): Lit light from two or more
  owners **with at least one that is not a lantern** (a planted lamp, street lamp, saved house, beacon, the Hearth).
  Two lanterns alone, or your beam across a teammate's glow, are just Lit. Solo play is unchanged (your glow never
  made Blazing on its own). Captions, field guide and the co-op caption say so.
- **Readable oil**: a slim curved gauge hugs the lantern on the viewmodel (bottom = empty), with ticks at one relight's
  cost and at half (where the trickle stops). It shows while draining, refilling or below 60%, and fades out when full
  and steady; it pulses hot red below 25 oil, cools teal while draining, and a bright band climbs it while refilling.
  From half oil down the lantern **sputters**: the flame catches and dips, more often and harder toward empty (silent
  since v8.9: low oil is heard as a heartbeat, see v8.9). **Co-op**: a teammate's oil is an arc over their head in their colour (same ticks and modes),
  and a fill ring round their arrow on the minimap (red when low). When a teammate goes down you hear a two-note alarm
  and get a banner at the top ("NAME is guttering · go to them") on top of the existing edge arrow + Guttering marker.
- **Embers** (`src/chain.js`, `src/lamps.js`): a cut-off **street lamp** that burns out keeps **embers** (red coals in
  the glass, a faint red halo) until dawn. When the chain reaches it again, the relink wave relights it **Dim-only**
  (`emberHop` 0.08 s per lamp): it links into the chain but has no Lit core (no trickle, no Lit/Blazing). It reads as a
  smaller, cooler, paler flame and a pale-blue dot on the minimap. Hold E on it for 0.3 s and 5 oil
  (`restoreHold`, `restoreCost`) to restore its full light. Planted lamps still burn out and drop their charge.
- **The dark is dark** (`src/shaders.js` `murkFog`, `DATA.fog.dark*`): per-pixel fog by that pixel's light level. On
  Dark ground (not reclaimed) the fog starts 3.5 m out and closes in fast (most things are gone by ~12 m) in a cooler,
  darker tone (`palette.fogDark`); Dim ground gets 55% of that; reclaimed / connected ground gets only the old thin fog.
  Telegraph ribbons (Gloam / Lamp-Eater wind-ups, surge marks) draw over the fog; enemy glows are fogged lightly and
  their bodies stay as silhouettes. **Watchers** (`DATA.watchers`): up to 3 roaming Wisps (v8.11: Wisps only, Gloams
  always hunt) that spawn while you are in the Murk (50%) prowl a slow loop just outside your light ring as glowing
  eyes instead of charging, move along the edge to the nearest dark spot when theirs is lit, creep in as your ring
  shrinks, scatter when beamed, and commit to an attack after 11-24 s (sooner when your oil is low; never later than
  `maxWait` 22 s, or at once when your chain's light leaves them nowhere dark to stand). They are real
  enemies. Unseen Murk in the dark make positional skitters and breaths (`DATA.ambience`, rate-limited).
- **Surge staging** (`src/surge.js`): 3.5 s before the horn the ambience cuts out (`hush`); during the 5 s warning the
  lights flicker in a wave along the chain toward the target (the target ring stays); after a surge is spent there is
  a 20 s quiet window (`quiet`) with no roaming spawns, with a caption the first time.
- **Small fixes**: a volume slider on the title screen and the co-op menu (one shared setting with the pause slider,
  remembered in this browser; not read in `#test` mode). Danger telemetry in the end screen and the Send feedback
  report: time below 25 oil (% of the run), downs / revives, station refills taken and oil drawn, cut-offs, embers
  made / relit / restored, time in Blazing.
- **(v8.8) Music style**: Full / Ambient / Off on the title, the co-op screen and the pause menu (remembered in this
  browser as `lamplighters.musicMode`; Ambient is the default). Full is the adaptive score (`src/audio/music.js`; re-voiced in v8.18, see above).
  Ambient has no melody: the drone, a dread cluster that swells with danger and surges, creaks, distant knocks, the
  Murk's breath, a rare far toll and a heartbeat pulse under surges / the stand / the boss; stingers are bells only.
  The wind (audio.js) is louder and gusts, with a whistling howl that rises on the Murk's ground and with a surge (most
  in Ambient). The score is scheduled ahead by the recent gap between calls (0.25-1.6 s) and a 250 ms timer keeps it
  going when frames stall (a hidden co-op host tab), so it no longer falls silent.
- **Taught night 1**: "Light HOLDS your oil" and a new step that sends you into the Hearth's station ring.
- **For later (part 2)**: `G.on('reclaim', fn)` fires `{ gained, reclaimed, night }` whenever this night's best
  reclaimed share grows (host only) — the hook an upgrade bar fed by new ground would use.

## The rules as built (v6, Reclaim core)

(Superseded where the v8 / v8.2 sections above say so: oil refill, relight cost, house refill, Blazing, cards, controls.)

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
- **Relighting costs oil (v6)**: holding E on a dead street lamp costs `streetLamps.relightCost` (v8: 20; was 15) oil, paid when
  the relight completes. You need more than the cost to start (it can never snuff you). The prompt shows the cost
  ("Relight the street lamp · 20 oil"), warns when the lamp won't touch the chain ("won't touch the chain (starts cut
  off)"), and when you can't afford it says "Relighting needs 20 oil · you have 9" (teal ring, a denied buzz, no
  progress). A "−20 oil" tick shows by the light chip.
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
  overlapping, at least one of them a placed light (v8).** Your glow and your beam share one owner (you).
- **Oil = health = your glow ring = your leash.** It drains 2.25/s outside connected light, 1.2/s in cut-off light,
  holds in connected Dim, refills 7/s in connected Lit and 10/s in connected Blazing. Hits cost oil. In the boss fight
  the lit lighthouse holds your oil.
- **The light chip (v6)** answers two questions only: **▲ Refilling / ▼ Draining / ■ Holding / ● Full** (amber vs teal
  tint, with a short reason: connected light, outside your chain, cut-off light) and, only while you stand in Blazing,
  a bright **BURST ZONE** tag (beam x3, kills burst). The Dark/Dim/Lit/Blazing names live in the pause field guide.
- **Street lamps**: hold E for 1 s to relight (20 oil, v8). Lit 5.4 m (v8.2; was 4.8), Dim 7 m.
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

## Online co-op (v7, 2 to 4 players)

**How two friends play** (both need the GitHub Pages link; the claude.ai artifact page blocks outside connections
and says so):
1. Friend A opens the game, clicks **Host co-op**. A five-letter code appears (letters only, no look-alikes such as
   O/0 or I/1). **Copy invite link** copies `...#join-CODE`.
2. Friend B opens the invite link (joins straight away), or opens the game, clicks **Join co-op** and types the code.
3. Both see each other in the list. Friend A (the host) clicks **Start the night**.
4. If joining fails: "Code not found" means a typo or the host left the Host screen; "Could not connect directly"
   means one of the networks blocks peer-to-peer (try a phone hotspot); there is no relay (TURN) server.

**How it works**: WebRTC data channels through PeerJS 1.5.5 (vendored, `vendor/peerjs.min.js`, MIT,
`vendor/PEERJS_LICENSE`; loaded only when co-op is picked). The public PeerJS cloud server only introduces the two
browsers (Google STUN for addresses); game traffic goes browser to browser. The **host's browser runs the whole
simulation**; clients own their own movement (sent 20 Hz, clamped by the host to 1.6x sprint speed) and send intents
(beam, use, plant, cycle lamp type, card pick). The host sends 20 Hz JSON snapshots (players, enemies, lamps,
street lamps/houses as change-only strings with a full refresh each second, chain flags, surge, beacon, pickups,
sound/toast events; ~300 bytes each with a few enemies). Clients draw teammates and enemies 100 ms in the past,
interpolated; the chain cascade, halos and sounds play locally from the replicated flags. Pings every second; a peer
silent for 12 s counts as gone (`DATA.coop.silentDrop`).

**Co-op rules** (all numbers in `DATA.coop`):
- Each lamplighter has their own oil, lamp charges, lantern glow and beam. Planted lamps carry a band in the owner's
  colour (also ringed on the minimap). The chain, households and the reclaimed share are shared.
- Light: each player's glow and beam count as separate owners, but **(v8) Blazing needs a placed light too**: two
  lanterns overlapping are Lit; a lantern next to a lamp, street lamp, house, beacon or the Hearth is Blazing.
- **(v8)** Station reservoirs are shared: if your friend drains an anchored house, it is dry for you too (v8.9: the
  Hearth never runs dry).
- The Murk targets the nearest standing player. **(v8.8)** Murk caps and surge sizes scale x(1 + 0.7 per extra player)
  (solo x0.85) and Murk health x(1 + 0.1 per extra player) (`rules/run.js` `teamScales`). **(v8.9)** The Lamp-Eater
  instead gets x(1 + 0.5 per extra player) (`DATA.enemies.lampEater.hpPerExtraPlayer`).
- At 0 oil you **gutter** instead of dying: 30 s on the ground, crawling slowly, a dim teal glow. A teammate holds E
  on you (2 s; costs them 20 oil, you get up with 35), or you get back up slowly in connected Lit light. If the timer
  runs out you are **out until dawn** (back at the Hearth next night). The run is lost when nobody is standing.
- **Dawn**: each player gets their own draft of the same size and picks their own card. Lantern cards are personal;
  `big_wicks` and `wardens` are marked `shared` and apply to everyone. The night starts when all have picked.
- Night 1 in co-op is never the taught street; three short captions instead. Ledger perks and pacts are off in co-op.
- **Esc opens a menu but does not pause** in co-op (the menu says so). It has **Leave the game**.
- **(v8.8) Spectator view**: guttering (after 2.5 s) or out (after 1.2 s), your camera follows a standing teammate in a
  calm third-person chase view (`view/spectate.js`, view-only). Click / BEAM cycles teammates, V / USE toggles your own
  view, moving while guttering returns to your own eyes (to crawl). Your guttering timer and revive bar stay on screen.
- The host leaving (pause menu: Main menu, or their tab dying) ends the game for everyone with a message; a client
  leaving lets the rest play on.

**Known limits**: no TURN relay, so strict NATs/corporate networks may not connect; a hidden host tab keeps
simulating at a lower rate (browser timer throttling), so the host should keep the game in front; beam damage uses
the beam owner's cards, but the Blazing crit multiplier and burst radius/damage use the host's cards; no reconnect after a drop (rejoin
from the title next run); joining is only possible in the lobby, not mid-run.

## Minimap

North-up by default (beacon side at the top). The map's x axis is mirrored on purpose (`X = S - x*k` in `drawMap`):
facing the beacon, screen-right is your right. **"Map turns with you" (v6)**: a pause-screen toggle (Off/On, remembered
in this browser via `localStorage` in try/catch; never read in `#test` mode) turns the corner map so your facing is up
and centres it on you, with an **N** marker on the edge and the beacon clamped to the edge when off-map. House, beacon
and N glyphs stay upright (positions go through the transform, glyphs don't). The pause map always stays north-up.
**Size (v8.9)**: Large (250 px, default) or Small (170 px) from the pause menu; M toggles the big map.
Verified with real key input (Playwright `keyboard.down`): north-up facing the beacon, W moves the arrow up and D right;
with the turning map on, W moves you up and D right relative to the map in 6 different facings.

## Onboarding (night 1 taught district, first run per browser)

All in `src/guide.js`; every word in `DATA.guide` / `DATA.hints` (`src/data.js`). One lesson at a time on the hint line:
leave the Hearth -> oil is your leash -> relight a lamp that touches the chain (costs 20 oil) -> beam the first Murk ->
plant a lamp that joins the chain -> **(v6) grow: relight a line until 4 lights are linked -> (v8) station: "Light HOLDS your
oil but only trickles it back to half. To refill, stand inside the ring round the HEARTH" (done at the first refill or
30 s) -> the taught cut: a single
Snuffer rises beside the middle lamp whose loss cuts off the most (it can't be hurt until it lands) and snuffs it;
caption "Your chain broke — the lights past the break have 20 s. Relight the gap or build a loop." (done when the cut
section is relinked or has burned out) -> loops: "LOOPS PROTECT ..." (done at 4 looped lights or 30 s)** -> save a house
(anchor) -> a taught surge (the target ringed in teal) -> the beacon. Captions name each new thing the first time it
happens, including (v6) loops and anchors.

## Tuning

**Every number lives in `src/data.js`**: district (grid, block, street, alley, lamp spacing), chain (link slack, gutter
time, cut-off house scale, reclaimed halo), Hearth (radii, shrink), oil, lamps, street lamps, houses, beacon, Murk
spawning, surges, enemies, per-night spawn/surge/stand tables, the dawn draft, cards, pacts, text and palette.

## What to look for in a playtest

The Send feedback issue (v8.8, `GATES` in `src/ui/guide.js`) opens with a free "What happened?" box, then asks:

1. Fun: was there a moment you grinned or yelled? What was it (or what stopped the fun)?
2. Cards: was it clear what each card does, and whether it helps only you or the whole team? Any card you never pick, and why?
3. Which class did you play, and how did it feel? Anything it was missing?
4. Difficulty: solo or co-op (how many players)? Too easy, about right, or too hard, and where?
5. Sound and music: anything you loved, missed, or that got on your nerves?

Run stats (version, seed, class, solo/co-op, cards with levels, damage by source, oil, FPS...) are added automatically.
The original design gates (grinning in 10 minutes, tension pushing into the dark) are in `docs/LAMPLIGHTERS.md`.

## Files

How the code is laid out, the rules-vs-view split and how to add things: **`docs/ARCHITECTURE.md`**. Older sections
of this README name files by their pre-v8.8 paths (`src/enemies.js` is now `src/rules/enemies/`, and so on).

| Path | What |
| --- | --- |
| `index.html` | Title, HUD overlay (minimap, surge marker), screens, touch controls, import map |
| `style.css` | Overlay styles |
| `fonts/` | Cinzel (banner and titles), SIL Open Font License (`fonts/CINZEL_OFL.txt`), from `@fontsource/cinzel` 5.3.1 |
| `icon.svg` | Favicon |
| `gallery.html` | The v9 model gallery (`src/view/gallery.js`) |
| `src/core/` | `data.js` (all tuning), `flags.js`, `changelog.js`, `math.js` (seeded RNG, hashing) |
| `src/rules/` | The simulation, no drawing: run/nights, district layout (`world.js`), chain, light, nav, lamps, houses, bar, cards, stations, surge, player, tutorial, meta |
| `src/rules/enemies/` | Shared enemy logic (`index.js`) and one file per enemy |
| `src/rules/classes/` | Ability runner (`index.js`) and one file per class |
| `src/view/` | Everything drawn: world, lamps, chain links, bar, surge, enemies, Tinkerer kit, viewmodel, fx, shaders, post-processing (`post.js`: bloom and colour grade over the drawn frame, flag `post`, tuning in `POST`), avatars, houses, props, skyline; `models/` holds the v9 models |
| `src/view/models/wispMesh.js`, `gloamMesh.js`, `snufferMesh.js`, `lampEaterMesh.js`, `avatarMesh.js`, `viewmodelMesh.js` | GENERATED: the Murk bodies (the Lamp-Eater's quills stay in code: they are the street-lamp prop), the four class avatars (avatarMesh.js holds one body per class) and the first-person lanterns with the gloved hand, sleeve and cuff (viewmodelMesh.js, shading baked into vertex colours plus normals for the live rim light from the flame; the heat needle stays in code), modelled in Blender. Sources `probe/art/<name>.blend` (Git LFS), built by `probe/tools/models/blender/<name>.py` (the avatars: `avatars.py`, `avatars.blend`; the lanterns: `viewmodel.py`, `viewmodel.blend`); rebuild with `python probe/tools/models/blender/run.py <name>` (needs Blender 4.2+, found via `$BLENDER`, PATH or the Microsoft Store install). The rigs and animations stay in `enemyModels.js` and `avatarModels.js` |
| `src/ui/` | Screens and HUD (`ui.js`, `hud82.js`), onboarding and feedback link (`guide.js`), input |
| `src/audio/` | WebAudio sound effects (`audio.js`), the recorded sounds behind the `sfx` flag (`samples.js`), music |
| `sfx/` | v8.12 recorded sounds: MP3s and `manifest.json`, GENERATED by `probe/tools/sfx/convert.mjs` (flag `sfx`) |
| `src/net/net.js` | Co-op networking (PeerJS, host snapshots, client input) |
| `src/main.js` | Boot, renderer, fixed 60 Hz simulation loop, screens, co-op glue |
| `src/qa.js` | The QA hooks below (`window.__game`) |
| `vendor/peerjs.min.js` | PeerJS 1.5.5 (MIT, `vendor/PEERJS_LICENSE`), loaded on demand for co-op only |

## QA hooks

**v8.12 additions**: `audioInit()` (start the audio, which `#test` never does by itself), `sfx()` (flag `sfx`: {manifest,
files, fetched, decoded, errors, started: {key: count}, total, fallback: {method: count}, beds, murkLoops}; null without
the flag), `sfxCoverage()` (manifest keys, loops, and what the game maps them to).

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

**v7 (co-op) additions**: `state.coop` ({role, players, localId, state, downT} or null), `state.enemies[].id`;
`net()` (role, code, status, error, localId, rtt ms, peers [{id, name, rtt}], snapRate Hz, snapBytes, inGame),
`players()` (id, name, x, z, yaw, oil, state 'up'|'down'|'out', downT, reviveP, lamps, beamOn, local, cards, colour),
`hostGame()` (promise of the code), `joinGame(code)`, `coopStart(seed)` (host), `setPlayerOil(id, v)` (host; 0 makes
that player gutter), `coopPick(i)`; `pickCard(i)` routes to `coopPick` in co-op.

**v8 additions**: `state.oilGauge` {alpha, fill, mode 'steady'|'refill'|'drain'|'low', visible, ticks [relight, half]},
`state.station` ({kind 'hearth'|'house', dry, refilling} or null), `state.oilCap`, `state.atCap`, `state.watchers`
(count), `state.embers` {embers, dimOnly}, `state.surgeStage` {hush, quiet, drag, flicker}, `state.stats` adds
`playerT`, `lowOilT`, `blazingT`, `stationRefills`, `stationOil`, `downs`, `revives`, `cuts`, `embersMade`,
`embersRelit`, `embersRestored`, `watchers`, `watcherCommits`. Helpers: `stations()` ([{kind, id, x, z, r, res, cap,
busy}]), `setReservoir(kind, id, v)`, `embers()` (street lamps with embers or dim-only), `snuff(i, ember)` (puts a
street lamp out, optionally leaving embers), `watchers()`, `watcherCount()`, `watch(type, x, z)` (spawns a watcher),
`oilGauge()`, `partnerArcs()` (co-op: the arcs over teammates as drawn), `events('reclaim')` (counts reclaim events),
`volume(v)`.

**v8.8 additions**: `spectate()` (co-op: {on, id, watching (player id or null), camX/Y/Z}), `specKey('next'|'toggle')`
(as a click / V), `musicStyle(m)` ('full' | 'ambient' | 'off'; get or set), `music()` adds `setting`, `look` (the current
look-ahead, s) and `calls`.

**v8.2 additions**: `state.player` adds `y` (jump height) and `cls`; `players()` adds `cls`, `y`, `offers`;
`net()` adds `lastDrop` (host: last dropped peer {id, why}) and `lost` (client: why it lost the host).
Classes: `class(c)` (get, or set: solo re-kits the player now; sets the default for the next run), `coopClass(c)`
(lobby pick; refused if taken), `lobby()` ([{id, name, cls}]), `qaSetClass(id, c)` (host: re-kit a player mid-run).
Bar: `bar()` {v, need, picks, embers, full}, `barEmbers()` ([{id, x, z, tx, tz, why, t, lit}]), `spawnEmbers(x, z, n)`,
`fillBar(n)` (default: fill it; a full bar deals). Cards: `offers(id)` {offers: [[card ids]], owed, canPick, pause},
`deal(id)` (host: deal a hand now), `pick(i, force)` (take card i of your first hand; `force` skips the
stand-in-light rule; a client sends it to the host), `giveCard(id, n)`, `qaPickPause(bool)` (let `#test` use the
solo pick pause). Abilities: `ability(slot)` (0 = Q, 1 = F; returns {ok} or {ok:false, why}), `cooldowns(id)`
([{slot, id, name, level, left, max, ready, active}] per slot), `aimPoint(range)`, `flares()`, `sanctuaries()`.
Lamps / links: `pickupLamp(i)` (your nearest planted lamp, or own[i], with the pickup prompt you see now),
`losBlocked(x1, z1, x2, z2)` (would a building block that link). Jump: `jump()` (one hop through the forced input),
`playerY(id)`. Co-op summary: `coopState()` (per player class, cards, offers, y, oil, lamps; bar; flares).
`hold()` / forced input also take `jump`, `ab: [q, f]` and `pick` (one-shot).

**v8.7 additions** (the Tinkerer; on a co-op client the lists read the snapshot copies): `traps()` ([{id, x, z,
power 0 cold / 1 armed / 2 overclocked, owner, left}]), `decoys()` ([{id, x, z, f snuffed fraction, owner}]),
`splices()` ([{id, ax, az, bx, bz, left, l3, bConnected}]), `pinned()` ([{id, type, x, z, left}]),
`placeTrap(x, z, level)` / `placeDecoy(x, z, level)` (host, as the local player), `pinEnemy(id, secs)`,
`trapPower(x, z)`, `snuffSlow(kind)` (the capped snuff-time multiplier, 'lamp' or 'house'), `surgeWarn()` (warning
seconds incl. Linesman's Map), `relitCost(i)` (what relighting street lamp i costs you now), `lampWire(i)` (the i-th
Tripwire Post and where its wire runs). `state.stats` adds `traps`, `pins`, `decoyBursts`, `decoyLunges`, `splices`,
`springPuffs`, `trips`. Snapshot channels `tr`, `dc`, `sp`; enemy flag 64 = pinned; `sg[14]` = warning seconds.

## Balance (v8.2, bot runs)

The v8 bot (below) plus: a class per run, walks into embers within 14 m (careful; rush 6 m), takes a card from the
tray when it stands in connected light (an owned non-ability card if offered, else random), uses its abilities on
simple rules (Oil Flask below 45 oil, Flare in the Murk with 2+ Murk near or 30% of the time while something is cut
off, Flash with Murk within 5.5 m, Bell with 3+ near, ...), jumps when stuck, and checks `losBlocked()` when it plans a
link. Seeds 101-124 careful per class (72 runs), 12 rush (101-108 spread over classes), 3 camp (one per class), 40 min
sim cap, shipped data:

| Policy | Runs | Won | Lost night 1 / 2 / 3 | Stuck (40 min cap) | Night length (median) | Picks per won run (bar + dawn) | Blazing (median % of run) | Below 25 oil |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Careful Keeper | 24 | 3 (12%) | 1 / 3 / 9 | 8 | 7.6 min | 8 (6 + 2) | 6.2% | 0.3% |
| Careful Lamplighter | 24 | 1 (4%) | 3 / 7 / 4 | 9 | 9.0 min | 8 (6 + 2) | 11.2% | 0.7% |
| Careful Arc-wright | 24 | 9 (38%) | 2 / 4 / 2 | 7 | 8.7 min | 8 (6 + 2) | 7.8% | 0.4% |
| Careful, all | 72 | 13 (18%) | 6 / 14 / 15 | 24 | 8.6 min (3.9-24.9) | 8 | 7.9% | 0.5% |
| Rush | 12 | 2 (17%) | 3 / 2 / 0 | 5 | 13.1 min | 7 | 6.3% | 0.3% |
| Camp | 3 | 0 | - | 3 (never reaches dawn) | - | - | - | - |

**Met**: night length 5-10 min (careful median 8.6 min; v8 was 11.3), ~6 bar picks + 2 dawn picks per full run, rush <=
careful (barely), camp never wins. **Missed**: careful wins 40-65% per class (18% overall; v8's same bot: 17%), classes
within ~15 points (Arc-wright 38% vs Lamplighter 4%), Blazing 15-25% of a careful run (8%: the bot never sets up
overlaps on purpose; a player planting lamps in pairs will see more).

What the runs say, in order of how much they moved things:
1. **Rarer Blazing took the bot's damage away.** With v8.2's rule and v8's numbers, 0 of 12 pilot runs won and most
   died on nights 1-2 in surges. Blazing was 57% of the run under the old rule (lantern + any placed light), 6-8% now.
   Plain Lit now doubles beam damage (1.25 -> 2.0) and placed lights' Lit cores grew 0.6 m.
2. **Night 3 links from the lighthouse were all blocked** (fixed): the harbour lighthouse is a tall obstacle, so the
   line-of-sight test from its own centre always hit it; no run could finish the night 3 stand. `linkBlocked` now
   ignores a building or tall obstacle that contains either end of the link, and a link clipping a corner by less than
   0.8 m still links (`chain.losCorner`).
3. **The Lamp-Eater** took 0 damage outside Blazing; bots then reached it and lost 14 of 15 fights. It now takes 35%
   outside Blazing (`enemies.lampEater.nonBlazingDamage`); still most night 3 losses (Keeper 9 of 24 runs) are the boss.
4. **Line of sight** costs the chain: relighting every street lamp on 14 seeds connects 10-50% fewer of them than
   without it (more gaps to bridge with planted lamps). Turning it off (`chain.linkNeedsLOS`) before the other fixes
   left 12 runs at 0 wins, same as with it; the beacon bug above was the real block on night 3.
5. **Classes**: Arc-wright wins boss fights fast (60-180 s vs Keeper's 260-380 s). Lamplighter dies mid-run: it runs
   dry walking back from a chain that was cut far out. Tried on 12 seeds each, none moved Lamplighter (0-1 of 12): +1
   more lamp charge, relights 5 oil cheaper, no extra lamp at all, a plain lamp instead of the Long Lamp, Flash instead
   of Flare, a bot that only flares in fights; `nonBlazingDamage` 0.5 left Keeper at 3-4 of 12. My read: Lamplighter's
   cards (links, lamps, relights) are what a player uses to branch out and close loops, which this one-route bot never
   does; its combat and oil come only from shared cards. Treat the class gap as unproven until a human plays it.

Knobs to try first: `light.enemyDamageTaken[2]` (Lit damage), `enemies.lampEater.nonBlazingDamage`, the Lit radii
(`lamps.types.*.litRadius`, `streetLamps.litRadius`: Blazing share), `bar.need` / `bar.grow` (picks), `classes.*.bonus`.

## Balance (v8, bot runs)

The v6 bot (below), adapted to v8: it refills at **stations** (committing to one per trip), retreats to connected light
when low in the Murk, waits in connected Lit light for the trickle when every station is far (> 40 m), restores
dim-only lamps it passes (careful), refills at the lit beacon during the stand, and (after a first batch where 5 of 16
careful runs walked dry on night 1) checks its oil budget before any trip: oil for the walk out and back plus the
relight, or it refills first. Seeds 101-118 careful, 101-108 rush, 101-103 camp, 40 min sim cap, shipped data:

| Policy | Seeds | Won | Lost night 1 / 2 / 3 | Stuck (40 min cap) | Time below 25 oil (median) |
| --- | --- | --- | --- | --- | --- |
| Careful | 18 | 3 (17%) | 2 / 2 / 3 | 8 | 1.1% (0.3-2.0) |
| Rush | 8 | 0 | 4 / 0 / 0 | 4 | 2.3% |
| Camp | 3 | 0 (never reaches dawn) | - | 3 (12 min on night 1) | - |

Careful: median night **11.3 min** (night 1 11.6, night 2 10.6, night 3 wins 8.7 + a 2.4 min Lamp-Eater fight), 8 of
25 nights over 12 min (where the anti-drag surges start), ~39% of houses saved, ~27% reclaimed at dawn, ~61 station
refills per run. Before the budget check the same bot had 0/16 wins and spent ~4% of the run below 25 oil; with it,
it hugs the stations (~1%). **Targets missed**: careful 45-65% wins, median night 5-9 min, 5-15% of the run below 25
oil. Rush <= careful and camp never wins hold.

What the runs say: v8 nights are long because **the walk to a station** is now the pace-setter: a relight costs 20,
light only trickles you back to 50, so every 3-4 relights is a round trip to the Hearth or an anchor. Station numbers
barely move it: trickle 2.2/s, refill 16-20/s, bigger reservoirs (Hearth 250, house 140-160) and +60 oil per house all
landed within noise of the shipped data on 4-8 seeds (night medians 9.6-12.6 min, wins 0-12%). Even relight
cost 15 (v7's) stayed in that range on 4 seeds (11.2 min, more cut-offs). The "stuck" runs are the old bot
weakness (one fixed route, re-trying a frontier it can't extend) made worse by the long trips; a player branches out,
saves more houses (= closer stations) and takes risks the bot won't. Treat these as a pessimistic floor and check the
pace in a human playtest first. Knobs to try first, after watching a human play: `stations.house` (ring and reservoir: anchors are the stations
near the frontier), `player.oilTrickleCap` (0.5 -> 0.6), `streetLamps.relightCost`, `surge.dragAfter`.

Bot gotcha fixed on the way: `meta.js` restores every key a pact touches on each new run, so patching
`stations.refillRate` / `player.oilTrickle*` (touched by the `no_heal` pact) before `start()` silently did nothing; the
v6 note "`oilRegenLit` 9 changed nothing measurable" was the same bug. Patch after `start()`.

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

## Releasing a new version

Bump `VERSION` in `src/data.js` and add an entry with the same version at the top of `src/changelog.js` (player-facing, one line per change). Players coming back see the notes once on the title screen; "What's new" shows them any time.

Then, from `probe/`: commit, `npm run deploy` (dry run: checks, tests, stamps and boot-checks the build, shows the
gh-pages diff), and `npm run deploy -- --push` to publish. The script refuses a dirty `probe/web` or a VERSION without a
changelog entry. It adds `?v=<VERSION>-<sha>` to every module URL (through the import map) and to the stylesheet, so
browsers fetch the new code instead of a cached copy. Don't hand-write `?v=` stamps in the HTML. Options:
`--commit <sha>`, `--skip-tests`, `--no-fetch`, `--keep-tmp`.
