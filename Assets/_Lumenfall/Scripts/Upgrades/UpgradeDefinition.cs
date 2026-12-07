using UnityEngine;

namespace Lumenfall.Upgrades
{
    /// <summary>
    /// One personal upgrade offered in the Dawn draft. One asset per upgrade under
    /// Assets/_Lumenfall/Data/Upgrades; the Lamplighter's <see cref="PlayerUpgrades"/> lists the pool.
    /// </summary>
    [CreateAssetMenu(menuName = "Lumenfall/Upgrade Definition", fileName = "Upgrade_")]
    public class UpgradeDefinition : ScriptableObject
    {
        [Tooltip("Stable id for logs and saves, e.g. \"quick_boots\".")]
        public string id = "upgrade";
        public string displayName = "Upgrade";

        [TextArea(1, 3)]
        public string description = "";

        [Header("Effect")]
        public UpgradeStat stat;
        public StackMode mode = StackMode.Add;

        [Tooltip("Per stack. Add: flat units. Percent / Multiply: 0.1 = +10%, -0.2 = -20%.")]
        public float amount = 1f;

        [Tooltip("Most times one player can pick it in a run; 0 = no cap.")]
        public int maxStacks = 3;

        public UpgradeEffect Effect => new UpgradeEffect(stat, mode, amount, maxStacks);
    }
}
