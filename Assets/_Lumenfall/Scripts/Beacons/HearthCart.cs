using Lumenfall.Lighting;
using Lumenfall.Player;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Beacons
{
    public enum CartStatus : byte
    {
        /// <summary>Parked: the next beacon on the road isn't relit yet.</summary>
        Waiting,
        /// <summary>On the road to the next beacon.</summary>
        Rolling,
        /// <summary>The driver has reined the horses in.</summary>
        Reined,
        /// <summary>Reached the last beacon on the road.</summary>
        Arrived,
    }

    /// <summary>
    /// The Hearth on wheels (design doc: "The Hearth cart"): a wagon hauled by two clockwork horses along
    /// the <see cref="HearthRoute"/>. It rolls to the next beacon as soon as that beacon is relit, refuels
    /// its boiler there, and loses light when the boiler runs dry. A fallen beacon behind it cuts the supply
    /// line and halves its speed. One player may drive: gallop, rein in, and aim the Hearth's searchlight.
    /// The server moves it; every machine places it from the replicated distance along the road.
    /// </summary>
    [RequireComponent(typeof(Beacon))]
    public class HearthCart : NetworkBehaviour
    {
        public static HearthCart Instance { get; private set; }
        public const ulong NoDriver = ulong.MaxValue;

        [Header("Road")]
        [Tooltip("Metres per second at a walk.")]
        public float walkSpeed = 2.2f;
        public float gallopMultiplier = 1.8f;
        [Tooltip("Speed multiplier while a beacon behind the cart has fallen.")]
        public float supplyCutMultiplier = 0.5f;

        [Header("Boiler")]
        [Tooltip("Seconds of fuel in a full boiler (refilled at each beacon reached).")]
        public float boilerSeconds = 240f;
        [Tooltip("Fuel seconds burned per second while galloping.")]
        public float gallopBurn = 2f;
        [Tooltip("Light radius multiplier when the boiler is dry.")]
        public float dryLightScale = 0.55f;

        [Header("Driver")]
        public Transform seat;
        [Tooltip("How close to the cart a player must be to climb up.")]
        public float mountReach = 4.5f;

        [Header("Visuals")]
        public LightSource hearthLight;
        public UnityEngine.Light hearthUnityLight;
        public Transform[] horses;

        readonly NetworkVariable<float> m_Distance = new NetworkVariable<float>(0f);
        readonly NetworkVariable<int> m_Stop = new NetworkVariable<int>(0);
        readonly NetworkVariable<float> m_Fuel = new NetworkVariable<float>(240f);
        readonly NetworkVariable<CartStatus> m_Status = new NetworkVariable<CartStatus>(CartStatus.Waiting);
        readonly NetworkVariable<bool> m_SupplyCut = new NetworkVariable<bool>(false);
        readonly NetworkVariable<ulong> m_Driver = new NetworkVariable<ulong>(NoDriver);
        readonly NetworkVariable<sbyte> m_Throttle = new NetworkVariable<sbyte>(0);

        float m_ShownDistance;
        float[] m_BaseRadii;
        float m_BaseRange;
        bool m_LightDry;
        Vector3[] m_HorseRest;
        float m_Gait;

        public float Distance => m_ShownDistance;
        public CartStatus Status => m_Status.Value;
        public float FuelFraction => boilerSeconds > 0f ? m_Fuel.Value / boilerSeconds : 0f;
        public bool BoilerDry => m_Fuel.Value <= 0f;
        public bool SupplyCut => m_SupplyCut.Value;
        public int Throttle => m_Throttle.Value;
        public bool HasDriver => m_Driver.Value != NoDriver;
        public bool IsDriver(ulong clientId) => m_Driver.Value == clientId;
        public ulong DriverId => m_Driver.Value;

        public Vector3 SeatPosition => seat != null ? seat.position : transform.position + Vector3.up * 1.5f;
        public Vector3 DismountPosition => transform.position + transform.right * 2.8f + Vector3.up * 0.1f;

        HearthRoute Route => HearthRoute.Instance;

        /// <summary>Name of the beacon the cart is parked at (or last reached).</summary>
        public string CurrentStopName
        {
            get
            {
                if (Route == null || m_Stop.Value == 0) return "the plaza";
                Route.Stop(m_Stop.Value, out _, out int zone);
                return BeaconSiteSpot.NameOf(zone);
            }
        }

        /// <summary>The beacon site the cart goes to next, or null at the end of the road.</summary>
        public BeaconSite NextSite
        {
            get
            {
                if (Route == null || m_Stop.Value + 1 >= Route.StopCount) return null;
                Route.Stop(m_Stop.Value + 1, out _, out int zone);
                foreach (BeaconSite site in BeaconSite.All) if (site.Zone == zone) return site;
                return null;
            }
        }

        public string NextStopName
        {
            get
            {
                if (Route == null || m_Stop.Value + 1 >= Route.StopCount) return null;
                Route.Stop(m_Stop.Value + 1, out _, out int zone);
                return BeaconSiteSpot.NameOf(zone);
            }
        }

        /// <summary>Metres of road left to the next stop (0 when parked at the end).</summary>
        public float RoadToNext
        {
            get
            {
                if (Route == null || m_Stop.Value + 1 >= Route.StopCount) return 0f;
                Route.Stop(m_Stop.Value + 1, out float d, out _);
                return Mathf.Max(0f, d - m_ShownDistance);
            }
        }

        void Awake()
        {
            if (hearthLight != null && hearthLight.bandRadii != null)
            {
                m_BaseRadii = (float[])hearthLight.bandRadii.Clone();
            }
            if (hearthUnityLight != null) m_BaseRange = hearthUnityLight.range;
            if (horses != null)
            {
                m_HorseRest = new Vector3[horses.Length];
                for (int i = 0; i < horses.Length; i++) m_HorseRest[i] = horses[i] != null ? horses[i].localPosition : Vector3.zero;
            }
        }

        public override void OnNetworkSpawn()
        {
            Instance = this;
            m_ShownDistance = m_Distance.Value;
            if (IsServer)
            {
                m_Fuel.Value = boilerSeconds;
            }
            Place(m_ShownDistance, true);
        }

        public override void OnNetworkDespawn()
        {
            if (Instance == this) Instance = null;
        }

        /// <summary>Server only. Back to the start of the road with a full boiler, for a new run.</summary>
        public void ResetServer()
        {
            if (!IsServer) return;
            m_Distance.Value = 0f;
            m_Stop.Value = 0;
            m_Fuel.Value = boilerSeconds;
            m_Status.Value = CartStatus.Waiting;
            m_SupplyCut.Value = false;
            m_Driver.Value = NoDriver;
            m_Throttle.Value = 0;
        }

        // ---------------------------------------------------------------- driver (server)

        /// <summary>Server only. Seats a player if the seat is free and they're close enough.</summary>
        public bool TryMountServer(PlayerAvatar player)
        {
            if (!IsServer || player == null || !player.IsAlive || HasDriver) return false;
            if (Vector3.Distance(player.transform.position, transform.position) > mountReach + 2f) return false;
            m_Driver.Value = player.OwnerClientId;
            m_Throttle.Value = 0;
            Debug.Log($"[Run] {player.DisplayName} took the reins");
            return true;
        }

        /// <summary>Server only. The driver jumps down.</summary>
        public void DismountServer(ulong clientId)
        {
            if (!IsServer || m_Driver.Value != clientId) return;
            m_Driver.Value = NoDriver;
            m_Throttle.Value = 0;
        }

        /// <summary>Server only. -1 rein in, 0 walk, +1 gallop. Ignored unless sent by the driver.</summary>
        public void SetThrottleServer(ulong clientId, int throttle)
        {
            if (!IsServer || m_Driver.Value != clientId) return;
            m_Throttle.Value = (sbyte)Mathf.Clamp(throttle, -1, 1);
        }

        // ---------------------------------------------------------------- tick

        void Update()
        {
            if (!IsSpawned)
            {
                return;
            }
            if (IsServer)
            {
                ServerTick(Time.deltaTime);
                m_ShownDistance = m_Distance.Value;
            }
            else
            {
                // Glide toward the replicated distance; snap if far off (a new run, a late join).
                float target = m_Distance.Value;
                float gap = target - m_ShownDistance;
                m_ShownDistance = Mathf.Abs(gap) > 6f ? target : Mathf.MoveTowards(m_ShownDistance, target, (walkSpeed * gallopMultiplier + Mathf.Abs(gap)) * Time.deltaTime);
            }
            Place(m_ShownDistance, false);
            UpdateLight();
            AnimateHorses(Time.deltaTime);
        }

        void ServerTick(float dt)
        {
            HearthRoute route = Route;
            if (route == null)
            {
                return;
            }

            CheckDriver();

            // Supply line: every beacon already passed must still stand.
            bool cut = false;
            for (int s = 1; s <= m_Stop.Value; s++)
            {
                route.Stop(s, out _, out int passedZone);
                if (!BeaconSite.ZoneOwned(passedZone)) cut = true;
            }
            if (cut != m_SupplyCut.Value)
            {
                m_SupplyCut.Value = cut;
                Debug.Log(cut ? "[Run] Supply line cut: a beacon behind the Hearth has fallen" : "[Run] Supply line restored");
            }

            CartStatus status;
            bool moving = false;
            if (m_Stop.Value + 1 >= route.StopCount)
            {
                status = CartStatus.Arrived;
            }
            else
            {
                route.Stop(m_Stop.Value + 1, out float stopDistance, out int zone);
                if (!BeaconSite.ZoneOwned(zone))
                {
                    status = CartStatus.Waiting;
                }
                else if (m_Throttle.Value < 0)
                {
                    status = CartStatus.Reined;
                }
                else
                {
                    status = CartStatus.Rolling;
                    float speed = CartMath.Speed(walkSpeed, m_Throttle.Value, gallopMultiplier, m_Fuel.Value > 0f, cut, supplyCutMultiplier);
                    float next = Mathf.MoveTowards(m_Distance.Value, stopDistance, speed * dt);
                    moving = next != m_Distance.Value;
                    m_Distance.Value = next;
                    if (next >= stopDistance - 0.001f)
                    {
                        m_Stop.Value++;
                        m_Fuel.Value = boilerSeconds;
                        Debug.Log($"[Run] Hearth arrived at {BeaconSiteSpot.NameOf(zone)} (boiler refilled)");
                        status = m_Stop.Value + 1 >= route.StopCount ? CartStatus.Arrived : CartStatus.Waiting;
                    }
                }
                if (status == CartStatus.Rolling && m_Status.Value != CartStatus.Rolling)
                {
                    Debug.Log($"[Run] Hearth rolling to {BeaconSiteSpot.NameOf(zone)}");
                }
            }
            m_Status.Value = status;

            if (status == CartStatus.Arrived)
            {
                return; // journey's end: the boiler is banked
            }
            bool wasDry = m_Fuel.Value <= 0f;
            m_Fuel.Value = Mathf.Max(0f, m_Fuel.Value - CartMath.Burn(dt, moving, m_Throttle.Value, gallopBurn));
            if (!wasDry && m_Fuel.Value <= 0f)
            {
                Debug.Log("[Run] Hearth boiler dry: its light is failing");
            }
        }

        /// <summary>A driver who died or left gives up the seat.</summary>
        void CheckDriver()
        {
            if (!HasDriver) return;
            foreach (PlayerAvatar p in PlayerAvatar.All)
            {
                if (p.OwnerClientId == m_Driver.Value && p.IsAlive) return;
            }
            m_Driver.Value = NoDriver;
            m_Throttle.Value = 0;
        }

        // ---------------------------------------------------------------- visuals (every machine)

        void Place(float distance, bool snap)
        {
            HearthRoute route = Route;
            if (route == null)
            {
                return;
            }
            Vector3 position = route.PointAt(distance, out Vector3 direction);
            transform.position = position;
            Quaternion facing = Quaternion.LookRotation(direction, Vector3.up);
            transform.rotation = snap ? facing : Quaternion.RotateTowards(transform.rotation, facing, 90f * Time.deltaTime);
        }

        /// <summary>A dry boiler shrinks the Hearth's light (and with it the rings, pressure refill and lit sockets).</summary>
        void UpdateLight()
        {
            bool dry = BoilerDry;
            if (dry == m_LightDry || hearthLight == null || m_BaseRadii == null)
            {
                return;
            }
            m_LightDry = dry;
            float scale = dry ? dryLightScale : 1f;
            var radii = new float[m_BaseRadii.Length];
            for (int i = 0; i < radii.Length; i++) radii[i] = m_BaseRadii[i] * scale;
            hearthLight.bandRadii = radii;
            if (hearthUnityLight != null) hearthUnityLight.range = m_BaseRange * scale;
        }

        void AnimateHorses(float dt)
        {
            if (horses == null || m_HorseRest == null)
            {
                return;
            }
            bool moving = m_Status.Value == CartStatus.Rolling;
            float rate = !moving ? 0f : m_Throttle.Value > 0 ? 9f : 5f;
            m_Gait += rate * dt;
            for (int i = 0; i < horses.Length; i++)
            {
                if (horses[i] == null) continue;
                float phase = m_Gait + i * Mathf.PI * 0.5f;
                float bob = moving ? Mathf.Abs(Mathf.Sin(phase)) * 0.12f : 0f;
                horses[i].localPosition = m_HorseRest[i] + Vector3.up * bob;
                horses[i].localRotation = Quaternion.Euler(moving ? Mathf.Sin(phase) * 4f : 0f, 0f, 0f);
            }
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() => Instance = null;
    }
}
