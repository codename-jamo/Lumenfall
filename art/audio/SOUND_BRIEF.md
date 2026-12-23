# Lumenfall sound brief

What to paste into a sound generator (ChatGPT, ElevenLabs, etc.), one sound at a time. Each entry has the file name to
save it as, a length, and a prompt. The game is a gaslamp-steampunk co-op horror: lamplighters relight a dark Victorian
district at night while the Murk (soot creatures that eat light) hunts them.

## Rules for every sound

- **Format:** WAV, 44.1 kHz, 16-bit. Mono for anything that happens in the world (creatures, lamps, traps, weapons);
  stereo is fine for menu/UI sounds and the ambient beds.
- **Dry:** no reverb or echo baked in, no music under it. The game adds the street echo itself.
- **Trimmed:** sound starts right away (no silence at the front), fades to silence at the end.
- **Variations:** make 3 slightly different takes of each, named `name_0.wav`, `name_1.wav`, `name_2.wav` (one take is
  fine where it says so).
- **Loops** (the "Ambient beds and loops" section): must loop seamlessly: the end flows into the start with no click
  or gap.
- **One pitch only:** where the game needs a sound at several pitches or lengths (bells, chimes, wind-ups), just make
  one; I make the rest from it.
- **Licence:** check the tool's terms allow commercial use of what it makes before we ship it.

Tone for the whole set: real, physical, Victorian: brass, iron, glass, oil flame, gas hiss, steam, clockwork. The Murk
is wet soot, smoke and breath, never sci-fi or electronic.

## 1. The Murk (most important)

| File | Length | Prompt |
| --- | --- | --- |
| `growl` | 2 s | Low guttural growl of a large smoky beast, wet, breathy, rumbling, close up. |
| `telegraph_gloam` (1 take) | 1 s | A large hound-like creature drawing a deep rising snarl before it pounces, building tension, ends abruptly. |
| `skitter_gloam` | 2.5 s | Heavy clawed paws scrabbling fast over wet cobblestones, a big animal running. |
| `enemyDie_other` | 0.5 s | A soot creature bursting into ash: a sharp puff, crackle of cinders, a fading hiss. |
| `snufferHiss` | 2 s | A tall hooded figure exhaling a long cold hiss, like breath blown over a candle flame to put it out. |
| `telegraph_snuffer` (1 take) | 1 s | Rising hiss and smoky inhale, tension building, as something prepares to smother a flame. |
| `snuff` | 0.5 s | A lamp flame being smothered: soft whump, glass rattle, quick hiss of smoke. |
| `skitter_wisp` | 0.8 s | Soft fluttering of torn cloth and ash moving fast through the air. |
| `enemyDie_wisp` | 0.3 s | Tiny smoky pop, a puff of soot dispersing. |
| `watcherCue` | 2.5 s | Faint eerie breathy whisper, distant, something watching from the dark. |
| `watcherScatter` | 1.5 s | Several small smoky things scattering away with fluttering whooshes. |
| `watcherCommit` | 1.7 s | A sharp ghostly shriek that dives in, a wisp lunging. |
| `slam_hi` | 1.8 s | A huge beast slamming its fists into cobblestones: crack of stone, heavy impact, debris. |
| `slam_lo` | 0.5 s | Deep low thud of a massive impact, ground-shaking boom, very short. |
| `gulp` | 0.8 s | A huge creature greedily swallowing: a wet gulp with a glassy lamp-oil slurp. |
| `telegraph_lampEater` (1 take) | 1 s | A giant monster sucking in a deep breath before striking, glass lamps rattling on its back. |
| `enemyDie_lampEater` (1 take) | 4 s | Death of a giant boss: long agonised roar collapsing into crackling ash, shattering glass lamps, a final heavy thud. |
| `roar` (new, 1 take) | 1.5 s | Thunderous roar of a giant soot beast, glass lanterns rattling, enraged. |

## 2. The player: lantern, beam, lamps

| File | Length | Prompt |
| --- | --- | --- |
| `beamOn` | 0.2 s | A gas lantern valve opening, quick whoosh as the flame flares brighter. |
| `beamOff` | 0.1 s | A lantern valve snapping shut, flame drops with a soft puff. |
| `sizzle` | 0.1 s | Short sizzle of something being burnt by intense light. Make 4 takes. |
| `crit` | 1.7 s | Bright searing burst, a weak point burning, crackling flare. |
| `burst` | 1.8 s | A strong flash of light bursting outward: whoomph of flame, glass ring. |
| `overheat` | 2 s | A brass lantern overheating: rising steam whistle, metal ticking, a hiss. |
| `relight` | 2 s | Lighting a Victorian gas street lamp: gas hiss, soft pop of ignition, flame settling. |
| `plant` | 2 s | Setting a heavy iron lamp post into cobblestones: metal clunk, scrape, then the gas lights. |
| `lampPickup` | 1.4 s | Lifting a heavy iron lamp: metal scrape and glass rattle. |
| `oilFlask` | 0.4 s | Pouring lamp oil from a glass flask, a short glug. |
| `hurt` | 1.6 s | A person grunting in pain, struck by something cold, breath knocked out. |
| `jump` / `land` | 0.1 s | Boots leaving / landing on wet cobblestones. |
| `partnerDown` (1 take) | 2 s | Distant cry as a companion falls, a lantern clattering to the ground. |

## 3. Abilities and traps

| File | Length | Prompt |
| --- | --- | --- |
| `flare` | 1.2 s | A signal flare lit and thrown: strike, fizz, whoosh. |
| `throwWhoosh` | 0.2 s | Quick whoosh of something thrown. |
| `flash` | 0.4 s | Camera-flash style magnesium burst: pop and fizz. |
| `bellAbility` (1 take) | 3.3 s | A large brass hand bell rung once, long ring. |
| `bellLamp` | 2.2 s | A small brass bell on a lamp post ringing. |
| `mend` (1 take) | 2 s | Tools tightening brass fittings, a satisfied click. |
| `sanctuary` (1 take) | 2.8 s | Warm glowing protective light swelling, soft choir-like hum. |
| `overcharge` (1 take) | 0.6 s | Electrical arc crackle building in a brass coil. |
| `zap` / `tripZap` | 0.2 s | Sharp electric arc snap from a tripwire. |
| `springThunk` | 1.7 s | A heavy spring trap snapping shut: iron clang and twang. |
| `ratchet` | 0.2 s | One click of a brass ratchet being wound. |
| `steamHiss` | 0.6 s | Short blast of steam from a valve. |
| `decoyBurst` | 1.8 s | A decoy lamp bursting: glass shattering, oil flame puff. |
| `mirror` | 1.9 s | A brass mirror swivelling with a glassy shimmer. |
| `shutter` / `unshutter` | 0.3 s | Metal lantern shutter sliding closed / open. |
| `splice` | 2.1 s | Two copper wires twisted together, small spark. |

## 4. The district and the night

| File | Length | Prompt |
| --- | --- | --- |
| `houseSaved` (2 takes) | 3.8 s | A Victorian house lighting up: windows glowing, warm swelling tone, a door latch. |
| `houseLost` (2 takes) | 3.7 s | A house going dark: lights dying out, a cold descending groan of wind. |
| `nightStart` (1 take) | 5 s | A distant church bell tolls midnight over foggy streets, wind rising. |
| `dawn` (1 take) | 4.5 s | Dawn breaking: distant rooster, the bell tolls, a warm swelling chord. |
| `win` (1 take) | 6 s | Triumphant brass fanfare, short, Victorian. |
| `surgeWarn` (1 take) | 4 s | An ominous rising wind and distant howls: something big is coming. |
| `surgeSpent` (1 take) | 3 s | The wind dying down, threat passing, a relieved exhale. |
| `snuffedOut` (1 take) | 4.3 s | The last light in the district dying: flame sputter, long cold silence-like drone. |
| `beaconBell` (1 take) | 2.7 s | A large iron bell on a tower struck once. |
| `beaconStart` (1 take) | 4 s | Heavy clockwork gears engaging, a great lamp igniting with a roar of gas. |
| `stand_piston` / `stand_steam` / `stand_tick` / `stand_metal` / `stand_bell` | 0.1-2.6 s | Parts of a steam-powered oil station: a piston thump, a puff of steam, a gear tick, a metal clank, a small bell. |
| `heart_lub` / `heart_dub` | 0.2 s | A single heartbeat (first beat / second beat), deep and muffled. |
| `emberGrab` (1 take) | 1.9 s | Picking up a glowing ember: soft crackle and a bright chime. |
| `emberSpawn` (1 take) | 1.6 s | An ember appearing: soft whoosh of flame. |

## 5. Ambient beds and loops (seamless)

| File | Length | Prompt |
| --- | --- | --- |
| `wind` | 30 s | Cold night wind moving through narrow Victorian streets, gusting, loopable, stereo. |
| `howl` | 30 s | Distant eerie howls and moans far across a foggy city, sparse, loopable. |
| `whisper` | 30 s | Faint unintelligible whispers in the dark, unsettling, very quiet, loopable. |
| `choir` | 40 s | Low distant wordless choir drone, ominous, loopable. |
| `lamp` | 12 s | Close gas lamp burning: steady soft hiss and flicker, loopable, mono. |
| `beam` | 6 s | A lantern beam at full power: roaring focused gas flame, loopable, mono. |
| `pour` | 6 s | Lamp oil flowing steadily from a tank, loopable. |
| `hiss` | 4 s | Steady steam hiss, loopable. |
| `hum` / `whistle` | 2 s | Electrical hum of a brass coil / a thin steam whistle, loopable. |

## 6. Menu sounds (stereo, can stay simple)

`click` (0.1 s, brass switch click), `denied` / `abilityDenied` (0.3 s, dull muted thunk), `abilityReady` (1.5 s, soft
bright chime), `barFull` (2.7 s, rising warm chime), `cardTaken` (1.9 s, paper card slid onto a table with a chime),
`ledger` (2.2 s, pen scratch in a ledger and a page turn), `relinkChime` (1 take, 1.9 s, a clear glass chime),
`cutTone` (2.1 s, a low falling tone, something broke), `phase` (1 take, 8 s, the boss changing phase: a rising roar
and storm).

## 7. Footsteps (added 2026-12-23)

The game plays one of these per stride, so each take is a single step (or one paw-pair), dry, with no room echo and
no silence before the sound starts. Give 6 takes of each so steps never sound repeated. Mono.

| File | Length | Prompt |
| --- | --- | --- |
| `step_player` | 0.25 s | One footstep of a heavy leather boot on wet Victorian cobblestones at night: heel strike, a little grit, a faint wet slap. |
| `step_hound` | 0.2 s | One pair of a large hound's paws landing at a run on wet stone: soft pads and a click of claws. Slightly unnatural, heavy. |
| `step_snuffer` | 0.4 s | One dragging, shuffling step of a tall hooded figure wrapped in wet rags, a cloth-on-stone scrape. Creepy, soft. |
| `step_lampEater` | 0.7 s | One heavy stomp of a huge beast on cobbles, a deep thud with the iron lamps on its back rattling and clinking. |

## Where to start

Do section 1 first: the creatures are where real recordings beat the current synth sounds most. Then the beam and lamp
sounds in section 2, then the ambient beds. Send me the WAVs in folders named by section and I'll put them in the
game, pitch the bells, chimes and wind-ups, and balance the volumes.
