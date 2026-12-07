using UnityEngine;

namespace Lumenfall.Player
{
    /// <summary>
    /// Owner-only camera feel: recoil kick, trauma-based screen shake, and the gun model's kickback.
    /// Sits on the camera, a child of the aim pivot, so it never changes where shots or the beam go.
    /// </summary>
    public class ViewKick : MonoBehaviour
    {
        /// <summary>The local player's view, or null before spawning.</summary>
        public static ViewKick Local { get; set; }

        [Tooltip("Gun model that slides back on each shot.")]
        public Transform gun;

        public float maxShakeDegrees = 3.5f;

        Vector3 m_GunRest;
        float m_Trauma;
        float m_Kick;
        float m_GunKick;

        void Awake()
        {
            if (gun != null)
            {
                m_GunRest = gun.localPosition;
            }
        }

        /// <summary>Adds screen shake (0..1; it stacks and decays).</summary>
        public void Shake(float amount)
        {
            m_Trauma = Mathf.Clamp01(m_Trauma + amount);
        }

        /// <summary>Kicks the view up by some degrees and slides the gun back.</summary>
        public void Recoil(float degrees)
        {
            m_Kick = Mathf.Min(m_Kick + degrees, 6f);
            m_GunKick = 1f;
        }

        void LateUpdate()
        {
            float dt = Time.deltaTime;
            m_Trauma = Mathf.MoveTowards(m_Trauma, 0f, dt * 1.8f);
            m_Kick = Mathf.Lerp(m_Kick, 0f, 1f - Mathf.Exp(-dt * 16f));
            m_GunKick = Mathf.MoveTowards(m_GunKick, 0f, dt * 14f);

            float shake = m_Trauma * m_Trauma * maxShakeDegrees;
            float t = Time.time * 22f;
            float x = (Mathf.PerlinNoise(t, 0.3f) - 0.5f) * 2f * shake;
            float y = (Mathf.PerlinNoise(0.7f, t) - 0.5f) * 2f * shake;
            float z = (Mathf.PerlinNoise(t, t) - 0.5f) * shake;
            transform.localRotation = Quaternion.Euler(-m_Kick + x, y, z);

            if (gun != null)
            {
                gun.localPosition = m_GunRest + new Vector3(0f, 0.015f, -0.09f) * m_GunKick;
            }
        }

        void OnDestroy()
        {
            if (Local == this)
            {
                Local = null;
            }
        }
    }
}
