using System.Collections.Generic;
using Lumenfall.Enemies;
using Lumenfall.Lighting;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Traps
{
    /// <summary>
    /// A clockwork or steam trap on a socket. Works only in light: stalled in the dark, half speed when Dim,
    /// overcharged when Blazing or hit by a lantern beam. Behaviour comes from its <see cref="TrapDefinition"/>:
    /// the Gear Grinder is fast, low damage; the Steam Vent is slow, heavy, with knockback.
    /// </summary>
    public class Trap : NetworkBehaviour
    {
        static readonly List<Trap> s_All = new List<Trap>();
        public static IReadOnlyList<Trap> All => s_All;

        public TrapDefinition definition;

        [Tooltip("Optional part that spins while the trap works (grinder gears).")]
        public Transform spinner;
        public float spinDegreesPerSecond = 540f;

        [Tooltip("Optional renderer tinted by how hard the trap is working.")]
        public Renderer statusLight;

        readonly NetworkVariable<int> m_SocketId = new NetworkVariable<int>(-1);
        readonly NetworkVariable<double> m_OverchargedUntil = new NetworkVariable<double>(0);

        float m_Charge;
        readonly List<Enemy> m_Hits = new List<Enemy>();
        MaterialPropertyBlock m_Block;

        public int SocketId => m_SocketId.Value;

        public bool IsOvercharged =>
            NetworkManager != null && NetworkManager.ServerTime.Time < m_OverchargedUntil.Value;

        /// <summary>How hard the trap works right now (0 = stalled, 1 = normal, 1.5 = overcharged).</summary>
        public float Efficiency =>
            IsOvercharged ? LightMath.TrapEfficiency(LightLevel.Blazing) : LightMath.TrapEfficiency(LightField.Query(transform.position + Vector3.up * 0.5f));

        int m_PendingSocketId = -1;

        public override void OnNetworkSpawn()
        {
            s_All.Add(this);
            PrototypeFx.Sparks(transform.position + Vector3.up * 0.3f, Vector3.up, new Color(1f, 0.75f, 0.4f), 14, 5f);
            PrototypeFx.Puff(transform.position + Vector3.up * 0.3f, Vector3.up, new Color(0.8f, 0.8f, 0.8f, 0.4f), 6, 1f, 0.8f);
            PrototypeAudio.Play(Sfx.Build, transform.position, 0.8f);
            if (IsServer && m_PendingSocketId >= 0)
            {
                m_SocketId.Value = m_PendingSocketId;
            }
        }

        public override void OnNetworkDespawn()
        {
            s_All.Remove(this);
        }

        /// <summary>Server only. Sets which socket this trap occupies; call before Spawn.</summary>
        public void AssignSocket(int socketId)
        {
            m_PendingSocketId = socketId;
        }

        /// <summary>Server only. Overcharges the trap for a few seconds (lantern beam).</summary>
        public void Overcharge(float seconds)
        {
            if (!IsServer)
            {
                return;
            }
            double until = NetworkManager.ServerTime.Time + seconds;
            if (until > m_OverchargedUntil.Value + 0.25)
            {
                m_OverchargedUntil.Value = until;
            }
        }

        void Update()
        {
            if (!IsSpawned)
            {
                return;
            }

            float efficiency = Efficiency;
            UpdateVisuals(efficiency);

            if (!IsServer || efficiency <= 0f)
            {
                return;
            }

            m_Charge += efficiency * Time.deltaTime;
            if (m_Charge < definition.interval)
            {
                return;
            }
            m_Charge = 0f;
            Activate(efficiency);
        }

        void Activate(float efficiency)
        {
            Vector3 center = transform.position + transform.forward * definition.areaForwardOffset + Vector3.up * definition.areaSize.y * 0.5f;
            if (Enemy.OverlapBox(center, definition.areaSize * 0.5f, transform.rotation, m_Hits) == 0)
            {
                return;
            }

            float damage = definition.damage * Mathf.Max(1f, efficiency);
            for (int i = 0; i < m_Hits.Count; i++)
            {
                Enemy enemy = m_Hits[i];
                if (enemy == null || !enemy.IsSpawned)
                {
                    continue;
                }
                if (definition.knockback > 0f)
                {
                    enemy.Knockback(transform.forward * definition.knockback);
                }
                enemy.TakeDamage(damage);
            }

            ActivatedFxRpc(center);
        }

        [Rpc(SendTo.ClientsAndHost, Delivery = RpcDelivery.Unreliable)]
        void ActivatedFxRpc(Vector3 center)
        {
            if (definition.knockback > 0f)
            {
                // Steam Vent: a jet of steam down the lane.
                Vector3 nozzle = transform.position + transform.forward * 0.9f + Vector3.up * 0.45f;
                PrototypeFx.Puff(nozzle, transform.forward * 7f, new Color(0.85f, 0.88f, 0.9f, 0.55f), 16, 1.2f, 1.1f);
                PrototypeFx.Burst(center, definition.areaSize.x * 0.6f, new Color(0.85f, 0.9f, 0.95f));
                PrototypeAudio.Play(Sfx.Steam, nozzle, 0.8f);
            }
            else
            {
                // Gear Grinder: sparks flying off the blade rim.
                Vector2 around = Random.insideUnitCircle.normalized * definition.areaSize.x * 0.4f;
                Vector3 rim = transform.position + new Vector3(around.x, 0.2f, around.y);
                PrototypeFx.Sparks(rim, Vector3.up + (rim - transform.position).normalized, new Color(1f, 0.7f, 0.35f), 6, 6f);
                PrototypeAudio.Play(Sfx.Grind, rim, 0.45f, 0.2f);
            }
        }

        void UpdateVisuals(float efficiency)
        {
            if (spinner != null)
            {
                spinner.Rotate(0f, spinDegreesPerSecond * efficiency * Time.deltaTime, 0f, Space.Self);
            }
            if (statusLight != null)
            {
                m_Block ??= new MaterialPropertyBlock();
                Color c = efficiency <= 0f ? new Color(0.15f, 0.15f, 0.15f)
                    : efficiency < 1f ? new Color(0.6f, 0.4f, 0.1f)
                    : efficiency > 1f ? new Color(1f, 0.95f, 0.6f) * 3f
                    : new Color(1f, 0.6f, 0.2f) * 1.5f;
                m_Block.SetColor("_BaseColor", c);
                m_Block.SetColor("_EmissionColor", c);
                statusLight.SetPropertyBlock(m_Block);
            }
        }

        /// <summary>The trap occupying a socket, or null.</summary>
        public static Trap OnSocket(int socketId)
        {
            for (int i = 0; i < s_All.Count; i++)
            {
                if (s_All[i].SocketId == socketId)
                {
                    return s_All[i];
                }
            }
            return null;
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() => s_All.Clear();
    }
}
