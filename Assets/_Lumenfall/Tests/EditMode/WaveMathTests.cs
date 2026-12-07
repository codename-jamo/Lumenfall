using Lumenfall.Run;
using NUnit.Framework;

namespace Lumenfall.Tests
{
    public class WaveMathTests
    {
        [Test]
        public void FirstNight_HasOnlyWisps()
        {
            Assert.AreEqual(6, WaveMath.WispsForNight(1, 1));
            Assert.AreEqual(0, WaveMath.HusksForNight(1, 1));
        }

        [Test]
        public void Nights_Escalate()
        {
            for (int night = 2; night <= WaveMath.NightsPerRun; night++)
            {
                Assert.Greater(WaveMath.WispsForNight(night, 1), WaveMath.WispsForNight(night - 1, 1));
                Assert.GreaterOrEqual(WaveMath.HusksForNight(night, 1), WaveMath.HusksForNight(night - 1, 1));
            }
        }

        [Test]
        public void MorePlayers_MeansMoreEnemies()
        {
            Assert.AreEqual(1f, WaveMath.PlayerScale(1), 1e-5f);
            Assert.AreEqual(1.5f, WaveMath.PlayerScale(2), 1e-5f);
            Assert.Greater(WaveMath.WispsForNight(3, 4), WaveMath.WispsForNight(3, 1));
        }

        [Test]
        public void SpawnInterval_NeverDropsBelowFloor()
        {
            Assert.AreEqual(0.4f, WaveMath.SpawnInterval(50), 1e-5f);
        }

        [Test]
        public void FirstDusk_IsLonger()
        {
            Assert.Greater(WaveMath.DuskSeconds(1), WaveMath.DuskSeconds(2));
        }

        [Test]
        public void ClaimCost_RisesEachTimeABeaconFalls()
        {
            Assert.AreEqual(100, WaveMath.ClaimCost(0));
            Assert.Greater(WaveMath.ClaimCost(1), WaveMath.ClaimCost(0));
            Assert.Greater(WaveMath.ClaimCost(2), WaveMath.ClaimCost(1));
            Assert.AreEqual(WaveMath.ClaimCost(0), WaveMath.ClaimCost(-3));
        }

        [Test]
        public void Territory_IsIncomeAndLiability()
        {
            Assert.AreEqual(1f, WaveMath.TerritoryScale(0), 1e-5f);
            Assert.Greater(WaveMath.TerritoryScale(2), WaveMath.TerritoryScale(1));
            Assert.AreEqual(WaveMath.DawnAetherBonus, WaveMath.DawnPayout(0));
            Assert.AreEqual(WaveMath.DawnAetherBonus + 2 * WaveMath.BeaconDawnPayout, WaveMath.DawnPayout(2));
        }
    }
}
