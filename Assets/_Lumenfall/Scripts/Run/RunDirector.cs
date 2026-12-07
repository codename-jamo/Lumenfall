using System.Collections.Generic;
using Lumenfall.Beacons;
using Lumenfall.Combat;
using Lumenfall.Enemies;
using Lumenfall.Player;
using Lumenfall.Traps;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Run
{
    public enum RunPhase
    {
        Dusk,
        Night,
        Dawn,
        Victory,
        Defeat,
    }

    /// <summary>
    /// Runs one prototype run on the server: Dusk (build) → Night (waves) → Dawn (reward), for
    /// <see cref="WaveMath.NightsPerRun"/> nights. The run is lost if the Hearth falls. Clients read the
    /// replicated phase, timer, night and shared aether for the HUD.
    /// </summary>
    public class RunDirector : NetworkBehaviour
    {
        public static RunDirector Instance { get; private set; }

        public EnemyDefinition wisp;
        public EnemyDefinition husk;

        readonly NetworkVariable<RunPhase> m_Phase = new NetworkVariable<RunPhase>(RunPhase.Dusk);
        readonly NetworkVariable<int> m_Night = new NetworkVariable<int>(1);
        readonly NetworkVariable<double> m_PhaseEndsAt = new NetworkVariable<double>(0);
        readonly NetworkVariable<int> m_Aether = new NetworkVariable<int>(WaveMath.StartingAether);
        readonly NetworkVariable<int> m_EnemiesLeft = new NetworkVariable<int>(0);

        public RunPhase Phase => m_Phase.Value;
        public int Night => m_Night.Value;
        public int Aether => m_Aether.Value;
        public int EnemiesLeft => m_EnemiesLeft.Value;

        /// <summary>Seconds left in a timed phase (0 during Night, which ends when the wave is cleared).</summary>
        public float SecondsLeft =>
            m_Phase.Value == RunPhase.Night || NetworkManager == null
                ? 0f
                : Mathf.Max(0f, (float)(m_PhaseEndsAt.Value - NetworkManager.ServerTime.Time));

        readonly Queue<EnemyDefinition> m_SpawnQueue = new Queue<EnemyDefinition>();
        float m_SpawnTimer;
        Health m_HearthHealth;

        public override void OnNetworkSpawn()
        {
            Instance = this;
            if (!IsServer)
            {
                return;
            }
            Enemy.KilledServer += OnEnemyKilled;
            StartRun();
        }

        public override void OnNetworkDespawn()
        {
            if (Instance == this)
            {
                Instance = null;
            }
            Enemy.KilledServer -= OnEnemyKilled;
            if (m_HearthHealth != null)
            {
                m_HearthHealth.DiedServer -= OnHearthDied;
            }
        }

        /// <summary>Server only. Spends shared aether if the team has enough.</summary>
        public bool TrySpendAether(int cost)
        {
            if (!IsServer || m_Aether.Value < cost)
            {
                return false;
            }
            m_Aether.Value -= cost;
            return true;
        }

        void Update()
        {
            if (!IsServer || !IsSpawned)
            {
                return;
            }

            HookHearth();
            double now = NetworkManager.ServerTime.Time;

            switch (m_Phase.Value)
            {
                case RunPhase.Dusk:
                    if (now >= m_PhaseEndsAt.Value) StartNight();
                    break;

                case RunPhase.Night:
                    TickNight(Time.deltaTime);
                    break;

                case RunPhase.Dawn:
                    if (now >= m_PhaseEndsAt.Value) StartDusk(m_Night.Value + 1);
                    break;

                case RunPhase.Victory:
                case RunPhase.Defeat:
                    if (now >= m_PhaseEndsAt.Value) StartRun();
                    break;
            }
        }

        void HookHearth()
        {
            if (m_HearthHealth != null)
            {
                return;
            }
            Beacon hearth = Beacon.Hearth;
            if (hearth != null)
            {
                m_HearthHealth = hearth.Health;
                m_HearthHealth.DiedServer += OnHearthDied;
            }
        }

        void StartRun()
        {
            ClearWorld();
            m_Aether.Value = WaveMath.StartingAether;
            Beacon hearth = Beacon.Hearth;
            if (hearth != null)
            {
                hearth.Health.Revive();
            }
            foreach (PlayerAvatar player in PlayerAvatar.All)
            {
                if (player.Health.IsDead) player.Health.Revive();
            }
            StartDusk(1);
        }

        void StartDusk(int night)
        {
            m_Night.Value = night;
            SetPhase(RunPhase.Dusk, WaveMath.DuskSeconds(night));
        }

        void StartNight()
        {
            int players = Mathf.Max(1, NetworkManager.ConnectedClientsList.Count);
            int night = m_Night.Value;

            // Husks are spread through the wave so they arrive escorted by wisps.
            int wisps = WaveMath.WispsForNight(night, players);
            int husks = WaveMath.HusksForNight(night, players);
            m_SpawnQueue.Clear();
            int total = wisps + husks;
            Debug.Log($"[Run] Night {night}: {wisps} wisps + {husks} husks for {players} player(s)");
            int huskEvery = husks > 0 ? Mathf.Max(1, total / husks) : int.MaxValue;
            for (int i = 0; i < total; i++)
            {
                bool placeHusk = husks > 0 && (i % huskEvery == huskEvery - 1 || total - i <= husks);
                if (placeHusk)
                {
                    m_SpawnQueue.Enqueue(husk);
                    husks--;
                }
                else
                {
                    m_SpawnQueue.Enqueue(wisp);
                }
            }

            m_SpawnTimer = 0f;
            SetPhase(RunPhase.Night, 0f);
            UpdateEnemiesLeft();
        }

        void TickNight(float dt)
        {
            m_SpawnTimer -= dt;
            if (m_SpawnQueue.Count > 0 && m_SpawnTimer <= 0f)
            {
                m_SpawnTimer = WaveMath.SpawnInterval(m_Night.Value);
                SpawnEnemy(m_SpawnQueue.Dequeue());
            }

            UpdateEnemiesLeft();
            if (m_SpawnQueue.Count == 0 && Enemy.Alive.Count == 0)
            {
                if (m_Night.Value >= WaveMath.NightsPerRun)
                {
                    SetPhase(RunPhase.Victory, WaveMath.EndScreenSeconds);
                }
                else
                {
                    StartDawn();
                }
            }
        }

        void StartDawn()
        {
            m_Aether.Value += WaveMath.DawnAetherBonus;
            if (m_HearthHealth != null && !m_HearthHealth.IsDead)
            {
                m_HearthHealth.Heal(m_HearthHealth.Max * 0.3f);
            }
            SetPhase(RunPhase.Dawn, WaveMath.DawnSeconds);
        }

        void SpawnEnemy(EnemyDefinition definition)
        {
            IReadOnlyList<EnemySpawnPoint> points = EnemySpawnPoint.All;
            if (definition == null || definition.prefab == null || points.Count == 0)
            {
                Debug.LogWarning($"[Run] Can't spawn enemy: definition={definition}, prefab={definition?.prefab}, spawn points={points.Count}");
                return;
            }
            EnemySpawnPoint point = points[Random.Range(0, points.Count)];
            GameObject instance = Instantiate(definition.prefab, point.SamplePosition(), point.transform.rotation);
            instance.GetComponent<NetworkObject>().Spawn(true);
        }

        void OnEnemyKilled(Enemy enemy)
        {
            bool big = false;
            if (enemy.definition != null)
            {
                m_Aether.Value += enemy.definition.aetherReward;
                big = enemy.definition.maxHealth >= 80f;
            }
            // Sent from here, not the enemy, because the enemy despawns right after this.
            DeathFxRpc(enemy.transform.position, big);
        }

        [Rpc(SendTo.ClientsAndHost)]
        void DeathFxRpc(Vector3 position, bool big)
        {
            float s = big ? 1.8f : 1f;
            Vector3 core = position + Vector3.up * 0.7f * s;
            Color glow = big ? new Color(1f, 0.45f, 0.15f) : new Color(0.4f, 1f, 0.9f);
            PrototypeFx.Puff(core, Vector3.up * 0.8f, new Color(0.06f, 0.07f, 0.08f, 0.85f), Mathf.RoundToInt(10 * s), 1.6f * s, 0.9f * s);
            PrototypeFx.Sparks(core, Vector3.up, glow, Mathf.RoundToInt(18 * s), 7f, 0.5f);
            PrototypeFx.FlashLight(core, glow, 6f * s, 4f, 0.15f);
            PrototypeAudio.Play(Sfx.Kill, position, big ? 1f : 0.7f, 0.15f);
        }

        void OnHearthDied(Health _)
        {
            if (m_Phase.Value == RunPhase.Victory || m_Phase.Value == RunPhase.Defeat)
            {
                return;
            }
            m_SpawnQueue.Clear();
            SetPhase(RunPhase.Defeat, WaveMath.EndScreenSeconds);
        }

        void SetPhase(RunPhase phase, float seconds)
        {
            m_Phase.Value = phase;
            m_PhaseEndsAt.Value = NetworkManager.ServerTime.Time + seconds;
            Debug.Log($"[Run] Night {m_Night.Value}: {phase} ({seconds:0} s), {Enemy.Alive.Count} enemies alive");
        }

        void UpdateEnemiesLeft()
        {
            int left = m_SpawnQueue.Count + Enemy.Alive.Count;
            if (m_EnemiesLeft.Value != left)
            {
                m_EnemiesLeft.Value = left;
            }
        }

        /// <summary>Despawns every enemy and trap, for a fresh run.</summary>
        void ClearWorld()
        {
            m_SpawnQueue.Clear();
            var enemies = new List<Enemy>(Enemy.Alive);
            foreach (Enemy e in enemies)
            {
                if (e != null && e.IsSpawned) e.NetworkObject.Despawn(true);
            }
            var traps = new List<Trap>(Trap.All);
            foreach (Trap t in traps)
            {
                if (t != null && t.IsSpawned) t.NetworkObject.Despawn(true);
            }
        }
    }
}
