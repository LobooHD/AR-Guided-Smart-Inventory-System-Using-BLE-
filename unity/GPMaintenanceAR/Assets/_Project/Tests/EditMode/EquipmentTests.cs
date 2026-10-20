using System;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class EquipmentTests
    {
        private const string Beacon = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:3";

        private static Equipment Tool(string beaconId = Beacon, string name = "Pressure Gauge", EquipmentStatus status = EquipmentStatus.Available,
            string holder = null, DateTime? updatedAt = null) =>
            new Equipment("eq-1", name, "Instrument", "PG-1", beaconId, "loc-1", status, EquipmentCondition.Good,
                holder, holder, null, null, updatedAt);

        [TestCase("9dd3c467-8a71-4f61-9cce-b5f011aca86c:1:3")]
        [TestCase("9DD3C4678A714F619CCEB5F011ACA86C:01:003")]
        [TestCase(" 9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:3 ")]
        public void ABeaconIdEditedByHandStillMatchesWhatTheScannerReports(string stored)
        {
            // The scanner always reports the normalized shape; a hand-edited id used to never match it.
            Assert.AreEqual(Beacon, Tool(stored).BeaconId);
        }

        [TestCase(null, "")]
        [TestCase("", "")]
        [TestCase("not-a-beacon", "not-a-beacon")]
        public void AMissingOrBrokenBeaconIdIsKeptAsItIs(string stored, string expected)
        {
            Assert.AreEqual(expected, Tool(stored).BeaconId);
        }

        [Test]
        public void TheSameToolInTheSameStateNeedsNoRedraw()
        {
            var at = new DateTime(2026, 10, 17, 9, 0, 0, DateTimeKind.Utc);
            Assert.IsTrue(Tool(updatedAt: at).HasSameContent(Tool(updatedAt: at)));
        }

        [Test]
        public void AnyVisibleChangeNeedsARedraw()
        {
            var at = new DateTime(2026, 10, 17, 9, 0, 0, DateTimeKind.Utc);
            var tool = Tool(updatedAt: at);
            Assert.IsFalse(tool.HasSameContent(Tool(status: EquipmentStatus.Issued, holder: "u2", updatedAt: at)));
            Assert.IsFalse(tool.HasSameContent(Tool(name: "Renamed", updatedAt: at)));
            // A change still on its way to the server has no time yet.
            Assert.IsFalse(tool.HasSameContent(Tool(updatedAt: null)));
            Assert.IsFalse(tool.HasSameContent(null));
        }
    }
}
