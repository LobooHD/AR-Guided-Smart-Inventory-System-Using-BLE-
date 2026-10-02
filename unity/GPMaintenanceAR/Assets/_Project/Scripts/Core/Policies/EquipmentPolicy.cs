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
            item != null
            && IsUsable(user)
            && item.Status == EquipmentStatus.Available
            && item.Condition == EquipmentCondition.Good;

        public static bool CanReturn(Equipment item, UserProfile user) =>
            item != null
            && IsUsable(user)
            && item.Status == EquipmentStatus.Issued
            && (item.HolderUid == user.Uid || user.Role == UserRole.Admin);

        public static bool CanWriteConditionNote(UserProfile user) =>
            IsUsable(user) && user.Role >= UserRole.Technician;

        /// <summary>
        /// AR guidance leads to the tool's storage spot, so it only makes sense while the tool is in
        /// storage and has a spot. A tool someone has is with them, not on the shelf.
        /// </summary>
        public static bool CanTrack(Equipment item) =>
            item != null
            && item.Status == EquipmentStatus.Available
            && !string.IsNullOrEmpty(item.LocationId);

        /// <summary>How many technician notes the equipment page shows.</summary>
        public const int NotesShownOnEquipmentPage = 2;

        private static bool IsUsable(UserProfile user) => user != null && user.Active;
    }
}
