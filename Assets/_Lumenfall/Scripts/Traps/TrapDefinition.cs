using UnityEngine;

namespace Lumenfall.Traps
{
    /// <summary>Tunable data for one trap type. One asset per type under Assets/_Lumenfall/Data/Traps.</summary>
    [CreateAssetMenu(menuName = "Lumenfall/Trap Definition", fileName = "Trap_")]
    public class TrapDefinition : ScriptableObject
    {
        public string displayName = "Trap";
        public GameObject prefab;
        public int aetherCost = 50;

        [Tooltip("Damage per activation at full (Lit) efficiency.")]
        public float damage = 10f;

        [Tooltip("Seconds between activations at full efficiency.")]
        public float interval = 0.5f;

        [Tooltip("Knockback speed in m/s applied to enemies hit (0 = none).")]
        public float knockback = 0f;

        [Tooltip("Size of the area the trap affects, centred on the trap, in metres.")]
        public Vector3 areaSize = new Vector3(3f, 2f, 3f);

        [Tooltip("Offset of the area from the trap along its forward axis.")]
        public float areaForwardOffset = 0f;
    }
}
