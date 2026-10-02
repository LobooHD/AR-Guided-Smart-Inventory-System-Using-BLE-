using GP.Core.Domain;

namespace GP.Core.Policies
{
    /// <summary>
    /// Which buttons a user sees on an equipment page. These mirror firestore.rules so
    /// the UI never offers an action the server will refuse. The rules are still the
    /// real gate; this is only about not showing dead buttons.
    /// </summary>
    public static class EquipmentPolicy
    {
        public static bool CanIssue(Equipment item, UserProfile user) =>
            IsUsable(user)
            && item.Status == EquipmentStatus.Available
            && item.Condition == EquipmentCondition.Good;

        public static bool CanReturn(Equipment item, UserProfile user) =>
            IsUsable(user)
            && item.Status == EquipmentStatus.Issued
            && (item.HolderUid == user.Uid || user.Role == UserRole.Admin);

        public static bool CanWriteConditionNote(UserProfile user) =>
            IsUsable(user) && user.Role >= UserRole.Technician;

        /// <summary>How many technician notes the equipment page shows.</summary>
        public const int NotesShownOnEquipmentPage = 2;

        private static bool IsUsable(UserProfile user) => user != null && user.Active;
    }
}
