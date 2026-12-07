using Lumenfall.Player;
using NUnit.Framework;
using UnityEngine;

namespace Lumenfall.Tests
{
    public class WeaponMathTests
    {
        static Vector3[] Pellets(Vector3 aim, int count, float spread, int seed)
        {
            var results = new Vector3[count];
            WeaponMath.PelletDirections(aim, count, spread, new System.Random(seed), results);
            return results;
        }

        [Test]
        public void Pellets_StayInsideTheSpreadCone()
        {
            Vector3[] aims = { Vector3.forward, new Vector3(1f, -0.3f, 0.2f), Vector3.up, Vector3.down };
            foreach (Vector3 aim in aims)
            {
                foreach (Vector3 d in Pellets(aim, 500, 6f, 1))
                {
                    Assert.AreEqual(1f, d.magnitude, 1e-4f);
                    Assert.LessOrEqual(Vector3.Angle(aim, d), 6f + 1e-3f, $"aim {aim}");
                }
            }
        }

        [Test]
        public void Pellets_AreDeterministicForASeed()
        {
            Vector3[] a = Pellets(Vector3.forward, 8, 6f, 42);
            Vector3[] b = Pellets(Vector3.forward, 8, 6f, 42);
            Vector3[] c = Pellets(Vector3.forward, 8, 6f, 43);
            CollectionAssert.AreEqual(a, b);
            CollectionAssert.AreNotEqual(a, c);
        }

        [Test]
        public void Pellets_FillTheConeRatherThanClumping()
        {
            // Over many pellets, some land near the edge and some near the middle, in every quarter.
            Vector3[] dirs = Pellets(Vector3.forward, 400, 6f, 7);
            float maxAngle = 0f, minAngle = 90f;
            var quarters = new int[4];
            foreach (Vector3 d in dirs)
            {
                float angle = Vector3.Angle(Vector3.forward, d);
                maxAngle = Mathf.Max(maxAngle, angle);
                minAngle = Mathf.Min(minAngle, angle);
                quarters[(d.x >= 0f ? 0 : 1) + (d.y >= 0f ? 0 : 2)]++;
            }
            Assert.Greater(maxAngle, 5f);
            Assert.Less(minAngle, 1f);
            foreach (int q in quarters)
            {
                Assert.Greater(q, 60);
            }
        }

        [Test]
        public void ZeroSpread_FiresStraightDownTheAim()
        {
            Vector3 aim = new Vector3(0.3f, 0.1f, 1f).normalized;
            foreach (Vector3 d in Pellets(aim, 5, 0f, 3))
            {
                Assert.Less(Vector3.Angle(aim, d), 1e-3f);
            }
        }

        [Test]
        public void Knockback_ScalesWithPelletsThatHit()
        {
            Assert.AreEqual(9f, WeaponMath.KnockbackShare(9f, 8, 8), 1e-5f);
            Assert.AreEqual(4.5f, WeaponMath.KnockbackShare(9f, 4, 8), 1e-5f);
            Assert.AreEqual(0f, WeaponMath.KnockbackShare(9f, 0, 8));
            Assert.AreEqual(0f, WeaponMath.KnockbackShare(0f, 8, 8));
            Assert.AreEqual(9f, WeaponMath.KnockbackShare(9f, 12, 8), 1e-5f, "never more than a full hit");
        }

        [Test]
        public void FireGate_LimitsRateOfFire()
        {
            var gate = new FireGate();
            float interval = WeaponMath.Interval(1.2f);
            Assert.IsTrue(gate.TryFire(interval));
            Assert.IsFalse(gate.TryFire(interval));
            gate.Tick(interval * 0.5f);
            Assert.IsFalse(gate.TryFire(interval));
            gate.Tick(interval * 0.5f);
            Assert.IsTrue(gate.TryFire(interval));
        }

        [Test]
        public void FireGate_ToleranceAcceptsSlightlyEarlyShots()
        {
            var gate = new FireGate();
            gate.TryFire(0.2f);
            gate.Tick(0.18f);
            Assert.IsFalse(gate.TryFire(0.2f));
            Assert.IsTrue(gate.TryFire(0.2f, 0.03f));
        }

        [Test]
        public void FireGate_IdleTimeDoesNotBankShots()
        {
            var gate = new FireGate();
            gate.Tick(10f);
            Assert.IsTrue(gate.TryFire(0.5f));
            Assert.IsFalse(gate.TryFire(0.5f));
        }

        [Test]
        public void FireGate_DelayHoldsFireWhileSwitching()
        {
            var gate = new FireGate();
            gate.Delay(0.25f);
            Assert.IsFalse(gate.TryFire(0.1f));
            gate.Tick(0.25f);
            Assert.IsTrue(gate.TryFire(0.1f));
            Assert.AreEqual(float.PositiveInfinity, WeaponMath.Interval(0f));
        }
    }
}
