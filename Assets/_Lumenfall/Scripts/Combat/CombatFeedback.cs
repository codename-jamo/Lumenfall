using System.Collections.Generic;
using UnityEngine;

namespace Lumenfall.Combat
{
    /// <summary>
    /// Local, cosmetic combat feedback state the HUD draws: floating damage numbers, the hitmarker,
    /// and the hurt flash. Nothing here affects gameplay or crosses the network.
    /// </summary>
    public static class CombatFeedback
    {
        public struct DamageNumber
        {
            public Vector3 position;
            public Vector2 drift;
            public float amount;
            public Color color;
            public float age;
        }

        public const float NumberLifetime = 0.8f;

        static readonly List<DamageNumber> s_Numbers = new List<DamageNumber>();
        public static IReadOnlyList<DamageNumber> Numbers => s_Numbers;

        /// <summary>1 right after you land a shot, fading to 0.</summary>
        public static float HitMarker { get; private set; }
        public static bool HitMarkerKill { get; private set; }

        /// <summary>1 right after you take damage, fading to 0.</summary>
        public static float HurtFlash { get; private set; }

        public static void AddNumber(Vector3 position, float amount, Color color)
        {
            if (s_Numbers.Count > 60)
            {
                s_Numbers.RemoveAt(0);
            }
            s_Numbers.Add(new DamageNumber
            {
                position = position,
                drift = new Vector2(Random.Range(-30f, 30f), Random.Range(40f, 70f)),
                amount = amount,
                color = color,
            });
        }

        public static void RegisterHit(bool kill)
        {
            HitMarker = 1f;
            HitMarkerKill = kill || (HitMarkerKill && HitMarker > 0.5f);
            if (kill) PlaytestLog.RecordKill();
        }

        public static void RegisterHurt(float amount)
        {
            HurtFlash = Mathf.Min(1f, HurtFlash + 0.35f + amount / 30f);
            PlaytestLog.RecordHurt(amount);
        }

        /// <summary>Ages everything. The HUD calls this once per frame.</summary>
        public static void Tick(float dt)
        {
            for (int i = s_Numbers.Count - 1; i >= 0; i--)
            {
                DamageNumber n = s_Numbers[i];
                n.age += dt;
                if (n.age >= NumberLifetime)
                {
                    s_Numbers.RemoveAt(i);
                }
                else
                {
                    s_Numbers[i] = n;
                }
            }
            HitMarker = Mathf.MoveTowards(HitMarker, 0f, dt * 5f);
            if (HitMarker <= 0f) HitMarkerKill = false;
            HurtFlash = Mathf.MoveTowards(HurtFlash, 0f, dt * 2.2f);
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics()
        {
            s_Numbers.Clear();
            HitMarker = 0f;
            HitMarkerKill = false;
            HurtFlash = 0f;
        }
    }
}
