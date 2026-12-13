using System;

namespace Lumenfall.Lighting
{
    /// <summary>
    /// Pure layout for the dashed light rings: how many dashes fit a circle and where each one starts
    /// and ends, so every ring closes on a whole number of dashes with no half dash at the seam.
    /// Angles are in radians, measured from +X like <c>Mathf.Cos</c>/<c>Sin</c>.
    /// </summary>
    public static class RingDashes
    {
        public const int MinDashes = 6;

        /// <summary>Whole number of dash+gap periods that fit the circumference, closest to the wanted period.</summary>
        public static int Count(float radius, float dashLength, float gapLength)
        {
            float period = dashLength + gapLength;
            if (radius <= 0f || period <= 0f)
            {
                return 0;
            }
            double circumference = 2.0 * Math.PI * radius;
            int count = (int)Math.Round(circumference / period);
            return Math.Max(MinDashes, count);
        }

        /// <summary>Start and end angle of dash <paramref name="index"/> out of <paramref name="count"/>.</summary>
        public static void Span(int index, int count, float dashLength, float gapLength, out float start, out float end)
        {
            float step = (float)(2.0 * Math.PI / count);
            float fill = dashLength / (dashLength + gapLength);
            start = index * step;
            end = start + step * fill;
        }
    }
}
