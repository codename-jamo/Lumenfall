using System.Collections.Generic;
using UnityEngine;

namespace Lumenfall.Lighting
{
    /// <summary>
    /// Draws dashed amber circles on the ground where a point light's Lit and Dim bands end (like the
    /// concept art), plus a soft solid ring at the Blazing edge. Built from the same
    /// <see cref="LightSource"/> numbers the game uses, so what you see is exactly where the rules
    /// change. Dashes a wall blocks are left out, matching <see cref="LightField"/> occlusion.
    /// Hidden while the source is off. Static lights are built once with wall occlusion; a
    /// <see cref="moving"/> light (the Hearth cart) carries unbroken rings that follow it and rebuild
    /// when its band radii change.
    /// </summary>
    [RequireComponent(typeof(LightSource))]
    public class LightBoundary : MonoBehaviour
    {
        [Tooltip("World height of the rings (just above the cobblestones).")]
        public float groundHeight = 0.04f;

        [Tooltip("Width of the Lit-edge dashes in metres; Dim is thinner, both widen a little on big rings.")]
        public float width = 0.2f;

        [Tooltip("Length of one dash and of the gap after it, in metres.")]
        public float dashLength = 1.1f;
        public float gapLength = 0.7f;

        [Tooltip("Gentle pulse so the edge reads as alive.")]
        public float pulseSpeed = 1.6f;

        [Tooltip("The light moves (the Hearth cart): rings follow it, without wall occlusion, and rebuild when its radii change.")]
        public bool moving;

        const int ArcSteps = 4;       // quads per dash, so long dashes still follow the curve
        const int BlazingSteps = 96;  // quads for the solid Blazing ring

        LightSource m_Source;
        readonly List<MeshRenderer> m_Renderers = new List<MeshRenderer>();
        readonly List<Mesh> m_Meshes = new List<Mesh>();
        Material m_Material;
        MaterialPropertyBlock m_Block;
        bool m_Shown = true;
        Transform m_Container;
        float[] m_BuiltRadii;

        static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");

        /// <summary>Amber like the gas light: strong at the Lit edge, fainter at Dim, soft at Blazing.</summary>
        static Color EdgeColor(LightLevel level)
        {
            switch (level)
            {
                case LightLevel.Blazing: return new Color(1f, 0.72f, 0.36f, 0.4f);
                case LightLevel.Lit: return new Color(1f, 0.66f, 0.24f, 0.95f);
                case LightLevel.Dim: return new Color(0.95f, 0.55f, 0.2f, 0.7f);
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
                m_Material.SetColor(BaseColorId, new Color(1.3f, 1.3f, 1.3f, 1f));
            }
            m_Block = new MaterialPropertyBlock();
            if (moving)
            {
                m_Container = new GameObject("MovingRings").transform;
                m_Container.SetParent(transform, false);
            }
            BuildAll();
        }

        void BuildAll()
        {
            m_BuiltRadii = (float[])m_Source.bandRadii.Clone();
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

        /// <summary>One ring as a flat mesh: dashes for Lit and Dim, a solid band for Blazing.</summary>
        void BuildRing(float radius, LightLevel level)
        {
            Vector3 center = moving ? Vector3.zero : new Vector3(transform.position.x, groundHeight, transform.position.z);
            Color color = EdgeColor(level);
            float w = width * Mathf.Clamp(radius / 6f, 0.8f, 2.6f); // big rings are seen from far off at a grazing angle: widen them
            if (level == LightLevel.Dim) w *= 0.8f;
            if (level == LightLevel.Blazing) w *= 0.6f;

            var vertices = new List<Vector3>();
            var uvs = new List<Vector2>();
            var colors = new List<Color>();
            var triangles = new List<int>();

            if (level == LightLevel.Blazing)
            {
                // Solid, broken only where a wall blocks it.
                float step = Mathf.PI * 2f / BlazingSteps;
                for (int i = 0; i < BlazingSteps; i++)
                {
                    float a0 = i * step, a1 = a0 + step;
                    if (Visible(center, radius, (a0 + a1) * 0.5f))
                    {
                        AddArc(center, radius, w, a0, a1, 1, color, vertices, uvs, colors, triangles);
                    }
                }
            }
            else
            {
                int dashes = RingDashes.Count(radius, dashLength, gapLength);
                for (int i = 0; i < dashes; i++)
                {
                    RingDashes.Span(i, dashes, dashLength, gapLength, out float a0, out float a1);
                    // Drop the dash if either end or its middle is behind a wall: a half-blocked dash would lie.
                    if (Visible(center, radius, a0) && Visible(center, radius, a1) && Visible(center, radius, (a0 + a1) * 0.5f))
                    {
                        AddArc(center, radius, w, a0, a1, ArcSteps, color, vertices, uvs, colors, triangles);
                    }
                }
            }

            if (vertices.Count == 0)
            {
                return;
            }

            var mesh = new Mesh { name = $"LightEdge {level} {radius:0.#}m" };
            mesh.SetVertices(vertices);
            mesh.SetUVs(0, uvs);
            mesh.SetColors(colors);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateBounds();
            m_Meshes.Add(mesh);

            var go = new GameObject($"LightEdge {level}");
            if (moving)
            {
                go.transform.SetParent(m_Container, false); // built round the container, which follows the light
            }
            else
            {
                go.transform.SetParent(transform, false);
                // The mesh is in world space; undo the parent's transform so it lands where it was built.
                go.transform.SetPositionAndRotation(Vector3.zero, Quaternion.identity);
                go.transform.localScale = new Vector3(1f / Safe(transform.lossyScale.x), 1f / Safe(transform.lossyScale.y), 1f / Safe(transform.lossyScale.z));
            }
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            if (m_Material != null) renderer.sharedMaterial = m_Material;
            m_Renderers.Add(renderer);
        }

        static float Safe(float scale) => Mathf.Abs(scale) < 1e-4f ? 1f : scale;

        bool Visible(Vector3 center, float radius, float angle)
        {
            if (moving)
            {
                return true; // walls change as it moves; a fixed occlusion snapshot would be wrong
            }
            Vector3 point = center + new Vector3(Mathf.Cos(angle), 0f, Mathf.Sin(angle)) * radius;
            // Test at chest height, like gameplay queries, so a low kerb doesn't break the ring.
            return !LightField.Occluded(transform.position, point + Vector3.up);
        }

        /// <summary>A flat curved strip from angle a0 to a1, facing up. V runs across the width so the soft dot texture feathers the edges.</summary>
        static void AddArc(Vector3 center, float radius, float w, float a0, float a1, int steps, Color color,
            List<Vector3> vertices, List<Vector2> uvs, List<Color> colors, List<int> triangles)
        {
            float inner = radius - w * 0.5f, outer = radius + w * 0.5f;
            int first = vertices.Count;
            for (int s = 0; s <= steps; s++)
            {
                float a = Mathf.Lerp(a0, a1, s / (float)steps);
                var dir = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a));
                vertices.Add(center + dir * inner);
                vertices.Add(center + dir * outer);
                uvs.Add(new Vector2(0.5f, 0f));
                uvs.Add(new Vector2(0.5f, 1f));
                colors.Add(color);
                colors.Add(color);
            }
            for (int s = 0; s < steps; s++)
            {
                int i = first + s * 2;
                // Clockwise seen from above (Unity's front face), so it faces up.
                triangles.Add(i); triangles.Add(i + 3); triangles.Add(i + 1);
                triangles.Add(i); triangles.Add(i + 2); triangles.Add(i + 3);
            }
        }

        void Update()
        {
            if (moving && RadiiChanged())
            {
                Clear();
                BuildAll();
                m_Shown = true;
            }
            bool show = m_Source.Active;
            if (show != m_Shown)
            {
                m_Shown = show;
                foreach (MeshRenderer r in m_Renderers) r.enabled = show;
            }
            if (!show || m_Renderers.Count == 0)
            {
                return;
            }

            float pulse = 0.8f + 0.2f * Mathf.Sin(Time.time * pulseSpeed);
            m_Block.SetColor(BaseColorId, new Color(1.3f, 1.3f, 1.3f, pulse));
            foreach (MeshRenderer r in m_Renderers) r.SetPropertyBlock(m_Block);
        }

        void LateUpdate()
        {
            if (m_Container != null)
            {
                // Flat on the ground under the light, whichever way the cart faces.
                m_Container.SetPositionAndRotation(new Vector3(transform.position.x, groundHeight, transform.position.z), Quaternion.identity);
                m_Container.localScale = Vector3.one;
            }
        }

        bool RadiiChanged()
        {
            float[] radii = m_Source.bandRadii;
            if (m_BuiltRadii == null || radii == null || radii.Length != m_BuiltRadii.Length) return true;
            for (int i = 0; i < radii.Length; i++) if (!Mathf.Approximately(radii[i], m_BuiltRadii[i])) return true;
            return false;
        }

        void Clear()
        {
            foreach (MeshRenderer r in m_Renderers) if (r != null) Destroy(r.gameObject);
            foreach (Mesh mesh in m_Meshes) if (mesh != null) Destroy(mesh);
            m_Renderers.Clear();
            m_Meshes.Clear();
        }

        void OnDestroy()
        {
            if (m_Material != null) Destroy(m_Material);
            foreach (Mesh mesh in m_Meshes) if (mesh != null) Destroy(mesh);
        }
    }
}
