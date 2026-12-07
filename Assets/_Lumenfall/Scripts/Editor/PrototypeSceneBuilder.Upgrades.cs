using Lumenfall.Upgrades;
using UnityEngine;

namespace Lumenfall.EditorTools
{
    // The Dawn draft's upgrade pool: data assets (defaults applied only on first creation) and the
    // PlayerUpgrades component on the Lamplighter.
    public static partial class PrototypeSceneBuilder
    {
        const string UpgradeDir = DataDir + "/Upgrades";

        /// <summary>Adds PlayerUpgrades with the full pool to the player prefab root.</summary>
        static void AddUpgrades(GameObject playerRoot)
        {
            EnsureFolder(UpgradeDir);
            var upgrades = playerRoot.AddComponent<PlayerUpgrades>();
            // Pool order is the network id of each upgrade: append new ones, don't reorder.
            upgrades.pool = new[]
            {
                Upgrade("ReinforcedCoat", "reinforced_coat", "Reinforced Coat", "Riveted leather lining. +25 max health.", UpgradeStat.MaxHealth, StackMode.Add, 25f, 4),
                Upgrade("QuickBoots", "quick_boots", "Quick Boots", "Sprung brass heels. +12% move speed.", UpgradeStat.MoveSpeed, StackMode.Percent, 0.12f, 3),
                Upgrade("DeepTank", "deep_tank", "Deep Tank", "A larger aether reservoir. +40 max lantern pressure.", UpgradeStat.MaxPressure, StackMode.Add, 40f, 3),
                Upgrade("HotArc", "hot_arc", "Hot Arc", "Rewound filament. Arc beam deals +35% damage.", UpgradeStat.BeamDamage, StackMode.Percent, 0.35f, 4),
                Upgrade("EfficientValves", "efficient_valves", "Efficient Valves", "Tighter seals. The beam drains 25% less pressure (compounds).", UpgradeStat.BeamDrain, StackMode.Multiply, -0.25f, 3),
                Upgrade("ScaldingVent", "scalding_vent", "Scalding Vent", "Superheated exhaust. Vent (F) deals +60% damage.", UpgradeStat.VentDamage, StackMode.Percent, 0.6f, 3),
                Upgrade("BeaconLeech", "beacon_leech", "Beacon Leech", "Siphon coil. Recharge pressure 50% faster in beacon light.", UpgradeStat.BeaconRecharge, StackMode.Percent, 0.5f, 3),
                Upgrade("SecondWind", "second_wind", "Second Wind", "Heal 5 whenever an enemy dies within 15 m of you.", UpgradeStat.HealOnKill, StackMode.Add, 5f, 3),
            };
        }

        static UpgradeDefinition Upgrade(string file, string id, string name, string description, UpgradeStat stat, StackMode mode, float amount, int maxStacks)
        {
            return LoadOrCreate<UpgradeDefinition>($"{UpgradeDir}/Upgrade_{file}.asset", d =>
            {
                d.id = id;
                d.displayName = name;
                d.description = description;
                d.stat = stat;
                d.mode = mode;
                d.amount = amount;
                d.maxStacks = maxStacks;
            });
        }
    }
}
