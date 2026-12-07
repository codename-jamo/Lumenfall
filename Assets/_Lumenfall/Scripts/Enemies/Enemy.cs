using System;
using System.Collections.Generic;
using Lumenfall.Beacons;
using Lumenfall.Combat;
using Lumenfall.Lighting;
using Lumenfall.Player;
using Unity.Netcode;
using UnityEngine;
using UnityEngine.AI;

namespace Lumenfall.Enemies
{
    /// <summary>
    /// Server-driven Murk creature. Marches on the nearest living beacon, chases players who come close,
    /// and obeys the light rules in its <see cref="EnemyDefinition"/>. Clients only see the replicated transform.
    /// </summary>
    [RequireComponent(typeof(Health), typeof(NavMeshAgent))]
    public class Enemy : NetworkBehaviour, IDamageable
    {
        static readonly List<Enemy> s_Alive = new List<Enemy>();
        public static IReadOnlyList<Enemy> Alive => s_Alive;

        /// <summary>Server only. Raised when any enemy dies.</summary>
        public static event Action<Enemy> KilledServer;

        public EnemyDefinition definition;

        Health m_Health;
        NavMeshAgent m_Agent;
        Collider m_TargetCollider;
        Health m_TargetHealth;
        float m_RepathTimer;
        float m_AttackTimer;
        float m_SlowTimer;
        Vector3 m_Knockback;
        Beacon m_AssignedBeacon;
        BeaconSite m_GuardSite;
        Vector3 m_GuardPoint;

        /// <summary>Server only. Guarding a living Murk Nest: doesn't march, doesn't count toward the night's wave.</summary>
        public bool IsGuard => m_GuardSite != null && m_GuardSite.State == SiteState.Nest;

        public bool CanTakeDamage => IsServer && m_Health != null && !m_Health.IsDead;

        /// <summary>Server only. The beacon the night director sent this enemy at.</summary>
        public void AssignBeacon(Beacon beacon)
        {
            m_AssignedBeacon = beacon;
        }

        /// <summary>Server only. Holds a post at a nest until the nest dies, then joins the attack.</summary>
        public void Guard(BeaconSite site, Vector3 post)
        {
            m_GuardSite = site;
            m_GuardPoint = post;
        }

        public Health Health => m_Health;
        public LightLevel CurrentLight { get; private set; }

        void Awake()
        {
            m_Health = GetComponent<Health>();
            m_Agent = GetComponent<NavMeshAgent>();
        }

        public override void OnNetworkSpawn()
        {
            s_Alive.Add(this);
            if (!IsServer)
            {
                // Movement is server-authoritative; clients just follow the NetworkTransform.
                m_Agent.enabled = false;
                enabled = false;
                return;
            }

            m_Health.SetMaxAndFill(definition.maxHealth);
            m_Health.DiedServer += OnDied;
            m_Agent.speed = definition.moveSpeed;
            m_Agent.stoppingDistance = definition.attackRange * 0.8f;
            m_AttackTimer = definition.attackInterval;
        }

        public override void OnNetworkDespawn()
        {
            s_Alive.Remove(this);
            if (m_Health != null)
            {
                m_Health.DiedServer -= OnDied;
            }
        }

        void Update()
        {
            if (!IsServer || !IsSpawned || m_Health.IsDead)
            {
                return;
            }

            float dt = Time.deltaTime;
            CurrentLight = LightField.Query(transform.position + Vector3.up);

            // The light itself hurts some enemies; the dark heals some.
            float burn = definition.BurnAt(CurrentLight);
            if (burn > 0f)
            {
                m_Health.ApplyDamage(burn * dt);
                if (m_Health.IsDead)
                {
                    return;
                }
            }
            if (CurrentLight == LightLevel.Dark && definition.darkRegenPerSecond > 0f)
            {
                m_Health.Heal(definition.darkRegenPerSecond * dt);
            }

            UpdateMovementModifiers(dt);
            UpdateTarget(dt);
            UpdateAttack(dt);
        }

        void UpdateMovementModifiers(float dt)
        {
            if (m_SlowTimer > 0f)
            {
                m_SlowTimer -= dt;
            }
            m_Agent.speed = definition.moveSpeed * (m_SlowTimer > 0f ? 0.4f : 1f);

            if (m_Knockback.sqrMagnitude > 0.01f)
            {
                m_Agent.Move(m_Knockback * dt);
                m_Knockback = Vector3.MoveTowards(m_Knockback, Vector3.zero, 25f * dt);
            }
        }

        void UpdateTarget(float dt)
        {
            m_RepathTimer -= dt;
            if (m_RepathTimer > 0f && m_TargetHealth != null && !m_TargetHealth.IsDead)
            {
                return;
            }
            m_RepathTimer = 0.3f;

            // Players who come close draw aggro. Nest guardians hold their post; everyone else marches on
            // the beacon the director sent them at, or the nearest one if that has fallen.
            PlayerAvatar player = PlayerAvatar.NearestAlive(transform.position, definition.aggroRadius * (IsGuard ? 1.5f : 1f));
            if (player != null)
            {
                SetTarget(player.Health, player.BodyCollider);
            }
            else if (IsGuard)
            {
                SetTarget(null, null);
                if (m_Agent.isOnNavMesh && (transform.position - m_GuardPoint).sqrMagnitude > 4f)
                {
                    m_Agent.SetDestination(m_GuardPoint);
                }
                return;
            }
            else
            {
                Beacon beacon = m_AssignedBeacon != null && m_AssignedBeacon.IsAlive
                    ? m_AssignedBeacon
                    : Beacon.NearestAlive(transform.position);
                if (beacon != null)
                {
                    SetTarget(beacon.Health, beacon.GetComponent<Collider>());
                }
                else
                {
                    SetTarget(null, null);
                }
            }

            if (m_TargetCollider != null && m_Agent.isOnNavMesh)
            {
                m_Agent.SetDestination(m_TargetCollider.transform.position);
            }
        }

        void SetTarget(Health health, Collider targetCollider)
        {
            m_TargetHealth = health;
            m_TargetCollider = targetCollider;
        }

        void UpdateAttack(float dt)
        {
            m_AttackTimer -= dt;
            if (m_TargetHealth == null || m_TargetHealth.IsDead || m_TargetCollider == null)
            {
                return;
            }

            Vector3 closest = m_TargetCollider.ClosestPoint(transform.position);
            closest.y = transform.position.y;
            float distance = Vector3.Distance(transform.position, closest);
            if (distance > definition.attackRange)
            {
                return;
            }

            Vector3 look = closest - transform.position;
            if (look.sqrMagnitude > 0.01f)
            {
                transform.rotation = Quaternion.Slerp(transform.rotation, Quaternion.LookRotation(look), 10f * dt);
            }

            if (m_AttackTimer <= 0f)
            {
                m_AttackTimer = definition.attackInterval;
                float damage = definition.attackDamage * LightMath.EnemyDamageDealtMultiplier(CurrentLight);
                m_TargetHealth.ApplyDamage(damage);
            }
        }

        /// <summary>
        /// Server only. Damage from weapons, traps and the lantern; applies this enemy's light rules.
        /// Returns true if this damage killed it.
        /// </summary>
        public bool TakeDamage(float amount)
        {
            if (!IsServer || m_Health.IsDead)
            {
                return false;
            }
            m_Health.ApplyDamage(amount * definition.DamageTakenAt(CurrentLight));
            return m_Health.IsDead;
        }

        /// <summary>Server only. Slows movement for a few seconds (lantern beam stagger).</summary>
        public void Stagger(float seconds)
        {
            m_SlowTimer = Mathf.Max(m_SlowTimer, seconds);
        }

        /// <summary>Server only. Shoves the enemy along the ground (steam vents, blasts).</summary>
        public void Knockback(Vector3 velocity)
        {
            velocity.y = 0f;
            m_Knockback += velocity;
        }

        void OnDied(Health _)
        {
            KilledServer?.Invoke(this);
            NetworkObject.Despawn(true);
        }

        /// <summary>Living enemies whose colliders overlap a box. Server only.</summary>
        public static int OverlapBox(Vector3 center, Vector3 halfExtents, Quaternion rotation, List<Enemy> results)
        {
            results.Clear();
            Collider[] hits = Physics.OverlapBox(center, halfExtents, rotation, ~0, QueryTriggerInteraction.Ignore);
            for (int i = 0; i < hits.Length; i++)
            {
                Enemy enemy = hits[i].GetComponentInParent<Enemy>();
                if (enemy != null && !enemy.m_Health.IsDead && !results.Contains(enemy))
                {
                    results.Add(enemy);
                }
            }
            return results.Count;
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics()
        {
            s_Alive.Clear();
            KilledServer = null;
        }
    }
}
