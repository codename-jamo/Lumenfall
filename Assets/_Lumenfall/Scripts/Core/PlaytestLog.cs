using System.Collections.Generic;
using System.Text;
using UnityEngine;

namespace Lumenfall
{
    /// <summary>
    /// Local record of this play session for feedback reports: a short timeline, a few counters, the
    /// frame rate and the first errors. It stays on this PC; it only goes anywhere when the player
    /// clicks "Send feedback" and then submits the GitHub page themselves.
    /// </summary>
    public static class PlaytestLog
    {
        const int MaxTimeline = 80;
        const int MaxErrors = 5;
        const float SlowFrameSeconds = 1f / 20f;

        static readonly List<string> s_Timeline = new List<string>();
        static readonly List<string> s_Errors = new List<string>();
        static int s_ErrorCount;

        static int s_Kills;
        static int s_Downs;
        static int s_Wins;
        static int s_Losses;
        static float s_DamageTaken;

        static int s_Frames;
        static double s_FrameSeconds;
        static int s_SlowFrames;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void Init()
        {
            s_Timeline.Clear();
            s_Errors.Clear();
            s_ErrorCount = 0;
            s_Kills = s_Downs = s_Wins = s_Losses = 0;
            s_DamageTaken = 0f;
            s_Frames = 0;
            s_FrameSeconds = 0;
            s_SlowFrames = 0;
            Application.logMessageReceived -= OnLog;
            Application.logMessageReceived += OnLog;
        }

        /// <summary>Adds a timeline line, stamped with time since the game started.</summary>
        public static void Add(string what)
        {
            if (s_Timeline.Count >= MaxTimeline)
            {
                s_Timeline.RemoveAt(0);
            }
            s_Timeline.Add($"{Clock(Time.realtimeSinceStartup),7}  {what}");
        }

        public static void RecordKill() => s_Kills++;
        public static void RecordHurt(float amount) => s_DamageTaken += amount;
        public static void RecordDown() => s_Downs++;
        public static void RecordRunEnd(bool won)
        {
            if (won) s_Wins++;
            else s_Losses++;
        }

        /// <summary>Call once per in-game frame with the unscaled frame time.</summary>
        public static void RecordFrame(float seconds)
        {
            s_Frames++;
            s_FrameSeconds += seconds;
            if (seconds > SlowFrameSeconds) s_SlowFrames++;
        }

        static void OnLog(string message, string stackTrace, LogType type)
        {
            if (type != LogType.Error && type != LogType.Exception && type != LogType.Assert)
            {
                return;
            }
            s_ErrorCount++;
            if (s_Errors.Count >= MaxErrors)
            {
                return;
            }
            string first = FirstLine(message);
            foreach (string e in s_Errors)
            {
                if (e.StartsWith(first)) return; // the same error repeating every frame counts once
            }
            string where = FirstLine(stackTrace);
            s_Errors.Add(string.IsNullOrEmpty(where) ? first : $"{first}\n      at {where}");
        }

        /// <summary>
        /// The stats block for a feedback report. <paramref name="now"/> holds lines about the current
        /// game (run phase, players, light); they go after the session info and before the timeline.
        /// </summary>
        public static string Report(IEnumerable<string> now)
        {
            var sb = new StringBuilder();
            string kind = Application.isEditor ? "editor" : "build";
            sb.Append("Lumenfall playtest (version ").Append(Application.version).Append(", ").Append(kind).Append(")\n");
            sb.Append("Played: ").Append(Clock(Time.realtimeSinceStartup)).Append('\n');
            sb.Append("PC: ").Append(SystemInfo.operatingSystem).Append(" · ").Append(SystemInfo.graphicsDeviceName)
              .Append(" · ").Append(Screen.width).Append('x').Append(Screen.height).Append('\n');
            if (s_Frames > 0)
            {
                double fps = s_Frames / System.Math.Max(0.001, s_FrameSeconds);
                sb.Append("Frame rate: ").Append(fps.ToString("0")).Append(" fps average, ")
                  .Append(s_SlowFrames).Append(" frames slower than 20 fps\n");
            }
            foreach (string line in now)
            {
                sb.Append(line).Append('\n');
            }
            sb.Append("You: ").Append(s_Kills).Append(" kills, downed ").Append(s_Downs).Append(" times, ")
              .Append(s_DamageTaken.ToString("0")).Append(" damage taken\n");
            sb.Append("Runs: ").Append(s_Wins).Append(" won, ").Append(s_Losses).Append(" lost\n");

            if (s_ErrorCount > 0)
            {
                sb.Append("Errors: ").Append(s_ErrorCount).Append(" total");
                if (s_ErrorCount > s_Errors.Count) sb.Append(", first ").Append(s_Errors.Count).Append(" kinds shown");
                sb.Append('\n');
                foreach (string e in s_Errors)
                {
                    sb.Append("  ").Append(e).Append('\n');
                }
            }

            sb.Append('\n').Append(FeedbackLink.TimelineHeader);
            foreach (string line in s_Timeline)
            {
                sb.Append('\n').Append(line);
            }
            return sb.ToString();
        }

        static string FirstLine(string text)
        {
            if (string.IsNullOrEmpty(text)) return string.Empty;
            int end = text.IndexOf('\n');
            string line = end >= 0 ? text.Substring(0, end) : text;
            line = line.Trim();
            return line.Length > 200 ? line.Substring(0, 200) + "…" : line;
        }

        static string Clock(float seconds)
        {
            int s = Mathf.FloorToInt(seconds);
            return s >= 3600 ? $"{s / 3600}:{s / 60 % 60:00}:{s % 60:00}" : $"{s / 60}:{s % 60:00}";
        }
    }
}
