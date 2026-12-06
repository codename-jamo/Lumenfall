namespace Lumenfall.Lighting
{
    /// <summary>How lit a point in the world is. Every gameplay rule about light reads this.</summary>
    public enum LightLevel
    {
        Dark = 0,
        Dim = 1,
        Lit = 2,
        Blazing = 3,
    }

    /// <summary>
    /// Pure light rules, with no Unity dependencies so they can be unit tested.
    /// Tune numbers here or in the data assets, not scattered through components.
    /// </summary>
    public static class LightMath
    {
        /// <summary>
        /// Combines the levels several sources give one point.
        /// The brightest source wins, and two or more Lit-or-better sources stack to Blazing
        /// (two lanterns together reach Blazing, per the design doc).
        /// </summary>
        public static LightLevel Combine(LightLevel highest, int litOrBetterCount)
        {
            if (highest >= LightLevel.Lit && litOrBetterCount >= 2)
            {
                return LightLevel.Blazing;
            }
            return highest;
        }

        /// <summary>
        /// Level a banded source gives at a distance. Bands are (radius, level) pairs sorted by
        /// ascending radius; the first band whose radius contains the distance wins.
        /// </summary>
        public static LightLevel LevelAtDistance(float distance, float[] bandRadii, LightLevel[] bandLevels)
        {
            int count = bandRadii.Length < bandLevels.Length ? bandRadii.Length : bandLevels.Length;
            for (int i = 0; i < count; i++)
            {
                if (distance <= bandRadii[i])
                {
                    return bandLevels[i];
                }
            }
            return LightLevel.Dark;
        }

        /// <summary>How hard traps work at a light level: stalled in the dark, overcharged when Blazing.</summary>
        public static float TrapEfficiency(LightLevel level)
        {
            switch (level)
            {
                case LightLevel.Dim: return 0.5f;
                case LightLevel.Lit: return 1f;
                case LightLevel.Blazing: return 1.5f;
                default: return 0f;
            }
        }

        /// <summary>Damage multiplier enemies take at a light level (before per-enemy rules).</summary>
        public static float EnemyDamageTakenMultiplier(LightLevel level)
        {
            switch (level)
            {
                case LightLevel.Lit: return 1.25f;
                case LightLevel.Blazing: return 1.5f;
                default: return 1f;
            }
        }

        /// <summary>Damage multiplier for enemy attacks at the attacker's light level.</summary>
        public static float EnemyDamageDealtMultiplier(LightLevel level)
        {
            return level == LightLevel.Dark ? 1.5f : 1f;
        }
    }
}
