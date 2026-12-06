# Feel prototype (graybox)

The first milestone from the design doc: prove that fighting with **light and traps** is fun in **co-op**, before any art or content is built at scale.

## What's in it

| Area | What's there |
| --- | --- |
| Light | `LightField` with four levels (Dark, Dim, Lit, Blazing); two Lit sources stack to Blazing. Sources: lantern glow, lantern beam (cone), the Hearth, gas lamps |
| Player | First-person movement (walk, sprint, jump), Steam Repeater hitscan rifle, brass lantern with pressure, arc beam and vent |
| Traps | Gear Grinder (fast, low damage) and Steam Vent (slow, heavy, knockback). Stalled in the dark, half speed when Dim, overcharged when Blazing or hit by your beam |
| Enemies | Soot Wisp (fast swarm, burns in light, heals in the dark) and Murk Husk (tank, shielded in the dark). They march on the Hearth and chase players who come close |
| Beacon | The Hearth Engine. Lights the plaza, recharges lantern pressure. If it falls, the run is lost |
| Run | 5 nights of Dusk (build, 60 s then 40 s) → Night (waves) → Dawn (+60 aether, Hearth repair). Shared aether from kills |
| Co-op | Host / Join by IP (Netcode for GameObjects). Movement is owner-authoritative; health, damage, AI, traps and aether run on the host |
| Map | A plus-shaped Drowned Docks block: four 10 m lanes between warehouses, 12 trap sockets (3 per lane: in the Hearth's light, at its dim edge, and out by a gas lamp), Murk spawns at each lane's end |

## Build and run

1. Finish `docs/SETUP.md` (project created, packages installed, code pulled).
2. In Unity: **Lumenfall → Build Prototype Scene**. This generates materials, data assets, prefabs and `Assets/_Lumenfall/Scenes/Prototype.unity`. It's safe to re-run.
3. Open `Prototype.unity`, press **Play**, click **Host**.
4. To test co-op: either build the game (*File → Build And Run*) and click **Join** with `127.0.0.1` in the build, or use Multiplayer Play Mode to run a second player inside the editor. On a LAN, a friend joins with your local IP (port 7777).

## Controls

| Input | Action |
| --- | --- |
| WASD / Shift / Space | Move / sprint / jump |
| Left mouse | Fire the Steam Repeater |
| Right mouse (hold) | Arc beam: sears and slows enemies, overcharges traps, drains pressure |
| F | Vent: dump 35 pressure in a scalding knockback burst |
| 1 / 2 (looking at a socket) | Build Gear Grinder (50) / Steam Vent (75) |
| Esc | Free the mouse (click to recapture) |

Pressure recharges inside the Hearth's light and slowly drains outside it.

## Tuning

Balance lives in data assets, not code:

- `Assets/_Lumenfall/Data/Enemies/` — health, speed, damage, aggro, aether reward, and light rules per level.
- `Assets/_Lumenfall/Data/Traps/` — cost, damage, interval, knockback, area.
- Run pacing is in `Scripts/Run/WaveMath.cs` (covered by EditMode tests).
- Lantern and weapon numbers are on the `Lamplighter` prefab components.

## What to judge in playtests

- Does the light matter? Do you *feel* the difference between fighting in the dark and in the light?
- Is the beam fun to use, and is pressure a good tension or just annoying?
- Is choosing where to build (safe light vs. dark far sockets) an interesting decision?
- In co-op, do players split up to hold lanes, or do they always clump?

## Known gaps (on purpose, for now)

- Light passes through walls (no occlusion).
- Only one beacon; no claiming nests yet.
- No upgrades draft, no meta progression, no Steam relay (direct IP only).
- Graybox visuals and IMGUI HUD.
