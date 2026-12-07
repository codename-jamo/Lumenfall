using UnityEngine;

namespace Lumenfall
{
    public enum Sfx
    {
        Shot,
        Hit,
        Kill,
        Hurt,
        Steam,
        Grind,
        Build,
        Scattergun,
    }

    /// <summary>
    /// Placeholder sounds synthesized at startup (noise bursts, thumps, clanks) so the prototype has
    /// audio feedback without any audio assets. Cosmetic and local, like <see cref="PrototypeFx"/>.
    /// Replace with real clips (and a mixer) in the vertical slice.
    /// </summary>
    public static class PrototypeAudio
    {
        const int Rate = 44100;
        static AudioClip[] s_Clips;
        static System.Random s_Noise = new System.Random(7);

        /// <summary>A 3D sound at a world position.</summary>
        public static void Play(Sfx sfx, Vector3 position, float volume = 1f, float pitchJitter = 0.08f)
        {
            Spawn(sfx, position, volume, pitchJitter, 1f);
        }

        /// <summary>A sound in your own head (your gunshots, hurt grunts).</summary>
        public static void Play2D(Sfx sfx, float volume = 1f, float pitchJitter = 0.06f)
        {
            Spawn(sfx, Vector3.zero, volume, pitchJitter, 0f);
        }

        static void Spawn(Sfx sfx, Vector3 position, float volume, float pitchJitter, float spatialBlend)
        {
            AudioClip clip = Clip(sfx);
            var go = new GameObject("Sfx_" + sfx);
            go.transform.position = position;
            var src = go.AddComponent<AudioSource>();
            src.clip = clip;
            src.volume = volume;
            src.pitch = 1f + Random.Range(-pitchJitter, pitchJitter);
            src.spatialBlend = spatialBlend;
            src.minDistance = 4f;
            src.maxDistance = 70f;
            src.rolloffMode = AudioRolloffMode.Logarithmic;
            src.dopplerLevel = 0f;
            src.Play();
            Object.Destroy(go, clip.length / src.pitch + 0.1f);
        }

        static AudioClip Clip(Sfx sfx)
        {
            if (s_Clips == null)
            {
                s_Clips = new[]
                {
                    Make("Shot", 0.22f, Shot),
                    Make("Hit", 0.07f, Hit),
                    Make("Kill", 0.4f, Kill),
                    Make("Hurt", 0.25f, Hurt),
                    Make("Steam", 0.7f, Steam),
                    Make("Grind", 0.14f, Grind),
                    Make("Build", 0.35f, Build),
                    Make("Scattergun", 0.55f, Scattergun),
                };
            }
            return s_Clips[(int)sfx];
        }

        // ---------------------------------------------------------------- synthesis

        delegate float Sample(float t, ref float state);

        static AudioClip Make(string name, float seconds, Sample sample)
        {
            int n = Mathf.CeilToInt(seconds * Rate);
            var data = new float[n];
            float state = 0f;
            float peak = 0.0001f;
            for (int i = 0; i < n; i++)
            {
                data[i] = sample(i / (float)Rate, ref state);
                peak = Mathf.Max(peak, Mathf.Abs(data[i]));
            }
            // Normalize, then a 5 ms fade-out so nothing clicks.
            int fade = Mathf.Min(n, Rate / 200);
            for (int i = 0; i < n; i++)
            {
                data[i] = data[i] / peak * 0.9f;
                if (i >= n - fade) data[i] *= (n - i) / (float)fade;
            }
            AudioClip clip = AudioClip.Create(name, n, 1, Rate, false);
            clip.SetData(data, 0);
            return clip;
        }

        static float Noise() => (float)(s_Noise.NextDouble() * 2.0 - 1.0);

        // One-pole low-pass on white noise; k near 0 is darker.
        static float Dark(ref float state, float k)
        {
            state += (Noise() - state) * k;
            return state;
        }

        static float Sine(float freq, float t) => Mathf.Sin(2f * Mathf.PI * freq * t);

        // Steam Repeater: a sharp crack, a low thump, and a hiss of exhaust steam.
        static float Shot(float t, ref float s)
        {
            float crack = Noise() * Mathf.Exp(-t * 60f);
            float body = Dark(ref s, 0.25f) * Mathf.Exp(-t * 18f) * 1.4f;
            float thump = Sine(Mathf.Lerp(110f, 45f, t * 6f), t) * Mathf.Exp(-t * 22f) * 0.9f;
            float hiss = Noise() * 0.12f * Mathf.Exp(-t * 9f) * Mathf.Clamp01(t * 30f);
            return crack * 0.7f + body + thump + hiss;
        }

        // Bullet landing on Murk: a quick wet tick.
        static float Hit(float t, ref float s)
        {
            return Sine(1500f - t * 8000f, t) * Mathf.Exp(-t * 70f) + Dark(ref s, 0.5f) * Mathf.Exp(-t * 90f) * 0.6f;
        }

        // Murk bursting: a soft pop and a falling sigh.
        static float Kill(float t, ref float s)
        {
            float pop = Dark(ref s, 0.15f) * Mathf.Exp(-t * 12f) * 2f;
            float sigh = Sine(Mathf.Lerp(420f, 90f, t * 2.5f), t) * Mathf.Exp(-t * 7f) * 0.5f;
            return pop + sigh;
        }

        // Taking a hit: a dull thud.
        static float Hurt(float t, ref float s)
        {
            return Sine(70f, t) * Mathf.Exp(-t * 14f) + Dark(ref s, 0.08f) * Mathf.Exp(-t * 20f) * 2.5f;
        }

        // Steam vent: bright hiss with a quick attack and slow tail.
        static float Steam(float t, ref float s)
        {
            float white = Noise();
            float high = white - Dark(ref s, 0.2f); // high-pass: white minus its low part
            return high * Mathf.Clamp01(t * 40f) * Mathf.Exp(-t * 4f);
        }

        // Gear Grinder: metallic scrape.
        static float Grind(float t, ref float s)
        {
            float ring = Sine(900f, t) + Sine(1347f, t) * 0.7f + Sine(2210f, t) * 0.4f;
            return ring * Mathf.Exp(-t * 30f) * 0.5f + Noise() * Mathf.Exp(-t * 40f) * 0.4f;
        }

        // Rivet Scattergun: a wide, dark boom with a chesty low drop, a rattle of rivets and a long steam exhale.
        static float Scattergun(float t, ref float s)
        {
            float blast = Dark(ref s, 0.12f) * Mathf.Exp(-t * 9f) * 2.2f;
            float crack = Noise() * Mathf.Exp(-t * 35f) * 0.6f;
            float boom = Sine(Mathf.Lerp(80f, 32f, Mathf.Clamp01(t * 4f)), t) * Mathf.Exp(-t * 10f) * 1.3f;
            // Rivets rattling in the breech: a few short metallic ticks just after the blast.
            float rattle = 0f;
            for (int i = 0; i < 3; i++)
            {
                float ti = t - 0.06f - i * 0.035f;
                if (ti > 0f) rattle += Sine(1900f + i * 430f, ti) * Mathf.Exp(-ti * 120f) * 0.35f;
            }
            float hiss = Noise() * 0.14f * Mathf.Exp(-t * 4f) * Mathf.Clamp01(t * 12f);
            return blast + crack + boom + rattle + hiss;
        }

        // Trap built: two brass clanks.
        static float Build(float t, ref float s)
        {
            float a = (Sine(520f, t) + Sine(1310f, t) * 0.5f) * Mathf.Exp(-t * 25f);
            float t2 = t - 0.12f;
            float b = t2 > 0f ? (Sine(660f, t2) + Sine(1650f, t2) * 0.5f) * Mathf.Exp(-t2 * 22f) : 0f;
            return a + b;
        }
    }
}
