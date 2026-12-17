using System;

namespace Lumenfall.Lighting
{
    /// <summary>Beam heat state. Replicate <see cref="heat"/> (0..1) and <see cref="Locked"/>; the server steps it.</summary>
    public struct BeamHeat
    {
        /// <summary>0 = cold, 1 = overheated.</summary>
        public float heat;

        /// <summary>Seconds left on the overheat lock. The beam can't fire while this is above 0.</summary>
        public float lockSeconds;

        public bool Locked => lockSeconds > 0f;
    }

    /// <summary>
    /// Pure rules for the lamplighter's lantern (docs/LAMPLIGHTERS.md, "Your lantern"): oil is health and sets
    /// the glow radius; the beam builds heat, never costs oil, and locks briefly when it overheats.
    /// No Unity types, covered by EditMode tests.
    /// </summary>
    public static class LanternMath
    {
        public const float MaxOil = 100f;

        /// <summary>Glow radius at a sliver of oil, so a nearly snuffed lantern still shows a tiny ring.</summary>
        public const float MinGlowRadius = 1.5f;

        /// <summary>Glow radius at full oil (metres).</summary>
        public const float MaxGlowRadius = 7f;

        /// <summary>Inner share of the glow that is Lit; the rest of the ring is Dim.</summary>
        public const float LitShare = 0.55f;

        /// <summary>Oil lost per point of enemy damage.</summary>
        public const float OilPerDamage = 1f;

        /// <summary>Seconds of continuous beam from cold to overheat: 1 / HeatBuildPerSecond = 4 s.</summary>
        public const float HeatBuildPerSecond = 0.25f;

        /// <summary>Cooling when the beam is off: full to cold in 2.5 s.</summary>
        public const float HeatCoolPerSecond = 0.4f;

        public const float OverheatLockSeconds = 1.5f;

        /// <summary>
        /// Glow radius for an oil level: 0 when snuffed, otherwise a straight line from
        /// <see cref="MinGlowRadius"/> (a sliver of oil) to <see cref="MaxGlowRadius"/> (full).
        /// </summary>
        public static float GlowRadius(float oil, float maxOil = MaxOil, float minRadius = MinGlowRadius, float maxRadius = MaxGlowRadius)
        {
            if (oil <= 0f || maxOil <= 0f)
            {
                return 0f;
            }
            float t = Clamp01(oil / maxOil);
            return minRadius + (maxRadius - minRadius) * t;
        }

        /// <summary>Radius of the Lit inner part of a glow ring; between this and the glow radius is Dim.</summary>
        public static float LitRadius(float glowRadius)
        {
            return Math.Max(0f, glowRadius) * LitShare;
        }

        /// <summary>Oil left after taking enemy damage. Never below 0; negative damage is ignored.</summary>
        public static float OilAfterHit(float oil, float damage, float oilPerDamage = OilPerDamage)
        {
            return Math.Max(0f, oil - Math.Max(0f, damage) * oilPerDamage);
        }

        /// <summary>Oil after a refill (house saved, relight by a teammate), capped at the maximum.</summary>
        public static float OilAfterRefill(float oil, float amount, float maxOil = MaxOil)
        {
            return Math.Min(maxOil, Math.Max(0f, oil) + Math.Max(0f, amount));
        }

        public static bool IsSnuffed(float oil)
        {
            return oil <= 0f;
        }

        /// <summary>Whether the beam actually burns this frame: held, not locked by overheat, lantern not snuffed.</summary>
        public static bool BeamFires(BeamHeat state, bool held, float oil)
        {
            return held && !state.Locked && !IsSnuffed(oil);
        }

        /// <summary>
        /// Advances beam heat by <paramref name="dt"/>. Firing builds heat; reaching 1 starts the overheat lock.
        /// While locked (or not firing) heat cools. The lock always runs its full length, even if the trigger is held.
        /// </summary>
        public static BeamHeat StepHeat(BeamHeat state, bool firing, float dt,
            float buildPerSecond = HeatBuildPerSecond, float coolPerSecond = HeatCoolPerSecond, float lockSeconds = OverheatLockSeconds)
        {
            if (dt <= 0f)
            {
                return state;
            }

            if (state.Locked)
            {
                state.lockSeconds = Math.Max(0f, state.lockSeconds - dt);
                state.heat = Math.Max(0f, state.heat - coolPerSecond * dt);
                return state;
            }

            if (firing)
            {
                state.heat += buildPerSecond * dt;
                if (state.heat >= 1f)
                {
                    state.heat = 1f;
                    state.lockSeconds = lockSeconds;
                }
            }
            else
            {
                state.heat = Math.Max(0f, state.heat - coolPerSecond * dt);
            }
            return state;
        }

        static float Clamp01(float v)
        {
            return v < 0f ? 0f : v > 1f ? 1f : v;
        }
    }
}
