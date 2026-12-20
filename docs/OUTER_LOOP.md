# The Lamplighters: the bigger game loop (outer loop options)

*Design options, 20 Dec 2026. Docs only; nothing in the project was changed.*

## Developer's direction (20 Dec 2026)
- **City map is the spine (A), made bigger with B and C.** Wanted: a **walkable base** (the Hearth / guild) with things to upgrade that help you, **replacing the Ledger** with permanent upgrades (percentage bonuses are fine), plus ideas from C later.
- **Traps: one tool among several**, usable in different ways. Details TBD.
- **Losses costing map ground: undecided.** Lead's suggested default: a loss never erases districts you've won; it only stalls the frontier (and maybe a later "hard mode" adds creep).
- **Co-op: a shared city rebuilt as a group.** Technical note: with no game server, the shared city has to live somewhere: first in the host's browser save with a copyable "crew save code" others can import; a small online save service later if it gets published.
- **Goal: publishable** if it feels good and worth it. That means a quality bar, a real name, and testers beyond the two of us.
- **Update (same day): upgrades belong to a campaign, not forever.** A campaign = winning back one city. Between districts you're in the city/Hearth spending what you saved on upgrades that help for the rest of that campaign (they can be strong, incl. % bonuses). A new campaign starts a new city from scratch. Open: how long a campaign is, whether anything small carries over between campaigns (e.g. unlocked classes, cards, district types), and how a campaign is lost.
- **Campaign length: 6-8 districts**, as long as districts are genuinely different, not the same grid every time. Needs district archetypes with their own layouts, hazards, enemies and landmark/boss (e.g. docks with piers and tides, a market of winding lanes, a foundry with furnaces and gantries, hillside terraces with stairs, a cathedral quarter, a canal maze), not only a 6x6 grid with a plaza or canal.
- **Something small carries over between campaigns: yes** (e.g. new classes, cards or district types unlocked by finishing a city).
- Lead's caution: keep permanent % bonuses modest and capped, and make most base upgrades unlock options (traps, classes, district rewards, Hearth services), so runs don't just get easier over time (the replayability analyst's point).

## 1. Diagnosis

The run loop is good at one thing: a tense 30–45 minute push from the Hearth into the dark, ending in a reclaimed district and a beacon ignition. Cards, classes and the ember bar give each run its own build. What's missing is **a reason to come back tomorrow**. Right now a run ends, the city resets to black, and the only thing that carries over is the Ledger, a counter of households that unlocks flat stat perks (the Dec 17 review called it "flat perks with a hard end"). Nothing you build lasts. Nothing on the map remembers you. The two things the developer first asked for (Orcs Must Die-style trap defense, and "clear zones, upgrade, expand") only happen *inside* one night, so they never pile up into something you own. Good long-running roguelites give you at least one of three things between runs: **a place that grows** (Hades' House, Dome Keeper's dome), **a map you are slowly winning** (Against the Storm, Darkest Dungeon's estate), or **new options to master** (Slay the Spire unlocks and Ascension, Into the Breach squads). The Lamplighters has none of these yet.

---

## 2. Three options

### Option A: "The City Remembers" (a campaign map of districts)

**Fantasy:** Win back a whole drowned city, district by district, and watch it turn amber over weeks.

**How a session flows (first hour):**
- 0:00 Title → **city map**: about 12 districts around the Hearth (Docks, Canal Ward, Foundry, Old Market...). One is lit (yours); its neighbours glow faintly as choices.
- 0:02 Pick a neighbour. Each shows an archetype (canal, fog-heavy, Snuffer-heavy), one modifier ("stations hold half") and a reward ("unlocks Furnace Lamp", "+brass", "new trap blueprint"). Pick class.
- 0:04–0:40 The run: 3 nights inside that district (today's game). Night 3 ends at that district's landmark (lighthouse, foundry stack, bell tower) with its own boss.
- 0:40 Win: the district relights on the map for good, you get its reward, and its neighbours open. Lose: you keep the Ledger households, but the Murk creeps one step (a lit district at the edge starts flickering; lose there again and it falls).
- 0:45 Second run, or stop.

**Week by week:** Week 1, 3–4 districts lit, first trap blueprints, second class. Week 2, deeper districts (harder, new enemies), lit districts give starting perks ("Canal Ward lit: start with a Bell Lamp"). Week 3–4, the last district (the Aether Engine) opens; beating it rolls credits and turns on **Murk Pacts** (Hades heat) and a "city 2" with a new layout.

**What persists:** the city map (which districts are lit), unlocked cards/lamps/traps/classes, the Ledger, per-class challenges.

**Original vision:** "Clear zones, expand" becomes literal at two scales: the night (block by block) and the campaign (district by district). Traps arrive as **district rewards**: light the Foundry and arc coils join the card pool. "Upgrade" is unlocking options, not stats.

**Classes and cards:** unchanged in-run. Districts unlock new class cards and alternative lamps; a class mastery track ("win the Foundry as Keeper without planting on night 1") lives on the map screen.

**Co-op:** the **host's city** is the one you play. Guests earn unlocks and Ledger into their *own* save. Optional "crew city": the host can export a save code that friends paste in, so a regular group shares one map. Drop-in: between runs only (and between nights, as today).

**Replayability:** route choice (which neighbour), district archetypes, the threat of losing ground, unlock chase, Pacts after credits, a **daily district**.

**Scope: medium.** Biggest build items: (1) the city map screen and save, (2) 4–6 district archetypes that feel different (layout rules, landmark, boss), (3) unlock content (it needs enough cards/lamps/traps to hand out).

**Risks:** districts feel samey if archetypes are just reskins; "lose ground on death" can feel punishing to new players (make it slow and readable); content treadmill for one developer.

**Cheap prototype (1 build):** a flat SVG/canvas map screen between runs in the probe: 12 hexes, saved in `localStorage`. Each hex = a seed + one existing modifier (re-use Pacts) + a reward from the existing card list. Winning lights the hex. No new districts, no bosses. Test: do testers say "one more" to see the next hex light up?

---

### Option B: "The Guild Hearth" (a base you build and defend)

**Fantasy:** Your Hearth is a fortress you build up, Orcs Must Die-style, and expeditions into the dark feed it.

**How a session flows (first hour):**
- 0:00 Spawn **in the Hearth square**, a small, hand-made home district in first person. Workshops, a trap bench, the class wardrobe, a map table. Walk around; it's the lobby.
- 0:03 Map table: choose an expedition (a 3-night district run, today's game).
- 0:05–0:40 The run. Besides cards, you bring home **brass** (from Murk and houses), **rescued people** (saved houses send one survivor home) and the odd **blueprint**.
- 0:40 Back at the Hearth: survivors become workers who open rooms (Workshop: new traps; Lamp Room: lamp types; Infirmary: Keeper upgrades). Spend brass on traps for the **Hearth's sockets**.
- 0:45 Every 2–3 expeditions, a **Siege Night**: the Murk comes for the Hearth itself. Pure Orcs Must Die: fixed map you know, traps you built, waves through the streets you planned. Lose the siege and a room is damaged (repair with brass), never a game over.

**Week by week:** Week 1, Workshop and 3 traps, first siege. Week 2, more rooms, trap upgrades (Arc coil II), Hearth expands one street outward (new sockets, new lane for the Murk). Week 3+, the Hearth square grows into a lit quarter; harder expeditions drop rarer blueprints; sieges get bosses.

**What persists:** the Hearth layout, its rooms, traps on its sockets, brass bank, survivors, unlocks.

**Original vision:** this is the most direct return of **Orcs Must Die**: you plan kill corridors in a place you know by heart, and you upgrade and **expand** it over weeks. Traps can also be brought on expeditions as a limited loadout (pick 2 trap types you've built), so they reach the run too.

**Classes and cards:** classes unlock via rooms (Arc-wright needs the Forge). Cards stay run-only. Class lamps can be planted as permanent Hearth towers.

**Co-op:** the **host's Hearth** is the shared base for the session. Guests keep their own Hearth at home but earn brass and blueprints for both (host's base gets the build, the guest's save gets a share). Drop-in: in the hub at any time; into runs between nights.

**Replayability:** base building is its own long goal; siege nights test your layout; expedition choice by reward. Weaker than A on "different every time".

**Scope: large.** Biggest build items: (1) a walkable hub with rooms and menus in 3D, (2) a real trap system (placement, upgrades, 4–6 traps, Murk pathing through lanes), (3) a second game mode (siege night) to design and balance alongside the run.

**Risks:** two games in one (the producer already warned about modes, Dec 12); hub menus are slow to build and dull to test; the siege could outshine the core run or feel bolted on; base saves plus co-op ownership get fiddly.

**Cheap prototype (2 builds):** Build 1: brass + 3 traps on sockets *inside* the normal run (already planned next on the roadmap). Build 2: a "siege night" that reuses night 1's seed every time, with a brass bank and socket layout saved in `localStorage`. Skip the walkable hub (a menu is fine). Test: do people enjoy planning the same streets again, or ask for new ones?

---

### Option C: "The Long Night" (one big city, one season at a time)

**Fantasy:** Each campaign is one long night over one big city. What you light stays lit until dawn, and the dark keeps clawing it back.

This is Against the Storm's "cycle" idea crossed with Creeper World. Instead of resetting every run, the crew plays **one large seeded city over many sessions**. Each session is a **sortie** (~25–35 min) that starts from the edge of everything you've lit so far.

**How a session flows (first hour):**
- 0:00 Open the crew's city: a big seeded map (say 18×18 blocks), mostly dark, your lit territory amber around the Hearth. The **Murk front** (shown on the map) has moved since last time.
- 0:02 Choose where to sortie: push toward a landmark (a lighthouse, a gasworks), or reinforce a weak stretch the front is about to overrun.
- 0:04–0:30 The sortie is today's game, but the map is persistent: lamps you light, houses you save and **traps you build on sockets stay** when you leave. Surges hit your frontier as usual.
- 0:30 End of sortie: the Murk takes its turn. Every stretch of chain that isn't looped or defended by traps loses ground (a few blocks go dark). Traps you placed fight on their own during this "off-screen night" (a quick auto-resolve shown as a 10-second replay on the map).
- 0:35 Second sortie, or stop. Your city waits.

**Week by week:** A **season** is about 8–12 sorties. Lighting landmarks gives permanent boons for the season (gasworks: traps cost less; bell tower: surges are announced earlier). The season ends at the **Engine**: a final siege where the front attacks everything at once. Win or lose, the city drowns again, you bank **Guild unlocks** (new classes, traps, cards, city types, Pacts) and next season is a new seed.

**What persists:** within a season, the whole city (lit ground, traps, landmarks). Across seasons, unlocks and the Ledger.

**Original vision:** the strongest version of "clear zones, upgrade, expand" and Orcs Must Die together: **traps protect ground while you're away**, so you build kill zones on the lines you care about and push elsewhere. Greed vs safety (an original pillar) becomes the whole strategy layer.

**Classes and cards:** cards reset each sortie (keeps runs fresh); the Arc-wright's traps and Lamplighter's loops matter more because they defend ground off-screen. Class lamps stay planted.

**Co-op:** a **crew city** belongs to the host's save. Friends who join play in it and earn unlocks for themselves. Drop-in: between sorties easily; mid-sortie between surges. Solo players have their own city.

**Replayability:** every season is a new big seed; the front makes each session start with a problem; landmark order changes the build; season-end unlocks; a shared weekly "community city" later (percent lit across all players).

**Scope: large.** Biggest build items: (1) a bigger persistent map with save/load of every lamp, house and trap, (2) the Murk's off-screen turn (erosion + trap auto-resolve), readable and fair, (3) pacing a sortie that starts mid-map instead of at a clean Hearth.

**Risks:** saving a whole simulated city in a browser and syncing it in co-op is real engineering; a bad season (front snowballs) feels hopeless; losing the clean 3-night run arc; the host-owns-the-city problem if the host isn't around.

**Cheap prototype (1–2 builds):** in the probe, make night 2 and 3 use **the same seed as night 1** and keep the lit set from the night before, minus "erosion" (anything not looped loses its outermost 2 blocks at dawn). Add the beacon further away. Test: does "coming back to my own streets" feel better than a fresh district? Does erosion make people build loops and defend?

---

## 3. Recommendation and roadmap

**Recommendation: Option A as the spine, with the best bits of B and C hung on it.** The city map is cheap, testable in one build, reuses everything that exists, and three analysts reached for it independently. It's also the Steam capsule: a half-amber city. It gives the developer the "expand" fantasy at the scale of weeks without a second game mode. From B, take **traps as unlocks and brass in the run** (already the next planned step), and later a **Hearth node on the map** where unlocks live. Keep it a menu, not a walkable hub. From C, take **erosion**: lost runs let the Murk creep back on the city map. That gives defending a reason to exist between runs, and traps placed at a district's landmark can protect it later.

Hold C as a possible **"Long Night" mode for 1.0 or a sequel** once the core is proven. It's the boldest and the most original, but too much engineering for now. Drop B's full walkable hub and siege mode unless traps turn out to be the best thing in the game.

**Phased roadmap** (each phase played by real people before the next):

0. **Now:** finish part 2 (cards, classes). Then honour the producer's freeze: 5 strangers play while you watch. No outer loop work until the run itself holds them for 20 minutes.
1. **City map v0 (1 build, small):** a 12-hex map screen, `localStorage` save, each hex = seed + existing modifier + reward from the card list. Win lights it; neighbours open. Ledger milestones become *options* (unlock cards/lamps/classes), not stats. **Test:** "one more run?" rate; do players talk about the map?
2. **Traps in the run (1–2 builds, medium):** brass + 3 traps on sockets (Arc coil, Steam vent, Iron gate), as planned. Trap blueprints are city-map rewards. **Test:** do traps change how people hold the frontier?
3. **Districts that differ (ongoing, medium):** 3 archetypes first (Docks, Canal Ward, Foundry), each with its own landmark and a twist. Then class mastery challenges and a daily district.
4. **Erosion and Pacts (small):** losses make a frontier district flicker, then fall. Pacts unlock after the first full city.
5. **Later, only if it earns it:** a Hearth view with rooms (B-lite), crew-shared city codes, a community "city % lit", the Long Night mode (C).

Can wait indefinitely: walkable hub, siege nights, cosmetics, codex/lore collection, evolutions.

## 4. Questions for the developer

1. When you imagine playing this in a month, are you **winning back a city** (A), **building up a fortress** (B), or **holding a living frontier** (C)? Pick the picture that excites you most.
2. How important is **Orcs Must Die trap-planning** to you: the main event (leans B/C), or one tool among lamps and classes (leans A)?
3. Should losing ever **cost you progress** on the map (the Murk takes a district back), or only slow you down?
4. In co-op, is it **"my game, friends visit"** (host's save), or **"our crew's city"** (shared)? Do you play mostly solo or with the same friends?
5. Is a typical session for you **one 40-minute run**, or shorter visits (a 20-minute sortie fits C better)?
6. Does a run need to stay **3 clean nights with a boss**, or are you open to the run shape changing (C)?
7. Is the goal a web/itch release you finish, or a Steam game you keep adding to? (A finishes cleanly; C wants seasons.)
