using System;
using Lumenfall.Lighting;

namespace Lumenfall.Run
{
    /// <summary>
    /// Pure rules for the Tide (docs/LAMPLIGHTERS.md, "The Tide"): a wall of Murk advancing along the route from
    /// the start, slowly speeding up, slowed by lit street lamps near its front. Positions are distances along the
    /// route (metres from the start), so the whole Tide replicates as one float. No Unity types.
    /// </summary>
    public static class TideMath
    {
        /// <summary>The Tide starts this far behind the start line, so the first street has breathing room.</summary>
        public const float StartBehind = 25f;

        public const float BaseSpeed = 1.2f;

        /// <summary>Speed gained per second of night (m/s per s): +0.6 m/s per minute.</summary>
        public const float Acceleration = 0.01f;

        public const float MaxSpeed = 4f;

        /// <summary>Each lit street lamp near the front cuts the Tide's speed by this share (diminishing).</summary>
        public const float SlowPerLitLamp = 0.2f;

        /// <summary>The Tide never moves slower than this share of its unslowed speed, however many lamps are lit.</summary>
        public const float MinSpeedShare = 0.35f;

        /// <summary>Lit street lamps within this distance of the front (ahead of it or already inside) slow it.</summary>
        public const float SlowWindow = 20f;

        /// <summary>A lit street lamp inside the Tide holds a pocket of clear ground this wide around itself.</summary>
        public const float PocketRadius = 6f;

        /// <summary>Oil drained per second standing on unlit (Dark) ground inside the Tide.</summary>
        public const float DarkOilDrainPerSecond = 6f;

        /// <summary>Oil drained per second on Dim ground inside the Tide.</summary>
        public const float DimOilDrainPerSecond = 2f;

        /// <summary>Unslowed speed after <paramref name="elapsedSeconds"/> of night.</summary>
        public static float RawSpeed(float elapsedSeconds)
        {
            return Math.Min(MaxSpeed, BaseSpeed + Acceleration * Math.Max(0f, elapsedSeconds));
        }

        /// <summary>Speed share left after lit street lamps near the front: 1 / (1 + 0.2 n), floored.</summary>
        public static float SlowFactor(int litLampsNearFront)
        {
            float factor = 1f / (1f + SlowPerLitLamp * Math.Max(0, litLampsNearFront));
            return Math.Max(MinSpeedShare, factor);
        }

        public static float Speed(float elapsedSeconds, int litLampsNearFront)
        {
            return RawSpeed(elapsedSeconds) * SlowFactor(litLampsNearFront);
        }

        /// <summary>Front position after a server tick. The Tide never retreats.</summary>
        public static float Step(float front, float elapsedSeconds, float dt, int litLampsNearFront)
        {
            if (dt <= 0f)
            {
                return front;
            }
            return front + Speed(elapsedSeconds, litLampsNearFront) * dt;
        }

        /// <summary>
        /// Front position with no lamps lit, in closed form (for tests, pacing tables and the route generator's
        /// "how long until the Tide reaches house N" estimate).
        /// </summary>
        public static float UnslowedFront(float elapsedSeconds)
        {
            float t = Math.Max(0f, elapsedSeconds);
            float capAt = (MaxSpeed - BaseSpeed) / Acceleration; // seconds until top speed
            if (t <= capAt)
            {
                return -StartBehind + BaseSpeed * t + 0.5f * Acceleration * t * t;
            }
            float atCap = BaseSpeed * capAt + 0.5f * Acceleration * capAt * capAt;
            return -StartBehind + atCap + MaxSpeed * (t - capAt);
        }

        /// <summary>Whether a lit street lamp at <paramref name="lampRouteDistance"/> counts toward slowing the front.</summary>
        public static bool SlowsFront(float lampRouteDistance, float front)
        {
            return Math.Abs(lampRouteDistance - front) <= SlowWindow;
        }

        /// <summary>Whether the Tide has reached a route position (a house, a lamp, a player).</summary>
        public static bool Reached(float routeDistance, float front)
        {
            return routeDistance <= front;
        }

        /// <summary>
        /// Whether a point is swallowed: behind the front and not inside the pocket of a lit street lamp.
        /// Pass <see cref="float.PositiveInfinity"/> when no lit street lamp is near.
        /// </summary>
        public static bool InsideTide(float routeDistance, float front, float distanceToNearestLitStreetLamp)
        {
            return Reached(routeDistance, front) && distanceToNearestLitStreetLamp > PocketRadius;
        }

        /// <summary>Oil drain per second for a lamplighter at this light level, inside or outside the Tide.</summary>
        public static float OilDrainPerSecond(bool insideTide, LightLevel level)
        {
            if (!insideTide)
            {
                return 0f;
            }
            switch (level)
            {
                case LightLevel.Dark: return DarkOilDrainPerSecond;
                case LightLevel.Dim: return DimOilDrainPerSecond;
                default: return 0f;
            }
        }

        /// <summary>Planted lamps inside the Tide get snuffed unless they stand in Blazing light.</summary>
        public static bool SnuffsPlantedLamp(bool insideTide, LightLevel levelAtLamp)
        {
            return insideTide && levelAtLamp < LightLevel.Blazing;
        }
    }
}
