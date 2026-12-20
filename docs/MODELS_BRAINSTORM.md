# Lamplighters: player and enemy model rework (brainstorm)

## 1. Critique (what the screenshots show)

**Teammate avatar** (avatars.js): an unlit `MeshBasicMaterial 0x0b1416` cone, cylinder, sphere and top hat, plus a 0.1 m sphere lantern with a halo sprite and a flat additive cone. At 5 m it reads as a black cardboard chess pawn (shot 21). At 20 m only the halo shows. In fog it shows nothing at all, because the basic material ignores fog and rim light. Teammates look *less* lit than enemies, which is backwards. Other problems:
- The colour comes from the **slot** (`C.colors`: #ffcf7a/#7ad8ff/#ff94b8/#a6ef8a), not the class, so you can't tell who is the medic.
- The beam is a flat cone, so you can't see where a teammate is pointing.
- Downed uses a teal halo (#5fd3c4), which breaks the "teal = Murk" rule.
- The only animation is a 4 cm bob. There are no arms or legs and no lantern-carrying pose.

**Enemies**: one merged geometry per type with a shared rim/fog shader. The shader is good: dark cut-out bodies, teal rim in Dark, amber rim when Lit, blaze rim when Blazing, and glow parts drawn over the fog. Keep it. The **shapes** are the weak part: primitive blobs, and animation is whole-mesh tilt and squash only.
- **Wisp**: a ball on a cone. At 5 m it's cute, not creepy. At 20 m you see two dots. The tell (swell plus white flash) reads. The lunge stretch reads only from the side.
- **Gloam**: hunched blob with stick arms. The ember slashes and the ground wedge are its best tell. The arms can't move, so the windup reads as "tilts back".
- **Snuffer**: a cone with a pole. It's the best silhouette (tall, with a bell). The bell doesn't move while it snuffs, so the dashed tether does all the work.
- **Watchers** (a state, not a type): sinking into darkness and blinking works. Nothing else changes.
- **Lamp-Eater**: a bigger Gloam with a glowing chest disc. It needs a boss identity and a visible phase readout.

## 2. Player avatars (1.85 m tall, readable at 30 m)

**Shared base** (about 900 tris). Greatcoat with **two split tails** (separate bones that swing with walk), boots, gloved hands, and the lantern arm held forward-right at hip height (0.95 m).
- **Ally shader** (a variant of the enemy shader). Body is warm umber `#1d1611`. The body takes a fake point light from its own lantern (a `uLampPos` uniform, falloff 2.5 m): the coat front and hat brim catch the class colour, which fixes "only a glowing light". A warm 1 px rim in the class colour lets it read against the teal smog. It fogs like the world, but the lantern glass and class trims skip the fog (aGlow), like enemy eyes.
- Use the **class colour** in co-op. Classes are unique, so the colour identifies the class.

| Class | Silhouette at 30 m | Lantern (lit in class colour) | Gear |
|---|---|---|---|
| **Keeper** #ff9f6b | Rounded hood + bell cape (wide at 1.1 m) | Squat round "hearth" globe, r 0.14, soft steady glow | Satchel with 3 glowing flask vials on a bandolier; scarf tail |
| **Lamplighter** #ffd76b | Tall stovepipe hat (0.32 m crown) **plus a 2.3 m lighting pole** over the left shoulder, wick flame at the tip | Classic 6-pane lantern (matches the viewmodel) | Ladder hook on the pole; oil can on the belt |
| **Arc-wright** #8fd8ff (keep it pushed to ice-blue-white, never green) | Flat cap + goggles with 2 glowing lenses; one big pauldron on the right | Arc lamp: copper coil cage, white electrode spark, 0.3 m reflector dish behind it | Twin battery cylinders on the back with a small arc between them |
| **Tinkerer** #d9603b | Hunched **backpack frame**: wire spool (torus r 0.24) **plus a crank arm** sticking out on the left, and a 0.6 m whip antenna with a copper bead light | Copper-caged lantern with a visible gear; sparks pop out of it | Tool belt, grabber arm folded over the right shoulder, welding goggles on the brow |

The Keeper and Tinkerer colours are close (both warm orange), so tell them apart by shape: round hood versus a boxy pack with an antenna. Flame behaviour helps too: the Keeper's is steady, the Tinkerer's sputters sparks.

**Third-person beam.** Reuse the viewmodel's `beamMaterial` (soft edge, heat tint, flicker) instead of the flat cone. Add a **ground pool**: an additive ellipse decal where the beam centreline hits y=0, or at the range end, in the class colour, with dust motes. From 30 m away you can see *what* your teammate is lighting, which is the biggest co-op readability win.

**Poses.** All are procedural and driven from data the snapshot already sends (no new bytes):
- Walk: speed comes from the position delta. Leg and coat-tail swing 0.5 rad at 2.2 Hz × speed, the lantern swings on its handle (pendulum lag), and the torso leans 0.08 rad.
- Jump: from `y`. Tuck the legs, lift the lantern arm.
- Pitch: the head and lantern arm follow `pitch` (±0.6 rad on the arm, the rest on the head).
- Beam on: arm extended and straight, lantern raised to 1.25 m. When `shutT` is set (flag 2), the shutters are closed and the glass is dark.
- Interact (`interact kind` plus `progress`):
  - relight: the Lamplighter raises the pole to the lamp head; the others hold the lantern up;
  - revive: kneel, hold the lantern over the downed player, progress ring on the ground;
  - pickup: crouch.
- Planting: a 0.4 s crouch-and-set gesture when the `lamps` count drops.
- Ability: when slot cooldown-left jumps from 0 to max, play a class gesture:
  - Keeper: lifts a flask;
  - Lamplighter: throws overhand;
  - Arc-wright: thrusts the lantern;
  - Tinkerer: the crank spins 3 turns.

  Overcharged (flag 1) adds sparks on the lantern.
- Low oil (from `oil`): the flame sputters and the lantern hangs lower.
- Guttering (`state` down): the body slumps onto one knee and then onto its side. The lantern stays on the ground with a dying class-colour flame. **Teal smoke tendrils** creep up from the ground over `downT`, which is the Murk claiming them. Revive progress shows as a class-colour ring. The halo is no longer teal.

**Indicators.** Show the name tag plus a class glyph (Keeper flask, Lamplighter flame, Arc-wright bolt, Tinkerer cog) within 25 m and fade it beyond that. Off-screen, show an edge chevron in the class colour, always on for downed teammates. Keep the oil arc.

**First-person viewmodel: yes, change it per class, but only the lantern head and cuff** (about 200 tris each, same rig and animation):
- Keeper: globe lantern, bandage cuff.
- Lamplighter: current lantern; the pole tip swings into view on relight.
- Arc-wright: coil lantern with an electrode spark.
- Tinkerer: copper cage; a crank flick on ability.

It's cheap, and you feel your class in every frame.

## 3. Enemies (Murk = teal/black smoke; glow parts keep the existing GLOW colours)

**Wisp, "the drowned flame"** (0.9 m, ≤300 tris). A teardrop head with a hollow glowing mouth ring and **three ragged smoke ribbons** for a tail (tapered strips that wobble in the vertex shader, no extra draws).
- Tell: the ribbons fan into a **crown ring** behind the head, the two eyes merge into one bright slit, and it pulls back 0.3 m. The tell then reads from any angle.
- Lunge: stretches into a 1.6 m spear with the ribbons streaming behind.
- Dark: only eyes, mouth and a faint teal rim. Lit: amber cut-out. Blazing: the edges erode (noise discard) and it visibly smokes off.
- Death: the ribbons unravel and it pops into 6 sparks.

**Gloam, "the coal-sack brute"** (2.0 m hunched, ≤900 tris). Knuckle-walker with 1.5 m arms ending in three talons. Its chest is a **cracked furnace grille** that glows amber (it swallows light).
- Windup: both arms rise overhead (arm bones), the grille flares, and the existing ground wedge fills from the centre outward with `sp`.
- Strike: the arms slam down, plus a ground crack decal for 0.3 s.
- Pinned (Tinkerer traps): the legs lock and the arms thrash. This needs the "pinned" flag bit the Tinkerer work adds.
- Death: the grille cools from amber to grey, and it collapses into a smoke puff.

**Snuffer, "the verger"** (2.5 m, ≤700 tris). A gaunt hooded figure whose robe hem frays into 5 smoke ribbons (no feet). It holds a long pole in **two long-fingered hands**, with the bell at 3.1 m. It already shows above garden walls; give the bell a slow 1 Hz glint as a location cue.
- Snuff: the bell **lowers over the light**. Its interior fills with the victim light's colour, and that light visibly **crawls up the pole into the hood** as progress grows (`snuffT` is already sent).
- The hood glows brighter as it feeds. It wobbles when beamed.
- Death: it drops the pole and the bell rings once.

**Watchers.** When in `watch`, the body crouches 40% lower and a **second, third and fourth eye pair** light up in a vertical column (an aGlow2 channel gated by `uEye`). Blinks are slow and staggered. `scatter`: the extra eyes snap shut and it smears sideways into smoke.

**Lamp-Eater, "the quilled glutton"** (5 m, ≤3,000 tris). A hunched mass whose spine bristles with **6 crooked, swallowed street-lamp posts** (reuse `streetLampModel` scaled down to 0.6). Their glass heads are its health and phase readout:
- they glow teal-white as it drinks, and one goes dark per 1/6 of its HP;
- phase 2: the remaining ones burn hot and shed sparks.

Its maw is a **vertical split jaw** (two bones) that opens to show the core.
- lampTell: the head drops, the jaw gapes, and all the quills lean toward the target lamp, alongside the existing tether and ground lane.
- drink: the jaw clamps over the lamp head.
- Roar: the quills rattle.
- Death: the quills fall out one by one, and each pops as a mini burst.

**Elite variants** (needs 1 extra row field, `tier`): +15% scale, a cracked bone-white mask over the face (glow eyes behind it), and a shed-ember trail. **Level** stays the light level the shader already uses.

## 4. Technical budget

- **Rig without skinning: a vertex "bone id".** Paint `aBone` (0..7) next to `aGlow` using the existing `paint()`/`merge()`. ENEMY_VERT reads `uniform vec4 uPose[8]` (pivot y, pivot z, pitch, yaw/roll) and rotates each vertex about its bone pivot. That keeps **1 draw per enemy and 1 per avatar body**, procedural, and costs about 20 shader lines. Smoke ribbons use bone 7, a noise-wobble bone.
- **Triangles:** wisp ≤300, gloam ≤900, snuffer ≤700, Lamp-Eater ≤3,000, avatar ≤1,200 (including the lantern), viewmodel ≤800. At 4 players with ×2.8 Murk (about 30 alive): roughly 25k tris for creatures.
- **Draw calls:** geometry is shared per type and the material is per instance, as now. That's about 30 enemy draws plus 3 avatars × 3 (body, lantern glass, beam) = about 40. Instancing is **not** worth it below 60 enemies. If needed later, an InstancedMesh per type with pose as instanced attributes.
- **Glows/beams:** additive, `depthWrite:false`. Ground pools and tendrils go through fx.js's batched `lines`/`points`, so they add no draws.
- **LOD:** past 35 m, drop the bone-7 wobble and the name tag. Past 60 m, swap to a 2-quad silhouette plus eyes. Test everything under SwiftShader at 1280×720 and aim for 60 fps on an Iris Xe.

## 5. Build plan (2 engineers)

| # | Package | Files | Who | Days | Collides with Tinkerer? |
|---|---|---|---|---|---|
| 0 | Model gallery page: every model in Dark/Lit/Blazing at 5/20/30 m, Playwright shots | new `gallery.html`, `tools/shots-models.js` | A | 0.5 | no |
| 1 | Rig core: `aBone`, `uPose[8]` in ENEMY_VERT, `allyMaterial()` | `shaders.js`, new `rig.js` | B | 0.5 | no (shaders.js isn't on the Tinkerer list) |
| 2 | Avatar builders, 4 classes | new `avatarModels.js` | A | 1.5 | no |
| 3 | Enemy builders, new designs with bone ids | new `enemyModels.js` | B | 2 | no |
| 4 | Avatar runtime: class colour, poses from snapshot, ground pool, glyph tags, chevrons | `avatars.js` (rewrite) | A | 1.5 | **after the merge**: the Tinkerer work may add its backpack or trap visuals here |
| 5 | Enemy pose/tell runtime (`enemyVisual` → uPose, quills, bell, eye column) | `enemies.js` (buildGeo + enemyVisual only) | B | 1.5 | **after the merge**: pinned state and decoy targeting land in enemies.js |
| 6 | Per-class viewmodel lantern heads | `player.js` (Viewmodel) | A | 1 | check: sequence after the merge if the Tinkerer work touched player.js |
| 7 | Death/dissolve, elites, `tier` field | `enemies.js`, `net.js` (1 row field), `fx.js` | B | 1 | net.js after the merge |

Packages 0–3 can start **now**: they're new files plus a shaders.js addition. Packages 4–7 wait for the Tinkerer merge. Total is about 5 days per engineer.

## 6. Top 3 "wow" changes

1. **Teammates lit by their own lantern, plus a third-person beam with a ground pool in their class colour.** In co-op you see four distinct people sweeping coloured pools of light through the fog, and you know who is where and what they're lighting.
2. **The Lamp-Eater's quills of swallowed street lamps** as its health and phase readout: a boss silhouette you remember, and its tells read from 40 m.
3. **Bone-rig tells:** Wisp crown-flare, Gloam arms overhead, Snuffer bell lowering while the light crawls up its pole. Every attack reads from silhouette alone, even in Dark.
