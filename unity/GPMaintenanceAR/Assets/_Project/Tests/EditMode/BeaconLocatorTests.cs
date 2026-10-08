using System;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class BeaconLocatorTests
    {
        private const float BeaconX = 3f;
        private const float BeaconZ = 4f;

        private static float DistanceFrom(float x, float z) => (float)Math.Sqrt((x - BeaconX) * (x - BeaconX) + (z - BeaconZ) * (z - BeaconZ));

        // An L-shaped walk: two metres forward, then two metres to the right.
        private static readonly (float X, float Z)[] LWalk =
        {
            (0f, 0f), (0f, 0.5f), (0f, 1f), (0f, 1.5f), (0f, 2f),
            (0.5f, 2f), (1f, 2f), (1.5f, 2f), (2f, 2f),
        };

        private static BeaconLocator Walk((float X, float Z)[] path, Func<int, float> noise = null)
        {
            var locator = new BeaconLocator();
            for (var i = 0; i < path.Length; i++)
            {
                var (x, z) = path[i];
                locator.AddSample(x, z, DistanceFrom(x, z) + (noise?.Invoke(i) ?? 0f), i);
            }
            return locator;
        }

        [Test]
        public void FindsTheBeaconFromAnLShapedWalk()
        {
            var estimate = Walk(LWalk).Estimate(LWalk.Length).Value;
            Assert.AreEqual(BeaconX, estimate.X, 0.15f);
            Assert.AreEqual(BeaconZ, estimate.Z, 0.15f);
            Assert.Less(estimate.ErrorMetres, 0.1f);
        }

        [Test]
        public void StaysCloseWhenTheDistancesAreRough()
        {
            // Signal-strength distances wobble by half a metre either way.
            var estimate = Walk(LWalk, i => i % 2 == 0 ? 0.5f : -0.5f).Estimate(LWalk.Length).Value;
            Assert.AreEqual(BeaconX, estimate.X, 1.2f);
            Assert.AreEqual(BeaconZ, estimate.Z, 1.2f);
        }

        [Test]
        public void AsksForMoreWalkingAtFirst()
        {
            var locator = new BeaconLocator();
            Assert.AreEqual(BeaconSearch.NeedMoreWalking, locator.State(0));
            locator.AddSample(0, 0, DistanceFrom(0, 0), 0);
            locator.AddSample(0, 0.3f, DistanceFrom(0, 0.3f), 1);
            Assert.AreEqual(BeaconSearch.NeedMoreWalking, locator.State(1));
            Assert.IsNull(locator.Estimate(1));
        }

        [Test]
        public void AsksToStepSidewaysAfterAStraightLine()
        {
            // Walking straight, the beacon could be on either side of the line.
            var straight = new (float, float)[] { (0, 0), (0, 0.5f), (0, 1f), (0, 1.5f), (0, 2f), (0, 2.5f) };
            var locator = Walk(straight);
            Assert.AreEqual(BeaconSearch.NeedSideways, locator.State(straight.Length));
            Assert.IsNull(locator.Estimate(straight.Length));
        }

        [Test]
        public void IgnoresReadingsTakenTooSoonAtTheSameSpot()
        {
            var locator = new BeaconLocator();
            Assert.IsTrue(locator.AddSample(0, 0, 3f, 0.0));
            Assert.IsFalse(locator.AddSample(0.05f, 0, 3f, 0.2));
            Assert.IsTrue(locator.AddSample(0.5f, 0, 3f, 0.4));
            Assert.IsTrue(locator.AddSample(0.5f, 0, 3f, 1.5));
            Assert.AreEqual(3, locator.SampleCount);
        }

        [Test]
        public void RefusesReadingsThatCannotBeReal()
        {
            var locator = new BeaconLocator();
            Assert.IsFalse(locator.AddSample(float.NaN, 0, 3f, 0));
            Assert.IsFalse(locator.AddSample(0, 0, 0f, 0));
            Assert.IsFalse(locator.AddSample(0, 0, float.PositiveInfinity, 0));
            Assert.AreEqual(0, locator.SampleCount);
        }

        [Test]
        public void ForgetsOldReadingsSoItFollowsAToolThatMoves()
        {
            var locator = Walk(LWalk);
            Assert.AreEqual(BeaconSearch.Found, locator.State(LWalk.Length));
            Assert.AreEqual(BeaconSearch.NeedMoreWalking, locator.State(1000));
            Assert.AreEqual(0, locator.SampleCount);
        }

        [Test]
        public void ResetStartsOver()
        {
            var locator = Walk(LWalk);
            locator.Reset();
            Assert.AreEqual(0, locator.SampleCount);
            Assert.AreEqual(BeaconSearch.NeedMoreWalking, locator.State(LWalk.Length));
        }
    }
}
