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
            string beaconId, string locationId,
            EquipmentStatus status, EquipmentCondition condition,
            string holderUid, string holderName,
            string lastUserUid, string lastUserName,
            DateTime? updatedAt)
        {
            Id = id ?? throw new ArgumentNullException(nameof(id));
            Name = name ?? string.Empty;
            Category = category ?? string.Empty;
            SerialNumber = serialNumber ?? string.Empty;
            BeaconId = beaconId ?? string.Empty;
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

        /// <summary>The tool's iBeacon as "UUID:major:minor", or empty when it has no beacon.</summary>
        public string BeaconId { get; }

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
