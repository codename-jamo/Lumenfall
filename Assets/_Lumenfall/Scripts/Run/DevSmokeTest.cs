using System.Collections;
using Lumenfall.Beacons;
using Lumenfall.Lighting;
using Lumenfall.Upgrades;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Run
{
    /// <summary>
    /// Dev tool: run a host build with "-host -smoketest" and this drives the territory loop on the
    /// server with no input (destroys a nest, raises its beacon), logging what happens. Lets a headless
    /// build check the systems end to end. Does nothing without the flag.
    /// </summary>
    public class DevSmokeTest : MonoBehaviour
    {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Install()
        {
            if (System.Array.IndexOf(System.Environment.GetCommandLineArgs(), "-smoketest") >= 0)
            {
                new GameObject("DevSmokeTest").AddComponent<DevSmokeTest>();
            }
        }

        IEnumerator Start()
        {
            while (NetworkManager.Singleton == null || !NetworkManager.Singleton.IsListening)
            {
                yield return null;
            }
            if (!NetworkManager.Singleton.IsServer)
            {
                StartCoroutine(WatchHostWeapon());
                yield return ClientChecks();
                yield break;
            }
            while (RunDirector.Instance == null || BeaconSite.All.Count == 0)
            {
                yield return null;
            }
            yield return new WaitForSeconds(3f);

            Log($"{BeaconSite.All.Count} sites, {EnemySpawnPoint.All.Count} spawn points, occluder mask {LayerMask.GetMask(LightField.OccluderLayer)}");

            // Light and occlusion: the plaza is lit; behind a warehouse 20 m from the Hearth is not.
            Log($"Light at plaza (0,1,-6): {LightField.Query(new Vector3(0f, 1f, -6f))}");
            Log($"Light in north street (0,1,12): {LightField.Query(new Vector3(0f, 1f, 12f))}");
            Log($"Light on diagonal street corner (10,1,10) (open): {LightField.Query(new Vector3(10f, 1f, 10f))}");
            Log($"Light at (20,1,-12), 12 m behind a warehouse wall: {LightField.Query(new Vector3(20f, 1f, -12f))} (should be Dark)");

            // The beacon the Hearth cart is waiting on: relighting it sends the cart rolling.
            HearthCart cart = HearthCart.Instance;
            BeaconSite site = cart != null && cart.NextSite != null ? cart.NextSite : BeaconSite.All[0];
            Log($"Hearth cart: {cart?.Status}, parked at {cart?.CurrentStopName}, next {cart?.NextStopName}, boiler {cart?.FuelFraction * 100f:0}%");
            Log($"Site {site.DisplayName}: {site.State}, nest health {site.Health.Current}");
            site.TakeDamage(99999f); // also wakes its guardians
            yield return null;
            Log($"After destroying the nest: {site.State}, aether {RunDirector.Instance.Aether}, guards alive {CountGuards()}");

            bool claimed = site.TryClaimServer();
            yield return null;
            Log($"Claim: {claimed}, state {site.State}, beacon alive {site.Beacon.IsAlive}, aether {RunDirector.Instance.Aether}, zone owned {BeaconSite.ZoneOwned(site.Zone)}");
            Log($"Light at the new beacon (+5 m): {LightField.Query(site.transform.position + site.transform.forward * 5f + Vector3.up)}");
            yield return DriverTest(cart);

            // Put the host's player 14 m in front of the new beacon, facing it, for screenshots.
            Player.PlayerAvatar me = Player.PlayerAvatar.Local;
            Vector3 toHearth = (Vector3.zero - site.transform.position).normalized;
            Vector3 parkPosition = site.transform.position + toHearth * 14f + Vector3.up * 0.1f;
            Quaternion parkRotation = Quaternion.LookRotation(-toHearth);
            if (me != null)
            {
                Teleport(me, parkPosition, parkRotation);
                // Hold the scattergun so screenshots show its model.
                me.GetComponent<Player.PlayerWeapon>()?.SelectWeapon(1);
            }
            StartCoroutine(DawnDraftChecks());
            yield return ScattergunTest(me, parkPosition, parkRotation);

            // Killing the nest instantly released its guardians next to the fresh beacon. Real players fight
            // them first; clear them so they don't wreck the beacon and skew the rest of the run.
            var released = new System.Collections.Generic.List<Enemies.Enemy>(Enemies.Enemy.Alive);
            foreach (Enemies.Enemy e in released)
            {
                if (e != null && e.IsSpawned && !e.IsGuard) e.NetworkObject.Despawn(true);
            }
            Log($"Cleared {released.Count} released guardians; {site.DisplayName} {site.State} {site.Health.Current:0}/{site.Health.Max:0}");

            while (true)
            {
                yield return new WaitForSeconds(10f);
                RunDirector run = RunDirector.Instance;
                Beacon hearth = Beacon.Hearth;
                Log($"{run.Phase} night {run.Night}: enemies {Enemies.Enemy.Alive.Count} (left {run.EnemiesLeft}), " +
                    $"{site.DisplayName} {site.State} {site.Health.Current:0}/{site.Health.Max:0}, Hearth {hearth?.Health.Current:0}, aether {run.Aether}");
            }
        }

        /// <summary>
        /// Host side: the host's player climbs onto the rolling Hearth cart, gallops for a few seconds
        /// (checks the speed went up), then jumps down.
        /// </summary>
        IEnumerator DriverTest(HearthCart cart)
        {
            Player.PlayerAvatar me = Player.PlayerAvatar.Local;
            if (cart == null || me == null)
            {
                Log("Driver: no cart or no local player");
                yield break;
            }
            yield return new WaitForSeconds(1f);
            float d0 = cart.Distance;
            yield return new WaitForSeconds(2f);
            float walk = (cart.Distance - d0) / 2f;

            Teleport(me, cart.DismountPosition, cart.transform.rotation);
            yield return null;
            bool mounted = cart.TryMountServer(me);
            cart.SetThrottleServer(me.OwnerClientId, 1);
            yield return new WaitForSeconds(0.5f);
            float d1 = cart.Distance;
            yield return new WaitForSeconds(2f);
            float gallop = (cart.Distance - d1) / 2f;
            float seatGap = Vector3.Distance(me.transform.position, cart.SeatPosition);
            bool searchlight = me.GetComponent<Player.PlayerLantern>()?.Searchlight ?? false;
            cart.SetThrottleServer(me.OwnerClientId, 0);
            cart.DismountServer(me.OwnerClientId);
            yield return null;
            yield return null;
            Log($"Driver: mounted {mounted}, status {cart.Status}, walk {walk:0.0} m/s, gallop {gallop:0.0} m/s, " +
                $"on seat {(seatGap < 0.5f ? "yes" : $"no ({seatGap:0.0} m)")}, searchlight {searchlight}, boiler {cart.FuelFraction * 100f:0}%, " +
                $"jumped down {!cart.HasDriver}");
        }

        /// <summary>
        /// Host side: swaps weapons (so a joined client sees the change live), then fires the Rivet
        /// Scattergun through the real server path at the toughest nearby enemy from 4 m and checks it
        /// was hit and shoved back.
        /// </summary>
        IEnumerator ScattergunTest(Player.PlayerAvatar me, Vector3 parkPosition, Quaternion parkRotation)
        {
            Player.PlayerWeapon weapon = me != null ? me.GetComponent<Player.PlayerWeapon>() : null;
            if (weapon == null || weapon.Count < 2)
            {
                Log("Scattergun: no local player with two weapons");
                yield break;
            }

            // Give the smoke client time to join (screenshot runs have none and just wait it out).
            for (float t = 0f; t < 12f && Player.PlayerAvatar.All.Count < 2; t += Time.deltaTime)
            {
                yield return null;
            }
            if (Player.PlayerAvatar.All.Count >= 2)
            {
                yield return new WaitForSeconds(2f);
            }
            weapon.SelectWeapon(0);
            yield return new WaitForSeconds(1f);
            weapon.SelectWeapon(1);
            yield return new WaitForSeconds(Player.PlayerWeapon.SwitchSeconds + 0.2f);
            Log($"Weapon swap: server says {weapon.Get(weapon.ServerIndex).displayName}, owner shows {weapon.Current.displayName}");

            for (float t = 0f; t < 10f && !me.IsAlive; t += Time.deltaTime)
            {
                yield return null; // respawning
            }

            // The toughest enemy alive (a Husk survives a blast, so the shove is measurable), nearest first.
            Enemies.Enemy target = null;
            foreach (Enemies.Enemy e in Enemies.Enemy.Alive)
            {
                if (e == null || e.definition == null || e.Health.IsDead) continue;
                if (target == null || e.definition.maxHealth > target.definition.maxHealth ||
                    (e.definition.maxHealth == target.definition.maxHealth &&
                     (e.transform.position - parkPosition).sqrMagnitude < (target.transform.position - parkPosition).sqrMagnitude))
                {
                    target = e;
                }
            }
            if (target == null)
            {
                Log("Scattergun: no enemy to shoot");
                yield break;
            }

            // Stand 4 m from it on the side facing the street and fire straight at its chest.
            Vector3 side = parkPosition - target.transform.position;
            side.y = 0f;
            side = side.sqrMagnitude > 0.01f ? side.normalized : Vector3.forward;
            Collider body = target.GetComponent<Collider>();
            Vector3 aimPoint = body != null ? body.bounds.center : target.transform.position + Vector3.up;
            // Which site gets claimed first varies run to run, and the beacon or a wall can stand between;
            // walk round the target until the shot is clear.
            float eyeHeight = me.AimOrigin.y - me.transform.position.y;
            for (int k = 0; k < 8; k++)
            {
                Vector3 dir = Quaternion.Euler(0f, 45f * k, 0f) * side;
                Vector3 eye = target.transform.position + dir * 4f + Vector3.up * (0.1f + eyeHeight);
                if (body == null || !Physics.Raycast(eye, aimPoint - eye, out RaycastHit hit, 6f, ~0, QueryTriggerInteraction.Ignore)
                    || hit.collider.GetComponentInParent<Enemies.Enemy>() == target)
                {
                    side = dir;
                    break;
                }
            }
            Teleport(me, target.transform.position + side * 4f + Vector3.up * 0.1f, Quaternion.LookRotation(-side));
            yield return null;

            Vector3 origin = me.AimOrigin;
            float before = FlatDistance(target.transform.position, me.transform.position);
            float healthBefore = target.Health.Current;
            Player.PlayerWeapon.ShotReport shot = weapon.FireServer(origin, (aimPoint - origin).normalized);
            yield return new WaitForSeconds(0.2f);

            bool alive = target != null && target.IsSpawned && !target.Health.IsDead;
            float after = alive ? FlatDistance(target.transform.position, me.transform.position) : before;
            bool pushed = shot.knockedBack > 0 && after > before + 0.2f;
            Log($"Scattergun: {shot.pellets} pellets, {shot.hits} hits, {shot.damage:0} damage, knockback applied {(pushed ? "yes" : "no")} " +
                $"(fired {shot.fired}, target {target.definition.displayName} {before:0.0} m -> {after:0.0} m, health {healthBefore:0} -> {(alive ? target.Health.Current : 0f):0})");

            Teleport(me, parkPosition, parkRotation);
        }

        static float FlatDistance(Vector3 a, Vector3 b)
        {
            a.y = b.y = 0f;
            return Vector3.Distance(a, b);
        }

        static void Teleport(Player.PlayerAvatar me, Vector3 position, Quaternion rotation)
        {
            me.Controller.enabled = false;
            me.transform.SetPositionAndRotation(position, rotation);
            me.Controller.enabled = true;
        }

        /// <summary>Client side: logs the host's active weapon as this client sees it, and every change.</summary>
        static IEnumerator WatchHostWeapon()
        {
            Player.PlayerWeapon host = null;
            while (host == null)
            {
                foreach (Player.PlayerAvatar a in Player.PlayerAvatar.All)
                {
                    if (a != null && a.OwnerClientId == NetworkManager.ServerClientId) host = a.GetComponent<Player.PlayerWeapon>();
                }
                yield return null;
            }
            Log($"[client] host active weapon on join: {host.Current?.displayName}");
            host.ActiveWeaponChanged += i => Log($"[client] host weapon changed to {host.Get(i)?.displayName} (model shown: {host.models[i].activeSelf})");
        }

        /// <summary>
        /// Host side: cuts Night 1 short (despawns the attackers after ~20 s) to reach Dawn, then drafts an
        /// upgrade for the host's player through the same server path a real pick uses, and checks it applied.
        /// The client's player is left to the Dawn timeout, which auto-picks for it.
        /// </summary>
        IEnumerator DawnDraftChecks()
        {
            RunDirector run = RunDirector.Instance;
            while (run.Phase != RunPhase.Night) yield return new WaitForSeconds(0.5f);
            float until = Time.time + 20f;
            while (run.Phase == RunPhase.Night && Time.time < until) yield return new WaitForSeconds(0.5f);
            if (run.Phase == RunPhase.Night)
            {
                Log($"Ending night {run.Night} early: despawning {run.EnemiesLeft} attackers");
            }
            while (run.Phase == RunPhase.Night)
            {
                var attackers = new System.Collections.Generic.List<Enemies.Enemy>(Enemies.Enemy.Alive);
                foreach (Enemies.Enemy e in attackers)
                {
                    if (e != null && e.IsSpawned && !e.IsGuard) e.NetworkObject.Despawn(true);
                }
                yield return new WaitForSeconds(0.5f);
            }
            if (run.Phase != RunPhase.Dawn)
            {
                Log($"No dawn to draft at: phase {run.Phase}");
                yield break;
            }
            yield return null;

            foreach (PlayerUpgrades p in PlayerUpgrades.All)
            {
                DraftOffer o = p.Offer;
                Log($"Player {p.OwnerClientId} offered: {Name(p, o.a)}, {Name(p, o.b)}, {Name(p, o.c)}");
            }
            // Leave the cards up a moment so `lf.py shot --smoketest` can catch the draft on screen.
            yield return new WaitForSeconds(8f);
            PlayerUpgrades me = PlayerUpgrades.Local;
            if (me == null || !me.DraftOpen)
            {
                Log("Host player has no open draft");
                yield break;
            }
            int pick = me.Offer.a;
            UpgradeDefinition def = me.Definition(pick);
            float before = me.CurrentValue(def.stat);
            bool picked = me.TryPickServer(pick);
            float after = me.CurrentValue(def.stat);
            bool again = me.TryPickServer(pick); // the draft is closed now: must be rejected
            Log($"Upgrade picked: {def.displayName} ({picked}), {def.stat} {before:0.##} -> {after:0.##}, " +
                $"stacks {me.StacksOf(pick)}, health {me.GetComponent<Player.PlayerAvatar>().Health.Current:0}/{me.GetComponent<Player.PlayerAvatar>().Health.Max:0}, " +
                $"second pick rejected {!again}, {(picked && after != before ? "APPLIED" : "NOT APPLIED")}");

            while (run.Phase == RunPhase.Dawn) yield return new WaitForSeconds(0.25f);
            Log($"Dawn over: {run.Phase} night {run.Night}, open drafts {PlayerUpgrades.OpenDraftCount}, " +
                $"stacks per player: {string.Join(", ", System.Linq.Enumerable.Select(PlayerUpgrades.All, p => $"{p.OwnerClientId}={p.TotalStacks}"))}");
        }

        static string Name(PlayerUpgrades p, int index) => p.Definition(index)?.displayName ?? "-";

        /// <summary>
        /// Client side: checks that what the host spawned arrived as the right things. Catches broken
        /// network prefab ids (a client spawning the wrong prefab) that host-only checks can't see.
        /// </summary>
        static IEnumerator ClientChecks()
        {
            yield return new WaitForSeconds(15f);
            int players = Player.PlayerAvatar.All.Count;
            bool hearth = Beacon.Hearth != null;
            bool director = RunDirector.Instance != null;
            int sites = BeaconSite.All.Count;
            bool local = Player.PlayerAvatar.Local != null;
            bool ok = players >= 2 && hearth && director && sites == BeaconSiteSpot.All.Count && local;
            Log($"[client] players {players}, local player {local}, hearth {hearth}, director {director}, sites {sites}/{BeaconSiteSpot.All.Count}: {(ok ? "CLIENT OK" : "CLIENT MISMATCH")}");
            // What the co-op HUD shows this client: every teammate's replicated name and health.
            var mates = new System.Collections.Generic.List<string>();
            foreach (Player.PlayerAvatar p in Player.PlayerAvatar.All)
            {
                if (p != Player.PlayerAvatar.Local) mates.Add($"{p.DisplayName} {p.Health.Fraction * 100f:0}%");
            }
            Log($"[client] teammates: {string.Join(", ", mates)}");

            while (true)
            {
                yield return new WaitForSeconds(20f);
                RunDirector run = RunDirector.Instance;
                int enemies = Enemies.Enemy.Alive.Count;
                int wrong = 0;
                foreach (Enemies.Enemy e in Enemies.Enemy.Alive) if (e.definition == null) wrong++;
                PlayerUpgrades mine = PlayerUpgrades.Local;
                HearthCart cart = HearthCart.Instance;
                Log($"[client] hearth road {cart?.Distance:0}m, {cart?.Status}, next {cart?.NextStopName}");
                Log($"[client] {run?.Phase} night {run?.Night}: enemies {enemies} ({wrong} without a definition), aether {run?.Aether}, " +
                    $"my upgrades {mine?.TotalStacks}, max health {mine?.CurrentValue(UpgradeStat.MaxHealth):0}, walk {mine?.CurrentValue(UpgradeStat.MoveSpeed):0.##}, " +
                    $"max pressure {mine?.CurrentValue(UpgradeStat.MaxPressure):0}");
            }
        }

        static int CountGuards()
        {
            int n = 0;
            foreach (Enemies.Enemy e in Enemies.Enemy.Alive) if (e.IsGuard) n++;
            return n;
        }

        static void Log(string message) => Debug.Log("[Smoke] " + message);
    }
}
