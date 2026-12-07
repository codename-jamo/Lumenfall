using System;
using System.Collections.Generic;
using Lumenfall.Combat;
using Lumenfall.Enemies;
using Lumenfall.Player;
using Lumenfall.Run;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Upgrades
{
    /// <summary>Up to three pool indices offered to one player at Dawn; -1 marks an empty slot.</summary>
    public struct DraftOffer : INetworkSerializable, IEquatable<DraftOffer>
    {
        public int a, b, c;

        public static DraftOffer None => new DraftOffer { a = -1, b = -1, c = -1 };

        public bool IsOpen => a >= 0 || b >= 0 || c >= 0;

        /// <summary>Pool index in a card slot (0..2), or -1.</summary>
        public int Get(int slot) => slot == 0 ? a : slot == 1 ? b : slot == 2 ? c : -1;

        public int[] ToArray() => new[] { a, b, c };

        public static DraftOffer From(IReadOnlyList<int> picks)
        {
            return new DraftOffer
            {
                a = picks.Count > 0 ? picks[0] : -1,
                b = picks.Count > 1 ? picks[1] : -1,
                c = picks.Count > 2 ? picks[2] : -1,
            };
        }

        public void NetworkSerialize<T>(BufferSerializer<T> serializer) where T : IReaderWriter
        {
            serializer.SerializeValue(ref a);
            serializer.SerializeValue(ref b);
            serializer.SerializeValue(ref c);
        }

        public bool Equals(DraftOffer other) => a == other.a && b == other.b && c == other.c;
        public override bool Equals(object obj) => obj is DraftOffer o && Equals(o);
        public override int GetHashCode() => (a * 397 ^ b) * 397 ^ c;
    }

    /// <summary>
    /// A player's run upgrades. At Dawn the server rolls each player three offers (readable only by their
    /// owner), the owner sends its pick by RPC, and the server validates and adds a stack. Stacks are a
    /// server-written list every machine reads; each machine recomputes the stats from them, so the server
    /// has the real numbers (health, lantern) and the owner has its move speed (movement is owner-authoritative).
    /// Stacks reset when a new run starts.
    /// </summary>
    [RequireComponent(typeof(PlayerAvatar))]
    public class PlayerUpgrades : NetworkBehaviour
    {
        static readonly List<PlayerUpgrades> s_All = new List<PlayerUpgrades>();
        static readonly System.Random s_Rng = new System.Random();

        public static IReadOnlyList<PlayerUpgrades> All => s_All;

        /// <summary>This machine's own player.</summary>
        public static PlayerUpgrades Local { get; private set; }

        /// <summary>True while the local player has a draft to pick from (draft keys take priority).</summary>
        public static bool LocalDraftOpen => Local != null && Local.DraftOpen;

        [Tooltip("Everything the Dawn draft can offer. Order is the network id, so keep it the same on every build.")]
        public UpgradeDefinition[] pool;

        [Tooltip("Heal-on-kill upgrades trigger for enemies that die within this many metres of you.")]
        public float healOnKillRadius = 15f;

        readonly NetworkList<int> m_Stacks = new NetworkList<int>();

        readonly NetworkVariable<DraftOffer> m_Offer = new NetworkVariable<DraftOffer>(
            DraftOffer.None, NetworkVariableReadPermission.Owner, NetworkVariableWritePermission.Server);

        PlayerAvatar m_Avatar;
        PlayerMotor m_Motor;
        PlayerLantern m_Lantern;
        readonly List<UpgradeEffect> m_Effects = new List<UpgradeEffect>();
        readonly List<int> m_StackCache = new List<int>();

        // Prefab values, the same on every machine; upgrades are applied on top of these.
        float m_BaseHealth, m_BaseWalk, m_BaseSprint;
        float m_BaseMaxPressure, m_BaseBeamDamage, m_BaseBeamDrain, m_BaseVentDamage, m_BaseVentCost, m_BaseRecharge;

        /// <summary>Health restored when an enemy dies near you (Second Wind).</summary>
        public float HealOnKill { get; private set; }

        /// <summary>Owner and server: the open offer (non-owners always see none).</summary>
        public DraftOffer Offer => m_Offer.Value;
        public bool DraftOpen => IsSpawned && m_Offer.Value.IsOpen;

        public int StacksOf(int poolIndex) => poolIndex >= 0 && poolIndex < m_Stacks.Count ? m_Stacks[poolIndex] : 0;

        public UpgradeDefinition Definition(int poolIndex) =>
            pool != null && poolIndex >= 0 && poolIndex < pool.Length ? pool[poolIndex] : null;

        public int TotalStacks
        {
            get
            {
                int n = 0;
                foreach (int s in m_Stacks) n += s;
                return n;
            }
        }

        void Awake()
        {
            m_Avatar = GetComponent<PlayerAvatar>();
            m_Motor = GetComponent<PlayerMotor>();
            m_Lantern = GetComponent<PlayerLantern>();

            m_BaseHealth = GetComponent<Health>().Max;
            if (m_Motor != null)
            {
                m_BaseWalk = m_Motor.walkSpeed;
                m_BaseSprint = m_Motor.sprintSpeed;
            }
            if (m_Lantern != null)
            {
                m_BaseMaxPressure = m_Lantern.maxPressure;
                m_BaseBeamDamage = m_Lantern.beamDamagePerSecond;
                m_BaseBeamDrain = m_Lantern.beamDrainPerSecond;
                m_BaseVentDamage = m_Lantern.ventDamage;
                m_BaseVentCost = m_Lantern.ventCost;
                m_BaseRecharge = m_Lantern.beaconRechargePerSecond;
            }

            if (pool != null)
            {
                foreach (UpgradeDefinition d in pool)
                {
                    // A missing asset keeps its slot (indices are the network ids) but does nothing and is
                    // never offered (OpenDraftServer treats it as maxed).
                    m_Effects.Add(d != null ? d.Effect : new UpgradeEffect(UpgradeStat.HealOnKill, StackMode.Add, 0f, 1));
                }
            }
        }

        public override void OnNetworkSpawn()
        {
            s_All.Add(this);
            if (IsOwner) Local = this;
            m_Stacks.OnListChanged += OnStacksChanged;
            if (IsServer)
            {
                m_Stacks.Clear();
                for (int i = 0; i < m_Effects.Count; i++) m_Stacks.Add(0);
                m_Offer.Value = DraftOffer.None;
                Enemy.KilledServer += OnEnemyKilledServer;
            }
            ApplyStats();
        }

        public override void OnNetworkDespawn()
        {
            s_All.Remove(this);
            if (Local == this) Local = null;
            m_Stacks.OnListChanged -= OnStacksChanged;
            Enemy.KilledServer -= OnEnemyKilledServer;
        }

        void OnStacksChanged(NetworkListEvent<int> _)
        {
            ApplyStats();
        }

        // ------------------------------------------------------------------ the draft

        /// <summary>Owner only. Picks the card in a slot (0..2); the server decides if it counts.</summary>
        public void RequestPick(int slot)
        {
            if (!IsOwner || !DraftOpen) return;
            int choice = m_Offer.Value.Get(slot);
            if (choice >= 0) PickRpc(choice);
        }

        [Rpc(SendTo.Server)]
        void PickRpc(int poolIndex)
        {
            TryPickServer(poolIndex);
        }

        /// <summary>
        /// Server only. Adds a stack of an offered upgrade and closes the draft. Rejected unless it's Dawn,
        /// the draft is open, the upgrade was one of the offers, and it isn't maxed.
        /// </summary>
        public bool TryPickServer(int poolIndex, bool auto = false)
        {
            if (!IsServer || !IsSpawned) return false;
            RunDirector run = RunDirector.Instance;
            if (run == null || run.Phase != RunPhase.Dawn) return false;
            DraftOffer offer = m_Offer.Value;
            if (!offer.IsOpen || !UpgradeMath.IsValidPick(offer.ToArray(), poolIndex)) return false;
            if (poolIndex >= m_Effects.Count || !UpgradeMath.CanStack(m_Effects[poolIndex], m_Stacks[poolIndex])) return false;

            UpgradeDefinition def = pool[poolIndex];
            float before = CurrentValue(def.stat);
            m_Stacks[poolIndex] = m_Stacks[poolIndex] + 1;
            m_Offer.Value = DraftOffer.None;
            ApplyStats();
            Debug.Log($"[Upgrades] Player {OwnerClientId} {(auto ? "auto-picked" : "picked")} {def.displayName} " +
                      $"({m_Stacks[poolIndex]}/{def.maxStacks}): {def.stat} {before:0.##} -> {CurrentValue(def.stat):0.##}");
            return true;
        }

        /// <summary>Server only. Rolls three fresh offers for this player. Returns false if nothing is left to offer.</summary>
        public bool OpenDraftServer()
        {
            if (!IsServer) return false;
            var picks = new List<int>(UpgradeMath.OffersPerDraft);
            m_StackCache.Clear();
            for (int i = 0; i < m_Stacks.Count; i++) m_StackCache.Add(pool[i] != null ? m_Stacks[i] : 1);
            UpgradeMath.DrawOffers(m_Effects, m_StackCache, UpgradeMath.OffersPerDraft, s_Rng, picks);
            m_Offer.Value = DraftOffer.From(picks);
            return picks.Count > 0;
        }

        /// <summary>Server only. Offers every player a draft at Dawn.</summary>
        public static void OpenDraftsServer()
        {
            foreach (PlayerUpgrades p in s_All) p.OpenDraftServer();
        }

        /// <summary>Server: how many players still have an open draft.</summary>
        public static int OpenDraftCount
        {
            get
            {
                int n = 0;
                foreach (PlayerUpgrades p in s_All) if (p.DraftOpen) n++;
                return n;
            }
        }

        /// <summary>Server only. Dawn is over: anyone who didn't choose gets their first offer.</summary>
        public static void AutoPickOpenDraftsServer()
        {
            foreach (PlayerUpgrades p in s_All)
            {
                if (p.DraftOpen && !p.TryPickServer(p.m_Offer.Value.a, auto: true))
                {
                    p.m_Offer.Value = DraftOffer.None;
                }
            }
        }

        /// <summary>Server only. A new run: every player loses their upgrades.</summary>
        public static void ResetAllServer()
        {
            foreach (PlayerUpgrades p in s_All)
            {
                if (!p.IsServer) continue;
                for (int i = 0; i < p.m_Stacks.Count; i++)
                {
                    if (p.m_Stacks[i] != 0) p.m_Stacks[i] = 0;
                }
                p.m_Offer.Value = DraftOffer.None;
                p.ApplyStats();
            }
        }

        // ------------------------------------------------------------------ stats

        float Stat(float baseValue, UpgradeStat stat) => UpgradeMath.StatValue(baseValue, stat, m_Effects, m_StackCache);

        /// <summary>Recomputes every upgraded number from the stacks. Runs on every machine.</summary>
        void ApplyStats()
        {
            m_StackCache.Clear();
            foreach (int s in m_Stacks) m_StackCache.Add(s);

            // Max health replicates through Health itself, so only the server writes it.
            if (IsServer) m_Avatar.Health.SetMaxServer(Stat(m_BaseHealth, UpgradeStat.MaxHealth));

            if (m_Motor != null)
            {
                m_Motor.walkSpeed = Stat(m_BaseWalk, UpgradeStat.MoveSpeed);
                m_Motor.sprintSpeed = Stat(m_BaseSprint, UpgradeStat.MoveSpeed);
            }
            if (m_Lantern != null)
            {
                m_Lantern.maxPressure = Stat(m_BaseMaxPressure, UpgradeStat.MaxPressure);
                m_Lantern.beamDamagePerSecond = Stat(m_BaseBeamDamage, UpgradeStat.BeamDamage);
                m_Lantern.beamDrainPerSecond = Stat(m_BaseBeamDrain, UpgradeStat.BeamDrain);
                m_Lantern.ventDamage = Stat(m_BaseVentDamage, UpgradeStat.VentDamage);
                m_Lantern.ventCost = Stat(m_BaseVentCost, UpgradeStat.VentCost);
                m_Lantern.beaconRechargePerSecond = Stat(m_BaseRecharge, UpgradeStat.BeaconRecharge);
            }
            HealOnKill = Stat(0f, UpgradeStat.HealOnKill);
        }

        /// <summary>The live value of a stat on this machine (for logs and the HUD).</summary>
        public float CurrentValue(UpgradeStat stat)
        {
            switch (stat)
            {
                case UpgradeStat.MaxHealth: return m_Avatar.Health.Max;
                case UpgradeStat.MoveSpeed: return m_Motor != null ? m_Motor.walkSpeed : 0f;
                case UpgradeStat.MaxPressure: return m_Lantern != null ? m_Lantern.maxPressure : 0f;
                case UpgradeStat.BeamDamage: return m_Lantern != null ? m_Lantern.beamDamagePerSecond : 0f;
                case UpgradeStat.BeamDrain: return m_Lantern != null ? m_Lantern.beamDrainPerSecond : 0f;
                case UpgradeStat.VentDamage: return m_Lantern != null ? m_Lantern.ventDamage : 0f;
                case UpgradeStat.VentCost: return m_Lantern != null ? m_Lantern.ventCost : 0f;
                case UpgradeStat.BeaconRecharge: return m_Lantern != null ? m_Lantern.beaconRechargePerSecond : 0f;
                case UpgradeStat.HealOnKill: return HealOnKill;
                default: return 0f;
            }
        }

        void OnEnemyKilledServer(Enemy enemy)
        {
            if (HealOnKill <= 0f || !m_Avatar.IsAlive || enemy == null) return;
            if ((enemy.transform.position - transform.position).sqrMagnitude <= healOnKillRadius * healOnKillRadius)
            {
                m_Avatar.Health.Heal(HealOnKill);
            }
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics()
        {
            s_All.Clear();
            Local = null;
        }
    }
}
