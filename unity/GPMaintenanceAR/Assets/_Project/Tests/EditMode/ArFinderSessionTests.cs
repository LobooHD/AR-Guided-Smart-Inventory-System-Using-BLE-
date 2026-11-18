using System;
using GP.Core.Ar;
using GP.Core.Domain;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>What the camera view shows through one search, from the first steps to holding the phone to the tool.</summary>
    public class ArFinderSessionTests
    {
        [Test]
        public void WalkingPutsAPinNearTheToolWithAnHonestCircle()
        {
            var inside = 0;
            const int walks = 12;
            for (ulong seed = 0; seed < walks; seed++)
            {
                var sim = ArFinderRig.AroundTheRoom(seed);
                var rig = new ArFinderRig();
                rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
                rig.Walk(sim, 30);
                var state = rig.State;
                Assert.IsTrue(state.HasPin, $"seed {seed}");
                Assert.That(state.Status, Is.EqualTo(ArFinderStatus.Guiding).Or.EqualTo(ArFinderStatus.Close), $"seed {seed}");
                var off = state.Pin.DistanceTo(sim.Truth.ToSession(ArFinderRig.ToolSpot));
                Assert.Less(off, 2.5, $"seed {seed}");
                Assert.GreaterOrEqual(state.PinRadiusMetres, ArFinderTuning.ZoneMetres);
                if (off <= state.PinRadiusMetres) inside++;
            }
            // The circle is drawn to hold the tool: nearly every pin should have it inside.
            Assert.GreaterOrEqual(inside, walks - 1);
        }

        [Test]
        public void StandingStillAsksForAWalkAndNothingElse()
        {
            var rig = new ArFinderRig();
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            rig.Walk(new WalkSimulation(2).From(2.0, 3.0), 30);
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status);
            Assert.AreEqual(ArFinderIssue.Walk, rig.State.Issue);
            Assert.IsFalse(rig.State.HasPin);
        }

        [Test]
        public void TheBarFillsAsTheWalkGoesOn()
        {
            var sim = ArFinderRig.AroundTheRoom();
            var rig = new ArFinderRig();
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            rig.Frame(0, 0);
            Assert.AreEqual(0, rig.State.Progress, 1e-9);
            rig.Walk(sim, 8);
            var early = rig.State.Progress;
            Assert.Greater(early, 0);
            rig.Walk(sim, 22);
            Assert.GreaterOrEqual(rig.State.Progress, early);
            Assert.LessOrEqual(rig.State.Progress, 1.0);
        }

        [Test]
        public void WithNoTrackFromTheReceiversItSaysSoAfterAFewSeconds()
        {
            var rig = new ArFinderRig();
            rig.Frame(0, 0);
            Assert.AreEqual(ArFinderIssue.Walk, rig.State.Issue);
            rig.Frame(0.5, 0, afterSeconds: ArFinderTuning.TrackSilenceSeconds + 0.5);
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status);
            Assert.AreEqual(ArFinderIssue.WaitingForReceivers, rig.State.Issue);
        }

        [Test]
        public void APhoneThatCannotBroadcastIsToldSo()
        {
            var rig = new ArFinderRig(phoneCanBroadcast: false);
            rig.Frame(0, 0);
            Assert.AreEqual(ArFinderIssue.PhoneCannotBroadcast, rig.State.Issue);
        }

        [Test]
        public void HeldAgainstTheToolThePinIsWhereThePhoneIs()
        {
            var rig = new ArFinderRig();
            rig.Frame(1, 1);
            rig.Hear(BeaconProximity.Immediate, -40);
            rig.Frame(1, 1);
            Assert.AreEqual(ArFinderStatus.Found, rig.State.Status);
            // One reading says "reached"; the pin moves only once the reading has held.
            Assert.IsFalse(rig.State.HasPin);
            rig.Touch(1, 1);
            Assert.IsTrue(rig.State.HasPin);
            Assert.AreEqual(0, rig.State.Pin.DistanceTo(new FloorPoint(1, 1)), 1e-9);
            Assert.AreEqual(ToolPin.SmallestRadiusMetres, rig.State.PinRadiusMetres);
            Assert.Greater(rig.State.Signal, 0.5);

            // Stepping away, the pin stays where the tool was touched.
            rig.Hear(BeaconProximity.Near, -70);
            rig.WalkTo(1, -2);
            rig.Frame(1, -2, afterSeconds: 1);
            Assert.AreEqual(ArFinderStatus.Guiding, rig.State.Status);
            Assert.AreEqual(3, rig.State.DistanceMetres.Value, 1e-9);
            Assert.AreEqual(0, rig.State.BearingDegrees.Value, 1e-9);
        }

        [TestCase(0, 1, -2, 0, 90)] // facing +Z, standing left of the pin: it is to the right
        [TestCase(0, 1, 2, 0, -90)]
        [TestCase(1, 0, 0, 2, 90)] // facing +X, pin towards -Z: to the right
        [TestCase(0, -1, 0, -3, 180)]
        public void TheBearingIsPositiveToTheRight(double facingX, double facingZ, double x, double z, double expected)
        {
            var rig = new ArFinderRig();
            rig.Touch(0, 0);
            rig.Hear(BeaconProximity.Near);
            rig.WalkTo(x, z, facingX, facingZ);
            rig.Frame(x, z, afterSeconds: 4, facingX: facingX, facingZ: facingZ);
            Assert.AreEqual(expected, Math.Abs(expected) == 180 ? Math.Abs(rig.State.BearingDegrees.Value) : rig.State.BearingDegrees.Value, 1e-6);
        }

        [Test]
        public void AToolTheReceiversCannotPlaceGetsNoPinAndAReason()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));

            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z, room: "store");
            rig.Positions.Rooms(new RoomPlan("store", "Store room", 0, 3, 0, 3, new RoomReceiver[0]));
            rig.Frame(here.X, here.Z);
            Assert.AreEqual(ArFinderStatus.NoPin, rig.State.Status);
            Assert.AreEqual(ArFinderIssue.ToolInOtherRoom, rig.State.Issue);
            Assert.AreEqual("Store room", rig.State.RoomName);
            Assert.IsFalse(rig.State.HasPin);

            // Unsure is not unplaced: the pin stands, with its circle (ADR 0009).
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z, confidence: 0.1f);
            rig.Frame(here.X, here.Z);
            Assert.IsTrue(rig.State.HasPin);
            Assert.GreaterOrEqual(rig.State.PinRadiusMetres, ArFinderTuning.ZoneMetres);

            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z, ageSeconds: 600);
            rig.Frame(here.X, here.Z);
            Assert.AreEqual(ArFinderIssue.ToolStale, rig.State.Issue);

            rig.Positions.Fail(ArFinderRig.Tool);
            rig.Frame(here.X, here.Z);
            Assert.AreEqual(ArFinderIssue.CannotRead, rig.State.Issue);

            // And back: a good place brings the pin back without a new walk.
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            rig.Frame(here.X, here.Z);
            Assert.IsTrue(rig.State.HasPin);
        }

        [Test]
        public void AToolNeverPlacedSaysSoOnceThatIsKnown()
        {
            var rig = new ArFinderRig();
            rig.Frame(0, 0);
            // Not yet answered: it doesn't claim the tool isn't placed while that is still loading.
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status);
            rig.Positions.Send(null, ArFinderRig.Tool);
            rig.Walk(ArFinderRig.AroundTheRoom(), 30);
            Assert.AreEqual(ArFinderStatus.NoPin, rig.State.Status);
            Assert.AreEqual(ArFinderIssue.ToolNotPlaced, rig.State.Issue);
        }

        [Test]
        public void AToolTheReceiversGrowUnsureOfKeepsItsPinWhereItWas()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            var pin = rig.State.Pin;
            // As in the search of 18 November 19:43, where the confidence sank and stayed under 0.3.
            foreach (var confidence in new[] { 0.31f, 0.25f, 0.15f, 0.2f, 0.31f })
            {
                rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z, confidence);
                rig.Frame(here.X, here.Z);
                Assert.IsTrue(rig.State.HasPin, $"at {confidence}");
                Assert.Less(rig.State.Pin.DistanceTo(pin), 0.01, $"at {confidence}");
            }
        }

        [Test]
        public void AnOldPlaceOfThePhoneInAnotherRoomSaysNothingAboutTheTool()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            // The receivers of the store placed this phone ten minutes ago, and nobody has since.
            rig.Positions.Send(new ToolPosition(ArFinderRig.Phone, "store", 1, 1, 0.6f, 4, ArFinderRig.Now.AddMinutes(-10)));
            rig.Frame(here.X, here.Z);
            Assert.IsTrue(rig.State.HasPin);
            // Placed there just now, it is in the other room.
            rig.Positions.Send(new ToolPosition(ArFinderRig.Phone, "store", 1, 1, 0.6f, 4, ArFinderRig.Now));
            rig.Frame(here.X, here.Z);
            Assert.AreEqual(ArFinderIssue.ToolInOtherRoom, rig.State.Issue);
            // The phone's own cached copy is never news.
            var other = new ArFinderRig();
            other.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            other.Positions.Send(new ToolPosition(ArFinderRig.Phone, "store", 1, 1, 0.6f, 4, ArFinderRig.Now), fromCache: true);
            other.Frame(0, 0);
            Assert.AreEqual(ArFinderIssue.Walk, other.State.Issue);
        }
    }
}
