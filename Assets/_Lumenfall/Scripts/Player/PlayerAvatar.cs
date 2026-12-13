using System.Collections.Generic;
using Lumenfall.Beacons;
using Lumenfall.Combat;
using Unity.Collections;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Player
{
    /// <summary>
    /// The networked lamplighter. Owns the camera rig, replicates aim pitch, and handles death and
    /// respawn at the Hearth. Movement is owner-authoritative (NetworkTransform set to Owner authority);
    /// health and everything that affects other players stays on the server.
    /// </summary>
    [RequireComponent(typeof(Health), typeof(CharacterController))]
    public class PlayerAvatar : NetworkBehaviour
    {
        static readonly List<PlayerAvatar> s_All = new List<PlayerAvatar>();
        public static IReadOnlyList<PlayerAvatar> All => s_All;
        public static PlayerAvatar Local { get; private set; }

        [Tooltip("Pitches with the mouse; the camera, lantern and weapon hang off it.")]
        public Transform cameraPivot;
        public Camera playerCamera;
        public AudioListener audioListener;

        [Tooltip("Recoil and screen shake for the owner's camera.")]
        public ViewKick viewKick;

        [Tooltip("Meshes hidden for the owner (your own body blocks the camera).")]
        public Renderer[] hideForOwner;

        public float respawnSeconds = 6f;

        readonly NetworkVariable<float> m_Pitch = new NetworkVariable<float>(
            0f, NetworkVariableReadPermission.Everyone, NetworkVariableWritePermission.Owner);

        // Cosmetic, so the owner sets it; everyone cleans it again before showing it.
        readonly NetworkVariable<FixedString64Bytes> m_Name = new NetworkVariable<FixedString64Bytes>(
            default, NetworkVariableReadPermission.Everyone, NetworkVariableWritePermission.Owner);

        /// <summary>The name this machine wants to be shown as (main menu field or "-name"; saved between sessions).</summary>
        public static string LocalNameSetting
        {
            get
            {
                string[] args = System.Environment.GetCommandLineArgs();
                for (int i = 0; i + 1 < args.Length; i++)
                {
                    if (args[i] == "-name") return PlayerNames.Clean(args[i + 1]);
                }
                return PlayerNames.Clean(PlayerPrefs.GetString(NamePrefKey, string.Empty));
            }
            set
            {
                PlayerPrefs.SetString(NamePrefKey, PlayerNames.Clean(value));
                PlayerPrefs.Save();
            }
        }

        const string NamePrefKey = "lumenfall.playerName";

        /// <summary>Name shown to teammates: the player's chosen name or "Lamplighter N".</summary>
        public string DisplayName => PlayerNames.Display(m_Name.Value.ToString(), OwnerClientId);

        public Health Health { get; private set; }
        public CharacterController Controller { get; private set; }
        public Collider BodyCollider => Controller;
        public bool IsAlive => Health != null && !Health.IsDead;

        /// <summary>Where shots and the beam come from.</summary>
        public Vector3 AimOrigin => cameraPivot.position;
        public Vector3 AimDirection => cameraPivot.forward;

        float m_RespawnTimer;

        void Awake()
        {
            Health = GetComponent<Health>();
            Controller = GetComponent<CharacterController>();
        }

        public override void OnNetworkSpawn()
        {
            s_All.Add(this);

            bool owner = IsOwner;
            if (playerCamera != null) playerCamera.enabled = owner;
            if (audioListener != null) audioListener.enabled = owner;
            if (hideForOwner != null)
            {
                foreach (Renderer r in hideForOwner)
                {
                    if (r != null) r.shadowCastingMode = owner
                        ? UnityEngine.Rendering.ShadowCastingMode.ShadowsOnly
                        : UnityEngine.Rendering.ShadowCastingMode.On;
                }
            }

            if (owner)
            {
                Local = this;
                ViewKick.Local = viewKick;
                m_Name.Value = new FixedString64Bytes(LocalNameSetting);
                Health.Changed += OnOwnerHealthChanged;
                MoveTo(PlayerSpawnPoint.Pick(OwnerClientId));
                Cursor.lockState = CursorLockMode.Locked;
                Cursor.visible = false;
            }

            if (IsServer)
            {
                Health.DiedServer += OnDiedServer;
            }
        }

        public override void OnNetworkDespawn()
        {
            s_All.Remove(this);
            if (Local == this)
            {
                Local = null;
                if (ViewKick.Local == viewKick) ViewKick.Local = null;
            }
            if (Health != null)
            {
                Health.DiedServer -= OnDiedServer;
                Health.Changed -= OnOwnerHealthChanged;
            }
        }

        /// <summary>Owner only: feel every hit you take.</summary>
        void OnOwnerHealthChanged(float previous, float current)
        {
            if (current >= previous)
            {
                return;
            }
            float amount = previous - current;
            CombatFeedback.RegisterHurt(amount);
            if (viewKick != null) viewKick.Shake(0.25f + amount / 40f);
            PrototypeAudio.Play2D(Sfx.Hurt, 0.8f);
        }

        void Update()
        {
            if (!IsSpawned)
            {
                return;
            }

            // Non-owners (including the server) apply the replicated pitch so the lantern beam and
            // shots point the same way on every machine.
            if (!IsOwner)
            {
                cameraPivot.localRotation = Quaternion.Euler(m_Pitch.Value, 0f, 0f);
            }

            if (IsServer && Health.IsDead)
            {
                m_RespawnTimer -= Time.deltaTime;
                if (m_RespawnTimer <= 0f)
                {
                    Respawn();
                }
            }
        }

        /// <summary>Owner only. Called by the motor after applying mouse look.</summary>
        public void SetPitch(float pitch)
        {
            if (IsOwner)
            {
                m_Pitch.Value = pitch;
            }
        }

        void OnDiedServer(Health _)
        {
            m_RespawnTimer = respawnSeconds;
        }

        void Respawn()
        {
            Health.Revive();
            Beacon hearth = Beacon.Hearth;
            Vector3 spot = hearth != null
                ? hearth.transform.position + new Vector3(Random.Range(-3f, 3f), 0f, -4f)
                : PlayerSpawnPoint.Pick(OwnerClientId);
            TeleportRpc(spot);
        }

        /// <summary>The owner moves its own transform (owner-authoritative), so the server asks it to.</summary>
        [Rpc(SendTo.Owner)]
        void TeleportRpc(Vector3 position)
        {
            MoveTo(position);
        }

        void MoveTo(Vector3 position)
        {
            // CharacterController overrides transform changes while enabled.
            Controller.enabled = false;
            transform.position = position;
            Controller.enabled = true;
        }

        /// <summary>Nearest living player within a radius, or null.</summary>
        public static PlayerAvatar NearestAlive(Vector3 position, float radius)
        {
            PlayerAvatar best = null;
            float bestSqr = radius * radius;
            for (int i = 0; i < s_All.Count; i++)
            {
                PlayerAvatar p = s_All[i];
                if (!p.IsAlive)
                {
                    continue;
                }
                float d = (p.transform.position - position).sqrMagnitude;
                if (d <= bestSqr)
                {
                    bestSqr = d;
                    best = p;
                }
            }
            return best;
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics()
        {
            s_All.Clear();
            Local = null;
        }
    }
}
