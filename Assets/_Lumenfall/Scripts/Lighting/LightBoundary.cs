using System.Collections.Generic;
using UnityEngine;

namespace Lumenfall.Lighting
{
    /// <summary>
    /// Draws glowing rings on the ground where a point light's bands end (the Blazing, Lit and Dim
    /// edges), built from the same <see cref="LightSource"/> numbers the game uses, so what you see
    /// is exactly where the rules change. Hidden while the source is off.
    /// </summary>
    [RequireComponent(typeof(LightSource))]
    public class LightBoundary : MonoBehaviour
    {
        [Tooltip("World height of the rings (just above the cobblestones).")]
        public float groundHeight = 0.04f;
        public float width = 0.09f;
        public int segments = 128;

        [Tooltip("Gentle pulse so the edge reads as alive.")]
        public float pulseSpeed = 1.6f;

        LightSource m_Source;
        readonly List<LineRenderer> m_Rings = new List<LineRenderer>();
        readonly List<Color> m_Colors = new List<Color>();
        Material m_Material;
        bool m_Shown = true;

        static Color EdgeColor(LightLevel level)
        {
            switch (level)
            {
                case LightLevel.Blazing: return new Color(1f, 0.78f, 0.45f, 0.55f);
                case LightLevel.Lit: return new Color(1f, 0.6f, 0.22f, 0.85f);
                case LightLevel.Dim: return new Color(0.9f, 0.45f, 0.18f, 0.3f);
                default: return Color.clear;
            }
        }

        void Start()
        {
            m_Source = GetComponent<LightSource>();
            if (m_Source.shape != LightShape.Point || m_Source.bandRadii == null)
            {
                enabled = false;
                return;
            }

            Material baseMaterial = FxAssets.Instance != null ? FxAssets.Instance.additive : null;
            if (baseMaterial != null)
            {
                // Dimmer than sparks: the edge should read, not glare.
                m_Material = new Material(baseMaterial);
                m_Material.SetColor("_BaseColor", new Color(1.3f, 1.3f, 1.3f, 1f));
            }

            int count = Mathf.Min(m_Source.bandRadii.Length, m_Source.bandLevels.Length);
            for (int i = 0; i < count; i++)
            {
                LightLevel level = m_Source.bandLevels[i];
                if (level == LightLevel.Dark)
                {
                    continue;
                }
                m_Rings.Add(CreateRing(m_Source.bandRadii[i], level));
                m_Colors.Add(EdgeColor(level));
            }
        }

        LineRenderer CreateRing(float radius, LightLevel level)
        {
            var go = new GameObject($"Edge_{level}");
            go.transform.SetParent(transform, false);
            // TransformZ alignment with Z pointing up lays the ribbon flat on the ground.
            go.transform.rotation = Quaternion.LookRotation(Vector3.up);

            var line = go.AddComponent<LineRenderer>();
            line.useWorldSpace = true;
            line.loop = true;
            line.alignment = LineAlignment.TransformZ;
            // Wider for bigger rings so they stay solid (not dashed) at a distance.
            float w = width * Mathf.Clamp(radius / 6f, 0.6f, 2.2f);
            line.widthMultiplier = level == LightLevel.Dim ? w * 0.6f : w;
            line.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            line.receiveShadows = false;
            if (m_Material != null) line.sharedMaterial = m_Material;

            Vector3 center = transform.position;
            center.y = groundHeight;
            line.positionCount = segments;
            for (int i = 0; i < segments; i++)
            {
                float a = i / (float)segments * Mathf.PI * 2f;
                line.SetPosition(i, center + new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)) * radius);
            }
            return line;
        }

        void Update()
        {
            bool show = m_Source.Active;
            if (show != m_Shown)
            {
                m_Shown = show;
                foreach (LineRenderer ring in m_Rings) ring.enabled = show;
            }
            if (!show)
            {
                return;
            }

            float pulse = 0.8f + 0.2f * Mathf.Sin(Time.time * pulseSpeed);
            for (int i = 0; i < m_Rings.Count; i++)
            {
                Color c = m_Colors[i];
                c.a *= pulse;
                m_Rings[i].startColor = c;
                m_Rings[i].endColor = c;
            }
        }

        void OnDestroy()
        {
            if (m_Material != null)
            {
                Destroy(m_Material);
            }
        }
    }
}
