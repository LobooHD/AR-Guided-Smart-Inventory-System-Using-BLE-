using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class BeaconDistanceTests
    {
        [Test]
        public void TheOneMetreSignalMeansOneMetre()
        {
            Assert.AreEqual(1f, BeaconDistance.Estimate(-59).Value, 0.001f);
        }

        [Test]
        public void MatchesWhatBeaconOneMeasured()
        {
            // Beacon #1 read about -37 dBm with the phone 10 cm away.
            Assert.Less(BeaconDistance.Estimate(-37).Value, 0.2f);
            // A weaker signal is further away, and the model grows quickly.
            Assert.AreEqual(6.9f, BeaconDistance.Estimate(-80).Value, 0.1f);
        }

        [Test]
        public void StaysWithinARangeThatMakesSense()
        {
            Assert.AreEqual(0.1f, BeaconDistance.Estimate(-10).Value, 0.001f);
            Assert.AreEqual(30f, BeaconDistance.Estimate(-120).Value, 0.001f);
        }

        [Test]
        public void HasNoAnswerWithoutAReading()
        {
            Assert.IsNull(BeaconDistance.Estimate(0));
            Assert.IsNull(BeaconDistance.Estimate(5));
            Assert.IsNull(BeaconDistance.Estimate(-60, pathLossExponent: 0));
        }
    }
}
