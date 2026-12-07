using UnityEngine;

namespace Lumenfall.Player
{
    /// <summary>
    /// Tunable data for one hitscan weapon. One asset per weapon under Assets/_Lumenfall/Data/Weapons.
    /// A shot fires <see cref="pellets"/> rays, each spread randomly inside a cone of
    /// <see cref="spreadDegrees"/> around the aim; the Steam Repeater is just a one-pellet weapon.
    /// </summary>
    [CreateAssetMenu(menuName = "Lumenfall/Weapon Definition", fileName = "Weapon_")]
    public class WeaponDefinition : ScriptableObject
    {
        public string displayName = "Weapon";

        [Header("Damage")]
        [Tooltip("Damage each pellet deals on a hit (before the target's light multiplier).")]
        public float damagePerPellet = 12f;

        [Tooltip("Rays per shot. 1 for rifles, several for scatterguns.")]
        [Min(1)] public int pellets = 1;

        [Tooltip("Largest angle, in degrees, a pellet can stray from the aim (cone half-angle).")]
        [Min(0f)] public float spreadDegrees = 0.8f;

        public float shotsPerSecond = 6f;
        public float range = 80f;

        [Tooltip("Shove speed in m/s given to an enemy hit by every pellet of a shot; scaled by the share of pellets that hit. 0 = none.")]
        [Min(0f)] public float knockback = 0f;

        [Header("Feel")]
        [Tooltip("Degrees the view kicks up per shot.")]
        public float recoilDegrees = 0.9f;

        [Tooltip("Screen shake (trauma, 0..1) added per shot.")]
        [Range(0f, 1f)] public float screenShake = 0f;

        public Color tracerColor = new Color(1f, 0.8f, 0.5f);

        public Sfx shotSound = Sfx.Shot;

        [Range(0f, 1f)] public float shotVolume = 0.6f;

        /// <summary>Seconds between shots.</summary>
        public float Interval => WeaponMath.Interval(shotsPerSecond);
    }
}
