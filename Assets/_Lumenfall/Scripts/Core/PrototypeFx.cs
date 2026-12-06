using UnityEngine;

namespace Lumenfall
{
    /// <summary>
    /// Throwaway graybox effects (tracers, bursts) built from primitives so the prototype needs no art.
    /// Replace with VFX Graph / particle prefabs in the vertical slice.
    /// </summary>
    public static class PrototypeFx
    {
        static Material s_Material;

        static Material Material
        {
            get
            {
                if (s_Material == null)
                {
                    Shader shader = Shader.Find("Universal Render Pipeline/Unlit");
                    if (shader == null) shader = Shader.Find("Sprites/Default");
                    s_Material = new Material(shader);
                }
                return s_Material;
            }
        }

        public static void Tracer(Vector3 start, Vector3 end, Color color)
        {
            var go = new GameObject("Tracer");
            var line = go.AddComponent<LineRenderer>();
            line.sharedMaterial = Material;
            line.positionCount = 2;
            line.SetPosition(0, start);
            line.SetPosition(1, end);
            line.startWidth = 0.04f;
            line.endWidth = 0.015f;
            line.startColor = color;
            line.endColor = color;
            line.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            go.AddComponent<FadeAndDie>().Init(0.06f, null);
        }

        public static void Burst(Vector3 center, float radius, Color color)
        {
            GameObject go = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            go.name = "Burst";
            Object.Destroy(go.GetComponent<Collider>());
            go.transform.position = center;
            go.transform.localScale = Vector3.one * 0.5f;
            var renderer = go.GetComponent<Renderer>();
            renderer.sharedMaterial = Material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            var block = new MaterialPropertyBlock();
            block.SetColor("_BaseColor", new Color(color.r, color.g, color.b, 0.35f));
            renderer.SetPropertyBlock(block);
            go.AddComponent<FadeAndDie>().Init(0.25f, t => go.transform.localScale = Vector3.one * Mathf.Lerp(0.5f, radius * 2f, t));
        }

        /// <summary>Destroys its GameObject after a delay, optionally animating over normalized time.</summary>
        class FadeAndDie : MonoBehaviour
        {
            float m_Duration;
            float m_Elapsed;
            System.Action<float> m_Animate;

            public void Init(float duration, System.Action<float> animate)
            {
                m_Duration = duration;
                m_Animate = animate;
            }

            void Update()
            {
                m_Elapsed += Time.deltaTime;
                float t = m_Duration > 0f ? Mathf.Clamp01(m_Elapsed / m_Duration) : 1f;
                m_Animate?.Invoke(t);
                if (t >= 1f)
                {
                    Destroy(gameObject);
                }
            }
        }
    }
}
