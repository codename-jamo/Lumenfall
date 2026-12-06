using Lumenfall.Lighting;
using UnityEngine;

namespace Lumenfall.Enemies
{
    /// <summary>Tunable stats for one enemy type. One asset per type under Assets/_Lumenfall/Data/Enemies.</summary>
    [CreateAssetMenu(menuName = "Lumenfall/Enemy Definition", fileName = "Enemy_")]
    public class EnemyDefinition : ScriptableObject
    {
        public string displayName = "Enemy";
        public GameObject prefab;

        [Header("Stats")]
        public float maxHealth = 30f;
        public float moveSpeed = 4f;
        public float attackDamage = 8f;
        public float attackRange = 1.8f;
        public float attackInterval = 1f;

        [Tooltip("Chase players within this radius instead of marching on the beacon.")]
        public float aggroRadius = 7f;

        [Tooltip("Aether granted to the team on kill.")]
        public int aetherReward = 4;

        [Header("Light rules (index = LightLevel: Dark, Dim, Lit, Blazing)")]
        [Tooltip("Damage per second the light itself deals (e.g. Soot Wisps burn in Lit light).")]
        public float[] lightBurnPerSecond = { 0f, 0f, 0f, 0f };

        [Tooltip("Multiplier on all damage taken (e.g. Murk Husks are shielded in the dark).")]
        public float[] damageTakenMultiplier = { 1f, 1f, 1.25f, 1.5f };

        [Tooltip("Health regenerated per second in the dark.")]
        public float darkRegenPerSecond = 0f;

        public float BurnAt(LightLevel level) => Pick(lightBurnPerSecond, level, 0f);
        public float DamageTakenAt(LightLevel level) => Pick(damageTakenMultiplier, level, 1f);

        static float Pick(float[] values, LightLevel level, float fallback)
        {
            int i = (int)level;
            return values != null && i < values.Length ? values[i] : fallback;
        }
    }
}
