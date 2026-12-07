using System;

namespace Lumenfall.Run
{
    /// <summary>Pure pacing rules for a run, kept free of Unity types so they can be unit tested.</summary>
    public static class WaveMath
    {
        public const int NightsPerRun = 5;
        public const int StartingAether = 150;
        public const int DawnAetherBonus = 60;
        /// <summary>Longest a Dawn lasts: the upgrade draft auto-picks for anyone still choosing.</summary>
        public const float DawnSeconds = 25f;

        /// <summary>Shortest Dawn, so the payout and draft register even when everyone picks at once.</summary>
        public const float DawnMinSeconds = 3f;
        public const float EndScreenSeconds = 10f;

        /// <summary>Aether each owned beacon (Gas Main) pays at dawn.</summary>
        public const int BeaconDawnPayout = 25;

        /// <summary>Aether the team gets for destroying a Murk Nest heart.</summary>
        public const int NestBounty = 30;

        /// <summary>Aether to raise a beacon on a cleared site. Each time it has fallen, it costs more.</summary>
        public static int ClaimCost(int timesLost)
        {
            return 100 + 50 * Math.Max(0, timesLost);
        }

        /// <summary>Territory is a liability: each owned outer beacon makes nights 25% bigger.</summary>
        public static float TerritoryScale(int ownedBeacons)
        {
            return 1f + 0.25f * Math.Max(0, ownedBeacons);
        }

        /// <summary>Aether paid at dawn: the flat bonus plus each owned beacon's payout.</summary>
        public static int DawnPayout(int ownedBeacons)
        {
            return DawnAetherBonus + BeaconDawnPayout * Math.Max(0, ownedBeacons);
        }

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
            // Dusk is for scouting and claiming nests now, not only building.
            return night <= 1 ? 90f : 60f;
        }

        /// <summary>
        /// Dawn ends once every open upgrade draft has been picked (after a short minimum), or at the timeout.
        /// </summary>
        public static bool DawnOver(float elapsedSeconds, int openDrafts)
        {
            if (elapsedSeconds >= DawnSeconds) return true;
            return openDrafts <= 0 && elapsedSeconds >= DawnMinSeconds;
        }

        /// <summary>Seconds between spawns; nights get denser.</summary>
        public static float SpawnInterval(int night)
        {
            return Math.Max(0.4f, 1.4f - 0.1f * night);
        }
    }
}
