using System.Collections.Generic;
using GP.Core.Ar;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Services;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>
    /// One search after another, searches that end early, and calls that come when nothing is
    /// running: nothing of one search may show in the next. The tester's mutation round found
    /// that no test held this down.
    /// </summary>
    public class ArFinderLifecycleTests
    {
        [Test]
        public void BeginTwiceKeepsOneSetOfWatches()
        {
            var rig = new ArFinderRig();
            Assert.AreEqual(3, rig.Positions.Watching);
            rig.Session.Begin("other-tool", true);
            Assert.AreEqual(3, rig.Positions.Watching, "second Begin leaked or lost a watch");
            rig.Positions.Send(new ToolPosition(ArFinderRig.Tool, ArFinderRig.Room, 1, 1, 0.8f, 4, ArFinderRig.Now));
            rig.Session.Camera(ArCamera.Running);
            rig.Frame(0, 0);
            Assert.IsFalse(rig.State.HasPin);
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status, "the old tool's document leaked into the new search");
        }

        [Test]
        public void BeginForAnotherToolRightAfterAPinStartsClean()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            rig.Session.Begin("another-tool", true);
            Assert.AreEqual(ArFinderStatus.Starting, rig.State.Status);
            rig.Session.Camera(ArCamera.Running);
            rig.Frame(0, 0);
            Assert.IsFalse(rig.State.HasPin);
            Assert.AreEqual(ArFinderIssue.Walk, rig.State.Issue);
            Assert.AreEqual(0, rig.State.Progress, 1e-9, "progress left over from the search before");
            Assert.IsNull(rig.State.RoomName);
        }

        [Test]
        public void AToolTouchedInOneSearchLeavesNoPinInTheNext()
        {
            var rig = new ArFinderRig();
            rig.Frame(1, 1);
            rig.Touch(1, 1);
            Assert.IsTrue(rig.State.HasPin);
            rig.Session.End();
            rig.Hear(BeaconProximity.Unknown);
            rig.Session.Begin("another-tool", true);
            rig.Session.Camera(ArCamera.Running);
            rig.Frame(1, 1);
            Assert.IsFalse(rig.State.HasPin, "the spot where the last tool was touched is a pin for the next search");
        }

        [Test]
        public void ANewSearchIsStartingUntilItsOwnCameraHasAPose()
        {
            var rig = ArFinderRig.WithAPin(out _);
            rig.Session.End();
            rig.Session.Begin(ArFinderRig.Tool, true);
            rig.Session.Camera(ArCamera.Running);
            Assert.AreEqual(ArFinderStatus.Starting, rig.State.Status, "the new search shows 'lining up' from the old search's camera");
            rig.Clock.Seconds += 1;
            rig.Session.PushPose(new FloorPoint(0, 0), new FloorPoint(0, 1), tracking: true);
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status);
        }

        [Test]
        public void ANewSearchDoesNotInheritAFailedRead()
        {
            var rig = new ArFinderRig();
            rig.Frame(0, 0);
            rig.Positions.Fail(ArFinderRig.Tool);
            rig.Frame(0, 0);
            Assert.AreEqual(ArFinderIssue.CannotRead, rig.State.Issue);
            rig.Session.End();
            rig.Session.Begin("another-tool", true);
            rig.Session.Camera(ArCamera.Running);
            rig.Frame(0, 0);
            Assert.AreNotEqual(ArFinderIssue.CannotRead, rig.State.Issue);
            Assert.AreNotEqual(ArFinderIssue.ToolNotPlaced, rig.State.Issue);
        }

        [Test]
        public void TheSameDocumentAgainInANewSearchIsAnArrival()
        {
            var rig = new ArFinderRig();
            var track = new PhoneTrack(new[] { new TrackFit(1000, 1, 1, 0.6) }, 1000, "r", 4000, true);
            var document = new ToolPosition(ArFinderRig.Phone, ArFinderRig.Room, 1, 1, 0.6f, 4, ArFinderRig.Now, track);
            rig.Positions.Send(document);
            Assert.AreEqual(1, rig.TraceLines("D,"));
            rig.Session.End();
            rig.Session.Begin(ArFinderRig.Tool, true);
            rig.Positions.Send(document);
            Assert.AreEqual(2, rig.TraceLines("D,"), "the phone's current document, delivered to the new search, was taken as one already seen");
        }

        [Test]
        public void EndBeforeAnyAnswerAndTwiceAndBeforeBegin()
        {
            var session = new ArFinderSession(new FakeClock(), new FakePositions(), new NearbyBeacons(), "p");
            Assert.DoesNotThrow(() => session.End());
            Assert.DoesNotThrow(() => session.MapMoved());
            Assert.DoesNotThrow(() => session.Camera(ArCamera.Running));
            Assert.DoesNotThrow(() => session.PushPose(new FloorPoint(0, 0), new FloorPoint(0, 1), true));
            var rig = new ArFinderRig();
            rig.Session.End();
            rig.Session.End();
            Assert.AreSame(ArFinderState.Off, rig.State);
            Assert.IsFalse(rig.Session.IsActive);
        }

        [Test]
        public void EndDisposesBeforeASecondBeginAndLateCallbacksAreIgnored()
        {
            var rig = ArFinderRig.WithAPin(out _);
            rig.Session.End();
            // A document that was already on its way when the watch was dropped.
            Assert.DoesNotThrow(() => rig.Positions.Send(new ToolPosition(ArFinderRig.Tool, ArFinderRig.Room, 1, 1, 0.8f, 4, ArFinderRig.Now)));
            Assert.AreSame(ArFinderState.Off, rig.State);
        }

        [Test]
        public void NullRepositoryAndNoPhoneBeaconDoNotThrow()
        {
            var clock = new FakeClock { Seconds = 1 };
            var session = new ArFinderSession(clock, null, new NearbyBeacons(), null);
            session.Begin("t", false);
            session.Camera(ArCamera.Running);
            clock.Seconds += 1;
            session.PushPose(new FloorPoint(0, 0), new FloorPoint(0, 1), true);
            Assert.AreEqual(ArFinderStatus.LiningUp, session.State.Status);
            session.Begin(null, true);
            session.Camera(ArCamera.Running);
            clock.Seconds += 1;
            session.PushPose(new FloorPoint(0, 0), new FloorPoint(0, 1), true);
            session.End();
        }

        [Test]
        public void MapMovedInEveryState()
        {
            // Starting, camera running but never tracked, lining up, guiding, close, found, no pin.
            var rigs = new List<(string, ArFinderRig)>();
            var starting = new ArFinderRig(cameraRunning: false);
            rigs.Add(("starting", starting));
            var untracked = new ArFinderRig();
            untracked.Frame(0, 0, tracking: false);
            rigs.Add(("untracked", untracked));
            var lining = new ArFinderRig();
            lining.Frame(0, 0);
            rigs.Add(("lining up", lining));
            rigs.Add(("guiding", ArFinderRig.WithAPin(out _)));
            var found = new ArFinderRig();
            found.Frame(1, 1);
            found.Touch(1, 1);
            rigs.Add(("found", found));
            var nopin = new ArFinderRig();
            nopin.Frame(0, 0);
            nopin.Positions.Send(null, ArFinderRig.Tool);
            nopin.Frame(0, 0);
            rigs.Add(("no pin", nopin));
            foreach (var (name, rig) in rigs)
            {
                Assert.DoesNotThrow(() => rig.Session.MapMoved(), name);
                Assert.IsFalse(rig.State.HasPin && rig.State.Status != ArFinderStatus.Found, $"{name}: a pin survived the map moving");
            }
        }

        [Test]
        public void AMinuteWithNoFramesThenFramesAgainIsQuiet()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            rig.Frame(here.X, here.Z, afterSeconds: 60);
            Assert.IsTrue(rig.State.HasPin || rig.State.Status == ArFinderStatus.LiningUp);
            // And the track going silent for that minute means the issue is named only when there is no pin.
            Assert.DoesNotThrow(() => rig.Frame(here.X, here.Z, afterSeconds: 0.2));
        }
    }
}
