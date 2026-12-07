using System.Collections.Generic;
using Lumenfall.Run;
using Lumenfall.Upgrades;
using NUnit.Framework;

namespace Lumenfall.Tests
{
    public class UpgradeMathTests
    {
        static List<UpgradeEffect> Pool(int count, int maxStacks = 3)
        {
            var pool = new List<UpgradeEffect>();
            for (int i = 0; i < count; i++) pool.Add(new UpgradeEffect(UpgradeStat.MaxHealth, StackMode.Add, 10f, maxStacks));
            return pool;
        }

        [Test]
        public void Draw_GivesThreeDistinctOffers()
        {
            var pool = Pool(8);
            var stacks = new int[8];
            var result = new List<int>();
            for (int seed = 0; seed < 200; seed++)
            {
                UpgradeMath.DrawOffers(pool, stacks, 3, new System.Random(seed), result);
                Assert.AreEqual(3, result.Count);
                CollectionAssert.AllItemsAreUnique(result);
                foreach (int i in result) Assert.That(i, Is.InRange(0, 7));
            }
        }

        [Test]
        public void Draw_IsDeterministicForASeed()
        {
            var pool = Pool(8);
            var stacks = new int[8];
            var a = new List<int>();
            var b = new List<int>();
            UpgradeMath.DrawOffers(pool, stacks, 3, new System.Random(42), a);
            UpgradeMath.DrawOffers(pool, stacks, 3, new System.Random(42), b);
            CollectionAssert.AreEqual(a, b);
        }

        [Test]
        public void Draw_ExcludesMaxedUpgrades()
        {
            var pool = Pool(5, maxStacks: 2);
            var stacks = new[] { 2, 0, 2, 1, 2 };
            var result = new List<int>();
            for (int seed = 0; seed < 100; seed++)
            {
                UpgradeMath.DrawOffers(pool, stacks, 3, new System.Random(seed), result);
                CollectionAssert.AreEquivalent(new[] { 1, 3 }, result);
            }
        }

        [Test]
        public void Draw_UncappedUpgradesNeverMaxOut()
        {
            var pool = Pool(1, maxStacks: 0);
            var result = new List<int>();
            UpgradeMath.DrawOffers(pool, new[] { 99 }, 3, new System.Random(1), result);
            CollectionAssert.AreEqual(new[] { 0 }, result);
        }

        [Test]
        public void Draw_EveryOpenUpgradeCanShowUp()
        {
            var pool = Pool(8);
            var stacks = new int[8];
            var seen = new HashSet<int>();
            var result = new List<int>();
            var rng = new System.Random(7);
            for (int i = 0; i < 100; i++)
            {
                UpgradeMath.DrawOffers(pool, stacks, 3, rng, result);
                seen.UnionWith(result);
            }
            Assert.AreEqual(8, seen.Count);
        }

        [Test]
        public void Stat_AddsFlatThenPercentThenMultiplies()
        {
            var pool = new List<UpgradeEffect>
            {
                new UpgradeEffect(UpgradeStat.BeamDamage, StackMode.Add, 2f, 5),
                new UpgradeEffect(UpgradeStat.BeamDamage, StackMode.Percent, 0.25f, 5),
                new UpgradeEffect(UpgradeStat.BeamDamage, StackMode.Multiply, 0.5f, 5),
                new UpgradeEffect(UpgradeStat.MaxHealth, StackMode.Add, 100f, 5), // other stat: ignored
            };
            // (10 + 2*2) * (1 + 0.25*2) * 1.5^1 = 14 * 1.5 * 1.5
            Assert.AreEqual(31.5f, UpgradeMath.StatValue(10f, UpgradeStat.BeamDamage, pool, new[] { 2, 2, 1, 3 }), 1e-4f);
            Assert.AreEqual(10f, UpgradeMath.StatValue(10f, UpgradeStat.BeamDamage, pool, new[] { 0, 0, 0, 3 }), 1e-4f);
        }

        [Test]
        public void Stat_PercentsSumButMultipliersCompound()
        {
            var percent = new List<UpgradeEffect> { new UpgradeEffect(UpgradeStat.MoveSpeed, StackMode.Percent, 0.12f, 3) };
            Assert.AreEqual(5.5f * 1.36f, UpgradeMath.StatValue(5.5f, UpgradeStat.MoveSpeed, percent, new[] { 3 }), 1e-4f);

            var valves = new List<UpgradeEffect> { new UpgradeEffect(UpgradeStat.BeamDrain, StackMode.Multiply, -0.25f, 3) };
            Assert.AreEqual(18f * 0.421875f, UpgradeMath.StatValue(18f, UpgradeStat.BeamDrain, valves, new[] { 3 }), 1e-4f);
        }

        [Test]
        public void Stat_StacksAboveTheCapCountAsTheCap()
        {
            var pool = new List<UpgradeEffect> { new UpgradeEffect(UpgradeStat.MaxHealth, StackMode.Add, 25f, 4) };
            Assert.AreEqual(200f, UpgradeMath.StatValue(100f, UpgradeStat.MaxHealth, pool, new[] { 9 }), 1e-4f);
        }

        [Test]
        public void Stat_NeverGoesNegative()
        {
            var pool = new List<UpgradeEffect> { new UpgradeEffect(UpgradeStat.VentCost, StackMode.Percent, -0.5f, 0) };
            Assert.AreEqual(0f, UpgradeMath.StatValue(35f, UpgradeStat.VentCost, pool, new[] { 5 }), 1e-4f);
        }

        [Test]
        public void CanStack_RespectsCap()
        {
            var e = new UpgradeEffect(UpgradeStat.MaxHealth, StackMode.Add, 1f, 2);
            Assert.IsTrue(UpgradeMath.CanStack(e, 1));
            Assert.IsFalse(UpgradeMath.CanStack(e, 2));
        }

        [Test]
        public void Pick_MustBeOneOfTheOffers()
        {
            var offers = new[] { 4, 1, 6 };
            Assert.IsTrue(UpgradeMath.IsValidPick(offers, 1));
            Assert.IsFalse(UpgradeMath.IsValidPick(offers, 2));
            Assert.IsFalse(UpgradeMath.IsValidPick(new[] { -1, -1, -1 }, -1));
            Assert.IsFalse(UpgradeMath.IsValidPick(null, 1));
        }

        [Test]
        public void Dawn_EndsWhenEveryoneHasPickedOrAtTimeout()
        {
            Assert.IsFalse(WaveMath.DawnOver(1f, 0), "short minimum so the dawn registers");
            Assert.IsTrue(WaveMath.DawnOver(WaveMath.DawnMinSeconds, 0));
            Assert.IsFalse(WaveMath.DawnOver(10f, 1), "someone is still choosing");
            Assert.IsTrue(WaveMath.DawnOver(WaveMath.DawnSeconds, 2), "timeout auto-picks for the rest");
        }
    }
}
