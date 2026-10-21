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
                Assert.IsFalse(check.IsWrongWay(0, step * 0.5f, -80 + step, step));
        }

        [Test]
        public void ASignalStayingMuchWeakerAfterAFewStepsIsTheWrongWay()
        {
            // The second turn of the 9 October walk: -77 at the start, then -85 and lower two metres on.
            var check = new BeaconWalkCheck();
            check.Start(0, 0, -77);
            Assert.IsFalse(check.IsWrongWay(0, 0.5f, -72, 1));
            Assert.IsFalse(check.IsWrongWay(0, 1.2f, -76, 2));
            Assert.IsFalse(check.IsWrongWay(0, 2.1f, -85, 3));
            Assert.IsFalse(check.IsWrongWay(0, 2.5f, -86, 5));
            Assert.IsTrue(check.IsWrongWay(0, 2.9f, -86, 6.5));
        }

        [Test]
        public void AShortDipOnTheRightWayIsNotTheWrongWay()
        {
            // 21 October: a 2 s dip of 8 dB while walking straight at the beacon gave a false alarm.
            var check = new BeaconWalkCheck();
            check.Start(0, 0, -63);
            Assert.IsFalse(check.IsWrongWay(0, 2.2f, -71, 4));
            Assert.IsFalse(check.IsWrongWay(0, 2.7f, -72, 5.5));
            Assert.IsFalse(check.IsWrongWay(0, 3.1f, -62, 6.5));
            // The clock restarts after the signal recovered.
            Assert.IsFalse(check.IsWrongWay(0, 3.5f, -72, 8));
            Assert.IsFalse(check.IsWrongWay(0, 3.8f, -72, 10.5));
        }

        [Test]
        public void ASmallDipJustBeforeTheBeaconIsNotTheWrongWay()
        {
            // The last turn of the 9 October walk dipped 7 dB a step before reaching the beacon.
            var check = new BeaconWalkCheck();
            check.Start(0, 0, -79);
            Assert.IsFalse(check.IsWrongWay(0, 1f, -62, 1));
            Assert.IsFalse(check.IsWrongWay(0, 2.5f, -69, 2));
            Assert.IsFalse(check.IsWrongWay(0, 3f, -69, 6));
        }

        [Test]
        public void WaitsForAFewStepsBeforeJudging()
        {
            var check = new BeaconWalkCheck();
            check.Start(0, 0, -70);
            Assert.IsFalse(check.IsWrongWay(0.5f, 0.5f, -85, 1));
            Assert.IsFalse(check.IsWrongWay(0.5f, 0.5f, -85, 10));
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
            Assert.IsFalse(check.IsWrongWay(5, 5, -95, 1));
            check.Start(0, 0, -70);
            Assert.IsFalse(check.IsWrongWay(5, 5, 0, 2));
            check.Reset();
            Assert.IsFalse(check.IsWrongWay(5, 5, -95, 10));
        }
    }
}
