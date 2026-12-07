using Lumenfall.Player;
using UnityEngine;

namespace Lumenfall.EditorTools
{
    // Weapon data assets (Steam Repeater, Rivet Scattergun). Defaults apply only when an asset is first
    // created; tune the assets under Data/Weapons afterwards.
    public static partial class PrototypeSceneBuilder
    {
        const string WeaponDataDir = DataDir + "/Weapons";

        /// <summary>The weapons every lamplighter carries, in switch order.</summary>
        static WeaponDefinition[] LoadWeapons()
        {
            EnsureFolder(WeaponDataDir);
            return new[]
            {
                LoadOrCreate<WeaponDefinition>(WeaponDataDir + "/Weapon_SteamRepeater.asset", DefaultRepeater),
                LoadOrCreate<WeaponDefinition>(WeaponDataDir + "/Weapon_RivetScattergun.asset", DefaultScattergun),
            };
        }

        static void DefaultRepeater(WeaponDefinition d)
        {
            d.displayName = "Steam Repeater";
            d.damagePerPellet = 12f;
            d.pellets = 1;
            d.spreadDegrees = 0.8f;
            d.shotsPerSecond = 6f;
            d.range = 80f;
            d.knockback = 0f;
            d.recoilDegrees = 0.9f;
            d.screenShake = 0f;
            d.tracerColor = new Color(1f, 0.8f, 0.5f);
            d.shotSound = Sfx.Shot;
            d.shotVolume = 0.5f;
        }

        // Close-range crowd control: 56 damage if every pellet lands (vs. the Repeater's 72/s), so it
        // trades sustained damage for burst and a shove that buys space from a Husk.
        static void DefaultScattergun(WeaponDefinition d)
        {
            d.displayName = "Rivet Scattergun";
            d.damagePerPellet = 7f;
            d.pellets = 8;
            d.spreadDegrees = 6f;
            d.shotsPerSecond = 1.2f;
            d.range = 20f;
            d.knockback = 9f;
            d.recoilDegrees = 3.5f;
            d.screenShake = 0.3f;
            d.tracerColor = new Color(1f, 0.6f, 0.3f);
            d.shotSound = Sfx.Scattergun;
            d.shotVolume = 0.65f;
        }
    }
}
