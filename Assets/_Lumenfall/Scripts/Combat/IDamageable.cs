namespace Lumenfall.Combat
{
    /// <summary>Something player weapons and the lantern can hurt (enemies, Murk Nest hearts). Server only.</summary>
    public interface IDamageable
    {
        /// <summary>False for things that are currently invulnerable to players (e.g. a site once it's your beacon).</summary>
        bool CanTakeDamage { get; }

        /// <summary>Applies damage; returns true if this damage destroyed it.</summary>
        bool TakeDamage(float amount);
    }
}
