using System;
using GP.Core.Ar;
using GP.Core.Domain;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>The camera misbehaving: lost, re-placed, drifting, silent, odd rates, not numbers.</summary>
    public class ArFinderCameraFaultTests
    {
        private static ArFinderDriver Start(ulong seed, Func<double, CamFrame> camera, int hz = 10)
        {
            // Around the room twice and a bit: the user is still walking a minute in.
            var sim = ArFinderRig.AroundTheRoom(seed).WalkTo(3.1, 5.6).WalkTo(3.1, 0.8).WalkTo(0.8, 0.8).WalkTo(0.8, 5.6).WalkTo(3.1, 5.6).WalkTo(3.1, 0.8);
            var rig = new ArFinderRig();
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            return new ArFinderDriver(rig, sim) { Camera = camera, PoseHz = hz };
        }

        [TestCase(0.5, false)]
        [TestCase(3.0, true)]
        public void TheCameraLosingItsPlaceOnce(double seconds, bool expectNewPath)
        {
            var good = 0;
            for (ulong seed = 0; seed < 6; seed++)
            {
                var d = Start(seed, t => new CamFrame { Tracking = !(t >= 15 && t < 15 + seconds) });
                d.Run(15);
                var hadPin = d.Rig.State.HasPin;
                d.Run(2 + (int)Math.Ceiling(seconds));
                var during = d.Rig.State.HasPin;
                d.Run(25);
                var after = d.Rig.State.HasPin;
                if (after && d.PinError < 2.5) good++;
                if (hadPin && !expectNewPath) Assert.IsTrue(during, $"seed {seed}: a {seconds} s blink took the pin away");
            }
            Assert.GreaterOrEqual(good, 4);
        }

        [Test]
        public void ACameraFindingItsPlaceAgainStartsOverAndLinesUpAgain()
        {
            var d = Start(1, t => new CamFrame { Tracking = !(t >= 15 && t < 15.5), Relocalizing = t >= 15 && t < 15.5 });
            d.Run(15);
            Assert.IsTrue(d.Rig.State.HasPin);
            d.Run(1);
            Assert.IsFalse(d.Rig.State.HasPin);
            d.Run(30);
            Assert.IsTrue(d.Rig.State.HasPin);
            Assert.Less(d.PinError, 2.5);
        }

        [Test]
        public void AMapThatJumpsTwoMetresTakesThePinWithIt()
        {
            var d = Start(2, t => new CamFrame { ShiftX = t >= 30 ? 2.0 : 0, ShiftZ = 0 });
            d.Run(30);
            Assert.IsTrue(d.Rig.State.HasPin, "no pin before the jump");
            d.Run(1);
            // The old pin, in the old frame, is 2 m off in the new one; it must be gone or must have moved with the room.
            var err = d.Rig.State.HasPin ? d.PinError : 0;
            Assert.IsTrue(!d.Rig.State.HasPin || err < 1.0, "the pin kept its old place after the map jumped by 2 m");
        }

        [Test]
        public void AMapDriftingSlowlyKeepsThePinInsideTwiceItsCircle()
        {
            var d = Start(3, t => new CamFrame { ShiftX = t > 30 ? (t - 30) * 0.05 : 0 });
            d.Run(50);
            Assert.IsTrue(d.Rig.State.HasPin);
            Assert.LessOrEqual(d.PinError, 2 * d.Rig.State.PinRadiusMetres);
        }

        [Test]
        public void ACameraThatNeverRunsShowsNoPin()
        {
            var rig = new ArFinderRig(cameraRunning: false);
            rig.PlaceTool(2, 2);
            for (var i = 0; i < 600; i++)
            {
                rig.Clock.Seconds += 0.1;
                rig.Session.PushPose(new FloorPoint(i * 0.01, 0), new FloorPoint(0, 1), true);
            }
            Assert.AreEqual(ArFinderStatus.Starting, rig.State.Status);
            Assert.IsFalse(rig.State.HasPin);
            rig.Session.End();
        }

        [Test]
        public void PosesThatAreNotNumbersNeverReachTheScreen()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            rig.Frame(double.NaN, double.NaN);
            Assert.That(ArFinderText.Headline(rig.State), Does.Not.Contain("NaN"));
            if (rig.State.DistanceMetres.HasValue) Assert.IsFalse(double.IsNaN(rig.State.DistanceMetres.Value));
            rig.Frame(here.X, here.Z);
            rig.Frame(here.X, here.Z, facingX: double.NaN, facingZ: double.NaN);
            if (rig.State.BearingDegrees.HasValue) Assert.IsFalse(double.IsNaN(rig.State.BearingDegrees.Value), "a NaN facing gave a NaN bearing");
            rig.Frame(double.PositiveInfinity, 0);
            if (rig.State.DistanceMetres.HasValue) Assert.IsFalse(double.IsInfinity(rig.State.DistanceMetres.Value));
            rig.Frame(here.X, here.Z);
            Assert.IsTrue(rig.State.HasPin || rig.State.Status == ArFinderStatus.LiningUp);
        }

        [Test]
        public void OneFrameThatIsNotANumberDoesNotSpoilTheLineUp()
        {
            var good = 0;
            for (ulong seed = 0; seed < 6; seed++)
            {
                var d = Start(seed, null);
                d.Run(14);
                var rig = d.Rig;
                rig.Frame(double.NaN, double.NaN, afterSeconds: 0.01);
                d.Run(30);
                if (rig.State.HasPin && d.PinError < 2.5) good++;
            }
            Assert.GreaterOrEqual(good, 5, "a single frame that was not a number spoiled the line-up");
        }

        [TestCase(2)]
        [TestCase(30)]
        [TestCase(120)]
        public void AnyFrameRateLinesUp(int hz)
        {
            var good = 0;
            for (ulong seed = 0; seed < 6; seed++)
            {
                var d = Start(seed, null, hz);
                d.Run(35);
                if (d.Rig.State.HasPin && d.PinError < 2.5) good++;
            }
            Assert.GreaterOrEqual(good, 5, $"{hz} Hz");
        }

        [Test]
        public void ACameraThatStopsAndComesBackKeepsNoPinFromBefore()
        {
            var rig = ArFinderRig.WithAPin(out _);
            rig.Session.Camera(ArCamera.Starting);
            Assert.AreEqual(ArFinderStatus.Starting, rig.State.Status);
            rig.Clock.Seconds += 3;
            rig.Session.Camera(ArCamera.Running);
            // Not one pose has come since the camera came back: whatever is shown must not be measured from an old pose.
            Assert.IsFalse(rig.State.HasPin, "a pin measured from a pose from before the camera stopped");
        }

        [Test]
        public void AMapReplacedWhileNoFramesCameVoidsTheLineUp()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            // Nothing for a minute (the app was away) and then frames again, 5 m from where the last one was.
            rig.Frame(here.X + 5, here.Z, afterSeconds: 60);
            Assert.IsFalse(rig.State.HasPin, "a minute with no frames and a 5 m move did not void the line-up");
        }
    }
}
