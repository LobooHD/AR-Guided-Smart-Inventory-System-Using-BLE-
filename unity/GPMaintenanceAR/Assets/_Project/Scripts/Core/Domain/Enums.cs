namespace GP.Core.Domain
{
    public enum EquipmentStatus { Available, Issued }

    public enum EquipmentCondition { Good, Damaged }

    // Order matters: higher values can do everything lower ones can.
    public enum UserRole { Employee = 0, Technician = 1, Admin = 2 }
}
