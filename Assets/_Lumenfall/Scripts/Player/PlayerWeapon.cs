using Lumenfall.Enemies;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Player
{
    /// <summary>
    /// The Steam Repeater: hitscan rifle. The owner aims and asks the server to fire; the server
    /// validates the rate of fire, raycasts and applies damage, then everyone draws the tracer.
    /// </summary>
    [RequireComponent(typeof(PlayerAvatar))]
    public class PlayerWeapon : NetworkBehaviour
    {
        public float damage = 12f;
        public float shotsPerSecond = 6f;
        public float range = 80f;
        public float spreadDegrees = 0.8f;

        [Tooltip("Muzzle for tracer visuals.")]
        public Transform muzzle;

        PlayerAvatar m_Avatar;
        float m_LocalCooldown;
        float m_ServerCooldown;

        void Awake()
        {
            m_Avatar = GetComponent<PlayerAvatar>();
        }

        void Update()
        {
            if (!IsSpawned)
            {
                return;
            }

            float dt = Time.deltaTime;
            m_ServerCooldown -= dt;
            if (!IsOwner)
            {
                return;
            }

            m_LocalCooldown -= dt;
            if (m_Avatar.IsAlive && PrototypeInput.Fire && m_LocalCooldown <= 0f)
            {
                m_LocalCooldown = 1f / shotsPerSecond;
                Vector3 dir = Quaternion.Euler(Random.insideUnitCircle * spreadDegrees) * m_Avatar.AimDirection;
                FireRpc(m_Avatar.AimOrigin, dir);
            }
        }

        [Rpc(SendTo.Server)]
        void FireRpc(Vector3 origin, Vector3 direction)
        {
            // Light validation: rate of fire and origin near the shooter. Co-op, so we trust the aim.
            if (!m_Avatar.IsAlive || m_ServerCooldown > 0.02f)
            {
                return;
            }
            if ((origin - m_Avatar.AimOrigin).sqrMagnitude > 4f)
            {
                origin = m_Avatar.AimOrigin;
            }
            m_ServerCooldown = 1f / shotsPerSecond;

            direction.Normalize();
            Vector3 end = origin + direction * range;
            RaycastHit[] hits = Physics.RaycastAll(origin, direction, range, ~0, QueryTriggerInteraction.Ignore);
            System.Array.Sort(hits, (a, b) => a.distance.CompareTo(b.distance));
            foreach (RaycastHit hit in hits)
            {
                if (hit.collider.GetComponentInParent<PlayerAvatar>() != null)
                {
                    continue; // No friendly fire; shots pass through teammates.
                }
                end = hit.point;
                Enemy enemy = hit.collider.GetComponentInParent<Enemy>();
                if (enemy != null)
                {
                    enemy.TakeDamage(damage);
                }
                break;
            }

            TracerRpc(end);
        }

        [Rpc(SendTo.ClientsAndHost, Delivery = RpcDelivery.Unreliable)]
        void TracerRpc(Vector3 end)
        {
            Vector3 start = muzzle != null ? muzzle.position : m_Avatar.AimOrigin;
            PrototypeFx.Tracer(start, end, new Color(1f, 0.85f, 0.55f));
        }
    }
}
