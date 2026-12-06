using System.Collections.Generic;
using UnityEngine;

namespace Lumenfall.Player
{
    /// <summary>Marks where players appear when they join. Players are spread across the points by client id.</summary>
    public class PlayerSpawnPoint : MonoBehaviour
    {
        static readonly List<PlayerSpawnPoint> s_All = new List<PlayerSpawnPoint>();

        void OnEnable() => s_All.Add(this);
        void OnDisable() => s_All.Remove(this);

        public static Vector3 Pick(ulong clientId)
        {
            if (s_All.Count == 0)
            {
                return Vector3.up;
            }
            return s_All[(int)(clientId % (ulong)s_All.Count)].transform.position;
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() => s_All.Clear();

#if UNITY_EDITOR
        void OnDrawGizmos()
        {
            Gizmos.color = Color.cyan;
            Gizmos.DrawWireSphere(transform.position + Vector3.up, 0.5f);
        }
#endif
    }
}
