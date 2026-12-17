using Lumenfall.Lighting;
using Lumenfall.Run;
using NUnit.Framework;

namespace Lumenfall.Tests
{
    public class TideMathTests
    {
        [Test]
        public void Speed_StartsAtBase_RisesAndCaps()
        {
            Assert.AreEqual(TideMath.BaseSpeed, TideMath.RawSpeed(0f), 1e-5f);
            Assert.Greater(TideMath.RawSpeed(60f), TideMath.RawSpeed(0f));
            Assert.AreEqual(TideMath.MaxSpeed, TideMath.RawSpeed(100000f), 1e-5f);
            Assert.AreEqual(TideMath.BaseSpeed, TideMath.RawSpeed(-10f), 1e-5f);
        }

        [Test]
        public void LitLamps_SlowIt_WithAFloor()
        {
            Assert.AreEqual(1f, TideMath.SlowFactor(0), 1e-5f);
            Assert.Less(TideMath.SlowFactor(1), 1f);
            Assert.Less(TideMath.SlowFactor(3), TideMath.SlowFactor(1));
            Assert.AreEqual(TideMath.MinSpeedShare, TideMath.SlowFactor(1000), 1e-5f);
            Assert.AreEqual(1f, TideMath.SlowFactor(-2), 1e-5f);
        }

        [Test]
        public void Step_NeverRetreats()
        {
            Assert.Greater(TideMath.Step(10f, 30f, 0.1f, 50), 10f);
            Assert.AreEqual(10f, TideMath.Step(10f, 30f, 0f, 0), 1e-6f);
            Assert.AreEqual(10f, TideMath.Step(10f, 30f, -1f, 0), 1e-6f);
        }

        [TestCase(0f)]
        [TestCase(45f)]
        [TestCase(280f)]
        [TestCase(600f)]
        public void Stepping_MatchesClosedForm_WithNoLamps(float seconds)
        {
            float front = -TideMath.StartBehind;
            const float dt = 0.02f;
            int steps = (int)System.Math.Round(seconds / dt);
            for (int i = 0; i < steps; i++)
            {
                // Midpoint time keeps the Euler sum exact for linear speed.
                front = TideMath.Step(front, (i + 0.5f) * dt, dt, 0);
            }
            Assert.AreEqual(TideMath.UnslowedFront(seconds), front, 0.05f + seconds * 1e-3f);
        }

        [Test]
        public void ClosedForm_StartsBehindTheStartLine()
        {
            Assert.AreEqual(-TideMath.StartBehind, TideMath.UnslowedFront(0f), 1e-5f);
            Assert.Greater(TideMath.UnslowedFront(120f), TideMath.UnslowedFront(60f));
        }

        [Test]
        public void SlowWindow_CountsLampsNearTheFrontOnBothSides()
        {
            Assert.IsTrue(TideMath.SlowsFront(110f, 100f));
            Assert.IsTrue(TideMath.SlowsFront(90f, 100f));
            Assert.IsFalse(TideMath.SlowsFront(100f + TideMath.SlowWindow + 1f, 100f));
        }

        [Test]
        public void InsideTide_BehindFront_UnlessInALampPocket()
        {
            float none = float.PositiveInfinity;
            Assert.IsTrue(TideMath.InsideTide(40f, 50f, none));
            Assert.IsFalse(TideMath.InsideTide(60f, 50f, none));
            Assert.IsFalse(TideMath.InsideTide(40f, 50f, TideMath.PocketRadius - 0.5f));
            Assert.IsTrue(TideMath.InsideTide(40f, 50f, TideMath.PocketRadius + 0.5f));
        }

        [Test]
        public void OilDrains_OnlyInsideTide_AndOnlyOutOfLitLight()
        {
            Assert.AreEqual(0f, TideMath.OilDrainPerSecond(false, LightLevel.Dark), 1e-5f);
            Assert.Greater(TideMath.OilDrainPerSecond(true, LightLevel.Dark), TideMath.OilDrainPerSecond(true, LightLevel.Dim));
            Assert.Greater(TideMath.OilDrainPerSecond(true, LightLevel.Dim), 0f);
            Assert.AreEqual(0f, TideMath.OilDrainPerSecond(true, LightLevel.Lit), 1e-5f);
            Assert.AreEqual(0f, TideMath.OilDrainPerSecond(true, LightLevel.Blazing), 1e-5f);
        }

        [Test]
        public void PlantedLamps_InsideTide_SurviveOnlyInBlazing()
        {
            Assert.IsTrue(TideMath.SnuffsPlantedLamp(true, LightLevel.Lit));
            Assert.IsFalse(TideMath.SnuffsPlantedLamp(true, LightLevel.Blazing));
            Assert.IsFalse(TideMath.SnuffsPlantedLamp(false, LightLevel.Dark));
        }
    }
}
