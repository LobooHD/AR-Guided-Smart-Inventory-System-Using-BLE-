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
        public void TheMeterFillsAsTheSignalGetsStronger()
        {
            Assert.AreEqual(0f, BeaconDistance.Strength(-100));
            Assert.AreEqual(0f, BeaconDistance.Strength(-95));
            Assert.AreEqual(0.5f, BeaconDistance.Strength(-67), 0.02f);
            Assert.AreEqual(1f, BeaconDistance.Strength(-40));
            Assert.AreEqual(1f, BeaconDistance.Strength(-30));
            Assert.Less(BeaconDistance.Strength(-80), BeaconDistance.Strength(-70));
        }

        [Test]
        public void AnEmptyReadingLeavesTheMeterEmpty()
        {
            Assert.AreEqual(0f, BeaconDistance.Strength(0));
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
