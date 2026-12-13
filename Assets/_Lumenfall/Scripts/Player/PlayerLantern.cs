using System.Collections.Generic;
using Lumenfall.Beacons;
using Lumenfall.Enemies;
using Lumenfall.Lighting;
using Lumenfall.Traps;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Player
{
    /// <summary>
    /// The brass aether lantern. Glow is always on while there is pressure; the arc beam (right mouse)
    /// burns pressure to sear and stagger enemies and overcharge traps; the vent (F) dumps pressure in a
    /// knockback burst. Pressure and all effects are computed on the server; the owner only sends intent.
    /// </summary>
    [RequireComponent(typeof(PlayerAvatar))]
    public class PlayerLantern : NetworkBehaviour
    {
        [Header("Light sources (children of the camera pivot)")]
        public LightSource glow;
        public LightSource beam;

        [Header("Pressure")]
        public float maxPressure = 100f;
        public float beamDrainPerSecond = 18f;
        public float idleDrainPerSecond = 0.75f;
        public float beaconRechargePerSecond = 20f;

        [Header("Beam")]
        public float beamDamagePerSecond = 14f;
        public float beamStaggerSeconds = 0.4f;
        public float trapOverchargeSeconds = 3f;

        [Header("Hearth searchlight (while driving the cart)")]
        public float searchlightRangeMultiplier = 2.2f;
        public float searchlightAngleMultiplier = 1.5f;

        [Header("Vent")]
        public float ventCost = 35f;
        public float ventRadius = 4.5f;
        public float ventDamage = 25f;
        public float ventKnockback = 14f;

        readonly NetworkVariable<bool> m_BeamHeld = new NetworkVariable<bool>(
            false, NetworkVariableReadPermission.Everyone, NetworkVariableWritePermission.Owner);

        readonly NetworkVariable<float> m_Pressure = new NetworkVariable<float>(
            100f, NetworkVariableReadPermission.Everyone, NetworkVariableWritePermission.Server);

        public float Pressure => m_Pressure.Value;
        public float PressureFraction => maxPressure > 0f ? m_Pressure.Value / maxPressure : 0f;
        public bool BeamActive => m_BeamHeld.Value && m_Pressure.Value > 0f && m_Avatar.IsAlive;

        PlayerAvatar m_Avatar;
        readonly List<Enemy> m_Hits = new List<Enemy>();
        float m_BaseBeamRange, m_BaseBeamAngle, m_BaseSpotRange, m_BaseSpotAngle, m_BaseSpotIntensity;
        bool m_Searchlight;

        /// <summary>Driving the Hearth cart: the beam becomes the Hearth's searchlight (longer, wider, free).</summary>
        public bool Searchlight
        {
            get
            {
                Beacons.HearthCart cart = Beacons.HearthCart.Instance;
                return cart != null && IsSpawned && cart.IsDriver(OwnerClientId);
            }
        }

        void Awake()
        {
            m_Avatar = GetComponent<PlayerAvatar>();
            if (beam != null)
            {
                m_BaseBeamRange = beam.coneRange;
                m_BaseBeamAngle = beam.coneHalfAngle;
                if (beam.visual != null)
                {
                    m_BaseSpotRange = beam.visual.range;
                    m_BaseSpotAngle = beam.visual.spotAngle;
                    m_BaseSpotIntensity = beam.visual.intensity;
                }
            }
        }

        public override void OnNetworkSpawn()
        {
            if (IsServer)
            {
                m_Pressure.Value = maxPressure;
            }
        }

        void Update()
        {
            if (!IsSpawned)
            {
                return;
            }

            if (IsOwner)
            {
                bool held = PrototypeInput.Beam;
                if (held != m_BeamHeld.Value)
                {
                    m_BeamHeld.Value = held;
                }
                if (PrototypeInput.VentPressed)
                {
                    VentRpc();
                }
            }

            // Every machine derives the light state from replicated values.
            bool searchlight = Searchlight;
            if (beam != null && searchlight != m_Searchlight)
            {
                m_Searchlight = searchlight;
                beam.coneRange = m_BaseBeamRange * (searchlight ? searchlightRangeMultiplier : 1f);
                beam.coneHalfAngle = m_BaseBeamAngle * (searchlight ? searchlightAngleMultiplier : 1f);
                if (beam.visual != null)
                {
                    beam.visual.range = m_BaseSpotRange * (searchlight ? searchlightRangeMultiplier : 1f);
                    beam.visual.spotAngle = Mathf.Min(150f, m_BaseSpotAngle * (searchlight ? searchlightAngleMultiplier : 1f));
                    beam.visual.intensity = m_BaseSpotIntensity * (searchlight ? 2.5f : 1f);
                }
            }
            bool hasPressure = m_Pressure.Value > 0f && m_Avatar.IsAlive;
            if (glow != null && glow.Active != hasPressure) glow.Active = hasPressure;
            bool beamOn = BeamActive;
            if (beam != null && beam.Active != beamOn) beam.Active = beamOn;

            if (IsServer)
            {
                ServerTick(Time.deltaTime);
            }
        }

        void ServerTick(float dt)
        {
            if (!m_Avatar.IsAlive)
            {
                return;
            }

            float pressure = m_Pressure.Value;
            if (LightField.InBeaconLight(transform.position))
            {
                pressure += beaconRechargePerSecond * dt;
            }
            else
            {
                pressure -= idleDrainPerSecond * dt;
            }

            if (BeamActive)
            {
                if (!m_Searchlight) pressure -= beamDrainPerSecond * dt; // the Hearth's boiler feeds the searchlight
                ApplyBeam(dt);
            }

            m_Pressure.Value = Mathf.Clamp(pressure, 0f, maxPressure);
        }

        void ApplyBeam(float dt)
        {
            if (beam == null)
            {
                return;
            }

            // Copy first: damage can kill and despawn enemies, which edits Enemy.Alive.
            m_Hits.Clear();
            m_Hits.AddRange(Enemy.Alive);
            for (int i = 0; i < m_Hits.Count; i++)
            {
                Enemy enemy = m_Hits[i];
                if (enemy == null || !enemy.IsSpawned)
                {
                    continue;
                }
                if (beam.LevelAt(enemy.transform.position + Vector3.up) == LightLevel.Dark)
                {
                    continue;
                }
                enemy.TakeDamage(beamDamagePerSecond * dt);
                enemy.Stagger(beamStaggerSeconds);
            }

            // The beam burns away Murk growth: it sears nest hearts too.
            for (int i = 0; i < BeaconSite.All.Count; i++)
            {
                BeaconSite site = BeaconSite.All[i];
                if (site.CanTakeDamage && beam.LevelAt(site.transform.position + Vector3.up * 1.5f) != LightLevel.Dark)
                {
                    site.TakeDamage(beamDamagePerSecond * dt);
                }
            }

            for (int i = 0; i < Trap.All.Count; i++)
            {
                Trap trap = Trap.All[i];
                if (beam.LevelAt(trap.transform.position + Vector3.up * 0.5f) != LightLevel.Dark)
                {
                    trap.Overcharge(trapOverchargeSeconds);
                }
            }
        }

        [Rpc(SendTo.Server)]
        void VentRpc()
        {
            if (!m_Avatar.IsAlive || m_Pressure.Value < ventCost)
            {
                return;
            }
            m_Pressure.Value -= ventCost;

            Vector3 center = transform.position + Vector3.up;
            m_Hits.Clear();
            m_Hits.AddRange(Enemy.Alive);
            for (int i = 0; i < m_Hits.Count; i++)
            {
                Enemy enemy = m_Hits[i];
                if (enemy == null || !enemy.IsSpawned)
                {
                    continue;
                }
                Vector3 offset = enemy.transform.position - transform.position;
                if (offset.magnitude > ventRadius)
                {
                    continue;
                }
                enemy.TakeDamage(ventDamage);
                enemy.Knockback(offset.normalized * ventKnockback);
            }
            VentFxRpc(center);
        }

        [Rpc(SendTo.ClientsAndHost)]
        void VentFxRpc(Vector3 center)
        {
            PrototypeFx.Burst(center, ventRadius, new Color(1f, 0.8f, 0.5f));
            PrototypeFx.Puff(center, Vector3.zero, new Color(0.9f, 0.85f, 0.75f, 0.5f), 24, ventRadius * 1.4f, 1.2f);
            PrototypeFx.FlashLight(center, new Color(1f, 0.75f, 0.4f), ventRadius * 2f, 5f, 0.2f);
            PrototypeAudio.Play(Sfx.Steam, center, 1f, 0.05f);
            if (IsOwner)
            {
                ViewKick.Local?.Shake(0.45f);
            }
        }
    }
}
