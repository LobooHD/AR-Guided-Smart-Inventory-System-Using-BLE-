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
            // The scanner always reports the one normalized shape. The rules make the apps store that
            // shape too, but a tool edited by hand in the Firebase console can carry a lowercase UUID or
            // "01" for 1, which would never match a reading.
            BeaconId = Domain.BeaconId.TryNormalize(beaconId, out var normalizedBeacon) ? normalizedBeacon : beaconId ?? string.Empty;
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

        /// <summary>
        /// True when <paramref name="other"/> shows the same tool in the same state, so an open page
        /// has nothing to redraw. Compares every field a screen shows, not only the time, because a
        /// change still on its way to the server has no time yet.
        /// </summary>
        public bool HasSameContent(Equipment other) =>
            other != null && other.Id == Id && other.Name == Name && other.Category == Category
            && other.SerialNumber == SerialNumber && other.BeaconId == BeaconId && other.LocationId == LocationId
            && other.Status == Status && other.Condition == Condition
            && other.HolderUid == HolderUid && other.HolderName == HolderName
            && other.LastUserUid == LastUserUid && other.LastUserName == LastUserName
            && other.UpdatedAt == UpdatedAt;
    }
}
