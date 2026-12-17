using System.Collections.Generic;

namespace Lumenfall.Lighting
{
    /// <summary>
    /// One light's contribution to a point, already reduced to numbers (distance, ring radii) so the rule
    /// can be tested without a scene. <see cref="LightField"/> builds these from <see cref="LightSource"/>s.
    /// </summary>
    public struct RingContribution
    {
        /// <summary>Distance from the light to the point (metres). For a cone, use 0 when the point is inside it.</summary>
        public float distance;

        /// <summary>Lit out to this radius.</summary>
        public float litRadius;

        /// <summary>Dim out to this radius (at least <see cref="litRadius"/>); Dark beyond.</summary>
        public float dimRadius;

        /// <summary>
        /// Who the light belongs to. A player's own glow and own beam share their client id, so they never
        /// stack with each other. World lights (planted lamps, street lamps, house windows) use <see cref="World"/>
        /// and each one counts on its own.
        /// </summary>
        public long owner;

        public const long World = -1;

        public RingContribution(float distance, float litRadius, float dimRadius, long owner = World)
        {
            this.distance = distance;
            this.litRadius = litRadius;
            this.dimRadius = dimRadius;
            this.owner = owner;
        }
    }

    /// <summary>
    /// The Lamplighters overlap rule (docs/LAMPLIGHTERS.md, "Light levels"): a point is Blazing where two or more
    /// Lit lights from different owners overlap (your glow + a lamp, two lamps, two players, a lamp's ring + your beam).
    /// Also the beam's Blazing crit. Pure C#, the same rule the ground shader quantises with.
    /// </summary>
    public static class BlazingRule
    {
        /// <summary>Beam damage multiplier on an enemy standing in Blazing light (the crit).</summary>
        public const float BlazingCritMultiplier = 3f;

        /// <summary>Level one ring light gives at a distance.</summary>
        public static LightLevel RingLevel(float distance, float litRadius, float dimRadius)
        {
            if (distance <= litRadius)
            {
                return LightLevel.Lit;
            }
            return distance <= dimRadius ? LightLevel.Dim : LightLevel.Dark;
        }

        /// <summary>
        /// Combined level at a point. The brightest light wins; Lit lights from two or more distinct owners
        /// (each world light being its own owner) make it Blazing.
        /// </summary>
        public static LightLevel Level(IReadOnlyList<RingContribution> lights)
        {
            LightLevel highest = LightLevel.Dark;
            int litOwners = 0;
            long firstPlayerOwner = 0;
            bool hasPlayerOwner = false;
            bool secondPlayerOwner = false;

            for (int i = 0; i < lights.Count; i++)
            {
                RingContribution c = lights[i];
                LightLevel level = RingLevel(c.distance, c.litRadius, c.dimRadius);
                if (level > highest)
                {
                    highest = level;
                }
                if (level < LightLevel.Lit)
                {
                    continue;
                }

                if (c.owner == RingContribution.World)
                {
                    litOwners++;
                }
                else if (!hasPlayerOwner)
                {
                    hasPlayerOwner = true;
                    firstPlayerOwner = c.owner;
                    litOwners++;
                }
                else if (c.owner != firstPlayerOwner && !secondPlayerOwner)
                {
                    // Two distinct players already reach the threshold; more don't change the answer.
                    secondPlayerOwner = true;
                    litOwners++;
                }
            }
            return LightMath.Combine(highest, litOwners);
        }

        /// <summary>
        /// Smooth 0..1 brightness for visuals inside a band (soft edges, flicker). 1 at the light, 0 at the
        /// dim radius. Gameplay never reads this; it reads <see cref="Level"/>.
        /// </summary>
        public static float Intensity(float distance, float dimRadius)
        {
            if (dimRadius <= 0f || distance >= dimRadius)
            {
                return 0f;
            }
            return distance <= 0f ? 1f : 1f - distance / dimRadius;
        }

        /// <summary>Beam damage multiplier at the enemy's light level: Blazing crits, otherwise the usual light bonus.</summary>
        public static float BeamDamageMultiplier(LightLevel levelAtEnemy)
        {
            return levelAtEnemy == LightLevel.Blazing
                ? BlazingCritMultiplier
                : LightMath.EnemyDamageTakenMultiplier(levelAtEnemy);
        }

        /// <summary>An enemy killed by the beam while standing in Blazing light bursts in a white flash.</summary>
        public static bool BurstsOnBeamKill(LightLevel levelAtEnemy)
        {
            return levelAtEnemy == LightLevel.Blazing;
        }
    }
}
