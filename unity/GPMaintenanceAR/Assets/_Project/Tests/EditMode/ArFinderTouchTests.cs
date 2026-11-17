using GP.Core.Ar;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>
    /// The phone's own reading of the tool against the pin: what counts as touching the tool,
    /// what a touch is worth afterwards, and what a jumpy reading may not do.
    /// </summary>
    public class ArFinderTouchTests
    {
        [Test]
        public void OneStrayReadingFromAcrossTheRoomDoesNotMoveThePin()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var at = sim.Truth.ToSession(sim.PositionAt(30));
            var good = rig.State.Pin;
            // A single spike of the radio reading to Immediate while the user is nowhere near the tool.
            rig.Hear(BeaconProximity.Immediate, -45);
            rig.Frame(at.X, at.Z);
            rig.Hear(BeaconProximity.Near, -70);
            rig.Frame(at.X, at.Z);
            Assert.Less(rig.State.Pin.DistanceTo(good), 1.0, "one reading moved the pin to where the phone is, with the smallest circle");
        }

        [Test]
        public void TheMapMovingWhileThePhoneIsHeldToTheToolLeavesNoPinFromTheOldMap()
        {
            var rig = new ArFinderRig();
            rig.Frame(1, 1);
            rig.Touch(1, 1);
            Assert.IsTrue(rig.State.HasPin);
            rig.Session.MapMoved();
            // The user steps back and the camera, on its new map, says it is 10 m from where the old map had it.
            rig.Hear(BeaconProximity.Near);
            rig.Frame(11, 1, afterSeconds: 0.5);
            Assert.IsFalse(rig.State.HasPin, "the pin at the old map's spot survived the map moving");
        }

        [Test]
        public void AReadingThatComesAfterTheLensIsCoveredStillMarksTheTool()
        {
            var rig = new ArFinderRig();
            rig.Frame(1, 1);
            rig.Frame(1, 1, tracking: false);
            // The reading lags the hand: the tool covers the lens first, "immediate" comes after.
            rig.Hear(BeaconProximity.Immediate);
            for (var i = 0; i < 10; i++) rig.Frame(7, 7, tracking: false);
            Assert.IsFalse(rig.State.HasPin, "nothing is drawn while the camera doesn't know where it is");
            rig.Hear(BeaconProximity.Near);
            rig.Frame(1, 1.2);
            Assert.AreEqual(ArFinderStatus.Found, rig.State.Status);
            Assert.IsTrue(rig.State.HasPin);
            Assert.AreEqual(0, rig.State.Pin.DistanceTo(new FloorPoint(1, 1)), 1e-9, "the pin is the last spot the camera saw, not one it reported while dark");
        }

        [Test]
        public void ATouchedToolThatTheReceiversThenPlaceInAnotherRoomIsLetGo()
        {
            var rig = new ArFinderRig();
            rig.PlaceTool(1, 1);
            rig.Frame(1, 1);
            rig.Touch(1, 1);
            rig.Hear(BeaconProximity.Unknown);
            // The tool is picked up and carried off.
            rig.PlaceTool(0, 0, room: "store");
            rig.WalkTo(1, -3);
            rig.Frame(1, -3, afterSeconds: ArFinderTuning.HeldSeconds);
            Assert.IsFalse(rig.State.HasPin, "still a pin where the tool was touched, after the receivers say it is in another room");
        }

        [TestCase(1.5, true)] // the receivers' place wanders this much on its own
        [TestCase(3.5, false)]
        public void ATouchedSpotHoldsUntilTheReceiversPlaceTheToolWellAway(double movedMetres, bool kept)
        {
            var rig = new ArFinderRig();
            rig.PlaceTool(1, 1);
            rig.Frame(1, 1);
            rig.Touch(1, 1);
            rig.Hear(BeaconProximity.Near);
            rig.PlaceTool(1 + movedMetres, 1);
            rig.WalkTo(1, -3);
            rig.Frame(1, -3, afterSeconds: ArFinderTuning.HeldSeconds);
            Assert.AreEqual(kept, rig.State.HasPin);
        }

        [Test]
        public void AReadingFlappingBetweenNearAndCloseDoesNotFlipTheHeadline()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var at = sim.Truth.ToSession(sim.PositionAt(30));
            var changes = 0;
            var last = rig.State.Status;
            for (var i = 0; i < 60; i++)
            {
                rig.Hear(i % 2 == 0 ? BeaconProximity.Near : BeaconProximity.Close, -75 + (i % 2) * 6);
                rig.Frame(at.X, at.Z, afterSeconds: 0.3);
                if (rig.State.Status != last) changes++;
                last = rig.State.Status;
            }
            Assert.LessOrEqual(changes, 4, "the headline flips between 'Close' and the distance with every flap of the reading");
        }

        [Test]
        public void NoFacingMeansNoBearing()
        {
            var rig = new ArFinderRig();
            rig.Touch(0, 0);
            rig.Hear(BeaconProximity.Near);
            rig.WalkTo(0, 3, facingX: 0, facingZ: 0);
            Assert.IsTrue(rig.State.HasPin);
            Assert.IsNull(rig.State.BearingDegrees);
            Assert.IsNull(ArFinderText.SideHint(rig.State));
        }

        [Test]
        public void TheSignalIsOffBeforeTheBeaconIsHeardAndAfterItIsLost()
        {
            var rig = new ArFinderRig();
            rig.Frame(0, 0);
            Assert.IsFalse(rig.State.Heard);
            Assert.AreEqual(0, rig.State.Signal);
            rig.Hear(BeaconProximity.Near, -80);
            rig.Frame(0, 0);
            Assert.IsTrue(rig.State.Heard);
            rig.Hear(BeaconProximity.Unknown, 0);
            rig.Frame(0, 0);
            Assert.IsFalse(rig.State.Heard);
        }

        [Test]
        public void WhileTheCameraIsLostThereIsNoPinButTheSignalStays()
        {
            var rig = ArFinderRig.WithAPin(out _);
            rig.Hear(BeaconProximity.Near, -70);
            rig.Frame(0, 0, tracking: false);
            rig.Frame(0, 0, afterSeconds: ArFinderTuning.LossShownAfterSeconds + 0.1, tracking: false);
            Assert.IsFalse(rig.State.HasPin);
            Assert.IsTrue(rig.State.Heard);
            Assert.Greater(rig.State.Signal, 0);
            Assert.IsNull(rig.State.DistanceMetres);
        }
    }
}
