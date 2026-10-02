using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class TagIdTests
    {
        [TestCase("04:a1:b2:c3:d4:e5:80", "04A1B2C3D4E580")]
        [TestCase("04-A1-B2-C3", "04A1B2C3")]
        [TestCase("04a1b2c3d4e580", "04A1B2C3D4E580")]
        public void NormalizesCommonFormats(string raw, string expected)
        {
            Assert.IsTrue(TagId.TryNormalize(raw, out var normalized));
            Assert.AreEqual(expected, normalized);
        }

        [TestCase(null)]
        [TestCase("")]
        [TestCase("04A1")]                       // too short
        [TestCase("04A1B2C3D4E5F60718293A4B")]   // too long
        [TestCase("04A1B2C3D4E58")]              // odd length
        [TestCase("04A1B2C3'; DROP")]            // not hex
        public void RejectsAnythingElse(string raw)
        {
            Assert.IsFalse(TagId.TryNormalize(raw, out _));
        }
    }
}
