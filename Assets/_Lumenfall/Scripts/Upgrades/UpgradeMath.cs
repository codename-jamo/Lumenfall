using System;
using System.Collections.Generic;

namespace Lumenfall.Upgrades
{
    /// <summary>The player stats an upgrade can change. Each maps to one number on the Lamplighter.</summary>
    public enum UpgradeStat
    {
        MaxHealth,
        MoveSpeed,
        MaxPressure,
        BeamDamage,
        BeamDrain,
        VentDamage,
        VentCost,
        BeaconRecharge,
        HealOnKill,
    }

    /// <summary>How an upgrade's stacks combine with the base value.</summary>
    public enum StackMode
    {
        /// <summary>Flat amount per stack, added to the base: base + amount * stacks.</summary>
        Add,

        /// <summary>Percent per stack, summed with other percents: base * (1 + amount * stacks). 0.1 = +10%.</summary>
        Percent,

        /// <summary>Percent per stack, compounded: base * (1 + amount)^stacks. Good for reductions that must never reach zero.</summary>
        Multiply,
    }

    /// <summary>The numbers of one upgrade, free of Unity types so the rules can be unit tested.</summary>
    [Serializable]
    public struct UpgradeEffect
    {
        public UpgradeStat stat;
        public StackMode mode;
        public float amount;

        /// <summary>Most times it can be picked in a run; 0 or less means no cap.</summary>
        public int maxStacks;

        public UpgradeEffect(UpgradeStat stat, StackMode mode, float amount, int maxStacks)
        {
            this.stat = stat;
            this.mode = mode;
            this.amount = amount;
            this.maxStacks = maxStacks;
        }
    }

    /// <summary>
    /// Pure rules for the Dawn draft: which upgrades can be offered, and what a set of stacks does to a stat.
    /// Upgrades are referred to by their index in the pool, which is the same on every machine.
    /// </summary>
    public static class UpgradeMath
    {
        /// <summary>How many upgrades each player is offered at Dawn.</summary>
        public const int OffersPerDraft = 3;

        /// <summary>True if one more stack of this upgrade is allowed.</summary>
        public static bool CanStack(UpgradeEffect effect, int stacks)
        {
            return effect.maxStacks <= 0 || stacks < effect.maxStacks;
        }

        /// <summary>
        /// Draws up to <paramref name="count"/> distinct pool indices, skipping maxed upgrades, into
        /// <paramref name="result"/>. Fewer come back if fewer upgrades are still open.
        /// </summary>
        public static void DrawOffers(IReadOnlyList<UpgradeEffect> pool, IReadOnlyList<int> stacks, int count, Random rng, List<int> result)
        {
            result.Clear();
            var open = new List<int>(pool.Count);
            for (int i = 0; i < pool.Count; i++)
            {
                int have = stacks != null && i < stacks.Count ? stacks[i] : 0;
                if (CanStack(pool[i], have)) open.Add(i);
            }
            // Partial Fisher-Yates: each open upgrade is equally likely, none twice.
            int take = Math.Min(count, open.Count);
            for (int i = 0; i < take; i++)
            {
                int j = rng.Next(i, open.Count);
                (open[i], open[j]) = (open[j], open[i]);
                result.Add(open[i]);
            }
        }

        /// <summary>
        /// The final value of a stat: (base + flat adds) * (1 + summed percents) * compounded multipliers,
        /// never below zero. Stacks above an upgrade's cap count as the cap.
        /// </summary>
        public static float StatValue(float baseValue, UpgradeStat stat, IReadOnlyList<UpgradeEffect> pool, IReadOnlyList<int> stacks)
        {
            float flat = 0f, percent = 0f, multiplier = 1f;
            for (int i = 0; i < pool.Count && i < stacks.Count; i++)
            {
                UpgradeEffect e = pool[i];
                if (e.stat != stat) continue;
                int n = Math.Max(0, stacks[i]);
                if (e.maxStacks > 0) n = Math.Min(n, e.maxStacks);
                if (n == 0) continue;
                switch (e.mode)
                {
                    case StackMode.Add:
                        flat += e.amount * n;
                        break;
                    case StackMode.Percent:
                        percent += e.amount * n;
                        break;
                    case StackMode.Multiply:
                        multiplier *= (float)Math.Pow(Math.Max(0f, 1f + e.amount), n);
                        break;
                }
            }
            return Math.Max(0f, (baseValue + flat) * Math.Max(0f, 1f + percent) * multiplier);
        }

        /// <summary>Server check for a pick: the chosen upgrade must be one of the player's open offers.</summary>
        public static bool IsValidPick(IReadOnlyList<int> offers, int choice)
        {
            if (choice < 0 || offers == null) return false;
            for (int i = 0; i < offers.Count; i++)
            {
                if (offers[i] == choice) return true;
            }
            return false;
        }
    }
}
