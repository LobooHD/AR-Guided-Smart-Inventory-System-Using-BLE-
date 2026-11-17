using GP.Core.Ar;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class PoseHistoryTests
    {
        // Walks along x at one metre a second from time 0, ten samples a second.
        private static PoseHistory StraightWalk(double seconds, double keep = 200)
        {
            var history = new PoseHistory(keep);
            for (var i = 0; i <= (int)(seconds * 10 + 0.5); i++) history.Add(i * 0.1, new FloorPoint(i * 0.1, 2), new FloorPoint(1, 0));
            return history;
        }

        [Test]
        public void TheAverageOfASteadyWalkIsItsMiddle()
        {
            var history = StraightWalk(10);
            Assert.IsTrue(history.TryMean(2, 6, out var mean, out var facing));
            Assert.AreEqual(4.0, mean.X, 1e-9);
            Assert.AreEqual(2.0, mean.Z, 1e-9);
            Assert.AreEqual(1.0, facing.X, 1e-9);
            Assert.AreEqual(0.0, facing.Z, 1e-9);
        }

        [Test]
        public void TimesBetweenSamplesAreReadOffTheLineBetweenThem()
        {
            var history = StraightWalk(10);
            Assert.IsTrue(history.TryMean(3.03, 3.07, out var mean));
            Assert.AreEqual(3.05, mean.X, 1e-9);
            Assert.IsTrue(history.TryMean(3.05, 3.05, out mean));
            Assert.AreEqual(3.05, mean.X, 1e-9);
        }

        [Test]
        public void StandingStillCountsForTheTimeStood()
        {
            var history = new PoseHistory();
            for (var i = 0; i <= 40; i++) history.Add(i * 0.1, new FloorPoint(0, 0));
            for (var i = 1; i <= 40; i++) history.Add(4 + i * 0.1, new FloorPoint(i * 0.1, 0));
            Assert.IsTrue(history.TryMean(0, 8, out var mean));
            // Four seconds at 0, then four seconds from 0 to 4 (average 2): 1 in all.
            Assert.AreEqual(1.0, mean.X, 1e-9);
        }

        [Test]
        public void ATurnShortensTheAverageFacing()
        {
            var history = new PoseHistory();
            for (var i = 0; i <= 20; i++) history.Add(i * 0.1, new FloorPoint(0, 0), new FloorPoint(1, 0));
            for (var i = 21; i <= 40; i++) history.Add(i * 0.1, new FloorPoint(0, 0), new FloorPoint(-1, 0));
            Assert.IsTrue(history.TryMean(0, 4, out _, out var facing));
            Assert.AreEqual(0.0, facing.X, 0.06);
        }

        [Test]
        public void TheAverageFacingCountsOnlyTheTimeAskedFor()
        {
            var history = new PoseHistory(1000);
            history.Add(0, new FloorPoint(0, 0), new FloorPoint(1, 0));
            history.Add(0.5, new FloorPoint(0, 0), new FloorPoint(0, 1));
            Assert.IsTrue(history.TryMean(0.4, 0.5, out _, out var facing));
            // The last fifth of the turn, not the whole of it.
            Assert.AreEqual(0.1, facing.X, 1e-9);
            Assert.AreEqual(0.9, facing.Z, 1e-9);
        }

        [Test]
        public void WhatIsNotCoveredIsRefused()
        {
            var history = StraightWalk(10);
            Assert.IsFalse(history.TryMean(-3, 2, out _), "before the first sample");
            Assert.IsFalse(history.TryMean(8, 12, out _), "after the last");
            Assert.IsFalse(history.TryMean(6, 2, out _), "backwards");
            Assert.IsFalse(new PoseHistory().TryMean(0, 1, out _), "empty");
            // Half a second past the newest sample is the camera's frame not having arrived yet: fine.
            Assert.IsTrue(history.TryMean(8, 10.4, out _));
        }

        [Test]
        public void AHoleInTheTrackingIsNotReadAcross()
        {
            var history = new PoseHistory();
            for (var i = 0; i <= 30; i++) history.Add(i * 0.1, new FloorPoint(i * 0.1, 0));
            for (var i = 0; i <= 30; i++) history.Add(5 + i * 0.1, new FloorPoint(9 + i * 0.1, 0));
            Assert.IsTrue(history.TryMean(0.5, 2.5, out _));
            Assert.IsTrue(history.TryMean(5.5, 7.5, out _));
            Assert.IsFalse(history.TryMean(2, 6, out _));
            Assert.IsFalse(history.TryMean(3.5, 4.5, out _), "wholly inside the hole");
        }

        [Test]
        public void SamplesAreThinnedAndOldOnesForgotten()
        {
            var history = new PoseHistory(keepSeconds: 20);
            // Sixty frames a second for two minutes.
            for (var i = 0; i < 7200; i++) history.Add(i / 60.0, new FloorPoint(i / 60.0, 0));
            Assert.Less(history.Count, 20 * 12 + 2);
            Assert.Greater(history.Count, 20 * 8);
            Assert.IsFalse(history.TryMean(10, 12, out _), "long forgotten");
            Assert.IsTrue(history.TryMean(110, 114, out var mean));
            Assert.AreEqual(112.0, mean.X, 0.01);
        }

        [Test]
        public void TimeGoingBackAndNonsenseAreIgnored()
        {
            var history = StraightWalk(2);
            var count = history.Count;
            history.Add(1.0, new FloorPoint(50, 50));
            history.Add(double.NaN, new FloorPoint(1, 1));
            history.Add(3.0, new FloorPoint(double.NaN, 1));
            Assert.AreEqual(count, history.Count);
            history.Clear();
            Assert.AreEqual(0, history.Count);
        }
    }
}
