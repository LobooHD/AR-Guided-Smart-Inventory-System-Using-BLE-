using System;
using GP.Core.Ar;
using GP.Core.Domain;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>The camera view when the camera, its path or the documents misbehave, and when the search ends.</summary>
    public class ArFinderCameraTests
    {
        [TestCase(ArCamera.Starting, ArFinderStatus.Starting)]
        [TestCase(ArCamera.NotAllowed, ArFinderStatus.NeedsCamera)]
        [TestCase(ArCamera.Unavailable, ArFinderStatus.Unavailable)]
        public void UntilTheCameraRunsItSaysWhy(ArCamera camera, ArFinderStatus expected)
        {
            var rig = new ArFinderRig(cameraRunning: false);
            rig.Session.Camera(camera);
            Assert.AreEqual(expected, rig.State.Status);
            // Frames from a camera that isn't running count for nothing.
            rig.Frame(0, 0);
            Assert.AreEqual(expected, rig.State.Status);
        }

        [Test]
        public void ARunningCameraThatHasNotFoundItsPlaceYetIsStillStarting()
        {
            var rig = new ArFinderRig();
            rig.Frame(0, 0, tracking: false);
            Assert.AreEqual(ArFinderStatus.Starting, rig.State.Status);
            rig.Frame(0, 0);
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status);
        }

        [Test]
        public void ADocumentFromThePhonesCacheOrSeenBeforeIsNotAnArrival()
        {
            var rig = new ArFinderRig();
            var track = new PhoneTrack(new[] { new TrackFit(1000, 1, 1, 0.6) }, 1000, "r", 4000, true);
            var document = new ToolPosition(ArFinderRig.Phone, ArFinderRig.Room, 1, 1, 0.6f, 4, ArFinderRig.Now, track);
            rig.Positions.Send(document, fromCache: true);
            Assert.That(rig.Trace.ToString(), Does.Not.Contain("\nD,"));
            rig.Positions.Send(document);
            rig.Positions.Send(document);
            Assert.AreEqual(1, rig.TraceLines("D,"));
        }

        [Test]
        public void ACameraThatComesBackSomewhereElseStartsTheLineUpAgain()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            rig.Frame(here.X + 5, here.Z);
            Assert.IsFalse(rig.State.HasPin);
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status);
            Assert.AreEqual(1, rig.TraceLines("E,", "jump"));
            Assert.AreEqual(1, rig.TraceLines("E,", "forget"));
        }

        [Test]
        public void ABlinkOfTheCameraKeepsThePinALongerLossDoesNot()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            // One lost frame is not worth a word: the view would only blink.
            rig.Frame(here.X, here.Z, tracking: false);
            Assert.IsTrue(rig.State.HasPin);
            // Lost for longer, the camera doesn't know where it is, and nothing is drawn in its view.
            rig.Frame(here.X, here.Z, afterSeconds: ArFinderTuning.LossShownAfterSeconds + 0.1, tracking: false);
            Assert.IsFalse(rig.State.HasPin);
            Assert.AreEqual(ArFinderIssue.CameraLost, rig.State.Issue);
            rig.Frame(here.X + 0.1, here.Z, afterSeconds: 0.3);
            Assert.IsTrue(rig.State.HasPin, "back within a second, where it left: the same path");

            rig.Frame(here.X, here.Z, tracking: false);
            rig.Frame(here.X, here.Z, afterSeconds: ArFinderTuning.BriefLossSeconds + 0.5, tracking: false);
            rig.Frame(here.X, here.Z);
            Assert.IsFalse(rig.State.HasPin, "gone for longer: a new path");
            Assert.AreEqual(ArFinderIssue.Walk, rig.State.Issue);
        }

        [Test]
        public void AStallThatSwallowsTheWholeLossStillStartsTheLineUpAgain()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            rig.Frame(here.X, here.Z, tracking: false);
            // No frame at all for two seconds, and the next one tracks again, a step and a half off.
            rig.Frame(here.X + 1.5, here.Z, afterSeconds: 2);
            Assert.IsFalse(rig.State.HasPin);
            Assert.AreEqual(ArFinderIssue.Walk, rig.State.Issue);
        }

        [Test]
        public void HeldAgainstTheToolTheCoveredLensDoesNotUndoTheLineUp()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            rig.Hear(BeaconProximity.Immediate, -40);
            rig.Frame(here.X, here.Z);
            // Five seconds with the lens against the tool.
            for (var i = 0; i < 25; i++) rig.Frame(here.X, here.Z, tracking: false);
            Assert.AreEqual(ArFinderStatus.Found, rig.State.Status);
            Assert.AreEqual(0, rig.TraceLines("E,", "forget"));

            // Lifted off and a step back: the pin is where the tool was touched.
            rig.Hear(BeaconProximity.Close, -55);
            rig.Frame(here.X, here.Z - 0.6, afterSeconds: 0.5);
            Assert.IsTrue(rig.State.HasPin);
            Assert.AreEqual(0.6, rig.State.DistanceMetres.Value, 1e-6);
        }

        [Test]
        public void ACameraFindingItsPlaceAgainStartsTheLineUpAgainAtOnce()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            rig.Frame(here.X, here.Z, tracking: false, relocalizing: true);
            rig.Frame(here.X, here.Z);
            Assert.IsFalse(rig.State.HasPin);
        }

        [Test]
        public void AMovedMapStartsTheLineUpAgain()
        {
            var rig = ArFinderRig.WithAPin(out _);
            rig.Session.MapMoved();
            Assert.IsFalse(rig.State.HasPin);
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status);
        }

        [Test]
        public void EndingStopsEveryWatchAndForgetsTheSearch()
        {
            var rig = ArFinderRig.WithAPin(out _);
            Assert.AreEqual(3, rig.Positions.Watching);
            rig.Session.End();
            rig.Session.End();
            Assert.AreEqual(0, rig.Positions.Watching);
            Assert.AreSame(ArFinderState.Off, rig.State);
            rig.Frame(0, 0);
            rig.Session.MapMoved();
            rig.Session.Camera(ArCamera.Running);
            Assert.AreSame(ArFinderState.Off, rig.State);

            // A new search starts from nothing: no pin left over from the last one.
            rig.Session.Begin(ArFinderRig.Tool, true);
            rig.Session.Camera(ArCamera.Running);
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            rig.Frame(0, 0);
            Assert.IsFalse(rig.State.HasPin);
        }
    }
}
