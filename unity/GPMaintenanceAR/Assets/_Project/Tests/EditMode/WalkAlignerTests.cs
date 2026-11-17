using System;
using System.Collections.Generic;
using GP.Core.Ar;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>What the aligner does when things happen to it; how well it aligns is in WalkAlignerAccuracyTests.</summary>
    public class WalkAlignerTests
    {
        private static readonly FloorPoint FarEnd = new FloorPoint(WalkSimulation.Width / 2, WalkSimulation.Depth - 1.0);

        private static double Median(List<double> values)
        {
            var sorted = new List<double>(values);
            sorted.Sort();
            return sorted[sorted.Count / 2];
        }

        private static double Percentile90(List<double> values)
        {
            var sorted = new List<double>(values);
            sorted.Sort();
            return sorted[(int)(sorted.Count * 0.9)];
        }

        [Test]
        public void StandingStillAfterTheWalkKeepsTheAnswer()
        {
            for (ulong seed = 0; seed < 8; seed++)
            {
                var sim = new WalkSimulation(seed).LShapedWalk();
                var aligner = new WalkAligner();
                sim.Feed(aligner, 16);
                Assert.NotNull(aligner.Current);
                var before = sim.DrawnErrorMetres(aligner.Current, FarEnd);
                // Long enough for every fit of the walk to be forgotten.
                sim.Feed(aligner, WalkAligner.KeepSeconds + 60);
                Assert.NotNull(aligner.Current, $"seed {seed}");
                Assert.AreEqual(WalkNeed.Nothing, aligner.Need);
                Assert.Less(sim.DrawnErrorMetres(aligner.Current, FarEnd), before * 1.5 + 0.3, $"seed {seed}");
            }
        }

        [Test]
        public void StandingStillFromTheStartAsksForAWalk()
        {
            var sim = new WalkSimulation(3).From(2.0, 3.0);
            var aligner = new WalkAligner();
            Assert.AreEqual(WalkNeed.Track, aligner.Need);
            sim.Feed(aligner, 40);
            Assert.IsNull(aligner.Current);
            Assert.AreEqual(WalkNeed.Walk, aligner.Need);
        }

        [Test]
        public void WithoutATrackItWaitsForOne()
        {
            var aligner = new WalkAligner();
            for (var t = 0.0; t < 20; t += 0.1) aligner.AddPose(t, new FloorPoint(t * 0.8, 0));
            Assert.IsNull(aligner.Solve());
            Assert.AreEqual(WalkNeed.Track, aligner.Need);
        }

        [Test]
        public void ANewCameraSessionStartsAgainAndFindsTheRoomAgain()
        {
            var sim = new WalkSimulation(5).LShapedWalk().WalkTo(3.2, 1.0).WalkTo(1.0, 1.0).WalkTo(1.0, 5.6);
            var aligner = new WalkAligner();
            sim.Feed(aligner, 12);
            Assert.NotNull(aligner.Current);
            aligner.ResetSession();
            Assert.IsNull(aligner.Current);
            Assert.AreEqual(0, aligner.FitCount);
            Assert.IsTrue(aligner.Clock.HasValue, "the clock offset has nothing to do with the camera");
            sim.Feed(aligner, 3);
            Assert.IsNull(aligner.Current, "three seconds of walking are not enough");
            sim.Feed(aligner, 13);
            Assert.NotNull(aligner.Current);
            Assert.Less(sim.YawErrorDegrees(aligner.Current), 45.0);
        }

        [TestCase(-30_000.0)]
        [TestCase(45_000.0)]
        public void TheLaptopsClockMovingMidWalkCostsAFewSecondsNotTheAnswer(double stepMs)
        {
            var yaw = new List<double>();
            for (ulong seed = 0; seed < 30; seed++)
            {
                // A service from before the steady clock: only its time of day can step.
                var sim = new WalkSimulation(seed) { Steady = false }.LShapedWalk().WalkTo(3.2, 1.0).WalkTo(1.0, 1.0).WalkTo(1.0, 5.6);
                var stepped = false;
                sim.EachSecond = t =>
                {
                    if (stepped || t < 7) return;
                    stepped = true;
                    sim.LaptopClockStartMs += stepMs;
                };
                var aligner = new WalkAligner();
                sim.Feed(aligner, 30);
                Assert.NotNull(aligner.Current, $"seed {seed}");
                yaw.Add(sim.YawErrorDegrees(aligner.Current));
            }
            TestContext.WriteLine($"step {stepMs} ms: yaw median {Median(yaw):0.0} p90 {Percentile90(yaw):0.0} deg");
            Assert.Less(Median(yaw), 18.0);
            Assert.Less(Percentile90(yaw), 50.0);
        }

        [Test]
        public void ShufflingAboutAfterAGoodWalkDoesNotWearTheAnswerDown()
        {
            // Each solve after the walk is a little less sure than the one before. Measured against
            // the last answer instead of the best, the answer slid from 18 to 92 degrees of doubt.
            for (ulong seed = 0; seed < 5; seed++)
            {
                var sim = new WalkSimulation(seed).LShapedWalk().WalkTo(3.2, 1.0).WalkTo(1.0, 1.0);
                for (var i = 0; i < 120; i++) sim.WalkTo(1.5, 1.2).WalkTo(1.0, 1.0);
                var aligner = new WalkAligner();
                sim.Feed(aligner, 22);
                var walked = aligner.Current;
                Assert.NotNull(walked, $"seed {seed}");
                sim.Feed(aligner, 220);
                Assert.LessOrEqual(aligner.Current.YawSigmaRadians, 1.5 * walked.YawSigmaRadians + 1e-9, $"seed {seed}");
            }
        }

        [Test]
        public void SlowWifiForAFewSecondsLosesNoFits()
        {
            var sim = new WalkSimulation(3) { FastNoiseDb = 1, SlowNoiseDb = 1 }.LShapedWalk().WalkTo(3.2, 1.0).WalkTo(1.0, 1.0);
            sim.EachSecond = t => sim.ExtraTripSeconds = t >= 14 && t < 20 ? 4.0 : 0.2;
            var aligner = new WalkAligner();
            sim.Feed(aligner, 13);
            var before = aligner.FitCount;
            sim.Feed(aligner, 17);
            Assert.Greater(aligner.FitCount, before, "the fits from before the slow spell are still there");
            Assert.Less(sim.YawErrorDegrees(aligner.Current), 12.0);
        }

        [TestCase(0.0)]
        [TestCase(90.0)]
        [TestCase(180.0)]
        [TestCase(270.0)]
        public void TheDoubtFromAnUnknownPullIsWhatAWrongPullWouldDoToTheTurn(double standFacingDegrees)
        {
            // A long stand, then an L. No noise, so the only error is the pull the aligner is told
            // not to fit: the turn it gets wrong per metre of pull must be what it says it would.
            const double pull = 0.01;
            var truth = new RoomAlignment(0.4, 1, 2);
            var phi = standFacingDegrees * Math.PI / 180;
            var path = new List<(FloorPoint Spot, FloorPoint Facing)>();
            for (var i = 0; i < 1200; i++) path.Add((new FloorPoint(0, 0), new FloorPoint(Math.Cos(phi), Math.Sin(phi))));
            for (var d = 0.0; d < 4; d += 0.08) path.Add((new FloorPoint(0, d), new FloorPoint(0, 1)));
            for (var d = 0.0; d < 3; d += 0.08) path.Add((new FloorPoint(d, 4), new FloorPoint(1, 0)));

            var poses = new PoseHistory(10_000);
            var aligner = new WalkAligner { FitsPull = false, LagSeconds = 0 };
            for (var i = 0; i < path.Count; i++)
            {
                poses.Add(i * 0.1, path[i].Spot, path[i].Facing);
                aligner.AddPose(i * 0.1, path[i].Spot, path[i].Facing);
            }
            var fits = new List<TrackFit>();
            for (var second = 5; second < path.Count / 10; second++)
            {
                Assert.IsTrue(poses.TryMean(second - 4, second, out var spot, out var facing));
                var room = truth.ToRoom(new FloorPoint(spot.X + pull * facing.X, spot.Z + pull * facing.Z));
                fits.Add(new TrackFit(second * 1000.0, room.X, room.Z, 0.6));
            }
            // Two documents with no trip: the phone's clock and the laptop's read the same.
            aligner.AddTrack(new PhoneTrack(new[] { fits[0] }, fits[0].LaptopMs, "r", 4000, true), fits[0].LaptopMs / 1000);
            var last = fits[fits.Count - 1].LaptopMs;
            aligner.AddTrack(new PhoneTrack(fits, last, "r", 4000, true), last / 1000);

            var answer = aligner.Solve();
            Assert.NotNull(answer);
            var turnedPerMetre = RoomAlignment.AngleBetween(answer.Alignment.YawRadians, truth.YawRadians) / pull;
            Assert.AreEqual(turnedPerMetre, answer.TurnPerPullMetre, 0.02 + 0.1 * turnedPerMetre, $"stand facing {standFacingDegrees}");
        }

        [Test]
        public void ARestartedServiceIsANewClock()
        {
            var sim = new WalkSimulation(9).LShapedWalk().WalkTo(3.2, 1.0).WalkTo(1.0, 1.0).WalkTo(1.0, 5.6);
            sim.EachSecond = t =>
            {
                if (t < 8 || sim.Run == "run-2") return;
                sim.Run = "run-2";
                sim.LaptopClockStartMs = 5_000; // a steady clock starts near zero with each run
            };
            var aligner = new WalkAligner();
            sim.Feed(aligner, 30);
            Assert.NotNull(aligner.Current);
            Assert.Less(sim.YawErrorDegrees(aligner.Current), 45.0);
        }

        [Test]
        public void TheSameDocumentTwiceCountsOnce()
        {
            var aligner = new WalkAligner();
            var fits = new[] { new TrackFit(10_000, 1, 1, 0.5), new TrackFit(11_000, 1, 2, 0.5) };
            aligner.AddTrack(new PhoneTrack(fits, 11_000, "r", 4000), 100.0);
            aligner.AddTrack(new PhoneTrack(fits, 11_000, "r", 4000), 100.4);
            Assert.AreEqual(2, aligner.FitCount);
            // The next document repeats one fit and brings one new.
            var next = new[] { fits[1], new TrackFit(12_000, 1, 3, 0.5) };
            aligner.AddTrack(new PhoneTrack(next, 13_000, "r", 4000), 102.3);
            Assert.AreEqual(3, aligner.FitCount);
            // An older document arriving late changes nothing.
            aligner.AddTrack(new PhoneTrack(fits, 11_000, "r", 4000), 103.0);
            Assert.AreEqual(3, aligner.FitCount);
            Assert.IsTrue(aligner.Clock.HasValue);
        }

        [Test]
        public void TheServicesWindowLengthIsUsed()
        {
            var aligner = new WalkAligner();
            Assert.AreEqual(4.0, aligner.WindowSeconds);
            aligner.AddTrack(new PhoneTrack(new[] { new TrackFit(10_000, 1, 1, 0.5) }, 10_000, "r", 6000), 50.0);
            Assert.AreEqual(6.0, aligner.WindowSeconds);
            aligner.AddTrack(new PhoneTrack(new[] { new TrackFit(12_000, 1, 1, 0.5) }, 12_000, "r", 0), 52.0);
            Assert.AreEqual(6.0, aligner.WindowSeconds, "a document that doesn't say keeps what was said");
        }

        [Test]
        public void ACameraMapThatMovedWithoutSayingSoIsLetGoOf()
        {
            var sim = new WalkSimulation(4) { FastNoiseDb = 1, SlowNoiseDb = 1 }
                .LShapedWalk().WalkTo(3.2, 1.0).WalkTo(1.0, 1.0).WalkTo(1.0, 5.6).WalkTo(3.2, 5.6).WalkTo(3.2, 1.0).WalkTo(1.0, 1.0);
            var aligner = new WalkAligner();
            sim.Feed(aligner, 16);
            Assert.NotNull(aligner.Current);
            // The camera's frame turns and shifts, and nobody calls ResetSession.
            sim.Truth = new RoomAlignment(sim.Truth.YawRadians + 2.4, sim.Truth.ShiftX + 6.0, sim.Truth.ShiftZ - 5.0);
            sim.Feed(aligner, 40);
            Assert.NotNull(aligner.Current);
            Assert.Less(sim.YawErrorDegrees(aligner.Current), 30.0);
        }

        [Test]
        public void ASpotFarFromTheWalkIsLessSureThanOneInIt()
        {
            var sim = new WalkSimulation(1).LShapedWalk();
            var aligner = new WalkAligner();
            sim.Feed(aligner, 14);
            var e = aligner.Current;
            Assert.NotNull(e);
            Assert.AreEqual(e.ShiftSigmaMetres, e.SigmaAt(e.RoomCentre), 1e-9);
            var near = new FloorPoint(e.RoomCentre.X + 0.5, e.RoomCentre.Z);
            var far = new FloorPoint(e.RoomCentre.X + 4.0, e.RoomCentre.Z);
            Assert.Greater(e.SigmaAt(far), e.SigmaAt(near));
        }
    }
}
