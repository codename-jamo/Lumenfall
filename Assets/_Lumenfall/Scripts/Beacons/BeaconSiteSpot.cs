using System.Collections.Generic;
using UnityEngine;

namespace Lumenfall.Beacons
{
    /// <summary>
    /// Level marker for a zone's beacon site: where its Murk Nest sits and its arc beacon can be raised.
    /// Not networked: every machine has the same spots, so the spawned <see cref="BeaconSite"/> only
    /// replicates its zone id and looks the name up here.
    /// </summary>
    public class BeaconSiteSpot : MonoBehaviour
    {
        static readonly List<BeaconSiteSpot> s_All = new List<BeaconSiteSpot>();
        public static IReadOnlyList<BeaconSiteSpot> All => s_All;

        [Tooltip("Zone this site controls. 0 is the Hearth's zone; sites use 1 and up.")]
        public int zone = 1;
        public string displayName = "District";

        void OnEnable() => s_All.Add(this);
        void OnDisable() => s_All.Remove(this);

        public static string NameOf(int zone)
        {
            for (int i = 0; i < s_All.Count; i++)
            {
                if (s_All[i].zone == zone) return s_All[i].displayName;
            }
            return $"Zone {zone}";
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() => s_All.Clear();

#if UNITY_EDITOR
        void OnDrawGizmos()
        {
            Gizmos.color = new Color(0.3f, 0.9f, 0.8f);
            Gizmos.DrawWireSphere(transform.position + Vector3.up, 1.5f);
        }
#endif
    }
}
