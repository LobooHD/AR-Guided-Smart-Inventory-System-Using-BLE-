using GP.Core.Domain;
using GP.Core.Policies;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class EquipmentPolicyTests
    {
        private static readonly UserProfile Employee = new UserProfile("e1", "Emp", "e@gp.test", "E1", UserRole.Employee, true);
        private static readonly UserProfile Other = new UserProfile("e2", "Other", "o@gp.test", "E2", UserRole.Employee, true);
        private static readonly UserProfile Tech = new UserProfile("t1", "Tech", "t@gp.test", "T1", UserRole.Technician, true);
        private static readonly UserProfile Admin = new UserProfile("a1", "Admin", "a@gp.test", "A1", UserRole.Admin, true);
        private static readonly UserProfile Disabled = new UserProfile("d1", "Off", "d@gp.test", "D1", UserRole.Employee, false);
        private static readonly UserProfile DisabledAdmin = new UserProfile("d2", "Off", "d2@gp.test", "D2", UserRole.Admin, false);

        private static Equipment Tool(EquipmentStatus status, EquipmentCondition condition, string holder = null, string location = "l",
            string beacon = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1") =>
            new Equipment("x", "Tool", "Kit", "S", beacon, location, status, condition, holder, holder, holder, holder, null);

        [Test]
        public void AnyActiveUserCanIssueAGoodAvailableTool()
        {
            Assert.IsTrue(EquipmentPolicy.CanIssue(Tool(EquipmentStatus.Available, EquipmentCondition.Good), Employee));
            Assert.IsTrue(EquipmentPolicy.CanIssue(Tool(EquipmentStatus.Available, EquipmentCondition.Good), Admin));
            Assert.IsFalse(EquipmentPolicy.CanIssue(Tool(EquipmentStatus.Available, EquipmentCondition.Good), Disabled));
        }

        [Test]
        public void DamagedOrIssuedToolsCannotBeIssued()
        {
            Assert.IsFalse(EquipmentPolicy.CanIssue(Tool(EquipmentStatus.Available, EquipmentCondition.Damaged), Employee));
            Assert.IsFalse(EquipmentPolicy.CanIssue(Tool(EquipmentStatus.Issued, EquipmentCondition.Good, "e2"), Employee));
        }

        [Test]
        public void OnlyHolderOrAdminCanReturn()
        {
            var tool = Tool(EquipmentStatus.Issued, EquipmentCondition.Good, "e1");
            Assert.IsTrue(EquipmentPolicy.CanReturn(tool, Employee));
            Assert.IsFalse(EquipmentPolicy.CanReturn(tool, Other));
            Assert.IsFalse(EquipmentPolicy.CanReturn(tool, Tech));
            Assert.IsTrue(EquipmentPolicy.CanReturn(tool, Admin));
            Assert.IsFalse(EquipmentPolicy.CanReturn(tool, DisabledAdmin));
        }

        [Test]
        public void OnlyTechniciansAndAdminsWriteNotes()
        {
            Assert.IsFalse(EquipmentPolicy.CanWriteConditionNote(Employee));
            Assert.IsTrue(EquipmentPolicy.CanWriteConditionNote(Tech));
            Assert.IsTrue(EquipmentPolicy.CanWriteConditionNote(Admin));
            Assert.IsFalse(EquipmentPolicy.CanWriteConditionNote(DisabledAdmin));
            Assert.IsFalse(EquipmentPolicy.CanWriteConditionNote(null));
        }

        [Test]
        public void AnyToolWithABeaconCanBeTrackedEvenWhenSomeoneHasIt()
        {
            Assert.IsTrue(EquipmentPolicy.CanTrack(Tool(EquipmentStatus.Issued, EquipmentCondition.Good, "e1")));
            Assert.IsTrue(EquipmentPolicy.CanTrack(Tool(EquipmentStatus.Available, EquipmentCondition.Good, location: "")));
            Assert.IsTrue(EquipmentPolicy.CanTrack(Tool(EquipmentStatus.Available, EquipmentCondition.Damaged, beacon: "")));
            Assert.IsFalse(EquipmentPolicy.CanTrack(Tool(EquipmentStatus.Issued, EquipmentCondition.Good, "e1", beacon: "")));
            Assert.IsFalse(EquipmentPolicy.CanTrack(Tool(EquipmentStatus.Available, EquipmentCondition.Good, location: "", beacon: "")));
            Assert.IsFalse(EquipmentPolicy.CanTrack(null));
        }

        [Test]
        public void ArrowsOnlyLeadToToolsInStorageWithAPlace()
        {
            Assert.IsTrue(EquipmentPolicy.CanGuideWithArrows(Tool(EquipmentStatus.Available, EquipmentCondition.Damaged)));
            Assert.IsFalse(EquipmentPolicy.CanGuideWithArrows(Tool(EquipmentStatus.Issued, EquipmentCondition.Good, "e1")));
            Assert.IsFalse(EquipmentPolicy.CanGuideWithArrows(Tool(EquipmentStatus.Available, EquipmentCondition.Good, location: "")));
            Assert.IsFalse(EquipmentPolicy.CanGuideWithArrows(null));
        }

        [Test]
        public void NoToolMeansNoButtons()
        {
            Assert.IsFalse(EquipmentPolicy.CanIssue(null, Admin));
            Assert.IsFalse(EquipmentPolicy.CanReturn(null, Admin));
        }
    }
}
