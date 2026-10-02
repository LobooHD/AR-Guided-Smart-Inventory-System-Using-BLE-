using System;

namespace GP.Core.Domain
{
    /// <summary>
    /// One physical tool, as stored in Firestore's equipment collection.
    /// Immutable on purpose: a change on the server arrives as a new instance,
    /// so a screen never shows half-updated data.
    /// </summary>
    public sealed class Equipment
    {
        public Equipment(
            string id, string name, string category, string serialNumber,
            string nfcTagId, string locationId,
            EquipmentStatus status, EquipmentCondition condition,
            string holderUid, string holderName,
            string lastUserUid, string lastUserName,
            DateTime? updatedAt)
        {
            Id = id ?? throw new ArgumentNullException(nameof(id));
            Name = name ?? string.Empty;
            Category = category ?? string.Empty;
            SerialNumber = serialNumber ?? string.Empty;
            NfcTagId = nfcTagId ?? string.Empty;
            LocationId = locationId ?? string.Empty;
            Status = status;
            Condition = condition;
            HolderUid = holderUid;
            HolderName = holderName;
            LastUserUid = lastUserUid;
            LastUserName = lastUserName;
            UpdatedAt = updatedAt;
        }

        public string Id { get; }
        public string Name { get; }
        public string Category { get; }
        public string SerialNumber { get; }
        public string NfcTagId { get; }
        public string LocationId { get; }
        public EquipmentStatus Status { get; }
        public EquipmentCondition Condition { get; }
        public string HolderUid { get; }
        public string HolderName { get; }
        public string LastUserUid { get; }
        public string LastUserName { get; }
        public DateTime? UpdatedAt { get; }

        public bool IsIssued => Status == EquipmentStatus.Issued;
    }
}
