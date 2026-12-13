using Lumenfall.Beacons;
using NUnit.Framework;
using UnityEngine;

namespace Lumenfall.Tests
{
    public class CartMathTests
    {
        static readonly Vector3[] Road = { Vector3.zero, new Vector3(10f, 0f, 0f), new Vector3(10f, 0f, 20f) };

        [Test]
        public void Cumulative_AddsUpSegmentLengths()
        {
            CollectionAssert.AreEqual(new[] { 0f, 10f, 30f }, CartMath.Cumulative(Road));
        }

        [Test]
        public void PointAt_WalksTheRoad_AndFacesAlongIt()
        {
            float[] cum = CartMath.Cumulative(Road);
            Vector3 p = CartMath.PointAt(Road, cum, 5f, out Vector3 dir);
            Assert.AreEqual(new Vector3(5f, 0f, 0f), p);
            Assert.AreEqual(Vector3.right, dir);

            p = CartMath.PointAt(Road, cum, 20f, out dir);
            Assert.AreEqual(new Vector3(10f, 0f, 10f), p);
            Assert.AreEqual(Vector3.forward, dir);
        }

        [Test]
        public void PointAt_ClampsToTheEnds()
        {
            float[] cum = CartMath.Cumulative(Road);
            Assert.AreEqual(Vector3.zero, CartMath.PointAt(Road, cum, -4f, out _));
            Assert.AreEqual(new Vector3(10f, 0f, 20f), CartMath.PointAt(Road, cum, 99f, out _));
        }

        [Test]
        public void Speed_WalksGallopsAndReinsIn()
        {
            Assert.AreEqual(2f, CartMath.Speed(2f, 0, 1.8f, true, false, 0.5f), 1e-5f);
            Assert.AreEqual(3.6f, CartMath.Speed(2f, 1, 1.8f, true, false, 0.5f), 1e-5f);
            Assert.AreEqual(0f, CartMath.Speed(2f, -1, 1.8f, true, false, 0.5f));
        }

        [Test]
        public void Speed_NoGallopWithADryBoiler_AndACutSupplyLineHalvesIt()
        {
            Assert.AreEqual(2f, CartMath.Speed(2f, 1, 1.8f, false, false, 0.5f), 1e-5f);
            Assert.AreEqual(1.8f, CartMath.Speed(2f, 1, 1.8f, true, true, 0.5f), 1e-5f);
        }

        [Test]
        public void Burn_DoublesOnlyWhileGalloping()
        {
            Assert.AreEqual(1f, CartMath.Burn(1f, true, 0, 2f));
            Assert.AreEqual(2f, CartMath.Burn(1f, true, 1, 2f));
            Assert.AreEqual(1f, CartMath.Burn(1f, false, 1, 2f), "parked with the throttle held still burns at the idle rate");
        }
    }
}
