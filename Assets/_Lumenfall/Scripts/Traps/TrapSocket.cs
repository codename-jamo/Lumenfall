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

        [Tooltip("Zone this socket belongs to. 0 = the Hearth's zone (always yours); others need that zone's beacon.")]
        public int zone;

        [Tooltip("Optional pad renderer tinted to show whether you can build here.")]
        public Renderer pad;

        public bool IsOccupied => Trap.OnSocket(id) != null;

        /// <summary>You can only build in zones you hold.</summary>
        public bool ZoneOwned => Beacons.BeaconSite.ZoneOwned(zone);

        MaterialPropertyBlock m_Block;
        int m_PadState = -1;

        void Update()
        {
            if (pad == null)
            {
                return;
            }
            // 0 hidden under a trap, 1 buildable (warm), 2 dark zone (cold, dim).
            int state = IsOccupied ? 0 : ZoneOwned ? 1 : 2;
            if (state == m_PadState)
            {
                return;
            }
            m_PadState = state;
            pad.enabled = state != 0;
            m_Block ??= new MaterialPropertyBlock();
            Color c = state == 1 ? new Color(1f, 0.6f, 0.25f) * 0.9f : new Color(0.15f, 0.35f, 0.38f) * 0.5f;
            m_Block.SetColor("_BaseColor", c);
            m_Block.SetColor("_EmissionColor", c);
            pad.SetPropertyBlock(m_Block);
        }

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
