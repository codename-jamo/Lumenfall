using System.Collections.Generic;
using UnityEngine;

namespace Lumenfall.Traps
{
    /// <summary>
    /// A fixed mount at a chokepoint where a trap can be built. Placed in the level, not networked:
    /// every machine has the same sockets with the same ids, so RPCs refer to them by id.
    /// </summary>
    public class TrapSocket : MonoBehaviour
    {
        static readonly Dictionary<int, TrapSocket> s_ById = new Dictionary<int, TrapSocket>();
        public static IEnumerable<TrapSocket> All => s_ById.Values;

        [Tooltip("Unique per scene. The prototype scene builder assigns these.")]
        public int id;

        public bool IsOccupied => Trap.OnSocket(id) != null;

        void OnEnable()
        {
            if (s_ById.ContainsKey(id))
            {
                Debug.LogError($"Duplicate TrapSocket id {id} on {name}", this);
                return;
            }
            s_ById[id] = this;
        }

        void OnDisable()
        {
            if (s_ById.TryGetValue(id, out TrapSocket existing) && existing == this)
            {
                s_ById.Remove(id);
            }
        }

        public static TrapSocket Get(int socketId)
        {
            s_ById.TryGetValue(socketId, out TrapSocket socket);
            return socket;
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() => s_ById.Clear();

#if UNITY_EDITOR
        void OnDrawGizmos()
        {
            Gizmos.color = new Color(0.9f, 0.6f, 0.2f);
            Gizmos.matrix = transform.localToWorldMatrix;
            Gizmos.DrawWireCube(Vector3.up * 0.05f, new Vector3(2.5f, 0.1f, 2.5f));
            Gizmos.DrawRay(Vector3.up * 0.05f, Vector3.forward * 1.5f);
        }
#endif
    }
}
