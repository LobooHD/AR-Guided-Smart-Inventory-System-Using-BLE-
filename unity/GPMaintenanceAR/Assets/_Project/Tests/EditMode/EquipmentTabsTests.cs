using System.Linq;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class EquipmentTabsTests
    {
        private static Equipment Tool(string id, EquipmentStatus status, EquipmentCondition condition) => new Equipment(
            id, id, "Hand tool", "S-1", "", "loc", status, condition,
            status == EquipmentStatus.Issued ? "u1" : null, status == EquipmentStatus.Issued ? "Employee One" : null,
            null, null, null);

        private static readonly Equipment OnShelf = Tool("shelf", EquipmentStatus.Available, EquipmentCondition.Good);
        private static readonly Equipment Borrowed = Tool("borrowed", EquipmentStatus.Issued, EquipmentCondition.Good);
        private static readonly Equipment BrokenOnShelf = Tool("broken", EquipmentStatus.Available, EquipmentCondition.Damaged);
        private static readonly Equipment BrokenWhileOut = Tool("broken-out", EquipmentStatus.Issued, EquipmentCondition.Damaged);
        private static readonly Equipment[] All = { OnShelf, Borrowed, BrokenOnShelf, BrokenWhileOut };

        [Test]
        public void TabsComeInTheDashboardsOrder()
        {
            Assert.AreEqual(new[] { "All", "In use", "Available", "Damaged", "Offline" }, EquipmentTabs.Order.Select(EquipmentTabs.Label).ToArray());
        }

        [Test]
        public void EveryToolIsInAll()
        {
            Assert.IsTrue(All.All(i => EquipmentTabs.InTab(i, StatusTab.All)));
        }

        [Test]
        public void OnlyBorrowedToolsAreActive()
        {
            Assert.AreEqual(new[] { "borrowed", "broken-out" }, All.Where(i => EquipmentTabs.InTab(i, StatusTab.Active)).Select(i => i.Id).ToArray());
        }

        [Test]
        public void DamagedToolsOnTheShelfAreNotIdle()
        {
            Assert.IsFalse(EquipmentTabs.IsAvailable(BrokenOnShelf));
            Assert.AreEqual(new[] { "shelf" }, All.Where(i => EquipmentTabs.InTab(i, StatusTab.Idle)).Select(i => i.Id).ToArray());
        }

        [Test]
        public void ADamagedToolIsInMaintenanceEvenWhileSomeoneHasIt()
        {
            Assert.IsTrue(EquipmentTabs.InTab(BrokenWhileOut, StatusTab.Maintenance));
            Assert.IsTrue(EquipmentTabs.InTab(BrokenWhileOut, StatusTab.Active));
        }

        [Test]
        public void OfflineIsNeverGuessed()
        {
            Assert.IsFalse(All.Any(i => EquipmentTabs.InTab(i, StatusTab.Offline)));
            Assert.IsNull(EquipmentTabs.Count(All, StatusTab.Offline));
            Assert.AreEqual("Offline –", EquipmentTabs.LabelWithCount(All, StatusTab.Offline));
        }

        [Test]
        public void CountsComeFromTheSameRules()
        {
            Assert.AreEqual(4, EquipmentTabs.Count(All, StatusTab.All));
            Assert.AreEqual(2, EquipmentTabs.Count(All, StatusTab.Active));
            Assert.AreEqual(1, EquipmentTabs.Count(All, StatusTab.Idle));
            Assert.AreEqual(2, EquipmentTabs.Count(All, StatusTab.Maintenance));
            Assert.AreEqual("In use 2", EquipmentTabs.LabelWithCount(All, StatusTab.Active));
        }
    }
}
