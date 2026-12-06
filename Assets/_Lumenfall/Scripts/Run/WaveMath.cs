using System;

namespace Lumenfall.Run
{
    /// <summary>Pure pacing rules for a run, kept free of Unity types so they can be unit tested.</summary>
    public static class WaveMath
    {
        public const int NightsPerRun = 5;
        public const int StartingAether = 150;
        public const int DawnAetherBonus = 60;
        public const float DawnSeconds = 12f;
        public const float EndScreenSeconds = 10f;

        /// <summary>More players means more enemies: +50% per extra player.</summary>
        public static float PlayerScale(int players)
        {
            return 1f + 0.5f * Math.Max(0, players - 1);
        }

        /// <summary>Soot Wisps in a night: the swarm grows by 4 each night.</summary>
        public static int WispsForNight(int night, int players)
        {
            if (night < 1) return 0;
            return (int)Math.Round((6 + 4 * (night - 1)) * PlayerScale(players));
        }

        /// <summary>Murk Husks in a night: none on night 1, then 1.5 more per night.</summary>
        public static int HusksForNight(int night, int players)
        {
            if (night < 2) return 0;
            return (int)Math.Round((night - 1) * 1.5f * PlayerScale(players));
        }

        /// <summary>Build time before a night. The first dusk is longer so players can learn the map.</summary>
        public static float DuskSeconds(int night)
        {
            return night <= 1 ? 60f : 40f;
        }

        /// <summary>Seconds between spawns; nights get denser.</summary>
        public static float SpawnInterval(int night)
        {
            return Math.Max(0.4f, 1.4f - 0.1f * night);
        }
    }
}
