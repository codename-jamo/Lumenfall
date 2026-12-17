# Unity port plan: The Lamplighters

How the rules in `docs/LAMPLIGHTERS.md` move into the Unity 6 / URP / NGO project **after the web probe
(`probe/web/`) passes its gates**. Until then, only the pure rules below exist in Unity, under test.
Paths are relative to `Assets/_Lumenfall/Scripts/` unless stated.

## 0. Already done (pure rules, EditMode-tested, no Unity types)

| File | Covers | Tests |
| --- | --- | --- |
| `Lighting/LanternMath.cs` | oil → glow radius (0 when snuffed, min ring at a sliver), Lit inner share, damage → oil, refill cap, beam heat build/cool/overheat lock (`BeamHeat` struct) | `Tests/EditMode/LanternMathTests.cs` |
| `Lighting/BlazingRule.cs` | ring level from distance + radii; Blazing = Lit from ≥2 *different owners* (your own glow + beam never stack); `Intensity` for visuals; beam crit ×3 and burst-on-kill in Blazing | `BlazingRuleTests.cs` |
| `Run/TideMath.cs` | tide front as one float along the route: base speed + acceleration, cap, slowdown from lit street lamps near the front (floored), closed-form unslowed front, pockets around lit street lamps, oil drain inside the tide, planted lamps snuffed unless Blazing | `TideMathTests.cs` |
| `Run/HouseRules.cs` | `HouseState` (Dark/Saved/Lost), tide swallows dark houses, +1 lamp charge (cap 4), draft size 3 → 4 at ≥60% saved, guaranteed rare for saving all | `HouseRulesTests.cs` |

Numbers are first guesses; copy the probe's tuned values over these constants once it settles (then move
the tunables into ScriptableObjects per CLAUDE.md "tune content in Data/").

## 1. Kept as-is

- `Lighting/LightLevel.cs` (`LightLevel`, `LightMath.Combine`, `LevelAtDistance`): same four levels, same stacking.
- `Lighting/LightBoundary.cs`, `RingDashes.cs`: the dashed amber ground rings; they already read `LightSource` radii and rebuild for `moving` lights (the player glow is now a moving light whose radius changes with oil).
- `Combat/Health.cs`, `IDamageable`, `HitFeedback`, `CombatFeedback`: enemies keep `Health`. Players don't (oil replaces it, see below).
- `Enemies/Enemy.cs` core (NavMesh agent, `Stagger`, `Knockback`, `TakeDamage`, dark regen, `BurnAt` per level), `EnemyDefinition` assets.
- `Upgrades/UpgradeMath.cs` stacking + `DrawOffers`; `PlayerUpgrades` draft flow (server draws, owner picks via RPC, auto-pick on timeout).
- `Net/OnlineConnector.cs`, `Run/ServerBootstrap.cs`, `Core/*` (feedback link, playtest log, FX, audio), `Player/PlayerMotor`, `PlayerAvatar` (camera, name, spawn), `PrototypeInput`, `ViewKick`.
- `Editor/PrototypeSceneBuilder*.cs` pipeline (generated scene, `FixNetworkPrefabIds`, `RegisterNetworkPrefabs`), `tools/lf.py`.

## 2. Adapted

| Existing | Becomes |
| --- | --- |
| `Player/PlayerLantern.cs` | **The weapon and the health.** `m_Pressure` → `m_Oil` (server-written `NetworkVariable<float>`); glow `bandRadii` set each frame from `LanternMath.GlowRadius`/`LitRadius`. Beam keeps its cone `LightSource`; drain-per-second removed, replaced by `m_Heat` (`BeamHeat` stepped on server; replicate `heat` as a float and `Locked` as a bool, or pack heat in a byte). `ApplyBeam`: damage × `BlazingRule.BeamDamageMultiplier(LightField.Query(enemy))`, slow + push (existing `Stagger`/`Knockback`), white-flash burst on Blazing kill (`BlazingRule.BurstsOnBeamKill`, FX through a `ClientsAndHost` RPC like `VentFxRpc`). Remove searchlight/Hearth and trap-overcharge code; drop or repurpose the vent. Snuffed = oil 0: solo → Defeat; co-op → downed, a teammate holding interact refills (`LanternMath.OilAfterRefill`). |
| `Player/PlayerAvatar.cs` | `IsAlive` reads lantern oil instead of `Health`; respawn timer replaced by relight. Enemy damage to players routes to `PlayerLantern.TakeHitServer(dmg)` → `LanternMath.OilAfterHit`. |
| `Lighting/LightSource.cs` | Add `long owner` (client id, or `RingContribution.World`) so the field can apply the "different owners" rule. Add `RingContribution ToContribution(Vector3 p)` (cone: distance 0/∞ by angle test, keeps occlusion). |
| `Lighting/LightField.cs` | `Query` reimplemented on `BlazingRule.Level` (fill a reused `List<RingContribution>`, no allocs). New: `IsBlazing(p)`, `IntensityAt(p)` (max of `BlazingRule.Intensity`, visuals only), `GlobalBuffer` upload for the ground shader (section 5). `InBeaconLight` stays for the stand. |
| `Enemies/Enemy.cs` | Target selection becomes per-type: Wisp → nearest player (shies from beam: flee when in beam cone), Gloam → nearest player, Snuffer → nearest planted lamp / dark house. Replace `Beacon.NearestAlive` target with the night's beacon only during the stand. Dark regen already exists; "no regen in Lit" is the current behaviour. |
| `Run/RunDirector.cs` | Phases become `Route` (walk + Tide) → `Stand` (beacon lighting, ~30 s waves from all sides) → `Dawn` → next night; 3 nights (probe) via a `NightsPerRun` constant. Owns the `TideFront` float and the per-night spawn budget inside the tide. Aether removed (lamp charges and oil are the economies). |
| `Run/WaveMath.cs` | Keep `PlayerScale`, `SpawnInterval`, `DawnOver`; drop claim/territory/aether; add stand wave counts. Update `WaveMathTests` alongside. |
| `Upgrades/PlayerUpgrades.cs` | `DraftOffer` is fixed at 3 slots (`a,b,c`) and `UpgradeMath.OffersPerDraft = 3`: add slot `d` (−1 when unused) and pass `HouseRules.DraftChoices` as the count. New `UpgradeStat`s: glow radius, heat build, beam width, lamp charges, oil refill. |
| `Traps/Trap.cs`, `TrapSocket.cs` | Planted **Lamp** reuses the trap's `NetworkBehaviour` skeleton (spawn, `All` list, definition asset) minus sockets: placed anywhere on the navmesh, `LightSource` with World owner. Lamp types (arc, bell, mirror, furnace) = `TrapDefinition`-style assets with an effect enum. |
| `Beacons/Beacon.cs` | The end-of-night beacon / lighthouse: `SetLitServer` driven by a hold-interact progress (30 s) instead of claim cost. |
| `Editor/PrototypeSceneBuilder.District.cs` | Replaced by `PrototypeSceneBuilder.Route.cs` (section 4). Keep `GasLamp(...)` as the dead street lamp prefab. |

## 3. Parked (left compiling, not in the scene)

`Player/PlayerWeapon.cs`, `WeaponDefinition`, `WeaponMath` (guns); `Beacons/HearthCart.cs`, `HearthRoute.cs`, `CartMath.cs`
(cart: but `CartMath.Cumulative`/`PointAt` are reused by the route, see below); `Beacons/BeaconSite.cs`, `BeaconSiteSpot.cs`
(territory nests: maybe reused as the beacon stand's spot later); `Traps/TrapSocket` placement rules; `Run/DevSmokeTest.cs`
territory script (rewritten for the route, section 7). Builder partials `Weapons`/`Beacons` stop being called from the scene
build; don't delete until the port has shipped one playtest.

## 4. New systems

All server-authoritative `NetworkBehaviour`s unless noted. Folder in brackets.

- **Route** [Run] `RouteDefinition` (plain MonoBehaviour, built by the builder): polyline points + cumulative distances (reuse `CartMath.Cumulative`/`PointAt`; add `CartMath.Project(point)` → route distance, pure + tested). Every machine has it; it is generated from the run seed, so nothing about the street geometry replicates except the seed.
- **Route generator** [Editor + Run] `RouteGen` pure class: seed → list of street segments (straights, bends, a canal bridge chokepoint), house slots on both sides, street lamp slots every ~15 m, the beacon at the end. Pure + EditMode tests (same seed same street; houses never overlap; lamp spacing). For the probe-era scene, `PrototypeSceneBuilder.Route.cs` bakes one seed into the generated scene (NavMesh baked at edit time as today); runtime generation + `NavMeshRuntimeBaker` comes later.
- **Tide** [Run] `Tide` on the director object: `NetworkVariable<float> m_Front`, stepped with `TideMath.Step`; counts lit street lamps with `TideMath.SlowsFront`. Exposes `InsideTide(Vector3)` (project to route, nearest lit street lamp distance). Visual: a client-only wall mesh + fog volume positioned from the float; the ground shader darkens behind it.
- **StreetLamp** [Lighting] `NetworkVariable<bool> m_Lit`; hold-interact (client sends `RelightRpc`, server checks distance + hold time). World-owner `LightSource`. Checkpoint: relight spot for snuffed players.
- **PlantedLamp** [Traps] spawned by `PlantLampRpc(position)` if the player has charges (`m_LampCharges` on `PlayerLantern`, `NetworkVariable<int>`). Snuffed by Snuffers or by `TideMath.SnuffsPlantedLamp`.
- **House** [Run] `NetworkVariable<HouseState>`; hold-interact at the door lantern → `Saved`, rewards (`HouseRules.SaveOilRefill`, `LampChargesAfterSave`), windows emissive on. Server tide check → `HouseRules.AfterTide`. Director tallies saved/total per night for the draft.
- **Interact** [Player] one `PlayerInteract` (hold-to-use with progress, raycast from `PlayerAvatar.AimOrigin`), shared by houses, street lamps, beacon, relighting teammates.
- **Enemies**: Wisp/Gloam reuse `Enemy` with new `EnemyDefinition` assets; Snuffer needs the target branch above; Lamp-Eater (boss) is a separate class later.
- **Diegetic HUD**: lantern prop glass emission from `OilFraction`, beam heat as glass colour + hiss; no health bar (gate 2).

## 5. Ground light bands (URP)

Goal: the concept-art look, flat amber bands on cobbles, computed with the **same rule as `LightField`**.

- `LightField.GlobalBuffer` (runtime, client side, `LateUpdate`): pack up to 64 active point/ring sources into a
  `float4[]` (xyz = position, w = lit radius) + a second `float4[]` (x = dim radius, y = owner id as float, z = active).
  Upload with `Shader.SetGlobalVectorArray` + `SetGlobalInt("_LF_Count")`. Cones (beams) go in a small separate array
  (origin, dir, range, cos half-angle).
- `Shaders/LightBands.shader` (URP Unlit, HLSL; or a Shader Graph with one Custom Function node): per fragment, loop
  the sources, compute each ring level, count Lit by distinct owner (≤4 players so a 4-bit mask + a world counter),
  then `level = highest; if (litOwners >= 2) level = Blazing`. Output a palette lookup (teal Dark, dim, amber Lit, white
  Blazing) + `Intensity` for a subtle in-band gradient. No smooth blending across band edges: quantised on purpose.
- Tide: `_LF_TideFront` global + the route projection is too costly per pixel, so the builder writes route distance
  into a ground vertex channel (UV2.x); fragment compares with `_LF_TideFront`.
- Occlusion is gameplay-only (`LightField.Occluded`) for now; the shader ignores walls. Accept the mismatch in the
  first port, add a cheap 2D shadow mask later if testers notice.
- `LightBoundary` dashed rings stay on top as the readable edge.
- Cost check: 64 sources × full-screen ground = fine on desktop; cap and cull by distance to camera.

## 6. Networking (host-authoritative, per CLAUDE.md)

| State | Owner / write | Replicated as |
| --- | --- | --- |
| Oil per player | server | `NetworkVariable<float>` on `PlayerLantern` |
| Beam held | owner | `NetworkVariable<bool>` (exists: `m_BeamHeld`) |
| Beam heat / lock | server | `NetworkVariable<float>` heat + `bool` locked (or byte) |
| Lamp charges | server | `NetworkVariable<int>` on `PlayerLantern` |
| Planted lamp | server spawns | `NetworkObject` + `NetworkVariable<bool>` lit |
| Street lamp lit | server | `NetworkVariable<bool>` (in-scene `NetworkObject`) |
| House state | server | `NetworkVariable<HouseState>` (byte) |
| Tide front | server | **one `NetworkVariable<float>`**; clients extrapolate with `TideMath.Speed` between updates |
| Run seed, night, phase, stand progress | server | `RunDirector` variables (exist for phase/night) |
| Damage, burns, Blazing crits, snuffing, tide checks | server only | effects via `ClientsAndHost` RPCs |

Clients send intents only: `RelightRpc`, `SaveHouseRpc`, `PlantLampRpc(pos)`, `InteractHoldRpc`, `PickUpgrade`.
Every machine builds the same `LightField` from replicated lamp/oil states, so the ground shader matches gameplay on clients.
Glow radius is derived from replicated oil on each machine; never replicate the radius itself.

## 7. Co-op test plan

1. **EditMode** (`lf.py test`): the four rule classes above + `RouteGen` + `CartMath.Project`.
2. **Smoke** (`lf.py smoke`): rewrite `DevSmokeTest` for the route: host walks a bot along the route, saves house 1,
   relights lamps 1–2, lets the tide swallow house 2, starts the beacon. Log lines `[Smoke] house 0 Saved`,
   `[Smoke] house 1 Lost`, `[Smoke] tide front=...`; the client checks it sees the same house states, lamp states and a
   tide front within 1 m of the host's.
3. **Online** (`lf.py smoke --online`): same through Relay, check tide extrapolation stays within 2 m at 150 ms.
4. **Two-player manual**: (a) your glow + teammate glow overlap → Blazing band on the ground on both screens;
   (b) your glow + own beam is NOT Blazing; (c) snuffed player relit by teammate; (d) both save different houses,
   draft shows 4 cards for both; (e) host leaves mid-tide → clean end screen.
5. **Gate 2 on Unity**: three testers name their oil from the ring + prop only.

## 8. Milestones (evenings; solo dev + Claude; each ends with `lf.py check`)

1. **Lantern is the weapon** (2): `PlayerLantern` oil + heat + glow radius from oil, Blazing crit in `ApplyBeam`, enemy hits drain oil, guns removed from the player prefab in the builder.
2. **Owners in LightField** (1): `LightSource.owner`, `LightField.Query` on `BlazingRule`, `IsBlazing`, existing tests still green.
3. **Interact + street lamps + planted lamps** (2): `PlayerInteract`, `StreetLamp`, `PlantedLamp`, lamp charges.
4. **Route scene** (3): `RouteGen` (pure + tests), `CartMath.Project`, `PrototypeSceneBuilder.Route.cs` one seeded street with house/lamp slots, NavMesh, beacon at the end; district builder unhooked.
5. **Tide** (2): `Tide` component, replicated front, oil drain, lamp snuffing, wall visual, swallowing.
6. **Houses** (1–2): `House`, rewards, `HouseRules.AfterTide`, saved/total tally.
7. **Director loop** (2): Route → Stand → Dawn × 3, draft with 4th slot, solo Defeat on snuff, co-op relight.
8. **Enemies** (2): Wisp/Gloam/Snuffer behaviours and assets; spawns inside the tide.
9. **Ground band shader** (2–3): global buffer, `LightBands` shader, tide darkening via UV2.
10. **Smoke + co-op pass** (2): new `DevSmokeTest`, online smoke, the manual checklist, fixes.
11. **Playtest build** (1): `lf.py package`, feedback link stats updated (houses saved, nights, oil at death).

Total ≈ 20–22 evenings to a co-op playtest; Lamp-Eater boss, lamp types and runtime route generation come after.

## 9. Biggest risks

1. **Ground shader vs gameplay drift**: the shader re-implements the level rule in HLSL and ignores walls; if bands on screen disagree with `LightField`, the whole "read the light" design breaks. Mitigation: one rule (`BlazingRule`), a debug overlay that samples `LightField.Query` on a grid and draws it over the shader, an EditMode test that feeds the same sources to both (CPU port of the HLSL loop).
2. **Owner rule and per-player Blazing in co-op**: "different owners" must be exact on every machine (owner ids, cone vs ring contributions, occlusion), and `LightField.Query` becomes hotter (enemies × sources per frame on the host). Mitigation: reuse buffers, spatial bucket of sources, profile with 4 players + 30 lamps + 40 enemies.
3. **Route + Tide on a generated layout**: NavMesh, route projection and tide pockets on bends/side alleys are where edge cases live (houses on corners projecting to the wrong distance, enemies spawning in unreachable tide). Mitigation: bake one seed at edit time first (milestone 4), keep the route a single polyline with no branches until the loop is fun in Unity.
