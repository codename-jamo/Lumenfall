using Lumenfall.Run;

namespace Lumenfall.UI
{
    /// <summary>
    /// The top-centre objective block: a title ("NIGHT 3 / 5"), what to do now, and the timer (or
    /// how many Murk are left at night, which ends when the wave is cleared). Pure C# for EditMode tests.
    /// </summary>
    public static class ObjectiveText
    {
        public struct Lines
        {
            public string title;
            public string objective;
            public string timer;
        }

        public static Lines For(RunPhase phase, int night, int nights, float secondsLeft, int enemiesLeft, int outerBeacons)
        {
            switch (phase)
            {
                case RunPhase.Dusk:
                    return new Lines
                    {
                        title = $"DUSK {night} / {nights}",
                        objective = "CLEAR NESTS · RAISE BEACONS · BUILD TRAPS",
                        timer = $"Night falls in {Clock(secondsLeft)}",
                    };
                case RunPhase.Night:
                    return new Lines
                    {
                        title = $"NIGHT {night} / {nights}",
                        objective = outerBeacons > 0 ? "HOLD THE BEACONS" : "HOLD THE HEARTH",
                        timer = enemiesLeft == 1 ? "1 Murk left" : $"{enemiesLeft} Murk left",
                    };
                case RunPhase.Dawn:
                    return new Lines
                    {
                        title = $"DAWN {night} / {nights}",
                        objective = "PICK AN UPGRADE · BEACONS PAID, REPAIRS DONE",
                        timer = $"Dusk in {Clock(secondsLeft)}",
                    };
                case RunPhase.Victory:
                    return new Lines
                    {
                        title = "VICTORY",
                        objective = "THE DISTRICT IS LIT",
                        timer = $"New run in {Clock(secondsLeft)}",
                    };
                default:
                    return new Lines
                    {
                        title = "DEFEAT",
                        objective = "THE HEARTH HAS FALLEN",
                        timer = $"New run in {Clock(secondsLeft)}",
                    };
            }
        }

        /// <summary>m:ss, rounding up so "0:00" only shows when time is really up.</summary>
        public static string Clock(float seconds)
        {
            int total = seconds <= 0f ? 0 : (int)System.Math.Ceiling(seconds);
            return $"{total / 60}:{total % 60:00}";
        }
    }
}
