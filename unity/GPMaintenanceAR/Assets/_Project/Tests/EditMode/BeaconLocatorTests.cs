using System;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class BeaconLocatorTests
    {
        private const float BeaconX = 3f;
        private const float BeaconZ = 4f;

        // What the phone would read at (x, z): -59 dBm at 1 m, fading with distance.
        private static float RssiAt(float x, float z)
        {
            var d = Math.Max(0.1, Math.Sqrt((x - BeaconX) * (x - BeaconX) + (z - BeaconZ) * (z - BeaconZ)));
            return (float)(-59 - 25 * Math.Log10(d));
        }

        // A small L-shaped walk, like in a room: 1.5 m forward, then 1.5 m to the right.
        private static readonly (float X, float Z)[] LWalk =
        {
            (0f, 0f), (0f, 0.3f), (0f, 0.6f), (0f, 0.9f), (0f, 1.2f), (0f, 1.5f),
            (0.3f, 1.5f), (0.6f, 1.5f), (0.9f, 1.5f), (1.2f, 1.5f), (1.5f, 1.5f),
        };

        private static BeaconLocator Walk((float X, float Z)[] path, Func<int, float> noise = null, Func<float, float, float> signal = null)
        {
            var locator = new BeaconLocator();
            for (var i = 0; i < path.Length; i++)
            {
                var (x, z) = path[i];
                locator.AddSample(x, z, (signal ?? RssiAt)(x, z) + (noise?.Invoke(i) ?? 0f), i);
            }
            return locator;
        }

        // Angle between the bearing and the true direction from the middle of the walk to the beacon.
        private static double ErrorDegrees(BeaconBearing bearing, float fromX, float fromZ)
        {
            var tx = BeaconX - fromX;
            var tz = BeaconZ - fromZ;
            var dot = (bearing.DirX * tx + bearing.DirZ * tz) / Math.Sqrt(tx * tx + tz * tz);
            return Math.Acos(Math.Max(-1, Math.Min(1, dot))) * 180 / Math.PI;
        }

        [Test]
        public void PointsTowardsTheBeaconAfterASmallLShapedWalk()
        {
            var bearing = Walk(LWalk).Bearing(LWalk.Length).Value;
            Assert.Less(ErrorDegrees(bearing, 0.5f, 1f), 15);
            Assert.Greater(bearing.DbPerMetre, 1.5f);
        }

        [Test]
        public void StillRoughlyRightWhenTheSignalJumpsAround()
        {
            // Readings wobble by 3 dB either way, as when the user's body gets in the way.
            var bearing = Walk(LWalk, i => i % 2 == 0 ? 3f : -3f).Bearing(LWalk.Length);
            if (bearing.HasValue) Assert.Less(ErrorDegrees(bearing.Value, 0.5f, 1f), 45);
        }

        [Test]
        public void DoesNotGuessWhenTheSignalDoesNotChange()
        {
            var locator = Walk(LWalk, signal: (x, z) => -75f);
            Assert.AreEqual(BeaconSearch.NeedMoreWalking, locator.State(LWalk.Length));
            Assert.IsNull(locator.Bearing(LWalk.Length));
        }

        [Test]
        public void DoesNotGuessWhenTheChangeIsOnlyNoise()
        {
            // Big jumps with no trend behind them must not produce an arrow.
            var locator = Walk(LWalk, i => i % 3 == 0 ? 12f : -6f, (x, z) => -75f);
            Assert.IsNull(locator.Bearing(LWalk.Length));
        }

        [Test]
        public void AsksForMoreWalkingAtFirst()
        {
            var locator = new BeaconLocator();
            Assert.AreEqual(BeaconSearch.NeedMoreWalking, locator.State(0));
            locator.AddSample(0, 0, RssiAt(0, 0), 0);
            locator.AddSample(0, 0.3f, RssiAt(0, 0.3f), 1);
            Assert.AreEqual(BeaconSearch.NeedMoreWalking, locator.State(1));
            Assert.IsNull(locator.Bearing(1));
        }

        [Test]
        public void AsksToStepSidewaysAfterAStraightLine()
        {
            var straight = new (float, float)[] { (0, 0), (0, 0.3f), (0, 0.6f), (0, 0.9f), (0, 1.2f), (0, 1.5f), (0, 1.8f) };
            var locator = Walk(straight);
            Assert.AreEqual(BeaconSearch.NeedSideways, locator.State(straight.Length));
            Assert.IsNull(locator.Bearing(straight.Length));
        }

        [Test]
        public void IgnoresReadingsTakenTooSoonAtTheSameSpot()
        {
            var locator = new BeaconLocator();
            Assert.IsTrue(locator.AddSample(0, 0, -70, 0.0));
            Assert.IsFalse(locator.AddSample(0.05f, 0, -70, 0.2));
            Assert.IsTrue(locator.AddSample(0.5f, 0, -70, 0.4));
            Assert.IsTrue(locator.AddSample(0.5f, 0, -70, 1.5));
            Assert.AreEqual(3, locator.SampleCount);
        }

        [Test]
        public void RefusesReadingsThatCannotBeReal()
        {
            var locator = new BeaconLocator();
            Assert.IsFalse(locator.AddSample(float.NaN, 0, -70, 0));
            Assert.IsFalse(locator.AddSample(0, 0, 0f, 0));
            Assert.IsFalse(locator.AddSample(0, 0, float.NegativeInfinity, 0));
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
