using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Ar;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>The rigid fit against a brute-force search, and things about the whole aligner that must hold whatever the walk.</summary>
    public class AlignmentPropertyTests
    {
        // ---------- RigidFit2D against a grid search ----------

        private static double Sse(List<PointPair> p, double yaw, out double sx, out double sz)
        {
            double tw = 0, ax = 0, az = 0, rx = 0, rz = 0;
            foreach (var q in p) { tw += q.Weight; ax += q.Weight * q.Session.X; az += q.Weight * q.Session.Z; rx += q.Weight * q.Room.X; rz += q.Weight * q.Room.Z; }
            ax /= tw; az /= tw; rx /= tw; rz /= tw;
            var c = Math.Cos(yaw); var s = Math.Sin(yaw);
            sx = rx - (ax * c - az * s); sz = rz - (ax * s + az * c);
            double sse = 0;
            foreach (var q in p)
            {
                var x = q.Session.X * c - q.Session.Z * s + sx - q.Room.X;
                var z = q.Session.X * s + q.Session.Z * c + sz - q.Room.Z;
                sse += q.Weight * (x * x + z * z);
            }
            return sse;
        }

        [Test]
        public void RigidFitIsTheLeastSquaresOptimumFoundByBruteForce()
        {
            var rng = new Rng(21);
            var compared = 0;
            for (var trial = 0; trial < 300; trial++)
            {
                var truth = new RoomAlignment(rng.Range(-Math.PI, Math.PI), rng.Range(-1e4, 1e4), rng.Range(-1e4, 1e4));
                var n = 2 + (int)(rng.NextDouble() * 20);
                var pairs = new List<PointPair>();
                var noise = rng.Range(0, 0.15);
                for (var i = 0; i < n; i++)
                {
                    var session = new FloorPoint(rng.Range(-3, 3), rng.Range(-3, 3));
                    var room = truth.ToRoom(session);
                    pairs.Add(new PointPair(session, new FloorPoint(room.X + noise * rng.Gaussian(), room.Z + noise * rng.Gaussian()), rng.Range(0.2, 1)));
                }
                var fit = RigidFit2D.Solve(pairs);
                Assert.NotNull(fit, $"trial {trial}");
                // Plain least squares only when nothing is down-weighted.
                var worst = pairs.Max(p => fit.Alignment.ToRoom(p.Session).DistanceTo(p.Room));
                if (worst >= RigidFit2D.FullWeightWithinMetres) continue;
                compared++;
                var best = double.MaxValue;
                var bestYaw = 0.0;
                for (var k = 0; k < 7200; k++)
                {
                    var yaw = -Math.PI + k * (2 * Math.PI / 7200);
                    var e = Sse(pairs, yaw, out _, out _);
                    if (e < best) { best = e; bestYaw = yaw; }
                }
                var mine = Sse(pairs, fit.Alignment.YawRadians, out var sx, out var sz);
                Assert.LessOrEqual(mine, best + 1e-9 * (1 + best), $"trial {trial}: fit SSE {mine} vs grid {best} at {bestYaw}");
                Assert.AreEqual(sx, fit.Alignment.ShiftX, 1e-6 * (1 + Math.Abs(sx)));
                Assert.AreEqual(sz, fit.Alignment.ShiftZ, 1e-6 * (1 + Math.Abs(sz)));
                if (noise < 0.05 && n >= 6) Assert.Less(RoomAlignment.AngleBetween(fit.Alignment.YawRadians, truth.YawRadians), 0.03, $"trial {trial}");
            }
            Assert.Greater(compared, 150);
        }

        // ---------- the whole aligner: invariants ----------

        private static AlignmentEstimate RunWalk(ulong seed, RoomAlignment? truth, double seconds = 20, Action<WalkSimulation> shape = null)
        {
            var sim = new WalkSimulation(seed).LShapedWalk();
            if (truth.HasValue) sim.Truth = truth.Value;
            shape?.Invoke(sim);
            var al = new WalkAligner();
            sim.Feed(al, seconds);
            return al.Current;
        }

        [Test]
        public void TheAnswerInTheRoomFrameDoesNotDependOnWhereTheSessionStarted()
        {
            var probes = new[] { new FloorPoint(0.5, 0.5), new FloorPoint(2, 3), new FloorPoint(3.5, 6) };
            for (ulong seed = 0; seed < 8; seed++)
            {
                var sim = new WalkSimulation(seed);
                var baseTruth = sim.Truth;
                var a = RunWalk(seed, baseTruth);
                Assert.NotNull(a);
                foreach (var other in new[] { new RoomAlignment(baseTruth.YawRadians + 2.0, 0, 0), new RoomAlignment(-1.0, 5000, -5000), new RoomAlignment(3.0, -123456, 98765) })
                {
                    var b = RunWalk(seed, other);
                    Assert.NotNull(b, $"seed {seed}");
                    // What the room's spots look like in the room frame once drawn: error vectors must agree.
                    foreach (var p in probes)
                    {
                        var ea = a.Alignment.ToRoom(baseTruth.ToSession(p));
                        var eb = b.Alignment.ToRoom(other.ToSession(p));
                        Assert.AreEqual(ea.X, eb.X, 0.02, $"seed {seed} {other.YawRadians:0.0}/{other.ShiftX:0}: x at {p}");
                        Assert.AreEqual(ea.Z, eb.Z, 0.02, $"seed {seed} {other.YawRadians:0.0}/{other.ShiftX:0}: z at {p}");
                    }
                    Assert.AreEqual(a.YawSigmaRadians, b.YawSigmaRadians, 1e-6, $"seed {seed}");
                    Assert.AreEqual(a.ShiftSigmaMetres, b.ShiftSigmaMetres, 1e-6, $"seed {seed}");
                }
            }
        }

        [Test]
        public void TheSameWalkTwiceGivesTheSameAnswerBitForBit()
        {
            for (ulong seed = 0; seed < 5; seed++)
            {
                var a = RunWalk(seed, null);
                var b = RunWalk(seed, null);
                Assert.AreEqual(a.Alignment.YawRadians, b.Alignment.YawRadians, 0.0);
                Assert.AreEqual(a.Alignment.ShiftX, b.Alignment.ShiftX, 0.0);
                Assert.AreEqual(a.YawSigmaRadians, b.YawSigmaRadians, 0.0);
            }
        }

        [Test]
        public void SolvingAgainWithoutNewDataChangesNothing()
        {
            for (ulong seed = 0; seed < 5; seed++)
            {
                var sim = new WalkSimulation(seed).LShapedWalk();
                var al = new WalkAligner();
                sim.Feed(al, 18);
                var first = al.Solve();
                Assert.NotNull(first);
                for (var i = 0; i < 10; i++)
                {
                    var again = al.Solve();
                    Assert.AreEqual(first.Alignment.YawRadians, again.Alignment.YawRadians, 0.0, $"seed {seed} call {i}");
                    Assert.AreEqual(first.Alignment.ShiftX, again.Alignment.ShiftX, 0.0);
                    Assert.AreEqual(first.Alignment.ShiftZ, again.Alignment.ShiftZ, 0.0);
                    Assert.AreEqual(WalkNeed.Nothing, al.Need);
                }
            }
        }

        [Test]
        public void SigmaIsAlwaysAUsableNumber()
        {
            for (ulong seed = 0; seed < 10; seed++)
            {
                foreach (var seconds in new[] { 6.0, 9.0, 14.0, 30.0 })
                {
                    var sim = new WalkSimulation(seed).LShapedWalk();
                    var al = new WalkAligner();
                    sim.Feed(al, seconds);
                    if (al.Current == null) continue;
                    foreach (var p in new[] { new FloorPoint(0, 0), new FloorPoint(1e6, -1e6), new FloorPoint(double.MaxValue / 1e300, 0) })
                    {
                        var s = al.Current.SigmaAt(p);
                        Assert.IsFalse(double.IsNaN(s) || double.IsInfinity(s) || s < 0, $"seed {seed} {seconds} s at {p}: {s}");
                    }
                    Assert.Greater(al.Current.YawSigmaRadians, 0);
                    Assert.Greater(al.Current.ShiftSigmaMetres, 0);
                }
            }
        }
    }
}
