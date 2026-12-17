using Lumenfall.Lighting;
using NUnit.Framework;

namespace Lumenfall.Tests
{
    public class BlazingRuleTests
    {
        static RingContribution Lamp(float distance) => new RingContribution(distance, 4f, 8f);
        static RingContribution Glow(float distance, long player) => new RingContribution(distance, 3.5f, 7f, player);

        [TestCase(0f, LightLevel.Lit)]
        [TestCase(4f, LightLevel.Lit)]
        [TestCase(6f, LightLevel.Dim)]
        [TestCase(8f, LightLevel.Dim)]
        [TestCase(8.01f, LightLevel.Dark)]
        public void RingLevel_Bands(float distance, LightLevel expected)
        {
            Assert.AreEqual(expected, BlazingRule.RingLevel(distance, 4f, 8f));
        }

        [Test]
        public void NoLights_IsDark()
        {
            Assert.AreEqual(LightLevel.Dark, BlazingRule.Level(new RingContribution[0]));
        }

        [Test]
        public void OneLamp_IsLit()
        {
            Assert.AreEqual(LightLevel.Lit, BlazingRule.Level(new[] { Lamp(2f) }));
        }

        [Test]
        public void TwoLamps_Overlapping_AreBlazing()
        {
            Assert.AreEqual(LightLevel.Blazing, BlazingRule.Level(new[] { Lamp(2f), Lamp(3f) }));
        }

        [Test]
        public void YourGlowPlusALamp_IsBlazing()
        {
            Assert.AreEqual(LightLevel.Blazing, BlazingRule.Level(new[] { Glow(1f, 7), Lamp(3f) }));
        }

        [Test]
        public void TwoPlayersGlows_AreBlazing()
        {
            Assert.AreEqual(LightLevel.Blazing, BlazingRule.Level(new[] { Glow(1f, 1), Glow(2f, 2) }));
        }

        [Test]
        public void YourOwnGlowAndBeam_DoNotStack()
        {
            var beamInside = new RingContribution(0f, 1f, 1f, 7);
            Assert.AreEqual(LightLevel.Lit, BlazingRule.Level(new[] { Glow(1f, 7), beamInside }));
        }

        [Test]
        public void LampRingPlusYourBeam_IsBlazing()
        {
            var beamInside = new RingContribution(0f, 1f, 1f, 7);
            Assert.AreEqual(LightLevel.Blazing, BlazingRule.Level(new[] { Lamp(3f), beamInside }));
        }

        [Test]
        public void LitPlusDim_IsOnlyLit_DimsNeverStack()
        {
            Assert.AreEqual(LightLevel.Lit, BlazingRule.Level(new[] { Lamp(2f), Lamp(6f) }));
            Assert.AreEqual(LightLevel.Dim, BlazingRule.Level(new[] { Lamp(6f), Lamp(7f), Glow(5f, 1) }));
        }

        [Test]
        public void Intensity_FallsFromOneToZero()
        {
            Assert.AreEqual(1f, BlazingRule.Intensity(0f, 8f), 1e-5f);
            Assert.AreEqual(0.5f, BlazingRule.Intensity(4f, 8f), 1e-5f);
            Assert.AreEqual(0f, BlazingRule.Intensity(8f, 8f), 1e-5f);
            Assert.AreEqual(0f, BlazingRule.Intensity(1f, 0f), 1e-5f);
        }

        [Test]
        public void Beam_CritsAndBurstsOnlyInBlazing()
        {
            Assert.AreEqual(BlazingRule.BlazingCritMultiplier, BlazingRule.BeamDamageMultiplier(LightLevel.Blazing), 1e-5f);
            Assert.Greater(BlazingRule.BeamDamageMultiplier(LightLevel.Blazing), BlazingRule.BeamDamageMultiplier(LightLevel.Lit));
            Assert.AreEqual(1f, BlazingRule.BeamDamageMultiplier(LightLevel.Dark), 1e-5f);
            Assert.IsTrue(BlazingRule.BurstsOnBeamKill(LightLevel.Blazing));
            Assert.IsFalse(BlazingRule.BurstsOnBeamKill(LightLevel.Lit));
        }
    }
}
