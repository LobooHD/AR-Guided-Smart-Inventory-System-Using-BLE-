using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class EquipmentSearchTests
    {
        private static readonly Equipment Wrench = new Equipment(
            "eq-1", "Pipe Wrench 24in", "Hand tool", "PW-24-001", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", "loc",
            EquipmentStatus.Issued, EquipmentCondition.Good, "u1", "Employee One", "u1", "Employee One", null);

        [TestCase("")]
        [TestCase("   ")]
        [TestCase(null)]
        public void EmptySearchShowsEverything(string term)
        {
            Assert.IsTrue(EquipmentSearch.Matches(Wrench, term));
        }

        [TestCase("wrench")]
        [TestCase("PIPE 24")]
        [TestCase("hand tool")]
        [TestCase("pw-24")]
        [TestCase("employee one")]
        public void FindsByNameCategorySerialOrHolder(string term)
        {
            Assert.IsTrue(EquipmentSearch.Matches(Wrench, term));
        }

        [TestCase("eq-1")]
        [TestCase(":1:1")]
        [TestCase("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1")]
        public void FindsByIdOrByBeaconWithAColon(string term)
        {
            Assert.IsTrue(EquipmentSearch.Matches(Wrench, term));
        }

        [TestCase("9dd3")]
        [TestCase("4F61")]
        public void PlainWordsDontMatchTheSharedBeaconUuid(string term)
        {
            Assert.IsFalse(EquipmentSearch.Matches(Wrench, term));
        }

        [TestCase("hammer")]
        [TestCase("wrench hammer")]
        public void EveryWordHasToMatch(string term)
        {
            Assert.IsFalse(EquipmentSearch.Matches(Wrench, term));
        }

        [Test]
        public void NoToolNeverMatches()
        {
            Assert.IsFalse(EquipmentSearch.Matches(null, "wrench"));
        }
    }
}
