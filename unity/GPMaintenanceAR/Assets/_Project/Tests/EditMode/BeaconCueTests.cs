using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class BeaconCueTests
    {
        [TestCase("FAR", BeaconProximity.Far)]
        [TestCase("NEAR", BeaconProximity.Near)]
        [TestCase("CLOSE", BeaconProximity.Close)]
        [TestCase("IMMEDIATE", BeaconProximity.Immediate)]
        [TestCase("", BeaconProximity.Unknown)]
        [TestCase("nonsense", BeaconProximity.Unknown)]
        public void ReadsThePluginsWords(string text, BeaconProximity expected)
        {
            Assert.AreEqual(expected, BeaconCue.Parse(text));
        }
    }
}
