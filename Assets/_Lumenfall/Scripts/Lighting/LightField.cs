using System.Collections.Generic;
using UnityEngine;

namespace Lumenfall.Lighting
{
    /// <summary>
    /// The one place gameplay asks "how lit is this point?". Every machine builds the same field from the
    /// same replicated sources; only the server acts on it for damage and traps.
    /// Light is blocked by colliders on the <see cref="OccluderLayer"/> layer (buildings, walls).
    /// </summary>
    public static class LightField
    {
        /// <summary>Colliders on this layer block light. Small props stay on Default so they don't cast gameplay shadows.</summary>
        public const string OccluderLayer = "World";

        static readonly List<LightSource> s_Sources = new List<LightSource>();
        static int s_OccluderMask = -1;

        static int OccluderMask
        {
            get
            {
                if (s_OccluderMask == -1)
                {
                    s_OccluderMask = LayerMask.GetMask(OccluderLayer); // 0 if the layer doesn't exist: no occlusion
                }
                return s_OccluderMask;
            }
        }

        /// <summary>True if a wall stands between a light and a point.</summary>
        public static bool Occluded(Vector3 from, Vector3 to)
        {
            int mask = OccluderMask;
            return mask != 0 && Physics.Linecast(from, to, mask, QueryTriggerInteraction.Ignore);
        }

        public static IReadOnlyList<LightSource> Sources => s_Sources;

        internal static void Register(LightSource source)
        {
            if (!s_Sources.Contains(source))
            {
                s_Sources.Add(source);
            }
        }

        internal static void Unregister(LightSource source)
        {
            s_Sources.Remove(source);
        }

        /// <summary>Light level at a world position from all active sources.</summary>
        public static LightLevel Query(Vector3 position)
        {
            return Query(position, null);
        }

        /// <summary>Light level at a position, ignoring one source (e.g. a player's own lantern).</summary>
        public static LightLevel Query(Vector3 position, LightSource ignore)
        {
            LightLevel highest = LightLevel.Dark;
            int litOrBetter = 0;
            for (int i = 0; i < s_Sources.Count; i++)
            {
                LightSource source = s_Sources[i];
                if (source == ignore)
                {
                    continue;
                }
                LightLevel level = source.LevelAt(position);
                if (level > highest)
                {
                    highest = level;
                }
                if (level >= LightLevel.Lit)
                {
                    litOrBetter++;
                }
            }
            return LightMath.Combine(highest, litOrBetter);
        }

        /// <summary>True if any active beacon lights this position at Lit or better.</summary>
        public static bool InBeaconLight(Vector3 position)
        {
            for (int i = 0; i < s_Sources.Count; i++)
            {
                LightSource source = s_Sources[i];
                if (source.isBeacon && source.LevelAt(position) >= LightLevel.Lit)
                {
                    return true;
                }
            }
            return false;
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics()
        {
            // Supports "Enter Play Mode" without a domain reload.
            s_Sources.Clear();
            s_OccluderMask = -1;
        }
    }
}
