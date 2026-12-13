using Lumenfall.Beacons;
using Lumenfall.Run;
using Lumenfall.Traps;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Player
{
    /// <summary>
    /// Builds traps on sockets. The owner looks at an empty socket and presses 1 or 2;
    /// the server checks distance, occupancy and aether, then spawns the trap.
    /// </summary>
    [RequireComponent(typeof(PlayerAvatar))]
    public class PlayerBuilder : NetworkBehaviour
    {
        [Tooltip("Trap choices in key order: index 0 = key 1, index 1 = key 2.")]
        public TrapDefinition[] trapOptions;

        public float reach = 5f;
        public float maxAngle = 40f;

        PlayerAvatar m_Avatar;

        [Tooltip("How close you must be to a cleared beacon site to raise it.")]
        public float claimReach = 6f;

        /// <summary>Owner only. The empty socket the player is looking at, for the HUD prompt.</summary>
        public TrapSocket TargetSocket { get; private set; }

        /// <summary>Owner only. A cleared beacon site in reach, for the HUD prompt.</summary>
        public BeaconSite TargetSite { get; private set; }

        /// <summary>Owner only. Close enough to the Hearth cart to climb up and drive (E).</summary>
        public bool CanMount { get; private set; }

        /// <summary>Owner only. On the Hearth cart's box seat.</summary>
        public bool Driving { get; private set; }

        int m_SentThrottle;

        void Awake()
        {
            m_Avatar = GetComponent<PlayerAvatar>();
        }

        void Update()
        {
            if (!IsSpawned || !IsOwner)
            {
                return;
            }

            HearthCart cart = HearthCart.Instance;
            Driving = cart != null && cart.IsDriver(OwnerClientId);
            if (Driving)
            {
                // On the box seat: W gallops, S reins in, Space or E jumps down. Building waits until you're off.
                TargetSite = null;
                TargetSocket = null;
                CanMount = false;
                Vector2 move = PrototypeInput.Move;
                int throttle = move.y > 0.5f ? 1 : move.y < -0.5f ? -1 : 0;
                if (throttle != m_SentThrottle)
                {
                    m_SentThrottle = throttle;
                    ThrottleRpc(throttle);
                }
                if (PrototypeInput.JumpPressed || PrototypeInput.InteractPressed)
                {
                    DismountRpc();
                }
                return;
            }
            m_SentThrottle = 0;

            TargetSite = m_Avatar.IsAlive ? BeaconSite.NearestClaimable(transform.position, claimReach) : null;
            CanMount = TargetSite == null && m_Avatar.IsAlive && cart != null && !cart.HasDriver
                && Vector3.Distance(cart.transform.position, transform.position) <= cart.mountReach;
            if (TargetSite != null && PrototypeInput.InteractPressed)
            {
                ClaimRpc(TargetSite.NetworkObject);
            }
            else if (CanMount && PrototypeInput.InteractPressed)
            {
                MountRpc();
            }

            TargetSocket = m_Avatar.IsAlive ? FindTargetSocket() : null;
            if (TargetSocket == null || !TargetSocket.ZoneOwned || Upgrades.PlayerUpgrades.LocalDraftOpen) // 1/2 pick upgrade cards while a draft is open
            {
                return;
            }

            if (PrototypeInput.Build1Pressed)
            {
                BuildRpc(TargetSocket.id, 0);
            }
            else if (PrototypeInput.Build2Pressed)
            {
                BuildRpc(TargetSocket.id, 1);
            }
        }

        TrapSocket FindTargetSocket()
        {
            TrapSocket best = null;
            float bestScore = float.MaxValue;
            Vector3 eye = m_Avatar.AimOrigin;
            Vector3 aim = m_Avatar.AimDirection;
            foreach (TrapSocket socket in TrapSocket.All)
            {
                if (socket.IsOccupied)
                {
                    continue;
                }
                Vector3 offset = socket.transform.position - eye;
                float distance = offset.magnitude;
                if (distance > reach + 1.5f)
                {
                    continue;
                }
                float angle = Vector3.Angle(aim, offset);
                if (angle > maxAngle)
                {
                    continue;
                }
                float score = angle + distance * 2f;
                if (score < bestScore)
                {
                    bestScore = score;
                    best = socket;
                }
            }
            return best;
        }

        [Rpc(SendTo.Server)]
        void ClaimRpc(NetworkObjectReference siteRef)
        {
            if (!m_Avatar.IsAlive || !siteRef.TryGet(out NetworkObject siteObject))
            {
                return;
            }
            var site = siteObject.GetComponent<BeaconSite>();
            if (site == null || Vector3.Distance(site.transform.position, transform.position) > claimReach + 2f)
            {
                return;
            }
            site.TryClaimServer();
        }

        [Rpc(SendTo.Server)]
        void MountRpc()
        {
            HearthCart.Instance?.TryMountServer(m_Avatar);
        }

        [Rpc(SendTo.Server)]
        void DismountRpc()
        {
            HearthCart.Instance?.DismountServer(OwnerClientId);
        }

        [Rpc(SendTo.Server)]
        void ThrottleRpc(int throttle)
        {
            HearthCart.Instance?.SetThrottleServer(OwnerClientId, throttle);
        }

        [Rpc(SendTo.Server)]
        void BuildRpc(int socketId, int optionIndex)
        {
            if (!m_Avatar.IsAlive || trapOptions == null || optionIndex < 0 || optionIndex >= trapOptions.Length)
            {
                return;
            }
            TrapSocket socket = TrapSocket.Get(socketId);
            TrapDefinition option = trapOptions[optionIndex];
            if (socket == null || option == null || option.prefab == null || socket.IsOccupied || !socket.ZoneOwned)
            {
                return;
            }
            if (Vector3.Distance(socket.transform.position, transform.position) > reach + 2.5f)
            {
                return;
            }
            RunDirector director = RunDirector.Instance;
            if (director == null || !director.TrySpendAether(option.aetherCost))
            {
                return;
            }

            GameObject instance = Instantiate(option.prefab, socket.transform.position, socket.transform.rotation);
            instance.GetComponent<Trap>().AssignSocket(socketId);
            instance.GetComponent<NetworkObject>().Spawn(true);
        }
    }
}
