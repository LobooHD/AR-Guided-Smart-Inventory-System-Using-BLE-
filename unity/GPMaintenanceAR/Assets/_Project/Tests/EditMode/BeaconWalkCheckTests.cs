using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class BeaconWalkCheckTests
    {
        [Test]
        public void ASignalGettingStrongerIsTheRightWay()
        {
            var check = new BeaconWalkCheck();
            check.Start(0, 0, -80);
            for (var step = 1; step <= 10; step++)
                Assert.IsFalse(check.IsWrongWay(0, step * 0.5f, -80 + step));
        }

        [Test]
        public void ASignalGettingMuchWeakerAfterAFewStepsIsTheWrongWay()
        {
            // The second turn of the 9 October walk: -72 at best, then -83 two metres on.
            var check = new BeaconWalkCheck();
            check.Start(0, 0, -77);
            Assert.IsFalse(check.IsWrongWay(0, 0.5f, -72));
            Assert.IsFalse(check.IsWrongWay(0, 1.2f, -76));
            Assert.IsTrue(check.IsWrongWay(0, 2.1f, -83));
        }

        [Test]
        public void ASmallDipJustBeforeTheBeaconIsNotTheWrongWay()
        {
            // The last turn of the same walk dipped 7 dB a step before reaching the beacon.
            var check = new BeaconWalkCheck();
            check.Start(0, 0, -79);
            Assert.IsFalse(check.IsWrongWay(0, 1f, -62));
            Assert.IsFalse(check.IsWrongWay(0, 2.5f, -69));
        }

        [Test]
        public void WaitsForAFewStepsBeforeJudging()
        {
            var check = new BeaconWalkCheck();
            check.Start(0, 0, -70);
            Assert.IsFalse(check.IsWrongWay(0.5f, 0.5f, -85));
        }

        [TestCase(-80, 4f)]
        [TestCase(-66, 4f)]
        [TestCase(-65, 2.5f)]
        [TestCase(-56, 2.5f)]
        [TestCase(-55, 1f)]
        [TestCase(-40, 1f)]
        public void AsksForANewTurnSoonerTheCloserTheBeacon(int rssi, float metres)
        {
            Assert.AreEqual(metres, BeaconWalkCheck.TurnAgainAfterMetres(rssi));
        }

        [Test]
        public void SaysNothingBeforeStartingOrWithoutAReading()
        {
            var check = new BeaconWalkCheck();
            Assert.IsFalse(check.IsWrongWay(5, 5, -95));
            check.Start(0, 0, -70);
            Assert.IsFalse(check.IsWrongWay(5, 5, 0));
            check.Reset();
            Assert.IsFalse(check.IsWrongWay(5, 5, -95));
        }
    }
}
