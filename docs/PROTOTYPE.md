# Feel prototype (graybox)

The first milestone from the design doc: prove that fighting with **light and traps** is fun in **co-op**, before any art or content is built at scale.

## What's in it

| Area | What's there |
| --- | --- |
| Light | `LightField` with four levels (Dark, Dim, Lit, Blazing); two Lit sources stack to Blazing. Sources: lantern glow, lantern beam (cone), the Hearth, beacons, gas lamps. Buildings and walls (the `World` layer) block light |
| Player | First-person movement (walk, sprint, jump), two guns (Steam Repeater hitscan rifle, Rivet Scattergun: 8 pellets, close range, shoves Murk back), brass lantern with pressure, arc beam and vent |
| Traps | Gear Grinder (fast, low damage) and Steam Vent (slow, heavy, knockback). Stalled in the dark, half speed when Dim, overcharged when Blazing or hit by your beam |
| Enemies | Soot Wisp (fast swarm, burns in light, heals in the dark) and Murk Husk (tank, shielded in the dark). The night director sends each one at a beacon (often the weakest); they chase players who come close |
| Hearth cart | The Hearth is a wagon hauled by two clockwork horses along a fixed road: plaza → Warehouse Row → Fish Market → Chandlery → over the west canal bridge → Canal Quay. It rolls to the next beacon as soon as that beacon is relit, and refuels its boiler there. A dry boiler shrinks its light; a fallen beacon behind it cuts the supply line (half speed). Anyone can climb up and drive (gallop, rein in, aim the Hearth's searchlight). Numbers on the `HearthCart` component |
| Beacons | The Hearth Engine lights the area around it and recharges lantern pressure; if it falls, the run is lost. Four **Murk Nests** hold the outer zones: get close and guardians wake; destroy the nest heart (+30 aether), then press E to raise an arc beacon (100 aether). A beacon lights its zone, unlocks its sockets and pays 25 aether at dawn, but each one makes nights 25% bigger. If it falls the zone goes dark; relighting costs 50 more each time |
| Run | 5 nights of Dusk (scout, claim, build: 90 s then 60 s) → Night (waves) → Dawn (+60 aether plus beacon payouts, repairs). Shared aether from kills and nests |
| Upgrades | At each Dawn every player picks 1 of 3 upgrades (keys 1/2/3, or Esc and click). Picks stack for the run and reset on a new run. Dawn ends when everyone has picked (or after 25 s, auto-picking the first card). 8 upgrades: Reinforced Coat, Quick Boots, Deep Tank, Hot Arc, Efficient Valves, Scalding Vent, Beacon Leech, Second Wind |
| Co-op | Host / Join by IP (Netcode for GameObjects). Movement is owner-authoritative; health, damage, AI, traps and aether run on the host |
| Map | A 140 m Drowned Docks district: the Hearth plaza, four main streets, a ring street with the four beacon sites (Canal Quay, Warehouse Row, Fish Market, Chandlery), a canal crossed by three 6 m bridges, and warehouse blocks of varied height. 24 sockets: 8 in the Hearth's zone, 4 per outer zone (buildable once you hold it). The Murk pours in at the street ends, the dark ring corners and living nests |

## Build and run

1. Finish `docs/SETUP.md` (project created, packages installed, code pulled).
2. In Unity: **Lumenfall → Build Prototype Scene**. This generates materials, data assets, prefabs and `Assets/_Lumenfall/Scenes/Prototype.unity`. It's safe to re-run.
3. Open `Prototype.unity`, press **Play**, click **Host on this network** (solo) or **Host online**.

### Playing with friends
- **Anywhere (recommended):** the host clicks **Host online — get a join code**; the code shows top-right in game with a **Copy** button. Friends type it under *Join a friend's game* and click **Join**. Goes through Unity Relay (free tier), so no IP addresses, port forwarding or firewall rules. Needs this project linked to its Unity Cloud project (already done: *Project Settings → Services*).
- **Same network:** **Host on this network**; friends enter the host's local IP (e.g. `192.168.x.x`) and click **Join IP**. Allow Lumenfall through Windows Firewall when asked.
- To send a build: `python tools/lf.py player`, then zip `Builds/Windows` (leave out the `..._DontShipItWithYourGame` folder).
4. To test co-op: either build the game (*File → Build And Run*) and click **Join** with `127.0.0.1` in the build, or use Multiplayer Play Mode to run a second player inside the editor. On a LAN, a friend joins with your local IP (port 7777). Builds also accept `-host`, `-join <ip>`, `-hostonline` or `-joincode <code>` (with `-profile <name>` for a separate online identity per copy on one PC) on the command line to skip the menu (add `-batchmode -nographics` for a headless test instance). On a host, `-smoketest` drives the territory loop with no input (destroys a nest, raises its beacon, swaps weapons and fires the Rivet Scattergun at a Husk, cuts night 1 short and drafts an upgrade at dawn) and logs `[Smoke]` lines.

## Controls

| Input | Action |
| --- | --- |
| WASD / Shift / Space | Move / sprint / jump |
| Left mouse | Fire the active gun |
| Q / mouse wheel | Swap between the Steam Repeater and the Rivet Scattergun |
| Right mouse (hold) | Arc beam: sears and slows enemies, overcharges traps, drains pressure |
| F | Vent: dump 35 pressure in a scalding knockback burst |
| 1 / 2 / 3 (during a Dawn draft) | Pick an upgrade card (takes priority over building) |
| 1 / 2 (looking at a socket) | Build Gear Grinder (50) / Steam Vent (75). Pads glow amber where you can build, teal in zones you don't hold |
| E (near a cleared site) | Raise (or relight) its arc beacon |
| E (at the Hearth wagon) | Climb up and drive |
| W / S / Space (driving) | Gallop (burns double fuel) / rein in and wait / jump down. Right mouse aims the Hearth's searchlight (long, wide, costs no pressure) |
| Esc | Free the mouse (click to recapture) and show **Send feedback** |

Pressure recharges inside any beacon's light and slowly drains outside it. Markers on screen show the Hearth and every site; a pip at the screen edge points to ones out of view.

## Tuning

Balance lives in data assets, not code:

- `Assets/_Lumenfall/Data/Enemies/` — health, speed, damage, aggro, aether reward, and light rules per level.
- `Assets/_Lumenfall/Data/Traps/` — cost, damage, interval, knockback, area.
- `Assets/_Lumenfall/Data/Upgrades/` — the Dawn draft pool: stat, stack mode (Add, Percent, Multiply), amount per stack, max stacks. Stacking rules are in `Scripts/Upgrades/UpgradeMath.cs` (EditMode tests).
- Run pacing is in `Scripts/Run/WaveMath.cs` (covered by EditMode tests).
- `Assets/_Lumenfall/Data/Weapons/` — per gun: damage per pellet, pellets, spread, rate, range, knockback, recoil, shake, tracer and sound.
- Lantern numbers are on the `Lamplighter` prefab components.

## Look and feedback

All of it is generated by **Build Prototype Scene**, so change the builder, not the scene.

- **Light you can read:** dashed amber circles on the ground mark where each light's Lit and Dim bands end, with a soft solid ring at the Blazing edge, like the concept art (`LightBoundary`, built from the same `LightSource` numbers gameplay uses; dashes behind walls are left out). Unity light ranges fade out at the Dim edge. The screen edges close in with teal smog in the dark and glow warm when Blazing.
- **Post-processing:** `Assets/_Lumenfall/Settings/PrototypePostFx.asset` (ACES, bloom, teal/amber split toning, vignette). Recreated on each build: tune it in `CreatePostFxProfile`.
- **HUD:** the objective block in the top centre (phase and night, what to do now, and the countdown, or Murk left at night); teammates' names, health and distance in the top-left corner. Your name is set on the main menu (saved; `-name <name>` on the command line).
- **First-run hints:** one-time tips at the moment they matter: low pressure ("Stand in the Hearth's light…"), looking at a socket ("Traps stall in the dark…"), near a nest ("Clear the nest, then press E…"). Shown once each and remembered between sessions; `-resethints` shows them again. `-smoketest` runs never mark them as seen.
- **Combat feedback:** muzzle flash, tracers, impact sparks, hit flash and squash, damage numbers, hitmarker (red on a kill), death bursts, recoil, screen shake and a red flash when you're hurt (`PrototypeFx`, `HitFeedback`, `CombatFeedback`, `ViewKick`).
- **Sound:** placeholder sounds synthesized at startup in `PrototypeAudio`. Swap in real clips later.

## Sending feedback

Click **Send feedback** on the main menu, or press Esc in game and click it in the top-right corner. It opens the game's GitHub page in your browser as a new issue, already filled in with the playtest questions (did the light matter, did your team split up or stick together, would you play another run) and your playtest stats (version, PC, frame rate, the current run, your kills and downs, any errors, and a timeline of the session). Write what you think and click **Submit**. It needs a free GitHub account. Nothing is sent until you click Submit.

## What to judge in playtests

- Does the light matter? Do you *feel* the difference between fighting in the dark and in the light?
- Is the beam fun to use, and is pressure a good tension or just annoying?
- Is choosing where to build (safe light vs. dark far sockets) an interesting decision?
- In co-op, do players split up to hold lanes, or do they always clump?
- The Hearth cart: does pushing forward vs. defending the beacons behind feel like a real choice? Is anyone driving, and is it fun?

## Known gaps (on purpose, for now)

- One beacon type (Gas Main); no Watchtower, Workshop or Chapel yet. No cable lines.
- The map is one fixed layout, not shuffled modules.
- Upgrades are stat boosts only (no rarity, no trap or relic upgrades yet); no meta progression. Online play uses Unity Relay join codes; no Steam relay yet.
- Graybox visuals and IMGUI HUD.
