using System;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class BeaconFixTests
    {
        // The heading from (x, z) to the beacon at (bx, bz): 0 is +Z, 90 is +X.
        private static float Towards(float x, float z, float bx, float bz) =>
            (float)(Math.Atan2(bx - x, bz - z) * 180 / Math.PI);

        [Test]
        public void TwoTurnsFromDifferentSpotsCrossAtTheBeacon()
        {
            var fix = new BeaconFix();
            fix.Add(0, 0, Towards(0, 0, 3, 4));
            Assert.IsNull(fix.Position);
            fix.Add(4, 0, Towards(4, 0, 3, 4));
            Assert.AreEqual(3f, fix.Position.Value.X, 0.01f);
            Assert.AreEqual(4f, fix.Position.Value.Z, 0.01f);
        }

        [Test]
        public void ThreeSlightlyWrongTurnsStillLandNearTheBeacon()
        {
            var fix = new BeaconFix();
            fix.Add(0, 0, Towards(0, 0, 3, 4) + 10);
            fix.Add(5, 0, Towards(5, 0, 3, 4) - 8);
            fix.Add(5, 6, Towards(5, 6, 3, 4) + 6);
            var p = fix.Position.Value;
            Assert.Less(Math.Sqrt((p.X - 3) * (p.X - 3) + (p.Z - 4) * (p.Z - 4)), 1.0);
        }

        [Test]
        public void TwoTurnsOnTheSameSpotAreOneTurn()
        {
            var fix = new BeaconFix();
            fix.Add(0, 0, 30);
            fix.Add(0.2f, 0.1f, 40);
            Assert.AreEqual(1, fix.Count);
            Assert.IsNull(fix.Position);
        }

        [Test]
        public void NearlyParallelLinesDoNotCount()
        {
            // Both turns look the same way: they'd cross somewhere far off, if at all.
            var fix = new BeaconFix();
            fix.Add(0, 0, 0);
            fix.Add(2, 0, 5);
            Assert.IsNull(fix.Position);
        }

        [Test]
        public void ACrossingBehindATurnIsNotTheBeacon()
        {
            // The lines meet at (2, -2), behind both users who are looking towards +Z.
            var fix = new BeaconFix();
            fix.Add(0, 0, -45);
            fix.Add(4, 0, 45);
            Assert.IsNull(fix.Position);
        }

        [Test]
        public void OnlyTheLatestTurnsCount()
        {
            var fix = new BeaconFix(maxBearings: 2);
            fix.Add(0, 0, Towards(0, 0, 3, 4));
            fix.Add(4, 0, Towards(4, 0, 3, 4));
            // Two more turns aimed at a different spot push the first two out.
            fix.Add(10, 10, Towards(10, 10, 8, 6));
            fix.Add(6, 10, Towards(6, 10, 8, 6));
            Assert.AreEqual(2, fix.Count);
            Assert.AreEqual(8f, fix.Position.Value.X, 0.01f);
            Assert.AreEqual(6f, fix.Position.Value.Z, 0.01f);
        }

        [Test]
        public void TheLastTurnCanBeTakenBack()
        {
            var fix = new BeaconFix();
            fix.Add(0, 0, Towards(0, 0, 3, 4));
            fix.Add(4, 0, Towards(4, 0, 3, 4));
            // A third turn looking away from the beacon: the crossing would be behind it.
            fix.Add(0, 8, 350);
            Assert.IsNull(fix.Position);
            fix.RemoveLast();
            Assert.AreEqual(2, fix.Count);
            Assert.AreEqual(3f, fix.Position.Value.X, 0.01f);
            fix.RemoveLast();
            fix.RemoveLast();
            fix.RemoveLast();
            Assert.AreEqual(0, fix.Count);
        }

        [Test]
        public void ResetForgetsEverything()
        {
            var fix = new BeaconFix();
            fix.Add(0, 0, Towards(0, 0, 3, 4));
            fix.Add(4, 0, Towards(4, 0, 3, 4));
            fix.Reset();
            Assert.AreEqual(0, fix.Count);
            Assert.IsNull(fix.Position);
        }

        [Test]
        public void IgnoresReadingsThatCannotBeReal()
        {
            var fix = new BeaconFix();
            fix.Add(float.NaN, 0, 10);
            fix.Add(0, 0, float.NaN);
            Assert.AreEqual(0, fix.Count);
        }
    }
}
