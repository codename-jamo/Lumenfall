using System;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Combat
{
    /// <summary>
    /// Server-authoritative health for players, enemies and beacons. Clients only read it.
    /// </summary>
    public class Health : NetworkBehaviour
    {
        [SerializeField] float maxHealth = 100f;

        readonly NetworkVariable<float> m_Current = new NetworkVariable<float>(
            100f, NetworkVariableReadPermission.Everyone, NetworkVariableWritePermission.Server);

        // Replicated so clients' bars stay right when the server changes the max (enemy stats, upgrades).
        readonly NetworkVariable<float> m_Max = new NetworkVariable<float>(
            100f, NetworkVariableReadPermission.Everyone, NetworkVariableWritePermission.Server);

        /// <summary>Server only. Raised after damage is applied: (this, amount actually applied).</summary>
        public event Action<Health, float> DamagedServer;

        /// <summary>Server only. Raised once when health reaches zero.</summary>
        public event Action<Health> DiedServer;

        /// <summary>Every machine. Raised when the replicated value changes: (previous, current). Use for feedback.</summary>
        public event Action<float, float> Changed;

        public float Max => IsSpawned ? m_Max.Value : maxHealth;
        public float Current => m_Current.Value;
        public float Fraction => Max > 0f ? m_Current.Value / Max : 0f;
        public bool IsDead => m_Current.Value <= 0f;

        public override void OnNetworkSpawn()
        {
            m_Current.OnValueChanged += OnCurrentChanged;
            if (IsServer)
            {
                m_Max.Value = maxHealth;
                m_Current.Value = maxHealth;
            }
        }

        public override void OnNetworkDespawn()
        {
            m_Current.OnValueChanged -= OnCurrentChanged;
        }

        void OnCurrentChanged(float previous, float current)
        {
            Changed?.Invoke(previous, current);
        }

        /// <summary>Server only. Sets the maximum (e.g. from an enemy definition) and refills.</summary>
        public void SetMaxAndFill(float max)
        {
            if (!IsServer)
            {
                return;
            }
            maxHealth = max;
            m_Max.Value = max;
            m_Current.Value = max;
        }

        /// <summary>
        /// Server only. Changes the maximum without a refill: a raise heals by the difference, a cut clamps
        /// current health (player upgrades).
        /// </summary>
        public void SetMaxServer(float max)
        {
            if (!IsServer || Mathf.Approximately(max, maxHealth) && Mathf.Approximately(m_Max.Value, max))
            {
                return;
            }
            float gained = max - maxHealth;
            maxHealth = max;
            m_Max.Value = max;
            if (!IsDead)
            {
                m_Current.Value = Mathf.Clamp(m_Current.Value + Mathf.Max(0f, gained), 0f, max);
            }
        }

        /// <summary>Server only. Applies damage and returns the amount applied.</summary>
        public float ApplyDamage(float amount)
        {
            if (!IsServer || IsDead || amount <= 0f)
            {
                return 0f;
            }
            float applied = Mathf.Min(amount, m_Current.Value);
            m_Current.Value -= applied;
            DamagedServer?.Invoke(this, applied);
            if (m_Current.Value <= 0f)
            {
                m_Current.Value = 0f;
                DiedServer?.Invoke(this);
            }
            return applied;
        }

        /// <summary>Server only. Heals up to max. Does nothing to the dead; use <see cref="Revive"/>.</summary>
        public void Heal(float amount)
        {
            if (!IsServer || IsDead || amount <= 0f)
            {
                return;
            }
            m_Current.Value = Mathf.Min(maxHealth, m_Current.Value + amount);
        }

        /// <summary>Server only. Brings back to full health.</summary>
        public void Revive()
        {
            if (!IsServer)
            {
                return;
            }
            m_Current.Value = maxHealth;
        }
    }
}
