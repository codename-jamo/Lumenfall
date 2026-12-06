using System.Collections.Generic;
using Lumenfall.Combat;
using Lumenfall.Lighting;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Beacons
{
    /// <summary>
    /// An arc beacon. Lights its zone while alive; enemies march on it. The Hearth Engine is a beacon
    /// with <see cref="isHearth"/> set: if it falls, the run is lost.
    /// </summary>
    [RequireComponent(typeof(Health))]
    public class Beacon : NetworkBehaviour
    {
        static readonly List<Beacon> s_All = new List<Beacon>();
        public static IReadOnlyList<Beacon> All => s_All;

        public bool isHearth;
        public LightSource lightSource;

        public Health Health { get; private set; }
        public bool IsAlive => Health != null && !Health.IsDead;

        void Awake()
        {
            Health = GetComponent<Health>();
        }

        public override void OnNetworkSpawn()
        {
            s_All.Add(this);
        }

        public override void OnNetworkDespawn()
        {
            s_All.Remove(this);
        }

        void Update()
        {
            // Every machine derives the light from replicated health, so visuals and gameplay agree.
            if (lightSource != null)
            {
                bool alive = IsAlive;
                if (lightSource.Active != alive)
                {
                    lightSource.Active = alive;
                }
            }
        }

        /// <summary>Nearest living beacon to a position, or null.</summary>
        public static Beacon NearestAlive(Vector3 position)
        {
            Beacon best = null;
            float bestDistance = float.MaxValue;
            for (int i = 0; i < s_All.Count; i++)
            {
                Beacon b = s_All[i];
                if (!b.IsAlive)
                {
                    continue;
                }
                float d = (b.transform.position - position).sqrMagnitude;
                if (d < bestDistance)
                {
                    bestDistance = d;
                    best = b;
                }
            }
            return best;
        }

        public static Beacon Hearth
        {
            get
            {
                for (int i = 0; i < s_All.Count; i++)
                {
                    if (s_All[i].isHearth)
                    {
                        return s_All[i];
                    }
                }
                return null;
            }
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics()
        {
            s_All.Clear();
        }
    }
}
