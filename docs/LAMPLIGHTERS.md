# The Lamplighters (direction, 2026-12-17)

This is the direction after the December rethink (three rounds of expert review: see "Why" at the end).
It replaces the gun shooter and the Hearth cart as the core. Those systems stay in the Unity project, parked.

## One line

First-person co-op roguelite: you are the last lamplighters of a drowned gaslamp city, relighting one
street a night while a living dark (the Tide) rolls in behind you and swallows every home you didn't save.
Your lantern is your weapon, your health and your territory.

## How it keeps the original vision

| Original ask (first conversation) | Where it lives now |
| --- | --- |
| FPS | First person. The lantern beam is the gun: aim it, burn enemies, shove them back. |
| Roguelite, replayability | Seeded procedural streets, permadeath run of 3 nights (probe) / 5–8 (full), draft 1 of 3 at dawn, lamp builds. |
| Tower defense / Orcs Must Die | Lamps you plant are your towers and traps. Each night ends in a stand at the beacon while the Murk attacks. |
| Clearing zones, expanding | Every street lamp you relight and every house you save stays lit: the route behind you becomes your territory. |
| Upgrading | Dawn draft: lantern mods, new lamp types, household perks. |
| Gaslamp steampunk, light vs dark | Unchanged. The concept art look: flat shapes, amber light, teal dark, light bands on the cobbles. |
| Co-op 1–4 | Solo-first design; co-op means more lights. Overlapping lights is the big co-op payoff. |

## The rules

**Light levels** (same four as before): Dark, Dim, Lit, Blazing. A point is Blazing where two or more
Lit sources overlap (your glow + a lamp, two lamps, two players), or inside a lamp's ring while your beam hits it.

**Your lantern**
- **Glow:** a ring of light around you. Inner part Lit, outer part Dim. Its radius is your **oil** (health).
  Getting hit costs oil and visibly shrinks the ring and dims the glass in your hand. Oil 0 = snuffed (run over in solo;
  a teammate can relight you in co-op). No health bar: the ring and the lantern prop are the health display.
- **Beam (hold primary):** a cone. Sears enemies in it (damage over time), slows them and pushes them back.
  Builds **heat**; overheating locks the beam briefly. Heat, not oil, so attacking never costs health.
- **Blazing burst:** an enemy that takes beam damage while standing in Blazing light takes a big crit and,
  if it dies, bursts in a white flash that damages nearby enemies. Overlap is the crescendo, not the only way to kill.

**Lamps (your towers).** You carry a few lamp posts (start 2). Plant one anywhere: a permanent Lit ring.
Enemies inside Lit light take more damage and don't regenerate; inside Blazing they burn. Snuffers can put lamps out.
Refill lamp charges at saved houses. Drafts add lamp types (arc lamp zaps, bell lamp lures, mirror post splits your beam, furnace lamp burns the ground).

**Street lamps.** Dead street lamps line the route. Hold interact to relight them (free). They are checkpoints and territory.

**Houses (the reason).** Each street has houses with dark windows. Hold interact at a door lantern to save the household:
instant reward (oil refill, +1 lamp charge) and the windows glow for the rest of the run. Houses still dark when the Tide reaches them
are lost: the Murk swallows them (score and the dawn draft care). Detouring to save a house versus staying ahead of the Tide is the core greed/safety choice.

**The Tide.** A wall of Murk advancing along the route from where you started, slowly speeding up. Inside it, unlit ground is deep Dark:
your oil drains, enemies spawn and regenerate, and planted lamps get snuffed unless they are in Blazing light. Lit street lamps slow it and push a pocket into it.

**The beacon stand.** The route ends at a beacon (night 3: the harbour lighthouse). Hold interact to start lighting it (about 30 s).
Waves come out of the dark from every side: plant lamps, burn, survive. Then dawn.

**Dawn.** Pick 1 of 3 upgrades. Saving more houses that night adds a 4th choice or rarer cards.

**Enemies (probe set)**
- **Wisp:** fast, fragile, drains oil on touch, shies away from the beam.
- **Gloam:** slow melee bruiser, regenerates in the dark, needs light to finish.
- **Snuffer:** ignores you, goes for lamps and unsaved houses, snuffs them.
- **Lamp-Eater (night 3 boss):** a big Murk thing that drinks lamps to grow; only Blazing light hurts its core.

## Probe

A playable **design probe** lives in `probe/web/` (Three.js, no build step). It exists to answer one question fast,
on any computer, without Unity: *is the solo route + Tide + lantern loop fun?* It is not the product; Unity stays the engine.
If the probe is fun, the rules port into the Unity project (see `docs/UNITY_PORT.md`).

**Gates (from the expert pre-mortems)**
1. Solo, 10 minutes: are you grinning? If not, stop and rethink, cheaply.
2. Can you tell how hurt you are with no HUD (ring + lantern only)? 3 of 3 right answers from a tester = pass.
3. Does the beam feel active (toggle: overlap-only kills vs beam sears + overlap finishes)?
4. Did saving a house change what you did mid-run?
5. Fun log: write down every moment you laughed or yelled.

## Why (the December rethink, short)

- Playtesters called the shooter "a shooter with points to hold"; light was an invisible multiplier and the guns were the generic part.
- The Hearth cart stacked an escort mission on a siege. The coach variant needed 3–4 testers just to learn if it was fun, plus moving-platform netcode.
- The pre-mortems all converged on one core: a walking route, a dark that chases you, the lantern as the weapon, and homes as the reason.
  Scores (overall /10): The Lamplighters 5.5 → 7 with an active beam; Last Coach Out 3.5 → 5.5; Light decides the gun 3.
- The weak point to watch: "only overlap kills" is passive. Hence the active beam with overlap as the finisher.
