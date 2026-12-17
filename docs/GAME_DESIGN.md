# Lumenfall — Game Design Document

> **Direction change (2026-12-17):** the core is now **The Lamplighters** — see `docs/LAMPLIGHTERS.md` (rules), `probe/web/` (playable browser probe) and `docs/UNITY_PORT.md` (how it comes back into Unity). The guns, territory siege and Hearth cart below are parked, not deleted.

*Last updated: 2026-12-08. This file is the up-to-date copy. The Claude doc was last updated on 2026-12-06.*

## Overview

Lumenfall is a gaslamp-steampunk co-op first-person roguelite for 1–4 players. You push back a living black smog, claim districts with arc-lamp beacons, and defend everything you own with clockwork traps and steam-powered guns each night. "Lumenfall" is the working title. Other games already use it, including roguelites on Steam, so the final name is decided later, before any store page.

**Setting:** Lumenport was a Victorian industrial harbor city powered by the great Aether Engine. When the Engine cracked, the **Murk** poured out: a living smog that swallowed the streets and twisted the people and machines inside it. You are lamplighters of the last Guild, engineers who relight the city district by district. The tone is gaslamp horror: fog, soot and dread in the dark, and warm brass and hissing gaslight inside the zones you hold.

**Pillars**

1. **Light is power.** Light is a mechanic, not decoration: it weakens enemies, powers traps and defines where you are safe.
2. **Greed versus safety.** More territory means more income and power, but also more to defend. Losing ground is always possible.
3. **Builds that click.** Weapons, lantern mods and clockwork traps combine into synergies you discover and chase across runs.
4. **Better together.** Co-op roles and shared territory make splitting up a real decision.

**Target:** PC (Steam) first, $20–25, aimed at players of Orcs Must Die, Deep Rock Galactic, Risk of Rain 2 and Hunt: Showdown.

**Comparables**

| Game | What we take | How we differ |
| --- | --- | --- |
| Orcs Must Die 3 | Trap placement, first-person defense, co-op | Many districts at once; procedural roguelite runs |
| Deep Rock Galactic | Co-op first-person, class roles, dark spaces lit by players | Territory defense, not mining missions |
| Risk of Rain 2 | Stacking item builds, runs that escalate | Builds include traps and territory |
| Creeper World | A creeping enemy that reclaims ground | First-person, action-driven |
| Dishonored, Bloodborne, Hunt: Showdown | Gaslamp tone, Victorian industrial horror | Co-op defense roguelite, not stealth or soulslike |
| Torch of Shadows, Beaconfall | Same light-vs-dark theme | Those are fantasy and top-down or strategy; ours is a steampunk co-op shooter |

## The Hearth cart (core hook, 2026-12-12)

Playtests said the game felt like "a shooter with points to hold." The answer is to make the base move. **The Hearth is a wagon hauled by two clockwork horses**, brass and iron with furnaces glowing in their chests, carrying the Guild's great arc lamp through the dark district. A run is a journey, not a siege.

**The loop**

1. **Scout ahead:** the next beacon on the road is overgrown by a Murk Nest. Clear it.
2. **Relight it:** raise the arc beacon. Its zone and sockets become yours, and the road to it is open.
3. **Roll on:** the horses haul the Hearth to the new beacon. This is the vulnerable stretch: an escort through the dark, lighting the street as it goes.
4. **Hold the chain:** the Murk attacks the Hearth *and* every beacon behind it. Build defenses before pushing on.

**What keeps it moving.** The Hearth's boiler burns down over time and refuels at each new beacon it reaches. When it runs dry the Hearth's light shrinks. Stalling costs light; rushing costs defenses. Expanding too fast spreads the team too thin.

**The chain behind is the supply line.** If a beacon you've passed falls, the horses slow to half speed until it is relit. Losing ground behind you hurts the push ahead, so splitting up is a real decision.

**The driver's seat (optional).** The horses know the road and plod along on their own. A player can climb up (E at the Hearth) to drive: W to gallop (faster, burns double fuel), S to rein in and wait, Space or E to jump down. The driver aims the Hearth's searchlight, a long, wide version of the lantern beam that costs no pressure. Solo works: the seat is a choice, not a job.

**Planned next:** the Murk targets the horses (a wounded horse slows the cart until repaired); horses spook in deep dark; forks in the road where you choose the next beacon; a final destination per district (the harbor Lighthouse for the Drowned Docks). The rest of this document predates the cart: beacons, traps, enemies and upgrades all still apply, with the Hearth now on the move.

**One game, not modes (decided 2026-12-12).** The cart is the whole game, not one mode among several. It is the hook and the pitch; a fixed-point defense mode would keep the version playtesters called generic, and every extra mode multiplies balancing, level design and testing. Variety comes from inside the cart idea: different roads per district (forks, a short dangerous road vs. a long safe one, a barge stretch on the canal), run modifiers (Murk Pacts such as "the boiler burns twice as fast"), an endless road for daily runs, and a last stand at each district's destination against its boss. Revisit only if playtests say the cart itself is a chore; if runs feel samey, add road variety first.

**Graybox (built 2026-12-12):** the Hearth is a cart with two box horses that follows a fixed road through the Drowned Docks: plaza, Warehouse Row, Fish Market, Chandlery, then over the west canal bridge to Canal Quay. It rolls to the next beacon as soon as that beacon is relit. Numbers live on the `HearthCart` component (speed, gallop, boiler, supply-line penalty).

## Core loop

A run is about 8 nights and lasts 45–60 minutes. Each night has four phases, and each phase uses a different skill: exploring, assaulting, defending and planning.

```mermaid
flowchart LR
    Dusk["<b>Dusk</b><br/>Explore the fog<br/>Loot aether, relics<br/>Find Murk Nests"]
    Claim["<b>Claim</b><br/>Clear a nest<br/>Plant a beacon<br/>The zone is now yours"]
    Night["<b>Night</b><br/>Waves hit every<br/>beacon you own<br/>Lose one, lose ground"]
    Dawn["<b>Dawn</b><br/>Beacons pay aether<br/>Pick 1 of 3 upgrades<br/>Build and upgrade traps"]
    Final["<b>Final night</b><br/>The biome boss leads<br/>an attack on the Hearth<br/>Win or lose, earn Embers"]
    Hub["<b>Lighthouse hub</b><br/>Spend Embers<br/>Unlock weapons, traps<br/>Pick class and Pacts"]
    Dusk --> Claim --> Night --> Dawn
    Dawn -- "next night, about 8 per run" --> Dusk
    Night -- "after the last night" --> Final
    Final -- "run ends" --> Hub
    Hub -- "new run" --> Dusk
    style Night stroke-width:3px
```

| Phase | Length | Player goal | Main tension |
| --- | --- | --- | --- |
| Dusk | 2–3 min, a timer | Gather aether, scout nests | How far to push before night falls |
| Claim | 1–3 min per nest | Take and light a new zone | Each new arc beacon is one more to defend |
| Night | 3–5 min | Keep every beacon alive | Where to stand, which zone to let take damage |
| Dawn | Untimed | Choose upgrades, build traps | Build for the next night or the final boss |

Nights escalate. More enemy types arrive, Murk Tides start around night 4, and elites appear around night 6. The final night is a boss fight while waves keep attacking everything you own.

## Light system

Every point in the world is lit or dark, and that one fact drives combat, traps and safety. The game keeps a light field built from arc beacons, gas lamps, lanterns, flares and fire. Any system can ask how lit a point is, on a 0–3 scale.

| Light level | Source | Effect on enemies | Effect on players and traps |
| --- | --- | --- | --- |
| 0 Dark | Raw smog | +50% damage, regenerate, can't be seen until close | Traps stall (smog clogs the gears); lantern pressure drops faster |
| 1 Dim | Lantern edge, embers, flares | Normal | Traps work at 50% |
| 2 Lit | Lantern core, beacon radius, gas lamps | Take +25% damage, no regen | Traps work fully |
| 3 Blazing | Beacon core, vented lantern, fire | Take +50% damage, small enemies flee | Traps are overcharged; players regenerate |

**The lantern** is a brass, pressure-fed aether lamp held in the off hand at all times. A gauge on its side shows pressure, which works as fuel.

- **Glow:** A passive radius of light around you. Pressure slowly drops outside beacon light and recharges inside it.
- **Arc beam (hold right mouse):** A focused cone that burns pressure. It sears enemies, staggers them, and burns away Murk growth. It can also overcharge a trap it hits for a few seconds.
- **Vent (tap):** Dumps the lantern's pressure in a scalding burst of steam and light that knocks back everything close. This is your panic button.
- **Flare canister (Q):** A thrown magnesium flare with limited charges. Use it to light a dark lane for your traps or to mark targets for teammates.

**The Murk** is a visible force: living black smog with oily tendrils. It seeps into unlit streets during the night, clogs build sockets with soot growth, and spawns weak enemies until you burn it away. This is the main source of tension: you always want more light than you can afford.

## Territory and beacons

Territory is your score, your income and your liability. Each arc beacon you own pays out every dawn and must be defended every night.

**The map:** Each run is one district of Lumenport, about 400 × 400 m, split into 12–16 zones: streets, canals, rooftops, factory floors. Zone layouts come from a pool of hand-built modules that are shuffled and connected per seed. That keeps the level design good while making each run different. You start at the **Hearth Engine**, a Guild steam engine powering your first beacon. If it falls, the run is lost.

**Murk Nests** are smog-choked knots of fused machinery and flesh in dark zones. To claim one:

1. **Assault:** Clear its defenders and destroy the nest heart in a short, intense first-person fight lasting 1–3 min.
2. **Raise:** Spend aether to bolt an arc beacon together on the spot. The arc lamp strikes, the smog pulls back and the zone's **sockets** become yours. Sockets are fixed trap and barricade mounts placed by the level designer at chokepoints.
3. **Salvage:** Some nests have swallowed old city machinery. Purge it with your arc beam and it becomes a free trap for this run. This is the "claim the enemy's stuff" idea from Siegebreaker.

**Beacon types:** You choose the type when you raise it.

| Beacon | Bonus | Cost |
| --- | --- | --- |
| Gas Main | +aether every dawn | Low |
| Watchtower | Larger light radius, reveals nests | Medium |
| Workshop | Trap discounts and upgrades in this zone | Medium |
| Chapel | Extra upgrade choice at dawn | High |

**Losing ground:** Enemies that reach a beacon wreck it. At 0 health its arc sputters out, the zone goes dark and the Murk rolls back in. Its traps stall, and you can reclaim it later at a higher cost.

**Cable lines:** Beacons are linked by power cables strung between them. Players clip on with a hook and **zip** along a line between beacons in a few seconds. This makes defending several zones possible, and cutting cables becomes something enemies try to do.

## Combat

You fight with a weapon in your main hand, the lantern in your off hand and traps in the world. Every fight should use all three. The feel target is fast, weighty and mechanical: every gun hisses, clanks and vents steam. Think Doom Eternal's movement, toned down for co-op.

**Movement:** Sprint, slide and mantle, plus a steam-boost double-jump unlocked in the hub. Cable lines handle travel between zones.

**Weapons:** You carry two, found or bought during the run. Each has two upgrade paths.

| Weapon | Role | Light interaction |
| --- | --- | --- |
| Steam Repeater | Reliable mid-range rifle | Shots ignite tar |
| Blunderbuss | Close-range crowd control | Point-blank blasts throw a burst of sparks and light |
| Harpoon Crossbow | Precision, pierces, pins enemies | Bolts can carry flares |
| Furnace Thrower | Area denial | Leaves burning ground that counts as Blazing light |
| Pneumatic Hammer | Melee, stagger | Each strike vents a pulse of light |
| Arc Lance | Late unlock, charged lightning beam | Arcs jump between lit enemies |

**Traps** are clockwork and steam machines mounted on sockets in your territory, and they cost aether. You can carry up to 6 trap types per run; you start with 3 and find or unlock more.

| Trap | Mount | Notes |
| --- | --- | --- |
| Gear Grinder | Floor | Cheap, the reliable baseline |
| Tar Slick | Floor | Slows; ignites into a fire field |
| Steam Vent | Wall | Scalds and pushes enemies back |
| Tesla Coil | Floor | Chains lightning between enemies; stronger in light |
| Arc Lamp | Wall | Blinding flash that stuns; recharges in light |
| Mirror Post | Floor | Brass mirrors that reflect lantern beams to new angles |
| Pendulum Blade | Ceiling | Clockwork blade, heavy damage in a lane |
| Piston Plate | Floor | Launches enemies, ideally into grinders or fire |
| Iron Barricade | Blocker | Reroutes paths; enemies attack it |
| Searchlight Turret | Wall | Slow, sweeping beam turret |

**Combo rules:** Traps and weapons share a small set of states: Burning, Tarred, Shocked, Stunned, Airborne and Seared (light). Interactions between states are where builds come from. For example, Tar Slick plus any fire turns into a fire field, and Piston Plate throws enemies into it.

## Enemies and bosses

The enemies are Lumenport itself, twisted by the Murk: its workers, its animals and its machines. Every enemy has a clear silhouette and one rule that makes you change what you do. Each one either counters a trap habit or attacks your territory in a different way.

| Enemy | Role | The rule it adds |
| --- | --- | --- |
| Soot Wisp | Fodder swarm | Dies in Lit light; feeds on dark sockets |
| Gloam Hound | Fast flanker | Skips lanes by running through dark ground |
| Murk Husk | Tank: a possessed foundry worker in boiler armor | Shielded in darkness; light strips the shield |
| Snuffer | Saboteur | Targets lamps and cable lines, not players |
| Hush Widow | Caster | Smothers traps in an area; priority kill |
| Sewer Crawler | Burrower | Travels through the drains, ignores floor traps |
| Rusted Automaton | Armored elite: a corrupted city guard machine | Immune to stagger; weak to Tesla and arc damage |
| Lampeater | Elite | Absorbs light; grows stronger near beacons |
| Murk Tide | Event | A wall of smog drops a zone to Dark for 30 s |

**Nest guardians:** Each nest has a mini-boss variant with one modifier, such as Shielded, Splitting or Lightless.

**Bosses:** One per district, fought on the final night while waves keep coming.

- **The Hollow Keeper** (Drowned Docks): The harbor lighthouse keeper, fused with his dead lamp machinery by the Murk. He drags the great lens behind him and tries to snuff your Hearth Engine. Relight his lens against him to open weak points.
- Bosses for the Foundry and the Skyport are still to be designed.

**Night director:** An AI director scales waves with player count, how much territory you own, and how well you're doing. It sends enemies at weak or poorly lit beacons, so every zone gets tested.

## Upgrades and build synergies

Each dawn, every player picks 1 of 3 upgrades, and the run's build grows from those picks. Upgrades are personal, while trap upgrades apply to the whole team. They are presented as Guild schematics and salvaged parts.

**Upgrade categories**

| Category | Examples |
| --- | --- |
| Lantern mods | Beam splits into 3 · Glow radius +40% · Seared enemies explode · Vent recharges twice as fast |
| Weapon mods | Shots ricochet toward lit enemies · Reload in light is instant · Overpressure rounds |
| Trap synergies | Tar Slick fires spread to adjacent sockets · Tesla Coils arc through Mirror Posts |
| Beacon perks | Beacons heal players in Blazing light · +1 socket per beacon |
| Relics (rare) | Run-defining effects, e.g. "Your boiler heart: you are a light source, and traps near you are always overcharged." |

**Rarity:** Common, Rare, Radiant. Chapel beacons and elite kills raise the odds of better rarity.

**Example builds**

- **Furnace:** Tar Slick, Furnace Thrower, and the "burning enemies emit light" relic. The whole district turns into a firestorm.
- **Galvanist:** Tesla Coils, Mirror Posts and the Arc Lance. Lightning bounces through a dozen enemies.
- **Warden:** Iron Barricades, Steam Vents, and the Watchtower beacon perk. A slow, controlling build that holds many zones at once.

**Aether** is the run currency, carried in glowing canisters. You earn it from kills, nests and beacon income, and spend it on beacons, traps, trap upgrades and shops.

## Meta progression

Between runs, players return to the **Guild Lighthouse**, the last lit tower on Lumenport's harbor. Players physically rebuild and expand it over many runs. It turns each run's rewards into lasting unlocks without making runs trivial. Progression adds options, not raw stats.

**Currency:** **Embers**, earned per run from nights survived, nests claimed and bosses killed. You keep a share even when you lose.

**Lighthouse rooms**, each unlocked and upgraded with Embers:

| Room | Unlocks |
| --- | --- |
| Armory | New weapons added to the run pool; weapon finishes (brass, gunmetal, bone) |
| Workshop | New trap types; starting trap loadout choices |
| Lamp Room | Lantern mods in the pool; lantern variants |
| Chart Room | New districts; seeded and daily runs |
| Barracks | Lamplighter classes |
| Pact Vault | Difficulty modifiers |

**Classes:** Each has a passive and a unique lantern.

- **Stoker:** Tank. Its furnace lantern projects a shield of heat.
- **Machinist:** Trap specialist. Traps cost less and can be unbolted and moved.
- **Lookout:** Fast. Its searchlight lantern reveals and marks targets.
- **Chaplain:** Support. Its censer lantern heals teammates in its light.

**Murk Pacts:** Opt-in difficulty modifiers such as "Beacons have half health" or "Nests fight back." Each one raises Ember rewards and stacks for long-term mastery, similar to Hades' Heat system.

**Guild Codex:** Every enemy, trap and relic you discover is recorded in the Guild's journals, with lore about how Lumenport fell. Collecting the full set is a goal in itself.

**Daily runs:** A daily seeded run with a leaderboard.

## Co-op design

The game supports 1–4 players in online co-op, and solo is the same game with scaling. Co-op is built in from the first prototype, not added later.

**What makes co-op interesting here**

- **Splitting up is a real decision.** Several beacons get attacked at once, so the team has to choose who holds which zone. Cable lines let a player zip across to help.
- **Light stacks.** Two lanterns together reach Blazing. Groups are stronger, but a split team covers more ground.
- **Shared territory, personal builds.** Aether and beacons are shared. Upgrades and weapons are personal, and class roles complement each other.
- **Revives happen in light.** A downed player revives fast in a lit zone and slowly in the dark. Downed players can still aim their lantern.

**Scaling:** Enemy count and health scale per player. The night director also targets more beacons at once as the team grows.

**Solo:** One player gets a Lamp Drone, a small clockwork companion. It carries a gas lamp, can be told to guard a beacon, and slows the Murk there.

**Session flow:** The host's Guild Lighthouse is the lobby, and guests keep their own meta progress. Drop-in is allowed between nights, and a player who leaves can be replaced at the next dawn.

**Networking (technical):** Host-authoritative, listen-server model through Steam relay, so no dedicated servers to pay for. Players run client-side prediction for movement and shooting. Enemies and traps are simulated on the host.

## Art and audio direction

The art direction is gaslamp horror: a stylized Victorian industrial city drowned in living smog, where your light is the only warmth. It should feel dreadful in the dark and like coming home inside your own light. The look must read clearly at a glance and be achievable without a big art team.

**Visual rules**

- **Two worlds on every screen:** Warm sodium-amber gaslight, polished brass and copper inside your zones. Outside them, soot-black smog with a sickly green-teal undertone. Every screen should show where the light ends.
- **Stylized, not realistic:** Slightly exaggerated proportions, painterly textures and bold silhouettes, in the spirit of Dishonored. This hides the limits of a small team and ages well.
- **Victorian industrial detail:** Cobblestones, wrought iron, riveted boilers, pipes, gauges, chimneys, canals and gantries. Every gadget visibly works: pistons move, gears turn, steam vents.
- **The Murk is a character:** Oily black smog with tendrils that crawl over surfaces, rendered with volumetric fog, particles and a stylized shader. Things inside it are half seen.
- **Readable enemies:** Soot-dark bodies with glowing ember or teal weak points; each type has a clear silhouette and color accent.

**Concept art (2026-12-08)**

![Night fight concept: first-person co-op fight around a gas lamp](art/night-fight-concept.webp)

A candidate look: flat, graphic shapes and bold silhouettes, amber light against teal smog. It is simpler to build than painterly textures and reads clearly at a glance. Ideas from it to bring into the game:

- **Light rings drawn on the ground.** Dashed amber circles show exactly where Lit and Dim end, so players can read the light without the HUD.
- **Teammates on the HUD.** Each teammate's name and health in a corner.
- **Landmarks on the skyline.** The Guild Lighthouse visible over the district ties the run to the hub.
- **Differs from the current design:** the art shows lantern fuel (the game calls it pressure), ammo counts (guns have none yet) and Q / E for traps (the game uses 1 / 2). Decide per item whether the game or the art changes.

**Districts (planned)**

1. **Drowned Docks:** Flooded wharves, cranes, warehouses and the ruined harbor lighthouse. This is the vertical-slice district.
2. **The Foundry:** Furnaces, conveyor belts, molten channels and the cracked Aether Engine.
3. **The Skyport:** An airship graveyard on rooftops and mooring towers, fought at height.

**Art pipeline:** Buy a cohesive Victorian or industrial asset pack, kitbash it in Blender, and add custom hero assets (lanterns, beacons, traps, bosses). We can commission or AI-assist the hero assets and clean them up by hand. All lighting, fog and VFX are done in-engine.

**Audio**

- **Music:** Sparse cello, music box and distant church bells by day, rising to industrial percussion (hammers, pistons) and strings at night. Layers are added as more beacons come under attack.
- **SFX:** Hissing gas lamps, ratcheting clockwork, satisfying trap hits, heavy steam-powered guns, and a lantern whose pressure valve whines as it runs low.
- **The Murk's sound:** A muffled choir heard through the smog that grows louder in darkness, used as an audio cue for danger.
- **Sources:** Sonniss GDC bundles (free), licensed music, and a freelance composer later.

## Tech and tools

The engine is Unity 6 (decided 2026-12-06), chosen mainly for co-op. Its networking libraries, Steam integration and asset store are the most proven for a small team building an online co-op shooter. Setup steps are in `docs/SETUP.md`.

| Area | Choice | Why |
| --- | --- | --- |
| Engine | Unity 6 (URP) | Mature, sells well on Steam, big asset store; URP gives stylized lighting and good performance |
| Networking | Netcode for GameObjects, Steam relay transport | Host-authoritative co-op without dedicated servers |
| Steam | Steamworks.NET or Facepunch.Steamworks | Lobbies, achievements, cloud saves |
| Data | ScriptableObjects for weapons, traps, enemies, upgrades and waves | Content and balancing without code changes |
| AI | NavMesh + a simple state machine; flow fields for large hordes | Large wave counts stay cheap |
| Version control | Git + Git LFS on GitHub | Standard; works with Claude |
| CI | GitHub Actions with GameCI | Automatic builds and tests on each commit |

**How Claude works on it**

- **Unity MCP** (the free MCP for Unity; Unity's official AI package is the alternative) runs on your PC while the editor is open. It lets Claude create scenes and prefabs, enter play mode and read the console.
- **Cloud session:** Claude writes C# scripts, data and tests here and pushes them to GitHub. CI builds the game.
- **Blender MCP** (optional): Claude edits and exports models.
- **You:** Playtest, give feedback on feel, buy assets and make design calls.

**Code architecture:** Systems are small, data-driven services: `LightField`, `BeaconNetwork`, `WaveDirector`, `TrapSystem`, `UpgradeDraft`, `RunState` and `MetaSave`. Gameplay code is written network-aware from day one.

## Scope and roadmap

The next milestone is a graybox feel prototype with 2-player co-op. Its only job is to prove that fighting with light and traps is fun. No content or art gets built at scale before that gate.

```mermaid
flowchart TD
    P1["<b>1. Design and setup</b><br/>This design doc, lock the engine, set up GitHub, the Unity MCP and the asset pipeline"]
    P2["<b>2. Feel prototype (graybox)</b><br/>Movement, lantern and light field, 1 gun, 2 traps, 2 enemies, 1 beacon, 2-player online co-op"]
    G1{"Gate: is fighting with light and traps fun in co-op?<br/>If not, iterate here."}
    P3["<b>3. Vertical slice</b><br/>Drowned Docks with real gaslamp art, 3 nights and a boss, 3 weapons, 5 traps, 4 enemies, upgrades, basic hub"]
    G2{"Gate: outside playtesters ask to play again"}
    P4["<b>4. Steam page and demo</b><br/>Store page, trailer, wishlists, a public demo during a Steam Next Fest"]
    G3{"Gate: wishlists and demo feedback justify full production"}
    P5["<b>5. Early Access, then 1.0</b><br/>3 biomes, 4 classes, 3 bosses, Murk Pacts, daily runs, updates shaped by players"]
    P1 --> P2 --> G1 --> P3 --> G2 --> P4 --> G3 --> P5
    style G1 stroke-width:3px
```

**Status (2026-12-12):** First playtests with friends: the idea works but felt like "a shooter with points to hold." The new core hook is the horse-drawn Hearth cart (see "The Hearth cart"), built as a graybox for the next round of playtests.

**Earlier status (2026-12-08):** Phase 2 is built and goes beyond its plan: territory with Murk Nests and claimable beacons, light blocked by walls, two guns, two traps, two enemies, the Dawn upgrade draft, and online co-op with join codes. We are at the first gate: playtesting with friends, who report through the in-game Send feedback button. No new content until the feedback answers the gate's question.

The phases have no dates yet. They depend on how much time you can put in each week.

**Open questions**

- [x] Lock the engine: Unity 6.
- [ ] Hub: keep the Guild Lighthouse, or make it a walking steam engine you rebuild (the Colossus idea)? Leaning Lighthouse: it fits the concept art.
- [ ] Budget for art packs, a Unity subscription and tools.
- [ ] Hours per week available for playtesting and editor work.
- [ ] Final name: later, before the store page. "Lumenfall" is the working title; other games use it, including roguelites on Steam.
- [ ] Run length: is 45–60 minutes right, or should it be shorter for co-op sessions?
