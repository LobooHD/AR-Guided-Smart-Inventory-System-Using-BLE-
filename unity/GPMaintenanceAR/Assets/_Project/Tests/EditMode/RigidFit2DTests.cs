using System;
using System.Collections.Generic;
using GP.Core.Ar;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class RigidFit2DTests
    {
        private static List<PointPair> PairsFor(RoomAlignment truth, IEnumerable<FloorPoint> session, double weight = 1)
        {
            var pairs = new List<PointPair>();
            foreach (var s in session) pairs.Add(new PointPair(s, truth.ToRoom(s), weight));
            return pairs;
        }

        private static IEnumerable<FloorPoint> LShapedWalk()
        {
            for (var i = 0; i <= 8; i++) yield return new FloorPoint(0, i * 0.5);
            for (var i = 1; i <= 4; i++) yield return new FloorPoint(i * 0.5, 4);
        }

        [TestCase(0.0, 0.0, 0.0)]
        [TestCase(0.5, 1.0, 2.0)]
        [TestCase(-2.9, -3.0, 4.5)]
        [TestCase(3.1, 0.3, -0.2)]
        public void ExactPairsGiveTheExactAlignment(double yaw, double shiftX, double shiftZ)
        {
            var truth = new RoomAlignment(yaw, shiftX, shiftZ);
            var result = RigidFit2D.Solve(PairsFor(truth, LShapedWalk()));
            Assert.NotNull(result);
            Assert.AreEqual(0, RoomAlignment.AngleBetween(truth.YawRadians, result.Alignment.YawRadians), 1e-9);
            Assert.AreEqual(truth.ShiftX, result.Alignment.ShiftX, 1e-9);
            Assert.AreEqual(truth.ShiftZ, result.Alignment.ShiftZ, 1e-9);
            Assert.AreEqual(0, result.RmsResidual, 1e-9);
            Assert.AreEqual(13, result.Count);
        }

        [Test]
        public void AStraightWalkIsEnoughForTheTurn()
        {
            var truth = new RoomAlignment(1.2, 2, 1);
            var line = new List<FloorPoint>();
            for (var i = 0; i < 6; i++) line.Add(new FloorPoint(i, 0));
            var result = RigidFit2D.Solve(PairsFor(truth, line));
            Assert.AreEqual(truth.YawRadians, result.Alignment.YawRadians, 1e-9);
        }

        [Test]
        public void OneWildPairBarelyMovesTheAnswer()
        {
            var truth = new RoomAlignment(0.8, 1, 1);
            var pairs = PairsFor(truth, LShapedWalk());
            var wild = pairs[6];
            pairs[6] = new PointPair(wild.Session, new FloorPoint(wild.Room.X + 4, wild.Room.Z - 3), 1);

            var result = RigidFit2D.Solve(pairs);
            Assert.Less(RoomAlignment.AngleBetween(truth.YawRadians, result.Alignment.YawRadians), 4 * Math.PI / 180);
            var target = new FloorPoint(2, 5);
            Assert.Less(result.Alignment.ToSession(target).DistanceTo(truth.ToSession(target)), 0.35);
            // The wild pair still shows in the residual, so the caller can see the fit isn't clean.
            Assert.Greater(result.RmsResidual, 1.0);
        }

        [Test]
        public void SpreadIsHowFarTheCameraMoved()
        {
            var session = new[] { new FloorPoint(-1, 0), new FloorPoint(1, 0) };
            var result = RigidFit2D.Solve(PairsFor(new RoomAlignment(0.3, 0, 0), session));
            Assert.AreEqual(1.0, result.Spread, 1e-9);
        }

        [Test]
        public void AHeavierPairPullsTheShiftItsWay()
        {
            // Two pairs that disagree by a metre along x: the answer sits nearer the heavier one.
            var pairs = new List<PointPair>
            {
                new PointPair(new FloorPoint(0, 0), new FloorPoint(0, 0), 3),
                new PointPair(new FloorPoint(0, 2), new FloorPoint(0.4, 2), 1),
            };
            var result = RigidFit2D.Solve(pairs);
            var first = result.Alignment.ToRoom(pairs[0].Session).DistanceTo(pairs[0].Room);
            var second = result.Alignment.ToRoom(pairs[1].Session).DistanceTo(pairs[1].Room);
            Assert.Less(first, second);
        }

        [Test]
        public void NothingToSolveIsNull()
        {
            Assert.IsNull(RigidFit2D.Solve(null));
            Assert.IsNull(RigidFit2D.Solve(new List<PointPair>()));
            Assert.IsNull(RigidFit2D.Solve(new List<PointPair> { new PointPair(new FloorPoint(0, 0), new FloorPoint(1, 1), 1) }));
            // The camera never moved: any turn fits.
            var still = new List<PointPair>
            {
                new PointPair(new FloorPoint(1, 1), new FloorPoint(2, 2), 1),
                new PointPair(new FloorPoint(1, 1), new FloorPoint(2.5, 2), 1),
                new PointPair(new FloorPoint(1, 1), new FloorPoint(2, 2.5), 1),
            };
            Assert.IsNull(RigidFit2D.Solve(still));
            // The room's spots never moved though the camera did: no turn is better than another.
            var frozen = new List<PointPair>
            {
                new PointPair(new FloorPoint(0, 0), new FloorPoint(2, 2), 1),
                new PointPair(new FloorPoint(1, 0), new FloorPoint(2, 2), 1),
            };
            Assert.IsNull(RigidFit2D.Solve(frozen));
        }

        [Test]
        public void PairsThatAreNotNumbersOrCountForNothingAreLeftOut()
        {
            var truth = new RoomAlignment(-0.4, 0.5, 0.5);
            var pairs = PairsFor(truth, LShapedWalk());
            pairs.Add(new PointPair(new FloorPoint(double.NaN, 0), new FloorPoint(0, 0), 1));
            pairs.Add(new PointPair(new FloorPoint(0, 0), new FloorPoint(double.PositiveInfinity, 0), 1));
            pairs.Add(new PointPair(new FloorPoint(9, 9), new FloorPoint(-9, -9), 0));
            pairs.Add(new PointPair(new FloorPoint(9, 9), new FloorPoint(-9, -9), -1));
            pairs.Add(new PointPair(new FloorPoint(9, 9), new FloorPoint(-9, -9), double.NaN));
            var result = RigidFit2D.Solve(pairs);
            Assert.AreEqual(13, result.Count);
            Assert.AreEqual(truth.YawRadians, result.Alignment.YawRadians, 1e-9);
        }

        [Test]
        public void NoisyFitsOverAWalkComeOutWithinAFewDegrees()
        {
            // Seeded, so it is the same every run: 20 fits over a 9 m L, each off by about 0.8 m.
            var random = new Random(20261117);
            var truth = new RoomAlignment(2.2, -1.5, 3.0);
            var pairs = new List<PointPair>();
            for (var i = 0; i < 20; i++)
            {
                var session = i < 12 ? new FloorPoint(0, i * 0.5) : new FloorPoint((i - 11) * 0.5, 5.5);
                var room = truth.ToRoom(session);
                var noisy = new FloorPoint(room.X + Gaussian(random) * 0.6, room.Z + Gaussian(random) * 0.6);
                pairs.Add(new PointPair(session, noisy, 1));
            }
            var result = RigidFit2D.Solve(pairs);
            Assert.Less(RoomAlignment.AngleBetween(truth.YawRadians, result.Alignment.YawRadians), 12 * Math.PI / 180);
            Assert.That(result.RmsResidual, Is.InRange(0.4, 1.4));
        }

        private static double Gaussian(Random random)
        {
            var u1 = 1.0 - random.NextDouble();
            var u2 = random.NextDouble();
            return Math.Sqrt(-2.0 * Math.Log(u1)) * Math.Cos(2.0 * Math.PI * u2);
        }
    }
}
