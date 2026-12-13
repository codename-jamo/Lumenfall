using System;
using System.Linq;
using NUnit.Framework;

namespace Lumenfall.Tests
{
    public class FeedbackLinkTests
    {
        static string Stats(int timelineLines) =>
            "Lumenfall playtest (version 0.1.0, build)\nErrors: 1 total\n  Boom\n\n" + FeedbackLink.TimelineHeader
            + string.Concat(Enumerable.Range(0, timelineLines).Select(i => $"\n   0:{i % 60:00}  Event number {i}"));

        [Test]
        public void Build_OpensTheRepoNewIssuePage_WithFeedbackLabel()
        {
            string url = FeedbackLink.Build("stats");
            StringAssert.StartsWith(FeedbackLink.NewIssueUrl + "?title=", url);
            StringAssert.Contains("&labels=feedback&", url);
        }

        [Test]
        public void Build_EncodesTheStatsIntoTheBody()
        {
            string url = FeedbackLink.Build("Night 3 & Hearth 40%");
            string body = Uri.UnescapeDataString(url.Substring(url.IndexOf("&body=", StringComparison.Ordinal) + 6));
            StringAssert.Contains("Night 3 & Hearth 40%", body);
            StringAssert.DoesNotContain(" ", url);
            StringAssert.DoesNotContain("\n", url);
        }

        [Test]
        public void Build_AsksThePlaytestGateQuestions()
        {
            string url = FeedbackLink.Build("stats");
            string body = Uri.UnescapeDataString(url.Substring(url.IndexOf("&body=", StringComparison.Ordinal) + 6));
            StringAssert.Contains("**Did the light matter?**", body);
            StringAssert.Contains("**Did your team split up or stick together?**", body);
            StringAssert.Contains("**Would you play another run?**", body);
            // Questions come before the collapsed stats, so testers see them first.
            Assert.Less(body.IndexOf("Would you play another run?", StringComparison.Ordinal), body.IndexOf("<details>", StringComparison.Ordinal));
        }

        [Test]
        public void TrimStats_ShortStats_AreUnchanged()
        {
            string stats = Stats(3);
            Assert.AreEqual(stats, FeedbackLink.TrimStats(stats, 3500));
        }

        [Test]
        public void TrimStats_DropsOldestTimelineLinesFirst_AndKeepsTheHeadAndNewest()
        {
            string stats = Stats(300);
            string trimmed = FeedbackLink.TrimStats(stats, 1000);
            Assert.LessOrEqual(trimmed.Length, 1000);
            StringAssert.StartsWith("Lumenfall playtest", trimmed);
            StringAssert.Contains("  Boom", trimmed);
            StringAssert.Contains("older lines left out", trimmed);
            StringAssert.EndsWith("Event number 299", trimmed);
            StringAssert.DoesNotContain("Event number 0\n", trimmed);
        }

        [Test]
        public void TrimStats_WithoutTimeline_CutsTheText()
        {
            string trimmed = FeedbackLink.TrimStats(new string('x', 5000), 1000);
            Assert.LessOrEqual(trimmed.Length, 1000);
            StringAssert.EndsWith("(cut short)", trimmed);
        }

        [Test]
        public void Build_LongSession_StaysUnderBrowserLinkLimits()
        {
            Assert.Less(FeedbackLink.Build(Stats(2000)).Length, 12000);
        }
    }
}
