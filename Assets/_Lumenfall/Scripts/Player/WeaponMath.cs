using UnityEngine;

namespace Lumenfall.Player
{
    /// <summary>
    /// Pure weapon rules (no scene, no networking) so they can be unit tested: pellet spread,
    /// fire-rate timing and how much a shot shoves what it hits.
    /// </summary>
    public static class WeaponMath
    {
        /// <summary>Seconds between shots for a rate of fire; a zero or negative rate never refires.</summary>
        public static float Interval(float shotsPerSecond)
        {
            return shotsPerSecond > 0f ? 1f / shotsPerSecond : float.PositiveInfinity;
        }

        /// <summary>
        /// Fills <paramref name="results"/> with <paramref name="count"/> unit directions spread
        /// uniformly over a cone of half-angle <paramref name="spreadDegrees"/> around
        /// <paramref name="aim"/>. Deterministic for a given <paramref name="rng"/> seed.
        /// </summary>
        public static void PelletDirections(Vector3 aim, int count, float spreadDegrees, System.Random rng, Vector3[] results)
        {
            aim = aim.sqrMagnitude > 1e-8f ? aim.normalized : Vector3.forward;
            // Any two axes perpendicular to the aim; pick a helper axis the aim can't be parallel to.
            Vector3 helper = Mathf.Abs(aim.y) < 0.99f ? Vector3.up : Vector3.right;
            Vector3 right = Vector3.Cross(helper, aim).normalized;
            Vector3 up = Vector3.Cross(aim, right);
            float maxTan = Mathf.Tan(Mathf.Clamp(spreadDegrees, 0f, 89f) * Mathf.Deg2Rad);

            for (int i = 0; i < count; i++)
            {
                // sqrt keeps the pellets evenly spread over the disc instead of bunched at the centre.
                float r = Mathf.Sqrt((float)rng.NextDouble()) * maxTan;
                float theta = (float)rng.NextDouble() * 2f * Mathf.PI;
                results[i] = (aim + right * (r * Mathf.Cos(theta)) + up * (r * Mathf.Sin(theta))).normalized;
            }
        }

        /// <summary>
        /// Shove speed for one target: a full-power hit only when every pellet lands, so a scattergun
        /// shoves hard up close and barely at all at the edge of its spread.
        /// </summary>
        public static float KnockbackShare(float knockback, int pelletsHit, int pellets)
        {
            if (knockback <= 0f || pellets <= 0 || pelletsHit <= 0)
            {
                return 0f;
            }
            return knockback * Mathf.Min(pelletsHit, pellets) / pellets;
        }
    }

    /// <summary>
    /// Rate-of-fire gate for one weapon. Tick it every frame; <see cref="TryFire"/> succeeds once the
    /// cooldown has (almost) run out. The server uses a small tolerance so network jitter between two
    /// legit shots doesn't drop one.
    /// </summary>
    public class FireGate
    {
        float m_Cooldown;

        /// <summary>Seconds until the next shot is allowed (0 when ready).</summary>
        public float Remaining => Mathf.Max(0f, m_Cooldown);

        public void Tick(float dt)
        {
            // Never bank negative time: idle time doesn't let you fire a burst faster than the rate.
            m_Cooldown = Mathf.Max(0f, m_Cooldown - dt);
        }

        /// <summary>Fires if ready (within <paramref name="tolerance"/> seconds) and restarts the cooldown.</summary>
        public bool TryFire(float interval, float tolerance = 0f)
        {
            if (m_Cooldown > tolerance)
            {
                return false;
            }
            m_Cooldown = interval;
            return true;
        }

        /// <summary>Holds fire for at least this long (e.g. while a weapon is being drawn).</summary>
        public void Delay(float seconds)
        {
            m_Cooldown = Mathf.Max(m_Cooldown, seconds);
        }
    }
}
