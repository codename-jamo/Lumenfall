using Lumenfall.Combat;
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
        public float recoilDegrees = 0.9f;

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

                // Instant local feedback; the server's result (tracer, impact) follows in TracerRpc.
                PrototypeFx.MuzzleFlash(MuzzlePosition, m_Avatar.AimDirection);
                PrototypeAudio.Play2D(Sfx.Shot, 0.5f);
                ViewKick.Local?.Recoil(recoilDegrees);
            }
        }

        Vector3 MuzzlePosition => muzzle != null ? muzzle.position : m_Avatar.AimOrigin;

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
            Vector3 normal = -direction;
            HitKind kind = HitKind.None;
            RaycastHit[] hits = Physics.RaycastAll(origin, direction, range, ~0, QueryTriggerInteraction.Ignore);
            System.Array.Sort(hits, (a, b) => a.distance.CompareTo(b.distance));
            foreach (RaycastHit hit in hits)
            {
                if (hit.collider.GetComponentInParent<PlayerAvatar>() != null)
                {
                    continue; // No friendly fire; shots pass through teammates.
                }
                end = hit.point;
                normal = hit.normal;
                kind = HitKind.World;
                IDamageable target = hit.collider.GetComponentInParent<IDamageable>();
                if (target != null && target.CanTakeDamage)
                {
                    kind = target.TakeDamage(damage) ? HitKind.Kill : HitKind.Enemy;
                }
                break;
            }

            TracerRpc(end, normal, kind);
        }

        enum HitKind : byte
        {
            None,
            World,
            Enemy,
            Kill,
        }

        [Rpc(SendTo.ClientsAndHost, Delivery = RpcDelivery.Unreliable)]
        void TracerRpc(Vector3 end, Vector3 normal, HitKind kind)
        {
            Vector3 start = MuzzlePosition;
            PrototypeFx.Tracer(start, end, new Color(1f, 0.8f, 0.5f));

            if (!IsOwner)
            {
                // The owner already played these when it pulled the trigger.
                PrototypeFx.MuzzleFlash(start, end - start);
                PrototypeAudio.Play(Sfx.Shot, start, 0.7f);
            }

            switch (kind)
            {
                case HitKind.World:
                    PrototypeFx.Sparks(end, normal, new Color(1f, 0.75f, 0.4f), 7, 5f);
                    PrototypeFx.Puff(end, normal * 0.8f, new Color(0.35f, 0.33f, 0.3f, 0.5f), 2, 0.3f, 0.35f);
                    break;
                case HitKind.Enemy:
                case HitKind.Kill:
                    PrototypeFx.Sparks(end, normal, new Color(0.45f, 1f, 0.9f), 10, 6f);
                    if (IsOwner)
                    {
                        CombatFeedback.RegisterHit(kind == HitKind.Kill);
                    }
                    break;
            }
        }
    }
}
