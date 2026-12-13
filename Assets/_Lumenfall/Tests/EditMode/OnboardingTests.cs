using Lumenfall.Beacons;
using Lumenfall.Run;
using Lumenfall.UI;
using NUnit.Framework;

namespace Lumenfall.Tests
{
    public class FirstRunHintsTests
    {
        [Test]
        public void Request_ShowsAHintOnce()
        {
            var hints = new FirstRunHints();
            Assert.IsTrue(hints.Request(Hint.ClearNest));
            Assert.AreEqual(Hint.ClearNest, hints.Current);
            hints.Tick(FirstRunHints.ShowSeconds + 0.1f);
            Assert.IsNull(hints.Current);
            Assert.IsFalse(hints.Request(Hint.ClearNest));
            Assert.IsNull(hints.Current);
        }

        [Test]
        public void Request_WhileShowing_QueuesAndShowsOneAtATime()
        {
            var hints = new FirstRunHints();
            hints.Request(Hint.HearthPressure);
            hints.Request(Hint.TrapsNeedLight);
            Assert.IsFalse(hints.Request(Hint.TrapsNeedLight), "already waiting");
            Assert.IsFalse(hints.Request(Hint.HearthPressure), "already showing");
            Assert.AreEqual(Hint.HearthPressure, hints.Current);
            hints.Tick(FirstRunHints.ShowSeconds);
            Assert.AreEqual(Hint.TrapsNeedLight, hints.Current);
            Assert.AreEqual(0f, hints.Age);
        }

        [Test]
        public void Save_RoundTrips_SoHintsNeverRepeatNextSession()
        {
            var first = new FirstRunHints();
            first.Request(Hint.HearthPressure);
            Assert.IsTrue(first.Dirty);
            string saved = first.Save();
            Assert.IsFalse(first.Dirty);

            var next = new FirstRunHints(saved);
            Assert.IsTrue(next.Seen(Hint.HearthPressure));
            Assert.IsFalse(next.Request(Hint.HearthPressure));
            Assert.IsTrue(next.Request(Hint.ClearNest));
        }

        [Test]
        public void Load_IgnoresUnknownOrBrokenNames()
        {
            var hints = new FirstRunHints("ClearNest, NotAHint,,42");
            Assert.IsTrue(hints.Seen(Hint.ClearNest));
            Assert.IsFalse(hints.Seen(Hint.TrapsNeedLight));
            Assert.IsTrue(hints.Request(Hint.TrapsNeedLight));
        }

        [Test]
        public void Alpha_FadesInAndOut()
        {
            var hints = new FirstRunHints();
            hints.Request(Hint.ClearNest);
            Assert.AreEqual(0f, hints.Alpha);
            hints.Tick(FirstRunHints.ShowSeconds / 2f);
            Assert.AreEqual(1f, hints.Alpha);
            hints.Tick(FirstRunHints.ShowSeconds / 2f - 0.01f);
            Assert.Less(hints.Alpha, 0.1f);
        }

        [Test]
        public void EveryHint_HasText()
        {
            foreach (Hint h in System.Enum.GetValues(typeof(Hint)))
            {
                Assert.IsNotEmpty(FirstRunHints.Text(h), h.ToString());
            }
            StringAssert.Contains("press E", FirstRunHints.Text(Hint.ClearNest));
        }
    }

    public class ObjectiveTextTests
    {
        [TestCase(0f, "0:00")]
        [TestCase(-3f, "0:00")]
        [TestCase(0.2f, "0:01")]
        [TestCase(59f, "0:59")]
        [TestCase(65f, "1:05")]
        [TestCase(157f, "2:37")]
        public void Clock_FormatsMinutesAndSeconds(float seconds, string expected)
        {
            Assert.AreEqual(expected, ObjectiveText.Clock(seconds));
        }

        [Test]
        public void Dusk_ShowsTheCountdownToNight()
        {
            var lines = ObjectiveText.For(RunPhase.Dusk, 2, 5, 61f, 0, 0);
            Assert.AreEqual("DUSK 2 / 5", lines.title);
            Assert.AreEqual("Night falls in 1:01", lines.timer);
        }

        [Test]
        public void Night_ShowsMurkLeft_AndWhatToHold()
        {
            Assert.AreEqual("PROTECT THE HEARTH", ObjectiveText.For(RunPhase.Night, 1, 5, 0f, 12, 0).objective);
            var lines = ObjectiveText.For(RunPhase.Night, 3, 5, 0f, 1, 2);
            Assert.AreEqual("NIGHT 3 / 5", lines.title);
            Assert.AreEqual("PROTECT THE HEARTH AND THE CHAIN", lines.objective);
            Assert.AreEqual("1 Murk left", lines.timer);
        }

        [Test]
        public void CartLine_SaysWhereTheHearthIsGoing_AndItsTrouble()
        {
            StringAssert.StartsWith("Hearth parked at the plaza · relight Warehouse Row",
                ObjectiveText.CartLine(CartStatus.Waiting, "the plaza", "Warehouse Row", 33f, 1f, false, 0));
            string rolling = ObjectiveText.CartLine(CartStatus.Rolling, "the plaza", "Warehouse Row", 12.4f, 0.5f, true, 1);
            StringAssert.Contains("rolling to Warehouse Row · 12 m · galloping", rolling);
            StringAssert.Contains("boiler 50%", rolling);
            StringAssert.Contains("SUPPLY LINE CUT", rolling);
            StringAssert.Contains("BOILER DRY", ObjectiveText.CartLine(CartStatus.Reined, "a", "b", 5f, 0f, false, -1));
            StringAssert.Contains("reached Canal Quay", ObjectiveText.CartLine(CartStatus.Arrived, "Canal Quay", null, 0f, 1f, false, 0));
        }

        [Test]
        public void EveryPhase_HasAllThreeLines()
        {
            foreach (RunPhase p in System.Enum.GetValues(typeof(RunPhase)))
            {
                var lines = ObjectiveText.For(p, 1, 5, 10f, 3, 1);
                Assert.IsNotEmpty(lines.title, p.ToString());
                Assert.IsNotEmpty(lines.objective, p.ToString());
                Assert.IsNotEmpty(lines.timer, p.ToString());
            }
        }
    }

    public class PlayerNamesTests
    {
        [Test]
        public void Clean_TrimsCollapsesSpacesAndDropsControlCharacters()
        {
            Assert.AreEqual("Ada Lamp", PlayerNames.Clean("  Ada \t\n  Lamp  "));
            Assert.AreEqual("AdaLamp", PlayerNames.Clean("Ada\u0007Lamp"));
        }

        [Test]
        public void Clean_CapsTheLength()
        {
            Assert.AreEqual(PlayerNames.MaxLength, PlayerNames.Clean(new string('x', 100)).Length);
        }

        [Test]
        public void Display_FallsBackToANumberedLamplighter()
        {
            Assert.AreEqual("Lamplighter 1", PlayerNames.Display("   ", 0));
            Assert.AreEqual("Lamplighter 3", PlayerNames.Display(null, 2));
            Assert.AreEqual("Ada", PlayerNames.Display("Ada", 2));
        }
    }

    public class RingDashesTests
    {
        [Test]
        public void Count_FitsWholeDashesAroundTheCircle()
        {
            // 14 m ring: circumference ~88 m, 1.8 m period -> 49 dashes.
            Assert.AreEqual(49, Lighting.RingDashes.Count(14f, 1.1f, 0.7f));
        }

        [Test]
        public void Count_SmallRingsKeepAMinimum()
        {
            Assert.AreEqual(Lighting.RingDashes.MinDashes, Lighting.RingDashes.Count(0.5f, 1.1f, 0.7f));
            Assert.AreEqual(0, Lighting.RingDashes.Count(0f, 1.1f, 0.7f));
        }

        [Test]
        public void Span_DashesDontOverlap_AndTheLastEndsBeforeTheSeam()
        {
            int n = Lighting.RingDashes.Count(6f, 1.1f, 0.7f);
            float previousEnd = -1f;
            for (int i = 0; i < n; i++)
            {
                Lighting.RingDashes.Span(i, n, 1.1f, 0.7f, out float start, out float end);
                Assert.Greater(end, start);
                Assert.Greater(start, previousEnd);
                previousEnd = end;
            }
            Assert.Less(previousEnd, 2f * UnityEngine.Mathf.PI);
        }
    }
}
