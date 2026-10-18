using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class BeaconDistanceTests
    {
        [Test]
        public void TheOneMetreSignalMeansOneMetre()
        {
            Assert.AreEqual(1f, BeaconDistance.Estimate(-64).Value, 0.001f);
        }

        [Test]
        public void MatchesWhatBeaconOneMeasured()
        {
            // Beacon #1 read about -37 dBm with the phone 10 cm away.
            Assert.Less(BeaconDistance.Estimate(-37).Value, 0.2f);
            // The tape-measure session of 18 October: average signal at each real distance.
            Assert.AreEqual(0.5f, BeaconDistance.Estimate(-53.5).Value, 0.15f);
            Assert.AreEqual(1f, BeaconDistance.Estimate(-66).Value, 0.25f);
            Assert.AreEqual(2f, BeaconDistance.Estimate(-72).Value, 0.3f);
            Assert.AreEqual(3f, BeaconDistance.Estimate(-78.5).Value, 0.5f);
            Assert.AreEqual(5f, BeaconDistance.Estimate(-82).Value, 0.8f);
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
