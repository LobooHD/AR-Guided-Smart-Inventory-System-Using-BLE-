using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Ar;
using GP.Core.Domain;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>Documents late, twice, out of order, cached, missing, wrong.</summary>
    public class ArFinderNetworkTests
    {
        private static ArFinderDriver Walk(ulong seed, Func<PhoneTrack, double, IEnumerable<(double, bool)>> network, double seconds = 40,
            Func<double, CamFrame> camera = null)
        {
            var sim = ArFinderRig.AroundTheRoom(seed);
            var rig = new ArFinderRig();
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            var d = new ArFinderDriver(rig, sim) { Network = network, Camera = camera };
            d.Run(seconds);
            return d;
        }

        private static IEnumerable<(double, bool)> Once(double delay) { yield return (delay, false); }

        [TestCase(1.0)]
        [TestCase(2.0)]
        [TestCase(3.0)]
        public void EveryDocumentLateByTheSameStillGivesAPinNearTheTool(double delay)
        {
            // A lag that never changes can't be told from the two clocks' offset, so it costs
            // walking pace times the lag; past a few seconds the circle no longer covers it.
            for (ulong seed = 0; seed < 8; seed++)
            {
                var d = Walk(seed, (t, at) => Once(delay));
                Assert.IsTrue(d.Rig.State.HasPin, $"seed {seed}");
                Assert.Less(d.PinError, 2.5, $"seed {seed}");
            }
        }

        [Test]
        public void ANetworkThatSlowsAfterAFastStartDoesNotDragTheAnswerLate()
        {
            // The offset is the smallest arrival-minus-sent seen, so fast documents early then slow ones: the answer must not be dragged late.
            var good = 0;
            for (ulong seed = 0; seed < 8; seed++)
            {
                var d = Walk(seed, (t, at) => Once(at < 12 ? 0 : 2.5));
                if (d.Rig.State.HasPin && d.PinError < 2.5) good++;
            }
            Assert.GreaterOrEqual(good, 7);
        }

        [Test]
        public void DocumentsLateByDifferentAmountsAndOutOfOrderStillLineUp()
        {
            var rng = new Rng(77);
            var good = 0;
            for (ulong seed = 0; seed < 10; seed++)
            {
                var d = Walk(seed, (t, at) => Once(rng.Range(0, 5)), 45);
                if (d.Rig.State.HasPin && d.PinError < 2.5) good++;
            }
            Assert.GreaterOrEqual(good, 8);
        }

        [Test]
        public void ADocumentSeenAgainDoesNotMoveThePin()
        {
            for (ulong seed = 0; seed < 4; seed++)
            {
                var plain = Walk(seed, (t, at) => Once(0));
                var twice = Walk(seed, (t, at) => new[] { (0.0, false), (1.0, false), (4.0, false) });
                Assert.IsTrue(plain.Rig.State.HasPin);
                Assert.IsTrue(twice.Rig.State.HasPin, $"seed {seed}");
                Assert.AreEqual(plain.Rig.State.Pin.X, twice.Rig.State.Pin.X, 0.15, $"seed {seed}: a document seen again moved the pin");
                Assert.AreEqual(plain.Rig.State.Pin.Z, twice.Rig.State.Pin.Z, 0.15, $"seed {seed}");
            }
        }

        [Test]
        public void YesterdaysDocumentFromTheCacheIsNotAnArrival()
        {
            var sim = ArFinderRig.AroundTheRoom(3);
            var rig = new ArFinderRig();
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            var d = new ArFinderDriver(rig, sim);
            // Yesterday's document (another run, other clock) comes out of the cache first, and again between the live ones.
            var old = new PhoneTrack(new[] { new TrackFit(5.0e6, 0.2, 0.2, 0.6), new TrackFit(5.001e6, 3.5, 6.0, 0.6) }, 5.001e6, "yesterday", 4000, true);
            d.Deliver(old, true);
            d.Network = (t, at) => at > 9 && at < 11 ? new[] { (0.0, false), (0.2, true) } : Once(0);
            d.Run(40);
            Assert.IsTrue(rig.State.HasPin);
            Assert.Less(d.PinError, 2.5);
            Assert.AreEqual(0, rig.TraceLines("D,", "yesterday"));
        }

        [Test]
        public void ThePinStaysWhileTheTrackIsSilentForTenSeconds()
        {
            var sim = ArFinderRig.AroundTheRoom(2);
            var rig = new ArFinderRig();
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            var d = new ArFinderDriver(rig, sim) { Network = (t, at) => at >= 20 && at < 30 ? new (double, bool)[0] : Once(0) };
            var pinThroughTheGap = true;
            var sawPin = false;
            d.Run(45, s =>
            {
                if (s >= 18 && s < 30 && rig.State.HasPin) sawPin = true;
                if (s >= 22 && s <= 29 && sawPin && !rig.State.HasPin) pinThroughTheGap = false;
            });
            Assert.IsTrue(pinThroughTheGap, "a pin that was up vanished while the track was silent");
            Assert.IsTrue(rig.State.HasPin);
            Assert.Less(d.PinError, 2.5);
        }

        [Test]
        public void ATrackThatNeverComesGivesNoPinAndSaysSo()
        {
            var d = Walk(1, (t, at) => new (double, bool)[0], 30);
            Assert.IsFalse(d.Rig.State.HasPin);
            Assert.AreEqual(ArFinderIssue.WaitingForReceivers, d.Rig.State.Issue);
        }

        [Test]
        public void AToolPlacedLateGetsItsPinAtOnce()
        {
            var sim = ArFinderRig.AroundTheRoom(4);
            var rig = new ArFinderRig();
            var d = new ArFinderDriver(rig, sim);
            d.Run(25);
            Assert.IsFalse(rig.State.HasPin);
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status, "not answered yet: nothing is said about the tool");
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            d.Run(1);
            Assert.IsTrue(rig.State.HasPin, "the walk so far already lines the room up: the pin stands as soon as the tool is placed");
            Assert.Less(d.PinError, 2.5);
        }

        [Test]
        public void TheToolChangingRoomJumpingOrFailingToLoadAndComingBack()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var d = new ArFinderDriver(rig, sim);
            d.Run(1); // the sim carries on from where WithAPin left it
            Assert.IsTrue(rig.State.HasPin);

            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z, room: "store");
            d.Run(1);
            Assert.AreEqual(ArFinderIssue.ToolInOtherRoom, rig.State.Issue);
            Assert.IsFalse(rig.State.HasPin);

            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            d.Run(1);
            Assert.IsTrue(rig.State.HasPin, "back in the room: the pin returns at once");

            // The tool's spot jumps by 3 m: the pin must follow it, not stay behind.
            var before = rig.State.Pin;
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z - 2.9);
            d.Run(1);
            Assert.IsTrue(rig.State.HasPin);
            Assert.AreEqual(2.9, rig.State.Pin.DistanceTo(before), 0.3);

            // An error from the repository takes the pin away (and says why); a new document brings it back.
            rig.Positions.Fail(ArFinderRig.Tool);
            d.Run(1);
            Assert.AreEqual(ArFinderIssue.CannotRead, rig.State.Issue);
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            d.Run(1);
            Assert.IsTrue(rig.State.HasPin);
        }

        [Test]
        public void TheToolGoingStaleWhileTheSearchRuns()
        {
            var now = ArFinderRig.Now;
            var rig = new ArFinderRig();
            var session = new ArFinderSession(rig.Clock, rig.Positions, rig.Nearby, ArFinderRig.Phone, () => now);
            session.Begin(ArFinderRig.Tool, true);
            session.Camera(ArCamera.Running);
            rig.Positions.Send(new ToolPosition(ArFinderRig.Tool, ArFinderRig.Room, 1, 1, 0.8f, 4, ArFinderRig.Now.AddSeconds(-1)));
            session.PushPose(new FloorPoint(0, 0), new FloorPoint(0, 1), true);
            rig.Clock.Seconds += 1;
            session.PushPose(new FloorPoint(0, 0.5), new FloorPoint(0, 1), true);
            Assert.AreNotEqual(ArFinderIssue.ToolStale, session.State.Issue);
            now = now.AddMinutes(5);
            rig.Clock.Seconds += 1;
            session.PushPose(new FloorPoint(0, 1), new FloorPoint(0, 1), true);
            Assert.AreEqual(ArFinderStatus.NoPin, session.State.Status);
            Assert.AreEqual(ArFinderIssue.ToolStale, session.State.Issue);
        }

        [Test]
        public void AnOldCachedPlaceOfThePhoneInAnotherRoomSaysNothingAboutRooms()
        {
            // The phone's own document is hours old (yesterday's visit to the store room) and the receivers have not heard
            // the phone since: nothing is known about which room the phone is in now.
            var rig = new ArFinderRig();
            rig.Frame(0, 0);
            rig.PlaceTool(2, 2);
            rig.Positions.Send(new ToolPosition(ArFinderRig.Phone, "store", 1, 1, 0.6f, 4, ArFinderRig.Now.AddHours(-3)), fromCache: true);
            rig.Frame(0, 0.3);
            Assert.AreNotEqual(ArFinderIssue.ToolInOtherRoom, rig.State.Issue, "a 3 hour old place of the phone said the tool is in another room");
        }

        [Test]
        public void APhoneThatCannotBroadcastIsToldSoHoweverLongItWalks()
        {
            var sim = ArFinderRig.AroundTheRoom(1);
            var rig = new ArFinderRig(phoneCanBroadcast: false);
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            var d = new ArFinderDriver(rig, sim) { Network = (t, at) => new (double, bool)[0] };
            d.Run(40);
            Assert.AreEqual(ArFinderIssue.PhoneCannotBroadcast, rig.State.Issue);
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status);
        }

        [Test]
        public void TheServiceRestartingMidWalkLinesUpAgain()
        {
            // The locating service restarts at 20 s: new run id, its steady clock begins at a different value.
            var sim = ArFinderRig.AroundTheRoom(5);
            var rig = new ArFinderRig();
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            sim.EachSecond = s =>
            {
                if (s >= 20) { sim.Run = "run-2"; sim.LaptopClockStartMs = 1_760_000_000_000 - 500_000 + 1000.0 * (-20); }
            };
            var d = new ArFinderDriver(rig, sim);
            d.Run(50);
            Assert.IsTrue(rig.State.HasPin);
            Assert.Less(d.PinError, 3.0);
        }
    }
}
