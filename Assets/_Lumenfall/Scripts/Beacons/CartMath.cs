using UnityEngine;

namespace Lumenfall.Beacons
{
    /// <summary>
    /// Pure rules for the horse-drawn Hearth (design doc: "The Hearth cart"): where it is along its
    /// road, how fast it goes and how fast its boiler burns. No scene access, covered by EditMode tests.
    /// </summary>
    public static class CartMath
    {
        /// <summary>Distance along the road at each point (first is 0, last is the road's length).</summary>
        public static float[] Cumulative(Vector3[] points)
        {
            var cumulative = new float[points.Length];
            for (int i = 1; i < points.Length; i++)
            {
                cumulative[i] = cumulative[i - 1] + Vector3.Distance(points[i - 1], points[i]);
            }
            return cumulative;
        }

        /// <summary>Position at a distance along the road (clamped to its ends), and the road's direction there.</summary>
        public static Vector3 PointAt(Vector3[] points, float[] cumulative, float distance, out Vector3 direction)
        {
            direction = Vector3.forward;
            if (points == null || points.Length == 0)
            {
                return Vector3.zero;
            }
            if (points.Length == 1)
            {
                return points[0];
            }
            int last = points.Length - 1;
            distance = Mathf.Clamp(distance, 0f, cumulative[last]);
            int i = 0;
            while (i < last - 1 && distance > cumulative[i + 1])
            {
                i++;
            }
            float length = cumulative[i + 1] - cumulative[i];
            Vector3 segment = points[i + 1] - points[i];
            if (segment.sqrMagnitude > 1e-6f)
            {
                direction = segment.normalized;
            }
            float t = length > 1e-5f ? (distance - cumulative[i]) / length : 0f;
            return Vector3.Lerp(points[i], points[i + 1], t);
        }

        /// <summary>
        /// Metres per second. Throttle -1 reins in (stops), 0 walks, +1 gallops (only with fuel in the
        /// boiler). A cut supply line (a beacon behind has fallen) slows it whatever the throttle.
        /// </summary>
        public static float Speed(float walk, int throttle, float gallopMultiplier, bool hasFuel, bool supplyCut, float supplyCutMultiplier)
        {
            if (throttle < 0)
            {
                return 0f;
            }
            float speed = walk;
            if (throttle > 0 && hasFuel)
            {
                speed *= gallopMultiplier;
            }
            if (supplyCut)
            {
                speed *= supplyCutMultiplier;
            }
            return speed;
        }

        /// <summary>Boiler seconds burned this frame: always one per second, more while galloping.</summary>
        public static float Burn(float deltaTime, bool moving, int throttle, float gallopBurn)
        {
            return deltaTime * (moving && throttle > 0 ? gallopBurn : 1f);
        }
    }
}
