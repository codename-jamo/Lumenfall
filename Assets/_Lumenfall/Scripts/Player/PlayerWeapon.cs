using System.Collections.Generic;
using Lumenfall.Combat;
using Lumenfall.Enemies;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Player
{
    /// <summary>
    /// The lamplighter's guns (Steam Repeater, Rivet Scattergun, ...), driven by <see cref="WeaponDefinition"/>
    /// data. The owner picks a weapon and aims; the server owns which weapon is active (replicated so every
    /// machine shows the right model), validates each weapon's rate of fire, raycasts every pellet, applies
    /// damage and knockback, then sends one batched effects RPC per shot so everyone draws the tracers.
    /// </summary>
    [RequireComponent(typeof(PlayerAvatar))]
    public class PlayerWeapon : NetworkBehaviour
    {
        /// <summary>Seconds after switching before the new weapon can fire (drawing it).</summary>
        public const float SwitchSeconds = 0.25f;

        // Slack for network jitter when the server checks the rate of fire.
        const float ServerFireTolerance = 0.03f;
        const float ServerSwitchSlack = 0.1f;
        const float ScrollCooldownSeconds = 0.15f;
        float m_ScrollCooldown;

        [Tooltip("Carried weapons, in switch order. Index 0 is the one you spawn with.")]
        public WeaponDefinition[] weapons;

        [Tooltip("One model per weapon (same order); only the active one is shown.")]
        public GameObject[] models;

        [Tooltip("One muzzle per weapon (same order), where tracers and flashes start.")]
        public Transform[] muzzles;

        /// <summary>Raised on every machine when the weapon shown for this player changes.</summary>
        public event System.Action<int> ActiveWeaponChanged;

        /// <summary>What one server-side shot did (for logs and tests).</summary>
        public struct ShotReport
        {
            public bool fired;
            public int pellets;
            public int hits;
            public float damage;
            public int knockedBack;
        }

        readonly NetworkVariable<byte> m_Current = new NetworkVariable<byte>(
            0, NetworkVariableReadPermission.Everyone, NetworkVariableWritePermission.Server);

        PlayerAvatar m_Avatar;
        FireGate[] m_LocalGates;
        FireGate[] m_ServerGates;
        int m_LocalIndex;
        int m_PreviousIndex;
        Vector3[] m_Directions = new Vector3[1];
        readonly System.Random m_Spread = new System.Random();
        readonly List<Enemy> m_HitEnemies = new List<Enemy>();
        readonly List<int> m_HitCounts = new List<int>();

        public int Count => weapons != null ? weapons.Length : 0;

        /// <summary>The weapon this machine shows: the owner's own choice right away, the server's for everyone else.</summary>
        public int CurrentIndex => IsOwner ? m_LocalIndex : m_Current.Value;

        /// <summary>The active weapon as the server sees it (what shots actually use).</summary>
        public int ServerIndex => m_Current.Value;

        public WeaponDefinition Current => Get(CurrentIndex);

        public WeaponDefinition Get(int index) => index >= 0 && index < Count ? weapons[index] : null;

        void Awake()
        {
            m_Avatar = GetComponent<PlayerAvatar>();
            m_LocalGates = new FireGate[Count];
            m_ServerGates = new FireGate[Count];
            for (int i = 0; i < Count; i++)
            {
                m_LocalGates[i] = new FireGate();
                m_ServerGates[i] = new FireGate();
            }
        }

        public override void OnNetworkSpawn()
        {
            m_Current.OnValueChanged += OnServerWeaponChanged;
            m_LocalIndex = m_PreviousIndex = m_Current.Value;
            ShowModel(CurrentIndex);
        }

        public override void OnNetworkDespawn()
        {
            m_Current.OnValueChanged -= OnServerWeaponChanged;
        }

        void OnServerWeaponChanged(byte previous, byte current)
        {
            if (!IsOwner)
            {
                // The owner already switched its own view when it asked.
                ShowModel(current);
                ActiveWeaponChanged?.Invoke(current);
            }
        }

        void Update()
        {
            if (!IsSpawned || Count == 0)
            {
                return;
            }

            float dt = Time.deltaTime;
            if (IsServer)
            {
                foreach (FireGate g in m_ServerGates) g.Tick(dt);
            }
            if (!IsOwner)
            {
                return;
            }
            foreach (FireGate g in m_LocalGates) g.Tick(dt);

            if (PrototypeInput.SwapWeaponPressed)
            {
                SelectWeapon(m_PreviousIndex != m_LocalIndex ? m_PreviousIndex : m_LocalIndex + 1);
            }
            // One switch per scroll gesture: trackpads and free-spinning wheels report a flick over many
            // frames, which would otherwise flip weapons every frame.
            m_ScrollCooldown -= dt;
            int scroll = PrototypeInput.WeaponScroll;
            if (scroll != 0 && m_ScrollCooldown <= 0f)
            {
                m_ScrollCooldown = ScrollCooldownSeconds;
                SelectWeapon(m_LocalIndex - scroll); // wheel down = next
            }

            WeaponDefinition def = Get(m_LocalIndex);
            if (def != null && m_Avatar.IsAlive && PrototypeInput.Fire && m_LocalGates[m_LocalIndex].TryFire(def.Interval))
            {
                FireRpc(m_Avatar.AimOrigin, m_Avatar.AimDirection);

                // Instant local feedback; the server's result (tracers, impacts) follows in ShotRpc.
                PrototypeFx.MuzzleFlash(MuzzlePosition(m_LocalIndex), m_Avatar.AimDirection);
                PrototypeAudio.Play2D(def.shotSound, def.shotVolume);
                if (ViewKick.Local != null)
                {
                    ViewKick.Local.Recoil(def.recoilDegrees);
                    if (def.screenShake > 0f) ViewKick.Local.Shake(def.screenShake);
                }
            }
        }

        /// <summary>
        /// Owner only: switch to a weapon (wraps around). Shows it at once and asks the server, which
        /// replicates the choice to everyone. RPCs from one client arrive in order, so a shot fired after
        /// switching always uses the new weapon on the server too.
        /// </summary>
        public void SelectWeapon(int index)
        {
            if (!IsOwner || Count == 0 || !m_Avatar.IsAlive)
            {
                return;
            }
            index = ((index % Count) + Count) % Count;
            if (index == m_LocalIndex)
            {
                return;
            }
            m_PreviousIndex = m_LocalIndex;
            m_LocalIndex = index;
            m_LocalGates[index].Delay(SwitchSeconds);
            ShowModel(index);
            PrototypeAudio.Play2D(Sfx.Grind, 0.25f, 0.15f); // a quick mechanical clack
            ActiveWeaponChanged?.Invoke(index);
            SwitchWeaponRpc((byte)index);
        }

        [Rpc(SendTo.Server, RequireOwnership = true)]
        void SwitchWeaponRpc(byte index)
        {
            if (index >= Count || index == m_Current.Value)
            {
                return;
            }
            m_Current.Value = index;
            // Slightly shorter than the owner's draw delay: if the switch and the next shot arrive in the
            // same frame after network jitter, the server must not reject a shot the owner already showed.
            m_ServerGates[index].Delay(SwitchSeconds - ServerSwitchSlack);
        }

        [Rpc(SendTo.Server, RequireOwnership = true)]
        void FireRpc(Vector3 origin, Vector3 direction)
        {
            FireServer(origin, direction);
        }

        /// <summary>
        /// Server only: fires the active weapon from <paramref name="origin"/> along <paramref name="aim"/>
        /// if its rate of fire allows. One raycast per pellet, damage through <see cref="IDamageable"/>,
        /// knockback on enemies, then one effects RPC for the whole shot.
        /// </summary>
        public ShotReport FireServer(Vector3 origin, Vector3 aim)
        {
            var report = new ShotReport();
            int index = m_Current.Value;
            WeaponDefinition def = Get(index);
            // Light validation: alive, rate of fire, origin near the shooter. Co-op, so we trust the aim.
            // Tolerance scales with the weapon: a dropped scattergun blast costs a whole 0.8 s cycle.
            float tolerance = Mathf.Max(ServerFireTolerance, def != null ? def.Interval * 0.1f : 0f);
            if (!IsServer || def == null || !m_Avatar.IsAlive || !m_ServerGates[index].TryFire(def.Interval, tolerance))
            {
                return report;
            }
            if ((origin - m_Avatar.AimOrigin).sqrMagnitude > 4f)
            {
                origin = m_Avatar.AimOrigin;
            }

            int pellets = Mathf.Max(1, def.pellets);
            if (m_Directions.Length < pellets)
            {
                m_Directions = new Vector3[pellets];
            }
            WeaponMath.PelletDirections(aim, pellets, def.spreadDegrees, m_Spread, m_Directions);

            var fx = new ShotFx
            {
                weapon = (byte)index,
                ends = new Vector3[pellets],
                normals = new Vector3[pellets],
                kinds = new byte[pellets],
            };
            m_HitEnemies.Clear();
            m_HitCounts.Clear();
            report.fired = true;
            report.pellets = pellets;

            for (int p = 0; p < pellets; p++)
            {
                Vector3 direction = m_Directions[p];
                fx.ends[p] = origin + direction * def.range;
                fx.normals[p] = -direction;
                HitKind kind = HitKind.None;
                RaycastHit[] hits = Physics.RaycastAll(origin, direction, def.range, ~0, QueryTriggerInteraction.Ignore);
                System.Array.Sort(hits, (a, b) => a.distance.CompareTo(b.distance));
                foreach (RaycastHit hit in hits)
                {
                    if (hit.collider.GetComponentInParent<PlayerAvatar>() != null)
                    {
                        continue; // No friendly fire; shots pass through teammates.
                    }
                    Enemy dying = hit.collider.GetComponentInParent<Enemy>();
                    if (dying != null && !dying.CanTakeDamage)
                    {
                        continue; // Killed by an earlier pellet this shot: its collider lingers until frame end.
                    }
                    fx.ends[p] = hit.point;
                    fx.normals[p] = hit.normal;
                    kind = HitKind.World;
                    IDamageable target = hit.collider.GetComponentInParent<IDamageable>();
                    if (target != null && target.CanTakeDamage)
                    {
                        kind = target.TakeDamage(def.damagePerPellet) ? HitKind.Kill : HitKind.Enemy;
                        report.hits++;
                        report.damage += def.damagePerPellet;
                        CountEnemyHit(target as Enemy);
                    }
                    break;
                }
                fx.kinds[p] = (byte)kind;
            }

            // Knockback once per enemy, scaled by how many pellets it took (not once per pellet).
            if (def.knockback > 0f)
            {
                for (int i = 0; i < m_HitEnemies.Count; i++)
                {
                    Enemy enemy = m_HitEnemies[i];
                    if (enemy == null || enemy.Health.IsDead)
                    {
                        continue;
                    }
                    Vector3 away = enemy.transform.position - origin;
                    away.y = 0f;
                    float speed = WeaponMath.KnockbackShare(def.knockback, m_HitCounts[i], pellets);
                    if (speed > 0f && away.sqrMagnitude > 1e-4f)
                    {
                        enemy.Knockback(away.normalized * speed);
                        report.knockedBack++;
                    }
                }
            }

            ShotRpc(fx);
            return report;
        }

        void CountEnemyHit(Enemy enemy)
        {
            if (enemy == null)
            {
                return;
            }
            int i = m_HitEnemies.IndexOf(enemy);
            if (i < 0)
            {
                m_HitEnemies.Add(enemy);
                m_HitCounts.Add(1);
            }
            else
            {
                m_HitCounts[i]++;
            }
        }

        enum HitKind : byte
        {
            None,
            World,
            Enemy,
            Kill,
        }

        /// <summary>Everything clients need to draw one shot: each pellet's end point, surface normal and what it hit.</summary>
        struct ShotFx : INetworkSerializable
        {
            public byte weapon;
            public Vector3[] ends;
            public Vector3[] normals;
            public byte[] kinds;

            public void NetworkSerialize<T>(BufferSerializer<T> serializer) where T : IReaderWriter
            {
                serializer.SerializeValue(ref weapon);
                int n = ends != null ? ends.Length : 0;
                serializer.SerializeValue(ref n);
                if (serializer.IsReader)
                {
                    ends = new Vector3[n];
                    normals = new Vector3[n];
                    kinds = new byte[n];
                }
                for (int i = 0; i < n; i++)
                {
                    serializer.SerializeValue(ref ends[i]);
                    serializer.SerializeValue(ref normals[i]);
                    serializer.SerializeValue(ref kinds[i]);
                }
            }
        }

        [Rpc(SendTo.ClientsAndHost, Delivery = RpcDelivery.Unreliable)]
        void ShotRpc(ShotFx fx)
        {
            WeaponDefinition def = Get(fx.weapon);
            int n = fx.ends != null ? fx.ends.Length : 0;
            if (def == null || n == 0)
            {
                return;
            }
            Vector3 start = MuzzlePosition(fx.weapon);
            Vector3 forward = m_Avatar.AimDirection;

            if (!IsOwner)
            {
                // The owner already played these when it pulled the trigger.
                PrototypeFx.MuzzleFlash(start, forward);
                PrototypeAudio.Play(def.shotSound, start, Mathf.Min(1f, def.shotVolume * 1.4f));
            }
            if (n > 1)
            {
                // Scatter blasts vent a gout of steam from the barrel.
                PrototypeFx.Puff(start + forward * 0.2f, forward * 2.5f, new Color(0.75f, 0.75f, 0.72f, 0.45f), 3, 0.4f, 0.45f);
            }

            // Many pellets share the particle budget, so each throws fewer sparks.
            int worldSparks = n > 1 ? 3 : 7;
            int enemySparks = n > 1 ? 5 : 10;
            bool hitSomething = false;
            bool killed = false;
            for (int i = 0; i < n; i++)
            {
                Vector3 end = fx.ends[i];
                Vector3 normal = fx.normals[i];
                PrototypeFx.Tracer(start, end, def.tracerColor);
                switch ((HitKind)fx.kinds[i])
                {
                    case HitKind.World:
                        PrototypeFx.Sparks(end, normal, new Color(1f, 0.75f, 0.4f), worldSparks, 5f);
                        if (i % 3 == 0) PrototypeFx.Puff(end, normal * 0.8f, new Color(0.35f, 0.33f, 0.3f, 0.5f), 2, 0.3f, 0.35f);
                        break;
                    case HitKind.Enemy:
                    case HitKind.Kill:
                        PrototypeFx.Sparks(end, normal, new Color(0.45f, 1f, 0.9f), enemySparks, 6f);
                        hitSomething = true;
                        killed |= fx.kinds[i] == (byte)HitKind.Kill;
                        break;
                }
            }
            if (hitSomething && IsOwner)
            {
                CombatFeedback.RegisterHit(killed);
            }
        }

        Vector3 MuzzlePosition(int index)
        {
            Transform m = muzzles != null && index >= 0 && index < muzzles.Length ? muzzles[index] : null;
            return m != null ? m.position : m_Avatar.AimOrigin;
        }

        void ShowModel(int index)
        {
            if (models == null)
            {
                return;
            }
            for (int i = 0; i < models.Length; i++)
            {
                if (models[i] != null) models[i].SetActive(i == index);
            }
        }
    }
}
