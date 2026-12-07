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

            BeaconSite site = BeaconSite.All[0];
            Log($"Site {site.DisplayName}: {site.State}, nest health {site.Health.Current}");
            site.TakeDamage(99999f); // also wakes its guardians
            yield return null;
            Log($"After destroying the nest: {site.State}, aether {RunDirector.Instance.Aether}, guards alive {CountGuards()}");

            bool claimed = site.TryClaimServer();
            yield return null;
            Log($"Claim: {claimed}, state {site.State}, beacon alive {site.Beacon.IsAlive}, aether {RunDirector.Instance.Aether}, zone owned {BeaconSite.ZoneOwned(site.Zone)}");
            Log($"Light at the new beacon (+5 m): {LightField.Query(site.transform.position + site.transform.forward * 5f + Vector3.up)}");

            // Put the host's player 14 m in front of the new beacon, facing it, for screenshots.
            Player.PlayerAvatar me = Player.PlayerAvatar.Local;
            if (me != null)
            {
                Vector3 toHearth = (Vector3.zero - site.transform.position).normalized;
                me.Controller.enabled = false;
                me.transform.SetPositionAndRotation(site.transform.position + toHearth * 14f + Vector3.up * 0.1f, Quaternion.LookRotation(-toHearth));
                me.Controller.enabled = true;
            }

            StartCoroutine(DawnDraftChecks());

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

            while (true)
            {
                yield return new WaitForSeconds(20f);
                RunDirector run = RunDirector.Instance;
                int enemies = Enemies.Enemy.Alive.Count;
                int wrong = 0;
                foreach (Enemies.Enemy e in Enemies.Enemy.Alive) if (e.definition == null) wrong++;
                PlayerUpgrades mine = PlayerUpgrades.Local;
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
