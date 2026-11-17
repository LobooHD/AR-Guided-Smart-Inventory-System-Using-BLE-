using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class BeaconIdTests
    {
        private const string Uuid = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C";

        [TestCase(Uuid + ":1:1", Uuid + ":1:1")]
        [TestCase("9dd3c467-8a71-4f61-9cce-b5f011aca86c:1:3", Uuid + ":1:3")]
        [TestCase("9DD3C4678A714F619CCEB5F011ACA86C:0001:0005", Uuid + ":1:5")]
        [TestCase(" " + Uuid + ":0:65535 ", Uuid + ":0:65535")]
        public void WritesEveryAcceptedSpellingTheSameWay(string raw, string expected)
        {
            Assert.IsTrue(BeaconId.TryNormalize(raw, out var normalized));
            Assert.AreEqual(expected, normalized);
        }

        [TestCase(null)]
        [TestCase("")]
        [TestCase(Uuid)]
        [TestCase(Uuid + ":1")]
        [TestCase(Uuid + ":1:1:1")]
        [TestCase(Uuid + ":1:65536")]
        [TestCase(Uuid + ":-1:1")]
        [TestCase(Uuid + ":+1:1")]
        [TestCase(Uuid + ": 1:1")]
        [TestCase(Uuid + "::1")]
        [TestCase("9DD3C467:1:1")]
        [TestCase("ZZD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1")]
        [TestCase("06:05:04:03:02:01")]
        public void RefusesAnythingElse(string raw)
        {
            Assert.IsFalse(BeaconId.TryNormalize(raw, out var normalized));
            Assert.IsNull(normalized);
        }

        [Test]
        public void ThePhoneIsMajorTwoWithItsOwnMinor()
        {
            Assert.AreEqual(BeaconId.ProjectUuid + ":2:772", BeaconId.ForPhone(772));
            Assert.AreEqual(BeaconId.ProjectUuid + ":2:65535", BeaconId.ForPhone(65535));
            Assert.IsTrue(BeaconId.TryNormalize(BeaconId.ForPhone(1), out var normalized));
            Assert.AreEqual(BeaconId.ForPhone(1), normalized);
        }

        [TestCase(-1)]
        [TestCase(65536)]
        public void RefusesAMinorThatDoesNotFitTheFrame(int minor)
        {
            Assert.Throws<System.ArgumentOutOfRangeException>(() => BeaconId.ForPhone(minor));
        }

        [TestCase(Uuid + ":1:1", true)]
        [TestCase(Uuid + ":1:65535", true)]
        [TestCase(Uuid + ":2:9169", false)]   // a phone
        [TestCase(Uuid + ":3:4", false)]      // a receiver board
        [TestCase(Uuid + ":38:1", false)]     // a channel set before BeaconTwins folds it into its tool
        [TestCase(null, false)]
        [TestCase("", false)]
        [TestCase(Uuid + ":1", false)]
        public void OnlyAToolsOwnIdIsATool(string id, bool expected)
        {
            Assert.AreEqual(expected, BeaconId.IsTool(id));
        }

        [Test]
        public void AChannelSetIsAToolOnceFoldedIntoIt()
        {
            Assert.IsTrue(BeaconId.IsTool(BeaconId.ToolOf(Uuid + ":39:2")));
        }
    }
}
