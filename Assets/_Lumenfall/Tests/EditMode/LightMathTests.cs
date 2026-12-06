using Lumenfall.Lighting;
using NUnit.Framework;

namespace Lumenfall.Tests
{
    public class LightMathTests
    {
        static readonly float[] BeaconRadii = { 4.5f, 14f, 18f };
        static readonly LightLevel[] BeaconLevels = { LightLevel.Blazing, LightLevel.Lit, LightLevel.Dim };

        [TestCase(0f, LightLevel.Blazing)]
        [TestCase(4.5f, LightLevel.Blazing)]
        [TestCase(10f, LightLevel.Lit)]
        [TestCase(17.9f, LightLevel.Dim)]
        [TestCase(18.1f, LightLevel.Dark)]
        public void LevelAtDistance_UsesFirstBandThatContainsTheDistance(float distance, LightLevel expected)
        {
            Assert.AreEqual(expected, LightMath.LevelAtDistance(distance, BeaconRadii, BeaconLevels));
        }

        [Test]
        public void LevelAtDistance_MismatchedArrays_UsesShorterLength()
        {
            var level = LightMath.LevelAtDistance(5f, new[] { 3f, 7f, 9f }, new[] { LightLevel.Lit, LightLevel.Dim });
            Assert.AreEqual(LightLevel.Dim, level);
        }

        [Test]
        public void Combine_TwoLitSources_StackToBlazing()
        {
            Assert.AreEqual(LightLevel.Blazing, LightMath.Combine(LightLevel.Lit, 2));
        }

        [Test]
        public void Combine_OneLitSource_StaysLit()
        {
            Assert.AreEqual(LightLevel.Lit, LightMath.Combine(LightLevel.Lit, 1));
        }

        [Test]
        public void Combine_DimSourcesNeverStack()
        {
            Assert.AreEqual(LightLevel.Dim, LightMath.Combine(LightLevel.Dim, 0));
        }

        [TestCase(LightLevel.Dark, 0f)]
        [TestCase(LightLevel.Dim, 0.5f)]
        [TestCase(LightLevel.Lit, 1f)]
        [TestCase(LightLevel.Blazing, 1.5f)]
        public void TrapEfficiency_StallsInTheDarkAndOverchargesWhenBlazing(LightLevel level, float expected)
        {
            Assert.AreEqual(expected, LightMath.TrapEfficiency(level), 1e-5f);
        }

        [Test]
        public void EnemiesHitHarderInTheDark()
        {
            Assert.Greater(LightMath.EnemyDamageDealtMultiplier(LightLevel.Dark), LightMath.EnemyDamageDealtMultiplier(LightLevel.Lit));
        }
    }
}
