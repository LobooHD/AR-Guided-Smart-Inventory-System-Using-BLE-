using System;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class BeaconSweepTests
    {
        // The signal a phone reads facing `heading` when the beacon is at `beaconHeading`:
        // strongest facing it, about 8 dB weaker with the body in between.
        private static float Rssi(float heading, float beaconHeading, float noise = 0f) =>
            (float)(-75 + 4 * Math.Cos((heading - beaconHeading) * Math.PI / 180)) + noise;

        private static BeaconSweep Turn(float beaconHeading, float fromDegrees = 0, float toDegrees = 360, float step = 15,
            Func<int, float> noise = null)
        {
            var sweep = new BeaconSweep();
            var i = 0;
            for (var h = fromDegrees; h < toDegrees; h += step, i++)
                sweep.Add(h, Rssi(h, beaconHeading, noise?.Invoke(i) ?? 0f), i);
            return sweep;
        }

        private static float AngleBetween(float a, float b)
        {
            var d = Math.Abs(a - b) % 360;
            return d > 180 ? 360 - d : d;
        }

        [TestCase(0f)]
        [TestCase(100f)]
        [TestCase(250f)]
        public void PointsAtTheBeaconAfterAFullTurn(float beaconHeading)
        {
            var result = Turn(beaconHeading).Result(24).Value;
            Assert.Less(AngleBetween(result.HeadingDegrees, beaconHeading), 3);
            Assert.AreEqual(4f, result.AmplitudeDb, 0.2f);
        }

        [Test]
        public void KnowsHowStrongTheSignalWasDuringTheTurn()
        {
            var result = Turn(100f).Result(24).Value;
            Assert.AreEqual(-75f, result.MeanRssi, 0.2f);
            Assert.IsTrue(result.IsTrusted);
        }

        [Test]
        public void DoesNotTrustATurnFarFromTheBeacon()
        {
            var sweep = new BeaconSweep();
            var i = 0;
            for (var h = 0f; h < 360; h += 15, i++) sweep.Add(h, Rssi(h, 100f) - 13, i);
            Assert.IsFalse(sweep.Result(24).Value.IsTrusted);
        }

        [Test]
        public void StillCloseWhenEachReadingWobbles()
        {
            var result = Turn(100f, noise: i => i % 2 == 0 ? 2f : -2f).Result(24).Value;
            Assert.Less(AngleBetween(result.HeadingDegrees, 100f), 25);
        }

        [Test]
        public void WaitsUntilMostOfTheCircleIsCovered()
        {
            var half = Turn(100f, toDegrees: 180);
            Assert.Less(half.Coverage(24), 270);
            Assert.IsNull(half.Result(24));
            // Three quarters of the way round is enough.
            Assert.IsNotNull(Turn(100f, toDegrees: 285).Result(24));
        }

        [Test]
        public void DoesNotPointWhenTheSignalIsTheSameAllRound()
        {
            var sweep = new BeaconSweep();
            for (var i = 0; i < 24; i++) sweep.Add(i * 15, -75, i);
            Assert.IsNull(sweep.Result(24));
        }

        [Test]
        public void DoesNotPointAtNoise()
        {
            var sweep = new BeaconSweep();
            var random = new Random(7);
            for (var i = 0; i < 24; i++) sweep.Add(i * 15, -75 + (float)(random.NextDouble() * 6 - 3), i);
            Assert.IsNull(sweep.Result(24));
        }

        [Test]
        public void ForgetsAnOldTurn()
        {
            var sweep = Turn(100f);
            Assert.IsNotNull(sweep.Result(24));
            Assert.IsNull(sweep.Result(1000));
            Assert.AreEqual(0, sweep.SampleCount);
        }

        [Test]
        public void HandlesHeadingsPastAFullCircle()
        {
            var result = Turn(30f, fromDegrees: -180, toDegrees: 180).Result(24).Value;
            Assert.Less(AngleBetween(result.HeadingDegrees, 30f), 3);
        }

        [Test]
        public void RefusesReadingsThatCannotBeReal()
        {
            var sweep = new BeaconSweep();
            Assert.IsFalse(sweep.Add(float.NaN, -70, 0));
            Assert.IsFalse(sweep.Add(10, 0, 0));
            Assert.AreEqual(0, sweep.SampleCount);
        }
    }
}
