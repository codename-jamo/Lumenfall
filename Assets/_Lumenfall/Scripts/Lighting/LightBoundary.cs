using System.Collections.Generic;
using UnityEngine;

namespace Lumenfall.Lighting
{
    /// <summary>
    /// Draws glowing rings on the ground where a point light's bands end (the Blazing, Lit and Dim
    /// edges), built from the same <see cref="LightSource"/> numbers the game uses, so what you see
    /// is exactly where the rules change. Where a wall blocks the light the ring breaks, matching
    /// <see cref="LightField"/> occlusion. Hidden while the source is off. For static lights only.
    /// </summary>
    [RequireComponent(typeof(LightSource))]
    public class LightBoundary : MonoBehaviour
    {
        [Tooltip("World height of the rings (just above the cobblestones).")]
        public float groundHeight = 0.04f;
        public float width = 0.09f;
        public int segments = 160;

        [Tooltip("Gentle pulse so the edge reads as alive.")]
        public float pulseSpeed = 1.6f;

        LightSource m_Source;
        readonly List<LineRenderer> m_Lines = new List<LineRenderer>();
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
                if (level != LightLevel.Dark)
                {
                    BuildRing(m_Source.bandRadii[i], level);
                }
            }
        }

        /// <summary>One ring, split into a line per unblocked arc.</summary>
        void BuildRing(float radius, LightLevel level)
        {
            Vector3 center = transform.position;
            center.y = groundHeight;

            var points = new Vector3[segments];
            var visible = new bool[segments];
            int visibleCount = 0;
            for (int i = 0; i < segments; i++)
            {
                float a = i / (float)segments * Mathf.PI * 2f;
                points[i] = center + new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)) * radius;
                // Test at chest height, like gameplay queries, so a low kerb doesn't break the ring.
                visible[i] = !LightField.Occluded(transform.position, points[i] + Vector3.up);
                if (visible[i]) visibleCount++;
            }
            if (visibleCount == 0)
            {
                return;
            }

            float w = width * Mathf.Clamp(radius / 6f, 0.6f, 2.2f); // wider rings stay solid at a distance
            if (level == LightLevel.Dim) w *= 0.6f;
            Color color = EdgeColor(level);

            if (visibleCount == segments)
            {
                AddLine(points, true, w, color);
                return;
            }

            // Start just after a blocked point so no visible run wraps around the array end.
            int start = 0;
            while (visible[start]) start++;
            var run = new List<Vector3>();
            for (int k = 1; k <= segments; k++)
            {
                int i = (start + k) % segments;
                if (visible[i])
                {
                    run.Add(points[i]);
                }
                else if (run.Count > 0)
                {
                    if (run.Count > 1) AddLine(run.ToArray(), false, w, color);
                    run.Clear();
                }
            }
            if (run.Count > 1) AddLine(run.ToArray(), false, w, color);
        }

        void AddLine(Vector3[] points, bool loop, float lineWidth, Color color)
        {
            var go = new GameObject("LightEdge");
            go.transform.SetParent(transform, false);
            // TransformZ alignment with Z pointing up lays the ribbon flat on the ground.
            go.transform.rotation = Quaternion.LookRotation(Vector3.up);

            var line = go.AddComponent<LineRenderer>();
            line.useWorldSpace = true;
            line.loop = loop;
            line.alignment = LineAlignment.TransformZ;
            line.widthMultiplier = lineWidth;
            line.numCapVertices = 2;
            line.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            line.receiveShadows = false;
            if (m_Material != null) line.sharedMaterial = m_Material;
            line.positionCount = points.Length;
            line.SetPositions(points);

            m_Lines.Add(line);
            m_Colors.Add(color);
        }

        void Update()
        {
            bool show = m_Source.Active;
            if (show != m_Shown)
            {
                m_Shown = show;
                foreach (LineRenderer line in m_Lines) line.enabled = show;
            }
            if (!show)
            {
                return;
            }

            float pulse = 0.8f + 0.2f * Mathf.Sin(Time.time * pulseSpeed);
            for (int i = 0; i < m_Lines.Count; i++)
            {
                Color c = m_Colors[i];
                c.a *= pulse;
                m_Lines[i].startColor = c;
                m_Lines[i].endColor = c;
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
