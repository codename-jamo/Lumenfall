using System.Collections.Generic;
using Lumenfall.Combat;
using Lumenfall.Player;
using Lumenfall.Run;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Beacons
{
    public enum SiteState : byte
    {
        /// <summary>A Murk Nest holds the site. Destroy its heart to open it.</summary>
        Nest,
        /// <summary>Cleared: raise a beacon here for aether.</summary>
        Open,
        /// <summary>Your beacon stands: the zone is lit, its sockets are yours, it pays at dawn and gets attacked at night.</summary>
        Owned,
        /// <summary>Your beacon was wrecked: the zone is dark. Reclaim it at a higher cost.</summary>
        Fallen,
    }

    /// <summary>
    /// One zone's beacon site (design doc: Territory and beacons). Starts as a Murk Nest; players destroy
    /// its heart, then spend aether to raise an arc beacon that lights the zone and unlocks its sockets.
    /// One Health serves as the nest heart and then as the beacon. Server-authoritative; clients read the state.
    /// </summary>
    [RequireComponent(typeof(Beacon), typeof(Health))]
    public class BeaconSite : NetworkBehaviour, IDamageable
    {
        static readonly List<BeaconSite> s_All = new List<BeaconSite>();
        public static IReadOnlyList<BeaconSite> All => s_All;

        [Header("Nest")]
        public float nestHealth = 220f;
        [Tooltip("Guardians wake when a player comes this close.")]
        public float wakeRadius = 20f;
        public int guardWisps = 3;
        public int guardHusks = 1;

        [Header("Beacon")]
        [Tooltip("A handful of Murk wrecks 300 in ~15 s; this gives players time to come back and defend.")]
        public float beaconHealth = 450f;

        [Header("Visual roots, toggled by state")]
        public GameObject nestVisual;
        public GameObject foundationVisual;
        public GameObject pylonVisual;
        public GameObject lampVisual;

        readonly NetworkVariable<SiteState> m_State = new NetworkVariable<SiteState>(SiteState.Nest);
        readonly NetworkVariable<int> m_Zone = new NetworkVariable<int>(1);
        readonly NetworkVariable<int> m_TimesLost = new NetworkVariable<int>(0);

        Beacon m_Beacon;
        Health m_Health;
        bool m_Woken;
        int m_PendingZone = -1;

        public SiteState State => m_State.Value;
        public int Zone => m_Zone.Value;
        public string DisplayName => BeaconSiteSpot.NameOf(m_Zone.Value);
        public Health Health => m_Health;
        public Beacon Beacon => m_Beacon;
        public bool CanClaim => m_State.Value == SiteState.Open || m_State.Value == SiteState.Fallen;
        public int ClaimCost => WaveMath.ClaimCost(m_TimesLost.Value);

        public bool CanTakeDamage => m_State.Value == SiteState.Nest && !m_Health.IsDead;

        void Awake()
        {
            m_Beacon = GetComponent<Beacon>();
            m_Health = GetComponent<Health>();
        }

        /// <summary>Server only. Sets the zone before Spawn.</summary>
        public void AssignZone(int zone)
        {
            m_PendingZone = zone;
        }

        public override void OnNetworkSpawn()
        {
            s_All.Add(this);
            m_State.OnValueChanged += OnStateChanged;
            if (IsServer)
            {
                if (m_PendingZone >= 0) m_Zone.Value = m_PendingZone;
                m_Health.DiedServer += OnDiedServer;
                ResetServer();
            }
            ApplyVisuals(m_State.Value);
        }

        public override void OnNetworkDespawn()
        {
            s_All.Remove(this);
            m_State.OnValueChanged -= OnStateChanged;
            if (m_Health != null) m_Health.DiedServer -= OnDiedServer;
        }

        /// <summary>Server only. Back to an untouched nest, for a new run.</summary>
        public void ResetServer()
        {
            if (!IsServer) return;
            m_Woken = false;
            m_TimesLost.Value = 0;
            m_Beacon.SetLitServer(false);
            m_Health.SetMaxAndFill(nestHealth);
            m_State.Value = SiteState.Nest;
        }

        void Update()
        {
            if (!IsServer || !IsSpawned || m_State.Value != SiteState.Nest || m_Woken)
            {
                return;
            }
            if (PlayerAvatar.NearestAlive(transform.position, wakeRadius) != null)
            {
                Wake();
            }
        }

        void Wake()
        {
            m_Woken = true;
            RunDirector director = RunDirector.Instance;
            if (director == null) return;
            int total = guardWisps + guardHusks;
            for (int i = 0; i < total; i++)
            {
                float a = (i + 0.5f) / total * Mathf.PI * 2f;
                Vector3 post = transform.position + new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)) * 3.5f;
                director.SpawnGuard(i < guardHusks ? director.husk : director.wisp, post, this);
            }
            WakeFxRpc();
        }

        /// <summary>Server only. Players' weapons and beams hurt the nest heart (only while it's a nest).</summary>
        public bool TakeDamage(float amount)
        {
            if (!IsServer || !CanTakeDamage)
            {
                return false;
            }
            if (!m_Woken) Wake(); // Shooting a nest from range still rouses it.
            m_Health.ApplyDamage(amount);
            return m_Health.IsDead;
        }

        /// <summary>Server only. Raises the beacon if the team can pay. Returns true on success.</summary>
        public bool TryClaimServer()
        {
            if (!IsServer || !CanClaim) return false;
            RunDirector director = RunDirector.Instance;
            if (director == null || !director.TrySpendAether(ClaimCost)) return false;

            m_Health.SetMaxAndFill(beaconHealth);
            m_Beacon.SetLitServer(true);
            m_State.Value = SiteState.Owned;
            Debug.Log($"[Run] Beacon raised at {DisplayName}");
            return true;
        }

        void OnDiedServer(Health _)
        {
            if (m_State.Value == SiteState.Nest)
            {
                m_State.Value = SiteState.Open;
                RunDirector.Instance?.AddAether(WaveMath.NestBounty);
                Debug.Log($"[Run] Nest destroyed at {DisplayName}");
            }
            else if (m_State.Value == SiteState.Owned)
            {
                m_Beacon.SetLitServer(false);
                m_TimesLost.Value++;
                m_State.Value = SiteState.Fallen;
                Debug.Log($"[Run] Beacon lost at {DisplayName}");
            }
        }

        void OnStateChanged(SiteState previous, SiteState current)
        {
            ApplyVisuals(current);
            Vector3 core = transform.position + Vector3.up * 1.5f;
            switch (current)
            {
                case SiteState.Open when previous == SiteState.Nest:
                    // The nest heart bursts.
                    PrototypeFx.Puff(core, Vector3.up, new Color(0.05f, 0.06f, 0.07f, 0.9f), 30, 3f, 1.6f);
                    PrototypeFx.Sparks(core, Vector3.up, new Color(0.4f, 1f, 0.9f), 40, 9f, 0.7f);
                    PrototypeFx.FlashLight(core, new Color(0.4f, 1f, 0.9f), 14f, 6f, 0.4f);
                    PrototypeAudio.Play(Sfx.Kill, transform.position, 1f, 0f);
                    break;
                case SiteState.Owned:
                    // The arc lamp strikes and the smog pulls back.
                    Vector3 lamp = transform.position + Vector3.up * 4.2f;
                    PrototypeFx.Sparks(lamp, Vector3.up, new Color(1f, 0.85f, 0.55f), 50, 10f, 0.8f);
                    PrototypeFx.FlashLight(lamp, new Color(1f, 0.8f, 0.5f), 25f, 10f, 0.5f);
                    PrototypeFx.Burst(lamp, 6f, new Color(1f, 0.8f, 0.5f));
                    PrototypeAudio.Play(Sfx.Build, transform.position, 1f, 0f);
                    PrototypeAudio.Play(Sfx.Steam, transform.position, 0.8f);
                    break;
                case SiteState.Fallen:
                    PrototypeFx.Sparks(core + Vector3.up * 2.5f, Vector3.down, new Color(1f, 0.6f, 0.3f), 30, 6f, 0.6f);
                    PrototypeFx.Puff(core, Vector3.up, new Color(0.05f, 0.06f, 0.07f, 0.9f), 20, 2f, 1.4f);
                    PrototypeAudio.Play(Sfx.Hurt, transform.position, 1f, 0f);
                    break;
            }
        }

        [Rpc(SendTo.ClientsAndHost)]
        void WakeFxRpc()
        {
            Vector3 core = transform.position + Vector3.up * 1.5f;
            PrototypeFx.Puff(core, Vector3.up * 2f, new Color(0.04f, 0.05f, 0.06f, 0.9f), 24, 4f, 1.8f);
            PrototypeAudio.Play(Sfx.Kill, transform.position, 0.9f, 0f);
        }

        void ApplyVisuals(SiteState state)
        {
            if (nestVisual != null) nestVisual.SetActive(state == SiteState.Nest);
            if (foundationVisual != null) foundationVisual.SetActive(state == SiteState.Open || state == SiteState.Fallen);
            if (pylonVisual != null) pylonVisual.SetActive(state == SiteState.Owned || state == SiteState.Fallen);
            if (lampVisual != null) lampVisual.SetActive(state == SiteState.Owned);
        }

        // ---------------------------------------------------------------- territory queries

        /// <summary>Whether the team holds a zone. Zone 0 (the Hearth's) is always held.</summary>
        public static bool ZoneOwned(int zone)
        {
            if (zone <= 0) return true;
            for (int i = 0; i < s_All.Count; i++)
            {
                BeaconSite site = s_All[i];
                if (site.Zone == zone) return site.State == SiteState.Owned && site.m_Beacon.IsAlive;
            }
            return false;
        }

        /// <summary>Outer beacons currently standing (the Hearth not included).</summary>
        public static int OwnedCount
        {
            get
            {
                int n = 0;
                for (int i = 0; i < s_All.Count; i++)
                {
                    if (s_All[i].State == SiteState.Owned) n++;
                }
                return n;
            }
        }

        /// <summary>Nearest site within a radius that a player could claim, or null.</summary>
        public static BeaconSite NearestClaimable(Vector3 position, float radius)
        {
            BeaconSite best = null;
            float bestSqr = radius * radius;
            for (int i = 0; i < s_All.Count; i++)
            {
                BeaconSite site = s_All[i];
                float d = (site.transform.position - position).sqrMagnitude;
                if (site.CanClaim && d <= bestSqr)
                {
                    bestSqr = d;
                    best = site;
                }
            }
            return best;
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() => s_All.Clear();
    }
}
