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

        private static Equipment Tool(EquipmentStatus status, EquipmentCondition condition, string holder = null) =>
            new Equipment("x", "Tool", "Kit", "S", "04A1B2C3", "l", status, condition, holder, holder, holder, holder, null);

        [Test]
        public void AnyActiveUserCanIssueAGoodAvailableTool()
        {
            Assert.IsTrue(EquipmentPolicy.CanIssue(Tool(EquipmentStatus.Available, EquipmentCondition.Good), Employee));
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
            Assert.IsTrue(EquipmentPolicy.CanReturn(tool, Admin));
        }

        [Test]
        public void OnlyTechniciansAndAdminsWriteNotes()
        {
            Assert.IsFalse(EquipmentPolicy.CanWriteConditionNote(Employee));
            Assert.IsTrue(EquipmentPolicy.CanWriteConditionNote(Tech));
            Assert.IsTrue(EquipmentPolicy.CanWriteConditionNote(Admin));
        }
    }
}
