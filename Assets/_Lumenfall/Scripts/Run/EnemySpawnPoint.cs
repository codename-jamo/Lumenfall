using System.Collections.Generic;
using UnityEngine;

namespace Lumenfall.Run
{
    /// <summary>Where the Murk pours in at night. Place these in dark zones at the map edges.</summary>
    public class EnemySpawnPoint : MonoBehaviour
    {
        static readonly List<EnemySpawnPoint> s_All = new List<EnemySpawnPoint>();
        public static IReadOnlyList<EnemySpawnPoint> All => s_All;

        public float scatterRadius = 2.5f;

        void OnEnable() => s_All.Add(this);
        void OnDisable() => s_All.Remove(this);

        public Vector3 SamplePosition()
        {
            Vector2 r = Random.insideUnitCircle * scatterRadius;
            return transform.position + new Vector3(r.x, 0f, r.y);
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() => s_All.Clear();

#if UNITY_EDITOR
        void OnDrawGizmos()
        {
            Gizmos.color = new Color(0.3f, 0.9f, 0.7f);
            Gizmos.DrawWireSphere(transform.position, scatterRadius);
        }
#endif
    }
}
