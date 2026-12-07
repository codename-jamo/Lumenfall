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

        /// <summary>Server only. Raised after damage is applied: (this, amount actually applied).</summary>
        public event Action<Health, float> DamagedServer;

        /// <summary>Server only. Raised once when health reaches zero.</summary>
        public event Action<Health> DiedServer;

        /// <summary>Every machine. Raised when the replicated value changes: (previous, current). Use for feedback.</summary>
        public event Action<float, float> Changed;

        public float Max => maxHealth;
        public float Current => m_Current.Value;
        public float Fraction => maxHealth > 0f ? m_Current.Value / maxHealth : 0f;
        public bool IsDead => m_Current.Value <= 0f;

        public override void OnNetworkSpawn()
        {
            m_Current.OnValueChanged += OnCurrentChanged;
            if (IsServer)
            {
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
            m_Current.Value = max;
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
