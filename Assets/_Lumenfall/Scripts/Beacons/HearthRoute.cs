using UnityEngine;

namespace Lumenfall.Beacons
{
    /// <summary>
    /// Level marker for the road the Hearth cart follows: its points in order, and which of them are
    /// stops at a beacon site (the zone id; 0 = just a bend in the road). The first point is where the
    /// Hearth starts. Not networked: every machine has the same road, so the cart only replicates
    /// how far along it is.
    /// </summary>
    public class HearthRoute : MonoBehaviour
    {
        public static HearthRoute Instance { get; private set; }

        public Vector3[] points = { Vector3.zero };

        [Tooltip("Per point: the zone of the beacon site the cart stops at there, or 0 for a bend.")]
        public int[] stopZones = { 0 };

        float[] m_Cumulative;

        public float[] Cumulative => m_Cumulative ??= CartMath.Cumulative(points);
        public float Length => Cumulative.Length > 0 ? Cumulative[Cumulative.Length - 1] : 0f;

        public Vector3 PointAt(float distance, out Vector3 direction) => CartMath.PointAt(points, Cumulative, distance, out direction);

        /// <summary>Number of stops (the start counts as stop 0, zone 0).</summary>
        public int StopCount
        {
            get
            {
                int n = 1;
                for (int i = 1; i < stopZones.Length; i++) if (stopZones[i] > 0) n++;
                return n;
            }
        }

        /// <summary>Distance along the road and zone of stop <paramref name="stop"/> (0 is the start).</summary>
        public void Stop(int stop, out float distance, out int zone)
        {
            distance = 0f;
            zone = 0;
            int n = 0;
            for (int i = 1; i < stopZones.Length && i < points.Length; i++)
            {
                if (stopZones[i] <= 0) continue;
                n++;
                if (n == stop)
                {
                    distance = Cumulative[i];
                    zone = stopZones[i];
                    return;
                }
            }
        }

        void OnEnable()
        {
            Instance = this;
            m_Cumulative = null;
        }

        void OnDisable()
        {
            if (Instance == this) Instance = null;
        }

#if UNITY_EDITOR
        void OnDrawGizmos()
        {
            Gizmos.color = new Color(1f, 0.7f, 0.3f);
            for (int i = 1; i < points.Length; i++)
            {
                Gizmos.DrawLine(points[i - 1] + Vector3.up * 0.2f, points[i] + Vector3.up * 0.2f);
            }
        }
#endif
    }
}
