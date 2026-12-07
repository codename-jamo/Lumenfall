using UnityEngine;

namespace Lumenfall.Lighting
{
    public enum LightShape
    {
        /// <summary>Banded sphere around the transform (lantern glow, beacons, gas lamps).</summary>
        Point,
        /// <summary>Cone along transform.forward (lantern beam, searchlights).</summary>
        Cone,
    }

    /// <summary>
    /// A gameplay light. Registers with <see cref="LightField"/> while enabled and active.
    /// Optionally drives a Unity Light for visuals so what you see matches what the game computes.
    /// </summary>
    public class LightSource : MonoBehaviour
    {
        [Tooltip("Point = banded sphere; Cone = along transform.forward.")]
        public LightShape shape = LightShape.Point;

        [Tooltip("Point shape: radii of each band, ascending (metres).")]
        public float[] bandRadii = { 3f, 7f };

        [Tooltip("Point shape: level of each band, same order as bandRadii.")]
        public LightLevel[] bandLevels = { LightLevel.Lit, LightLevel.Dim };

        [Tooltip("Cone shape: reach in metres.")]
        public float coneRange = 16f;

        [Tooltip("Cone shape: half-angle in degrees.")]
        public float coneHalfAngle = 18f;

        [Tooltip("Cone shape: level inside the cone.")]
        public LightLevel coneLevel = LightLevel.Lit;

        [Tooltip("Beacons recharge lantern pressure and anchor territory.")]
        public bool isBeacon;

        [Tooltip("Optional Unity light switched on and off with this source.")]
        public UnityEngine.Light visual;

        bool m_Active = true;

        /// <summary>Whether this source currently gives light. Set by gameplay code (beam on, beacon alive, pressure left).</summary>
        public bool Active
        {
            get => m_Active;
            set
            {
                m_Active = value;
                if (visual != null)
                {
                    visual.enabled = value;
                }
            }
        }

        void OnEnable()
        {
            LightField.Register(this);
            Active = m_Active;
        }

        void OnDisable()
        {
            LightField.Unregister(this);
        }

        /// <summary>Level this source alone gives at a world position.</summary>
        public LightLevel LevelAt(Vector3 position)
        {
            if (!m_Active)
            {
                return LightLevel.Dark;
            }

            LightLevel level = UnoccludedLevelAt(position);
            // The cheap distance test runs first; only points that would be lit pay for the wall check.
            if (level != LightLevel.Dark && LightField.Occluded(transform.position, position))
            {
                return LightLevel.Dark;
            }
            return level;
        }

        LightLevel UnoccludedLevelAt(Vector3 position)
        {
            Vector3 offset = position - transform.position;
            float distance = offset.magnitude;

            if (shape == LightShape.Point)
            {
                return LightMath.LevelAtDistance(distance, bandRadii, bandLevels);
            }

            if (distance > coneRange)
            {
                return LightLevel.Dark;
            }
            if (distance < 0.01f)
            {
                return coneLevel;
            }
            float angle = Vector3.Angle(transform.forward, offset);
            return angle <= coneHalfAngle ? coneLevel : LightLevel.Dark;
        }

#if UNITY_EDITOR
        void OnDrawGizmosSelected()
        {
            Gizmos.color = new Color(1f, 0.75f, 0.3f, 0.6f);
            if (shape == LightShape.Point)
            {
                foreach (float r in bandRadii)
                {
                    Gizmos.DrawWireSphere(transform.position, r);
                }
            }
            else
            {
                Gizmos.DrawRay(transform.position, transform.forward * coneRange);
            }
        }
#endif
    }
}
