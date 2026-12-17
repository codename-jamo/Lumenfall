using Lumenfall.Lighting;
using NUnit.Framework;

namespace Lumenfall.Tests
{
    public class LanternMathTests
    {
        [Test]
        public void GlowRadius_FullOil_IsMax()
        {
            Assert.AreEqual(LanternMath.MaxGlowRadius, LanternMath.GlowRadius(LanternMath.MaxOil), 1e-5f);
        }

        [Test]
        public void GlowRadius_Snuffed_IsZero()
        {
            Assert.AreEqual(0f, LanternMath.GlowRadius(0f), 1e-5f);
            Assert.AreEqual(0f, LanternMath.GlowRadius(-5f), 1e-5f);
        }

        [Test]
        public void GlowRadius_SliverOfOil_StillShowsMinRing()
        {
            Assert.AreEqual(LanternMath.MinGlowRadius, LanternMath.GlowRadius(0.001f), 1e-3f);
        }

        [Test]
        public void GlowRadius_ShrinksAsOilDrops_AndCapsAboveMax()
        {
            Assert.Greater(LanternMath.GlowRadius(80f), LanternMath.GlowRadius(40f));
            Assert.AreEqual(LanternMath.GlowRadius(100f), LanternMath.GlowRadius(250f), 1e-5f);
            float half = (LanternMath.MinGlowRadius + LanternMath.MaxGlowRadius) * 0.5f;
            Assert.AreEqual(half, LanternMath.GlowRadius(50f), 1e-4f);
        }

        [Test]
        public void LitRadius_IsInnerShareOfGlow()
        {
            Assert.AreEqual(7f * LanternMath.LitShare, LanternMath.LitRadius(7f), 1e-5f);
            Assert.Less(LanternMath.LitRadius(7f), 7f);
            Assert.AreEqual(0f, LanternMath.LitRadius(-1f), 1e-5f);
        }

        [Test]
        public void Hits_CostOil_NeverBelowZero()
        {
            Assert.AreEqual(90f, LanternMath.OilAfterHit(100f, 10f), 1e-5f);
            Assert.AreEqual(0f, LanternMath.OilAfterHit(5f, 50f), 1e-5f);
            Assert.AreEqual(50f, LanternMath.OilAfterHit(50f, -10f), 1e-5f);
            Assert.IsTrue(LanternMath.IsSnuffed(LanternMath.OilAfterHit(5f, 50f)));
        }

        [Test]
        public void Refill_CapsAtMax()
        {
            Assert.AreEqual(LanternMath.MaxOil, LanternMath.OilAfterRefill(80f, 50f), 1e-5f);
            Assert.AreEqual(60f, LanternMath.OilAfterRefill(10f, 50f), 1e-5f);
        }

        [Test]
        public void Heat_ContinuousBeam_OverheatsAndLocks()
        {
            var s = new BeamHeat();
            float seconds = 0f;
            while (!s.Locked && seconds < 10f)
            {
                s = LanternMath.StepHeat(s, LanternMath.BeamFires(s, true, 100f), 0.1f);
                seconds += 0.1f;
            }
            Assert.IsTrue(s.Locked);
            Assert.AreEqual(1f / LanternMath.HeatBuildPerSecond, seconds, 0.11f);
            Assert.IsFalse(LanternMath.BeamFires(s, true, 100f));
        }

        [Test]
        public void Heat_Lock_RunsFullLengthEvenIfHeld_ThenBeamFiresAgain()
        {
            var s = new BeamHeat { heat = 0.99f };
            s = LanternMath.StepHeat(s, true, 0.1f);
            Assert.IsTrue(s.Locked);

            float held = 0f;
            while (s.Locked)
            {
                s = LanternMath.StepHeat(s, LanternMath.BeamFires(s, true, 100f), 0.1f);
                held += 0.1f;
            }
            Assert.AreEqual(LanternMath.OverheatLockSeconds, held, 0.11f);
            Assert.Less(s.heat, 1f);
            Assert.IsTrue(LanternMath.BeamFires(s, true, 100f));
        }

        [Test]
        public void Heat_CoolsWhenOff_NeverBelowZero()
        {
            var s = new BeamHeat { heat = 0.5f };
            s = LanternMath.StepHeat(s, false, 1f);
            Assert.AreEqual(0.5f - LanternMath.HeatCoolPerSecond, s.heat, 1e-5f);
            s = LanternMath.StepHeat(s, false, 100f);
            Assert.AreEqual(0f, s.heat, 1e-5f);
        }

        [Test]
        public void Heat_ZeroDt_ChangesNothing()
        {
            var s = new BeamHeat { heat = 0.3f, lockSeconds = 0.5f };
            var after = LanternMath.StepHeat(s, true, 0f);
            Assert.AreEqual(s.heat, after.heat, 1e-6f);
            Assert.AreEqual(s.lockSeconds, after.lockSeconds, 1e-6f);
        }

        [Test]
        public void Beam_NeverFiresWhenSnuffed()
        {
            Assert.IsFalse(LanternMath.BeamFires(new BeamHeat(), true, 0f));
            Assert.IsFalse(LanternMath.BeamFires(new BeamHeat(), false, 100f));
        }
    }
}
