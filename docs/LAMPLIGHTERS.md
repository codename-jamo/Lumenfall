# The Lamplighters (direction, updated 2026-12-17)

This is the direction after the December rethink (three rounds of expert review: see "Why" at the end).
It replaces the gun shooter and the Hearth cart as the core. Those systems stay in the Unity project, parked.

**Current core: Reclaim.** The Murk already owns the city. You venture out from the last lit Hearth into the dark,
relighting the district lamp by lamp and holding what you take back. (Probe v1–v4 tested an earlier "street + chasing Tide"
version; the developer found it too linear. See "History" at the end.)

## One line

First-person co-op roguelite: you are the last lamplighters of a drowned gaslamp city. The Murk has taken everything but your Hearth.
Each night you push your light out into the dark, street by street, and hold the line while the Murk surges back.
Your lantern is your weapon, your health and your supply line.

## How it keeps the original vision

| Original ask (first conversation) | Where it lives now |
| --- | --- |
| FPS | First person. The lantern beam is the gun: aim it, burn enemies, shove them back. |
| Clearing zones, expanding | The whole district starts dark. Every lamp you light takes ground back; the map visibly turns from teal to amber. |
| Tower defense / Orcs Must Die | Planted lamps, and later traps on sockets, powered by your chain of light. Murk surges attack your frontier. |
| Roguelite, replayability | Seeded districts, permadeath run of 3 nights (probe) / 5–8 (full), dawn draft, the Ledger, Murk Pacts, daily district. |
| Upgrading | Dawn draft: lantern mods, lamp types, traps (later), household perks. |
| Classes (later ask) | Planned: each class is a different lantern plus one trick (see "Planned"). |
| Gaslamp steampunk, light vs dark, co-op 1–4 | Unchanged. Co-op means more lights and roles. |

## The rules (Reclaim core)

**The district.** Each night is a seeded district: a small grid of streets and alleys (about 6×6 blocks), all dark.
The **Hearth** sits at one edge: lit, safe, the root of your light. The night's **great beacon** sits deep in the dark on the far side.
Dead street lamps line the streets; houses with dark windows stand on every block.

**Light levels** (unchanged): Dark, Dim, Lit, Blazing. Blazing = Lit light from two or more different owners overlapping
(your glow + a lamp, two lamps, two players, a lamp's ring + your beam). Your own glow + your own beam is not Blazing.

**The chain of light (the big new rule).** Light sources form a network. A lamp is **connected** if its light touches
the Hearth's light or another connected source's light (rings overlap or touch). Connected lamps burn steadily.
A lamp that gets **cut off** (a link in the chain is snuffed) gutters: it shrinks and dies after a short time unless you reconnect it
(relight the broken link or plant a lamp to bridge the gap). Saved houses are sources too. Draw the chain so players can read it
(e.g. faint amber dashes linking connected sources on the ground; cut-off lamps flicker teal).

**Your lantern**
- **Oil is health and your leash.** Your oil slowly drains while you stand in the dark (outside any connected light),
  and refills inside your connected light. Getting hit costs oil. The ring around you is your oil. No health bar.
- **Beam (hold primary):** a cone that sears (damage over time), slows and shoves. Builds heat; overheating locks it briefly.
- **Blazing burst:** beam kills in Blazing light burst and chain.

**Taking ground back.**
- **Street lamps:** hold interact to relight. Free. A relit street lamp joins the chain if it touches it; if not, it starts
  cut off and gutters (so you relight outward from your light, not randomly).
- **Planted lamps:** you carry a few (start 2–3). Plant one to bridge gaps or to make a stronghold. They are your towers.
- **Houses:** people lost in the dark. Hold interact at the door lantern to bring them home: full oil, +1 lamp, and the
  house becomes a strong light source in your chain. Houses saved per night decide the dawn offer (2 cards, 3 at 40%, 4 at 80%).
- **Reclaimed ground** is shown on the district map strip / minimap: dark teal blocks turn amber as they fall inside your connected light.

**The Murk fights back.**
- **Roaming Murk** lurk in the dark and get more numerous the further you are from the Hearth.
- **Surges** every few minutes: a wave rolls out of the dark toward your frontier (the connected lamps furthest from the Hearth),
  announced a few seconds early (sound + direction marker + a teal swell on the horizon). Surges snuff lamps they overwhelm.
  You choose: push deeper or go back and hold the line.
- **Snuffers** go for links in your chain (the lamp whose loss would cut off the most), shown with a tether.

**The beacon.** Reach the great beacon and hold interact to light it (about 30 s) while a final surge comes from every side.
It must be **connected** to finish lighting (it can start cut off, but the bar only fills while it's linked), so you have to
bring your chain all the way there. Lit beacon = district reclaimed = dawn.

**Dawn.** Pick a card. Night 3's district ends at the harbour lighthouse with the Lamp-Eater.

**Enemies (probe set):** Wisp (fast, drains oil, lunges), Gloam (slow bruiser, telegraphed swipe arc), Snuffer (hunts links),
Lamp-Eater (night 3 boss, only Blazing hurts its core).

**Clarity rules (from the first friend playtest, see `PLAYTEST_NOTES.md`).** Every new thing is taught the first time it appears,
in plain words, in the world. Every verb is visible from the start. Cards show real now → after numbers. The pause screen is a field guide.

## Next: v8 part 2 (agreed 19 Dec, card list to be reviewed by the developer before building)
Background: docs/REVIEW_2026-12-19.md. Part 1 (oil economy, stations, darkness, readable oil) is live.
- **Upgrade bar (Vampire Survivors-style), filled by reclaiming, not kills.** One shared team bar. Lighting new ground, saving houses and beacon progress drop embers that drift a few metres into the dark; grabbing them fills the bar. Relights and kills give nothing. About 6 picks a run plus dawn (a tunable).
- **Personal, exclusive cards.** When the bar fills, the host deals each player 3 different cards at once; a taken card leaves the pool ("claimed by Lamplighter 2"). Every card is tagged YOU or TEAM. Re-picking levels a card (1-3). Pick with 1/2/3 while standing in connected light; never pause in co-op (solo may pause). About 20 cards that bend chain/light/oil rules, replacing the stat cards.
- **Ability cards** on two ability slots with cooldowns (e.g. Oil Flask, Flare, Shutter, Bell, Bridge Lamp).
- **Oil cards (the medic role):** Lifeline (your light refills nearby teammates), Oil Flask (pour oil into a teammate), Wellspring (stations refill more and recover faster), Ember Oil (embers also give a little oil).
- **Starting kits instead of fixed classes:** a small bonus plus a bias in which cards you're offered. Keeper (bigger tank; oil cards more likely and start a level higher), Lamplighter (extra lamp charge; chain cards), Arc-wright (stronger beam; combat cards).
- **Pick up your own planted lamps:** hold E ~1.5 s, not with Murk within ~8 m; pulling a lamp that holds the chain cuts it.
- Later: evolutions (two maxed cards combine), rerolls, banish.

## Planned (after the Reclaim core is fun)

**Traps, powered by the chain.** Built on sockets at chokepoints, only working while inside connected light. Paid with
**brass** (one currency: dropped by burned Murk, given by saved houses). Each trap has one plain sentence:
- Arc coil: zaps the nearest Murk.
- Steam vent: blasts Murk back down the street.
- Flash mine: a burst of Blazing light (sets up crits).
- Iron gate: closes a street so surges must go around.
- Gas main: a line of fire along a street.

**Classes: a different lantern plus one trick** (in the probe: starting loadouts; full versions with co-op in Unity):
- Lamplighter: wide glow; lamps cheaper and spread further. Pushes the line.
- Arc-wright: narrow, hard-hitting beam; arc coils stronger. Damage.
- Tinker: traps cheaper; repairs cut links fast. Defence.
- Warden (later): a shield of light; teammates inside take less damage. Co-op support.

Order: Reclaim core → brass + 4 traps on sockets → 3 classes. Each step gets played before the next is built.

## Probe

A playable **design probe** lives in `probe/web/` (Three.js, no build step). It exists to answer questions fast,
on any computer, without Unity. It is not the product; Unity stays the engine. If the probe is fun, the rules port into the
Unity project (see `docs/UNITY_PORT.md`, written for the earlier street version; the Tide becomes surges and the chain rule is new).

**Gates**
1. Solo, 10 minutes: are you grinning?
2. Can you tell how hurt you are with no HUD (ring + lantern only)?
3. Does pushing into the dark feel tense, and does taking ground back feel good (the map turning amber)?
4. Did a surge or a cut chain make you change plans?
5. Fun log: write down every moment you laughed or yelled.

## History

- **v1–v4 (2026-12-17): street + Tide.** One winding street per night; a wall of Murk (the Tide) followed you and swallowed houses you
  hadn't saved. Good: lantern combat, Blazing, light bands, houses as the reason, clarity pass. Developer verdict: "kind of like it,
  interesting", but too linear: the Tide was just a wall behind you. The developer proposed flipping it: the dark already owns the city,
  you venture out to take it back. That became Reclaim.

## Why (the December rethink, short)

- Playtesters called the shooter "a shooter with points to hold"; light was an invisible multiplier and the guns were the generic part.
- The Hearth cart stacked an escort mission on a siege. The coach variant needed 3–4 testers just to learn if it was fun.
- The pre-mortems converged on: the lantern as the weapon, a dark that pushes on you, and homes as the reason.
- Reclaim keeps those and answers "points to hold" with the chain rule: you defend lines through the city, and the line is also your supply.
