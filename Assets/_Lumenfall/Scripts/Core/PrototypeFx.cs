using UnityEngine;
using UnityEngine.Rendering;

namespace Lumenfall
{
    /// <summary>
    /// Graybox effects built from code (tracers, sparks, soot and steam puffs, flashes) so the prototype
    /// needs no art. Purely cosmetic and local: call it from RPCs so every machine draws its own copy.
    /// Replace with VFX Graph / particle prefabs in the vertical slice.
    /// </summary>
    public static class PrototypeFx
    {
        static Material s_Fallback;
        static ParticleSystem s_Sparks;
        static ParticleSystem s_Smoke;

        static Material Additive =>
            FxAssets.Instance != null && FxAssets.Instance.additive != null ? FxAssets.Instance.additive : Fallback;

        static Material SmokeMaterial =>
            FxAssets.Instance != null && FxAssets.Instance.smoke != null ? FxAssets.Instance.smoke : Fallback;

        static Material Fallback
        {
            get
            {
                if (s_Fallback == null)
                {
                    Shader shader = Shader.Find("Universal Render Pipeline/Particles/Unlit");
                    if (shader == null) shader = Shader.Find("Sprites/Default");
                    s_Fallback = new Material(shader);
                }
                return s_Fallback;
            }
        }

        /// <summary>A bright line that fades in a few frames.</summary>
        public static void Tracer(Vector3 start, Vector3 end, Color color)
        {
            var go = new GameObject("Tracer");
            var line = go.AddComponent<LineRenderer>();
            line.sharedMaterial = Additive;
            line.positionCount = 2;
            line.SetPosition(0, start);
            line.SetPosition(1, end);
            line.startWidth = 0.05f;
            line.endWidth = 0.02f;
            line.numCapVertices = 2;
            line.shadowCastingMode = ShadowCastingMode.Off;
            go.AddComponent<FadeAndDie>().Init(0.08f, t =>
            {
                Color c = color;
                c.a = 1f - t;
                line.startColor = c;
                line.endColor = c;
            });
        }

        /// <summary>Muzzle flash: a burst of light and a spray of sparks.</summary>
        public static void MuzzleFlash(Vector3 position, Vector3 forward)
        {
            FlashLight(position, new Color(1f, 0.7f, 0.35f), 7f, 6f, 0.05f);
            Sparks(position, forward, new Color(1f, 0.8f, 0.45f), 5, 9f, 0.12f);
        }

        /// <summary>A short-lived point light (gunfire, deaths). Visual only: gameplay light is LightField.</summary>
        public static void FlashLight(Vector3 position, Color color, float range, float intensity, float duration)
        {
            var go = new GameObject("Flash");
            go.transform.position = position;
            var light = go.AddComponent<Light>();
            light.type = LightType.Point;
            light.color = color;
            light.range = range;
            light.intensity = intensity;
            light.shadows = LightShadows.None;
            go.AddComponent<FadeAndDie>().Init(duration, t => light.intensity = intensity * (1f - t));
        }

        /// <summary>Hot sparks thrown along a direction, falling under gravity.</summary>
        public static void Sparks(Vector3 position, Vector3 direction, Color color, int count, float speed = 7f, float lifetime = 0.35f)
        {
            ParticleSystem ps = SparkSystem();
            Vector3 dir = direction.sqrMagnitude > 0.0001f ? direction.normalized : Vector3.up;
            var p = new ParticleSystem.EmitParams { position = position, applyShapeToPosition = false };
            for (int i = 0; i < count; i++)
            {
                p.velocity = (dir + Random.insideUnitSphere * 0.75f).normalized * speed * Random.Range(0.35f, 1f);
                p.startColor = color;
                p.startSize = Random.Range(0.04f, 0.09f);
                p.startLifetime = lifetime * Random.Range(0.6f, 1.2f);
                ps.Emit(p, 1);
            }
        }

        /// <summary>Soft puffs (soot when dark, steam when pale) drifting from a point.</summary>
        public static void Puff(Vector3 position, Vector3 velocity, Color color, int count, float spread, float size = 1f)
        {
            ParticleSystem ps = SmokeSystem();
            var p = new ParticleSystem.EmitParams { applyShapeToPosition = false };
            for (int i = 0; i < count; i++)
            {
                p.position = position + Random.insideUnitSphere * spread * 0.3f;
                p.velocity = velocity + Random.insideUnitSphere * spread;
                p.startColor = color;
                p.startSize = size * Random.Range(0.6f, 1.3f);
                p.startLifetime = Random.Range(0.5f, 1.1f);
                p.rotation = Random.Range(0f, 360f);
                ps.Emit(p, 1);
            }
        }

        /// <summary>An expanding, fading sphere (vent blasts).</summary>
        public static void Burst(Vector3 center, float radius, Color color)
        {
            GameObject go = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            go.name = "Burst";
            Object.Destroy(go.GetComponent<Collider>());
            go.transform.position = center;
            go.transform.localScale = Vector3.one * 0.5f;
            var renderer = go.GetComponent<Renderer>();
            renderer.sharedMaterial = Additive;
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            var block = new MaterialPropertyBlock();
            block.SetTexture("_BaseMap", Texture2D.whiteTexture); // The soft dot would smear across sphere UVs.
            go.AddComponent<FadeAndDie>().Init(0.25f, t =>
            {
                go.transform.localScale = Vector3.one * Mathf.Lerp(0.5f, radius * 2f, t);
                block.SetColor("_BaseColor", color * (0.6f * (1f - t)));
                renderer.SetPropertyBlock(block);
            });
        }

        static ParticleSystem SparkSystem()
        {
            if (s_Sparks == null)
            {
                s_Sparks = CreateSystem("FxSparks", Additive, stretch: true);
            }
            return s_Sparks;
        }

        static ParticleSystem SmokeSystem()
        {
            if (s_Smoke == null)
            {
                s_Smoke = CreateSystem("FxSmoke", SmokeMaterial, stretch: false);
            }
            return s_Smoke;
        }

        static ParticleSystem CreateSystem(string name, Material material, bool stretch)
        {
            var go = new GameObject(name);
            Object.DontDestroyOnLoad(go);
            var ps = go.AddComponent<ParticleSystem>();
            ps.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);

            ParticleSystem.MainModule main = ps.main;
            main.loop = true;
            main.playOnAwake = false;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.maxParticles = 3000;
            main.gravityModifier = stretch ? 1.6f : -0.04f;

            ParticleSystem.EmissionModule emission = ps.emission;
            emission.enabled = false;
            ParticleSystem.ShapeModule shape = ps.shape;
            shape.enabled = false;

            ParticleSystem.ColorOverLifetimeModule col = ps.colorOverLifetime;
            col.enabled = true;
            var gradient = new Gradient();
            gradient.SetKeys(
                new[] { new GradientColorKey(Color.white, 0f), new GradientColorKey(Color.white, 1f) },
                new[] { new GradientAlphaKey(1f, 0f), new GradientAlphaKey(stretch ? 0.8f : 0.5f, 0.4f), new GradientAlphaKey(0f, 1f) });
            col.color = gradient;

            ParticleSystem.SizeOverLifetimeModule size = ps.sizeOverLifetime;
            size.enabled = true;
            size.size = new ParticleSystem.MinMaxCurve(1f, stretch
                ? AnimationCurve.Linear(0f, 1f, 1f, 0.3f)
                : AnimationCurve.EaseInOut(0f, 0.4f, 1f, 1.6f));

            if (!stretch)
            {
                // Smoke slows as it spreads.
                ParticleSystem.LimitVelocityOverLifetimeModule limit = ps.limitVelocityOverLifetime;
                limit.enabled = true;
                limit.limit = 0.6f;
                limit.dampen = 0.15f;
            }

            var renderer = go.GetComponent<ParticleSystemRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            if (stretch)
            {
                renderer.renderMode = ParticleSystemRenderMode.Stretch;
                renderer.velocityScale = 0.035f;
                renderer.lengthScale = 1.5f;
            }
            else
            {
                renderer.renderMode = ParticleSystemRenderMode.Billboard;
            }

            ps.Play();
            return ps;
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
                m_Animate?.Invoke(0f);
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
