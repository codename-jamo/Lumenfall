using System;
using System.Collections.Generic;

namespace Lumenfall
{
    /// <summary>
    /// Builds the link behind "Send feedback": the repo's GitHub "new issue" page, already filled in
    /// with a short questionnaire and the playtest stats, tagged <c>feedback</c>. The tester writes
    /// their thoughts and clicks Submit (needs a free GitHub account). No token ships in the game.
    /// Pure C# so it's covered by EditMode tests.
    /// </summary>
    public static class FeedbackLink
    {
        /// <summary>The playtest-gate questions, asked in every report (see docs/PROTOTYPE.md "What to judge").</summary>
        public static readonly string[] GateQuestions =
        {
            "Did the light matter?",
            "Did your team split up or stick together?",
            "Would you play another run?",
        };

        public const string NewIssueUrl = "https://github.com/codename-jamo/lumenfall/issues/new";
        public const string Label = "feedback";

        /// <summary>The line that starts the timeline; older timeline lines are dropped first to fit.</summary>
        public const string TimelineHeader = "Timeline:";

        /// <summary>Keeps the whole link short enough for browsers and GitHub (encoding roughly doubles it).</summary>
        public const int MaxStatsLength = 3500;

        const string CutNote = "\n(cut short)";

        public static string Build(string stats, string title = "Feedback: ")
        {
            string body = string.Join("\n", new[]
            {
                "**What happened, or what is your idea?**", "", "", "",
                "**Anything confusing, annoying, or really fun?**", "", "", "",
                $"**{GateQuestions[0]}**", "", "",
                $"**{GateQuestions[1]}**", "", "",
                $"**{GateQuestions[2]}**", "", "",
                "<details><summary>Playtest stats (added automatically)</summary>", "",
                "```", TrimStats(stats ?? string.Empty, MaxStatsLength), "```",
                "</details>",
            });
            return NewIssueUrl
                + "?title=" + Uri.EscapeDataString(title)
                + "&labels=" + Uri.EscapeDataString(Label)
                + "&body=" + Uri.EscapeDataString(body);
        }

        /// <summary>
        /// Fits <paramref name="stats"/> into <paramref name="maxLength"/> characters: drops the oldest
        /// timeline lines first (noting how many), and only cuts the text itself as a last resort.
        /// </summary>
        public static string TrimStats(string stats, int maxLength)
        {
            if (stats.Length <= maxLength)
            {
                return stats;
            }

            var lines = new List<string>(stats.Split('\n'));
            int header = lines.IndexOf(TimelineHeader);
            if (header >= 0)
            {
                int first = header + 1;
                int dropped = 0;
                while (lines.Count > first + 1 && Length(lines, dropped) > maxLength)
                {
                    lines.RemoveAt(first);
                    dropped++;
                }
                if (dropped > 0)
                {
                    lines.Insert(first, DroppedNote(dropped));
                }
            }

            string result = string.Join("\n", lines);
            if (result.Length > maxLength)
            {
                result = result.Substring(0, Math.Max(0, maxLength - CutNote.Length)) + CutNote;
            }
            return result;
        }

        static string DroppedNote(int dropped) => $"  ({dropped} older lines left out)";

        /// <summary>Joined length of <paramref name="lines"/>, plus the note that will be added if any were dropped.</summary>
        static int Length(List<string> lines, int dropped)
        {
            int length = lines.Count - 1;
            foreach (string line in lines)
            {
                length += line.Length;
            }
            // Count the note as if one more line had already been dropped, so the loop stops at the right size.
            return length + DroppedNote(dropped + 1).Length + 1;
        }
    }
}
