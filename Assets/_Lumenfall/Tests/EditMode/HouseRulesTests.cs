using Lumenfall.Run;
using NUnit.Framework;

namespace Lumenfall.Tests
{
    public class HouseRulesTests
    {
        [Test]
        public void OnlyDarkHouses_CanBeSaved()
        {
            Assert.IsTrue(HouseRules.CanSave(HouseState.Dark));
            Assert.IsFalse(HouseRules.CanSave(HouseState.Saved));
            Assert.IsFalse(HouseRules.CanSave(HouseState.Lost));
        }

        [Test]
        public void Tide_SwallowsDarkHouses_Only()
        {
            Assert.AreEqual(HouseState.Lost, HouseRules.AfterTide(HouseState.Dark, true));
            Assert.AreEqual(HouseState.Dark, HouseRules.AfterTide(HouseState.Dark, false));
            Assert.AreEqual(HouseState.Saved, HouseRules.AfterTide(HouseState.Saved, true));
            Assert.AreEqual(HouseState.Lost, HouseRules.AfterTide(HouseState.Lost, false));
        }

        [Test]
        public void Saving_AddsALampCharge_Capped()
        {
            Assert.AreEqual(HouseRules.StartingLampCharges + 1, HouseRules.LampChargesAfterSave(HouseRules.StartingLampCharges));
            Assert.AreEqual(HouseRules.MaxLampCharges, HouseRules.LampChargesAfterSave(HouseRules.MaxLampCharges));
            Assert.AreEqual(1, HouseRules.LampChargesAfterSave(-3));
        }

        [TestCase(0, 5, 3)]
        [TestCase(2, 5, 3)]
        [TestCase(3, 5, 4)]
        [TestCase(5, 5, 4)]
        [TestCase(9, 5, 4)]
        [TestCase(0, 0, 3)]
        [TestCase(-1, 4, 3)]
        [TestCase(2, 4, 3)]
        [TestCase(3, 4, 4)]
        public void DraftChoices_FourthCardForSavingMost(int saved, int total, int expected)
        {
            Assert.AreEqual(expected, HouseRules.DraftChoices(saved, total));
        }

        [Test]
        public void SavingEveryHouse_GuaranteesARare()
        {
            Assert.IsTrue(HouseRules.GuaranteedRare(4, 4));
            Assert.IsFalse(HouseRules.GuaranteedRare(3, 4));
            Assert.IsFalse(HouseRules.GuaranteedRare(0, 0));
        }
    }
}
