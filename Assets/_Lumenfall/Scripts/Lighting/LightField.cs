using System.Collections.Generic;
using UnityEngine;

namespace Lumenfall.Lighting
{
    /// <summary>
    /// The one place gameplay asks "how lit is this point?". Every machine builds the same field from the
    /// same replicated sources; only the server acts on it for damage and traps.
    /// Prototype note: no occlusion yet (light passes through walls). Add a line-of-sight check later if needed.
    /// </summary>
    public static class LightField
    {
        static readonly List<LightSource> s_Sources = new List<LightSource>();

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
        }
    }
}
