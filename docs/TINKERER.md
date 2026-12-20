# The Tinkerer: 4th class (draft for review)

Status: **proposed, not built.** Chosen by the developer on 2026-12-20 from a four-analyst brainstorm
(trap design, alternatives, team gaps/balance, feel). Reports: scratch `class4/` (tinkerer, alternatives, systems, feel).

## Why this class
Co-op allows 4 players but there are only 3 classes, one per player, so a 4th player can't pick and the lobby can't start.

The three classes cover oil (Keeper), pushing out (Lamplighter) and fighting (Arc-wright). **Nobody owns keeping what's already built.**
That covers Snuffers cutting the chain, cut-off lamps burning out, and the walk back to fix them, which was the main playtest complaint. The boss
drinking lamps is part of the same gap. The Tinkerer is the class for that job. It also brings in traps from the original Orcs Must Die idea, kept as
**control, not damage**: someone's beam still does the killing, so a trap fort can't win the night.

**Fantasy:** a gaslamp tinker in a coat full of spring-iron, wire and brass valves. *Pin, splice and trick.*

**Look:** copper-red lantern (`#d9603b`; never teal, which is the Murk's colour). Silhouette: a backpack of coiled wire and a crank.
**Sounds:** ratchet clicks, a spring *thunk*, a steam hiss.

## Class card
> **The Tinkerer, the fixer.** Snap Trap. Spring Lamp.
> Repairs come cheap: relighting a lamp that was lit earlier tonight costs half and is 40% faster. Restoring an ember is free. Picks up its own lamps fast.

- **Bonus, "Handy":**
  - Relighting a lamp already lit tonight: 10 oil instead of 20, 40% faster.
  - Restoring an ember: free instead of 5 oil.
  - Picking up your own lamp: 0.6 s instead of 1.5 s, and allowed with Murk as close as 4 m (normally 8 m).
- **Start ability:** Snap Trap. **Base lamp:** Spring Lamp. **Rare lamp:** Tripwire Post.

## Abilities (3; start with Snap Trap, 2 slots, Q/F)
| Card | Tag | Level I / II / III | Level-3 twist |
|---|---|---|---|
| **Snap Trap** (start) | YOU | Throw a trap up to 10 m. The first Murk to step on it is **pinned** for 2 / 2.5 / 3 s (Gloams for half that) and takes 25 / 40 / 55 damage. Up to 2 / 3 / 3 traps out at once. Cooldown 14 / 12 / 10 s. | A Murk killed while pinned bursts like a Blazing kill |
| **Splice** | TEAM | Shoot a brass wire from a connected light to a cut-off one within 18 / 22 / 26 m. It **reconnects it for 15 / 20 / 25 s** (no light of its own, no Blazing, only lights already lit tonight). Cooldown 30 / 25 / 20 s. | The wire shocks Murk that cross it (20 damage, each Murk at most once every 2 s) |
| **Decoy Lamp** | TEAM | Throw a clockwork fake lamp. Snuffers within 20 m, and a surge whose target is within 25 m, go for it first. It takes 4 / 6 / 8 s to snuff, then bursts for 40 / 60 / 80 damage in a 5 m radius. Cooldown 40 / 35 / 30 s. | The burst also pins everything it hits for 2 s |

## Lamps
| Card | Tag | Level I / II / III | Level-3 twist |
|---|---|---|---|
| **Spring Lamp** (base) | YOU | Lit 4.8 m / Dim 6.0 m. When Murk enter its Lit ring, a steam puff shoves them 4 / 5 / 6 m out. Puffs every 4 / 3.2 / 2.5 s. No damage. | A Snuffer it puffs loses its snuff progress |
| **Tripwire Post** (rare) | YOU | Lit 3.0 m. A wire runs to your nearest lamp within 10 m. Murk that cross it are stunned for 1 s and take 20 / 30 / 40 damage (each Murk at most once every 3 s). | The wire counts as a Lit light: it links the chain |

## Passives (5)
| Card | Tag | Level I / II / III | Level-3 twist |
|---|---|---|---|
| **Brass Collars** | TEAM | Every lamp takes ×1.3 / 1.6 / 2.0 longer to snuff | Houses too |
| **Barbed Jaws** | TEAM | Pinned, tripped or stunned Murk take +30 / 50 / 70% damage from everyone | Pins last twice as long on Snuffers |
| **Linesman's Map** | TEAM | Cut-off lamps show their burn-out timer on everyone's map. Surge warning +2 / 3 / 4 s | The Snuffers' next target is marked on the map |
| **Spare Springs** | YOU | +1 / +1 / +2 traps out at once; trap and decoy cooldowns −15 / 25 / 35% | none |
| **Salvage** (rare) | YOU | A lamp of yours that burns out returns its charge to you. Picking up your own lamp refunds 10 / 15 / 20 oil | A lamp you pick up leaves a free Snap Trap where it stood |

## Rules for traps
- **Traps only work in connected Lit light.** In Dim, in the dark or once cut off, a trap goes cold grey and does nothing. In Blazing light it's overclocked: pins last 50% longer.
  So when a Snuffer cuts the chain, your traps die too. A Lamplighter's Flare arms a trap out in the dark for a while.
- **Caps:** at most 4 traps, 1 decoy and the Tripwire wires out at once. Traps expire after 90 s.
- **No new currency.** Cooldowns and caps limit everything; lamps still use lamp charges. (Brass as a currency belongs to the campaign city, if anywhere.)
- **Combined snuff slowdown is capped at ×2.5** (Brass Collars + Spring Lamp + Ward Coils etc.), so Snuffers can't be ignored.
- **Boss:** traps don't pin the Lamp-Eater. When it lunges at a lamp it goes for a Decoy first, which wastes the lunge (no drink, no heal).
- **Mend stays with the Keeper** for now. If playtests show two classes both doing repairs, move Mend to the Tinkerer.

## Co-op synergies
- **Arc-wright:** pin a Gloam, then Overcharge with Barbed Jaws on top. Pins in Blazing light plus Chain Flash give big chain kills.
- **Lamplighter:** a Bell pulls a pack onto your traps. Flares arm traps deep in the dark. They plant ahead while you pull lamps back from behind.
- **Keeper:** Sanctuary behind a Spring Lamp makes a corner you can hold at the beacon. A Decoy pulls the Snuffer off the house the Keeper is saving.
- **Solo:** traps behind you while relighting; Splice saves walking back; Barbed Jaws boosts your own beam. **Risk:** slow kills at the stand and the boss. Check night-3 wins.

## Changes needed for any 4th class
1. **Lobby:** a 4th class card; `DATA.classOrder` gets `tinkerer`; `run.js` uses `% classOrder.length` instead of `% 3`.
2. **"Any" cards:** there's only one (`wide_glass`), and only one player can own it. Add about 3 more, or let several players own YOU-tagged "any" cards.
3. **Ember bar at 4 players:** the bar needs about ×2 the embers, but a district drops a fixed number. Measure picks per player and tune `bar.perPlayer` (try 0.25–0.3).
4. **Murk at 4 players:** `coop.scalePerExtraPlayer` 0.6 means ×2.8 Murk. If 4-player surges wipe teams, lower it to about 0.5.

## Build estimate
About 2–3 days plus balance runs:
- **Traps, decoy, Splice:** follow the existing flare and sanctuary patterns (`abilities.js`, net channel).
- **Pinned enemy state:** in `enemies.js`.
- **Decoy targeting:** hooks in `surge.js`, the Snuffer seek and the Lamp-Eater `lampTell`.
- **Two lamps:** new branches in `lamps.js`, next to the arc and furnace lamps.
- **Data, UI and docs:** 10 cards, guide lines, a lobby slot, the All Cards list, the README, a changelog entry.
- **Net sync:** a small `traps` list (about 6 entries) plus a `pinned` state. Cost is negligible.

## Numbers most likely to need tuning
- Splice duration and range.
- Snap Trap pin time and cap.
- The repair discount (10 oil) against the oil economy.

## Future class options (not now)
- **Linkman:** holds the line in person. Stand Fast plants a pole and turns you into a lit lamp in the chain. Hook zips you across a gap or drags a Murk.
  This was the strongest "feel" pitch, and Hook could also become a Tinkerer card later.
- **Lensgrinder:** makes Blazing on purpose (focus lens, beams through lamp cores, a line of light that links). Strong at the boss.
- **Gloamwalker:** lives in the dark. No oil drain there; a Gloam meter instead, spent to make brief patches of light deep in the Murk. Very distinctive; bends "dark = bad".
- **Wayfinder:** scout (spyglass, team waypoints, zip line). Cheapest to build, but risks being just map pings.
- **Herald:** controls when surges come (call one early but smaller, a decoy beacon, a foghorn).
- **Horologist:** time (a bubble that stops Murk, rewind a lamp snuffed in the last 15 s).
