using UnityEngine;

namespace Lumenfall.Combat
{
    /// <summary>
    /// Makes damage visible on every machine: flashes and squashes the model, pops a damage number,
    /// and plays a hit sound. Driven by the replicated <see cref="Health"/> value, so it needs no RPCs.
    /// Small continuous damage (light burn, the beam) is batched so it reads as ticks, not a blur.
    /// </summary>
    [RequireComponent(typeof(Health))]
    public class HitFeedback : MonoBehaviour
    {
        [Tooltip("The model to flash and squash. Keep colliders and the NetworkObject off it.")]
        public Transform visual;

        public Color flashColor = Color.white;
        public Color numberColor = new Color(1f, 0.85f, 0.55f);
        public float numberHeight = 1.4f;

        [Tooltip("Damage in one batch needed to flash and play the sound (smaller ticks only show a number).")]
        public float flashThreshold = 3f;

        public Sfx hitSound = Sfx.Hit;
        public float hitVolume = 0.45f;

        const float BatchSeconds = 0.12f;

        Health m_Health;
        Renderer[] m_Renderers;
        MaterialPropertyBlock m_Block;
        Vector3 m_BaseScale = Vector3.one;
        float m_Pending;
        float m_BatchTimer;
        float m_Flash;
        float m_Punch;

        void Awake()
        {
            m_Health = GetComponent<Health>();
            if (visual != null)
            {
                m_Renderers = visual.GetComponentsInChildren<Renderer>();
                m_BaseScale = visual.localScale;
            }
            m_Block = new MaterialPropertyBlock();
        }

        void OnEnable()
        {
            m_Health.Changed += OnChanged;
        }

        void OnDisable()
        {
            m_Health.Changed -= OnChanged;
        }

        void OnChanged(float previous, float current)
        {
            if (current < previous)
            {
                m_Pending += previous - current;
            }
        }

        void Update()
        {
            float dt = Time.deltaTime;
            m_BatchTimer -= dt;
            if (m_Pending > 0f && m_BatchTimer <= 0f)
            {
                float amount = m_Pending;
                m_Pending = 0f;
                m_BatchTimer = BatchSeconds;
                if (amount >= 0.5f)
                {
                    CombatFeedback.AddNumber(transform.position + Vector3.up * numberHeight, amount, numberColor);
                }
                if (amount >= flashThreshold)
                {
                    m_Flash = 1f;
                    m_Punch = 1f;
                    PrototypeAudio.Play(hitSound, transform.position + Vector3.up, hitVolume);
                }
            }

            if (m_Flash > 0f || m_Punch > 0f)
            {
                m_Flash = Mathf.MoveTowards(m_Flash, 0f, dt * 9f);
                m_Punch = Mathf.MoveTowards(m_Punch, 0f, dt * 7f);
                Apply();
            }
        }

        void Apply()
        {
            if (visual == null)
            {
                return;
            }
            float p = m_Punch * m_Punch;
            visual.localScale = Vector3.Scale(m_BaseScale, new Vector3(1f + 0.22f * p, 1f - 0.16f * p, 1f + 0.22f * p));

            foreach (Renderer r in m_Renderers)
            {
                if (r == null) continue;
                if (m_Flash <= 0f)
                {
                    r.SetPropertyBlock(null);
                    continue;
                }
                // Materials have _EMISSION enabled (black by default) so this override shows.
                m_Block.SetColor("_EmissionColor", flashColor * (4f * m_Flash));
                r.SetPropertyBlock(m_Block);
            }
        }
    }
}
