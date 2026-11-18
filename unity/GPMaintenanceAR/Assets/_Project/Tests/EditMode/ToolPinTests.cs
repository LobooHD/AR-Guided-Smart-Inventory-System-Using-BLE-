using System;
using GP.Core.Ar;
using GP.Core.Domain;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class ToolPinTests
    {
        private static readonly DateTime Now = new DateTime(2026, 11, 17, 9, 0, 0, DateTimeKind.Utc);

        private static ToolPosition At(string room, float confidence = 0.8f, double ageSeconds = 1) =>
            new ToolPosition("b", room, 1, 1, confidence, 4, Now.AddSeconds(-ageSeconds));

        [Test]
        public void AFreshSurePlaceInThePhonesRoomCarriesAPin()
        {
            Assert.AreEqual(ArFinderIssue.None, ToolPin.Check(At("workshop"), At("workshop"), Now));
            // Without a place for the phone there is nothing to say about rooms.
            Assert.AreEqual(ArFinderIssue.None, ToolPin.Check(At("workshop"), null, Now));
            Assert.AreEqual(ArFinderIssue.None, ToolPin.Check(At("workshop"), At(""), Now));
        }

        [Test]
        public void APlaceTheReceiversAreUnsureOfStillCarriesAPin()
        {
            // The search of 18 November 19:43: 0.15 to 0.25 throughout, the place 0.7 to 0.9 m from the tool.
            Assert.AreEqual(ArFinderIssue.None, ToolPin.Check(At("workshop", 0.15f), At("workshop"), Now));
            Assert.AreEqual(ArFinderIssue.None, ToolPin.Check(At("workshop", 0f), null, Now));
            // And its circle is no smaller for being unsure, here with a line-up 2 m off at the tool.
            Assert.Greater(ToolPin.Radius(2.0, ToolPin.ToolSigma(0.15)), ToolPin.Radius(2.0, ToolPin.ToolSigma(0.8)));
        }

        [Test]
        public void EachReasonForNoPinIsTold()
        {
            Assert.AreEqual(ArFinderIssue.ToolNotPlaced, ToolPin.Check(null, At("workshop"), Now));
            Assert.AreEqual(ArFinderIssue.ToolStale, ToolPin.Check(At("workshop", ageSeconds: 600), At("workshop"), Now));
            Assert.AreEqual(ArFinderIssue.ToolInOtherRoom, ToolPin.Check(At("store"), At("workshop"), Now));
            // An old place in another room is first of all old.
            Assert.AreEqual(ArFinderIssue.ToolStale, ToolPin.Check(At("store", ageSeconds: 600), At("workshop"), Now));
        }

        [Test]
        public void AtExactlyEachLimitTheToolStillCarriesAPin()
        {
            var now = Now;
            ToolPosition Placed(string room, float conf, double age) => new ToolPosition("b", room, 1, 1, conf, 4, now.AddSeconds(-age));
            Assert.AreEqual(ArFinderIssue.None, ToolPin.Check(Placed("w", 0.8f, RoomPositionText.StaleAfter.TotalSeconds), null, now), "exactly the stale age is not yet stale");
            Assert.AreEqual(ArFinderIssue.ToolStale, ToolPin.Check(Placed("w", 0.8f, RoomPositionText.StaleAfter.TotalSeconds + 1), null, now));
            Assert.AreEqual(ArFinderIssue.ToolNotPlaced, ToolPin.Check(null, null, now));
            Assert.AreEqual(ArFinderIssue.ToolStale, ToolPin.Check(new ToolPosition("b", "w", 1, 1, 0.8f, 4, null), null, now), "a place with no time is stale");
            // From the future (clocks): not stale.
            Assert.AreEqual(ArFinderIssue.None, ToolPin.Check(Placed("w", 0.8f, -30), null, now));
            Assert.Greater(ToolPin.Radius(0, 0), 0);
            Assert.AreEqual(ToolPin.LargestRadiusMetres, ToolPin.Radius(double.PositiveInfinity, 1));
        }

        [Test]
        public void ASurerPlaceMakesASmallerCircle()
        {
            Assert.Greater(ToolPin.ToolSigma(RoomPositionText.RoughlyFrom), ToolPin.ToolSigma(0.7));
            Assert.Greater(ToolPin.ToolSigma(0.7), ToolPin.ToolSigma(1.0));
            Assert.AreEqual(ToolPin.ToolSigma(1.0), ToolPin.ToolSigma(5.0));
            Assert.AreEqual(ToolPin.ToolSigma(RoomPositionText.RoughlyFrom), ToolPin.ToolSigma(-1.0));
            Assert.Greater(ToolPin.ToolSigma(1.0), 0);
        }

        [Test]
        public void APinGoesUpOnARougherLineUpFromFurtherAway()
        {
            Assert.AreEqual(ArFinderTuning.PinNearMetres, ToolPin.GoesUpWithin(0));
            Assert.AreEqual(ArFinderTuning.PinNearMetres, ToolPin.GoesUpWithin(1.0));
            Assert.AreEqual(ArFinderTuning.PinShareOfTheWay * 3.0, ToolPin.GoesUpWithin(3.0), 1e-9);
            Assert.AreEqual(ArFinderTuning.PinFromMetres, ToolPin.GoesUpWithin(40));
            // With no place for the camera, nothing says the user is far away.
            Assert.AreEqual(ArFinderTuning.PinNearMetres, ToolPin.GoesUpWithin(double.NaN));

            Assert.IsFalse(ToolPin.Stands(false, 1.3, 1.0));
            Assert.IsTrue(ToolPin.Stands(false, 1.3, 4.0));
            // Three metres away but likely 1.4 m off: the tool may be a step and a half from the user.
            Assert.IsFalse(ToolPin.Stands(false, 1.4, 3.0));
            Assert.IsTrue(ToolPin.Stands(false, 1.4, 4.2 + 1e-9));
            Assert.IsTrue(ToolPin.Stands(false, ArFinderTuning.PinNearMetres, 0), "exactly good enough is good enough");
            Assert.IsFalse(ToolPin.Stands(false, double.PositiveInfinity, 40));
        }

        [Test]
        public void APinThatIsUpStaysHoweverNearTheUserComes()
        {
            Assert.IsTrue(ToolPin.Stands(true, 1.2, 0));
            Assert.IsTrue(ToolPin.Stands(true, ArFinderTuning.PinUntilMetres, 0));
            Assert.IsFalse(ToolPin.Stands(true, ArFinderTuning.PinUntilMetres + 0.01, 40));
        }

        [Test]
        public void TheCircleJoinsBothDoubtsAndStaysWithinItsLimits()
        {
            Assert.AreEqual(2.5, ToolPin.Radius(2.0, 1.5), 1e-9);
            // However sure both say they are, the recorded searches say a pin is good to about two metres.
            Assert.AreEqual(ArFinderTuning.ZoneMetres, ToolPin.Radius(0.3, 1.0));
            Assert.AreEqual(ToolPin.LargestRadiusMetres, ToolPin.Radius(30, 1));
        }
    }
}
