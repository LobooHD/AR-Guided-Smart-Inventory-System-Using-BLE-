using System.Collections.Generic;
using System.Linq;

namespace GP.Core.Domain
{
    /// <summary>The equipment status tabs, in the order they are shown.</summary>
    public enum StatusTab { All, Active, Idle, Maintenance, Offline }

    /// <summary>
    /// Which status tab a tool belongs to. The same rules as the dashboard's equipment-status.ts, so
    /// the phone and the dashboard always show the same counts:
    /// All = every tool; Active = borrowed; Idle = in storage and in working order (can be borrowed);
    /// Maintenance = marked damaged; Offline = its beacon was last reported offline. Nothing stores
    /// beacon sightings (the app scans on the spot), so no tool is ever called offline and the
    /// Offline count is "not available" rather than zero.
    /// </summary>
    public static class EquipmentTabs
    {
        public static readonly IReadOnlyList<StatusTab> Order = new[]
        {
            StatusTab.All, StatusTab.Active, StatusTab.Idle, StatusTab.Maintenance, StatusTab.Offline,
        };

        /// <summary>
        /// The tab's name on the phone, in the same words as the status badges, so a worker learns
        /// one set: "In use", "Available", "Damaged".
        /// </summary>
        public static string Label(StatusTab tab)
        {
            switch (tab)
            {
                case StatusTab.Active: return "In use";
                case StatusTab.Idle: return "Available";
                case StatusTab.Maintenance: return "Damaged";
                default: return tab.ToString();
            }
        }

        public static bool IsInUse(Equipment item) => item.Status == EquipmentStatus.Issued;
        public static bool IsDamaged(Equipment item) => item.Condition == EquipmentCondition.Damaged;

        /// <summary>In storage and working, so the borrowing rules would let someone take it.</summary>
        public static bool IsAvailable(Equipment item) => !IsInUse(item) && !IsDamaged(item);

        public static bool InTab(Equipment item, StatusTab tab)
        {
            if (item == null) return false;
            switch (tab)
            {
                case StatusTab.Active: return IsInUse(item);
                case StatusTab.Idle: return IsAvailable(item);
                case StatusTab.Maintenance: return IsDamaged(item);
                case StatusTab.Offline: return false; // no beacon status is recorded
                default: return true;
            }
        }

        /// <summary>How many tools are in a tab, or null when it can't be known (Offline).</summary>
        public static int? Count(IEnumerable<Equipment> items, StatusTab tab)
        {
            if (tab == StatusTab.Offline) return null;
            return items?.Count(i => InTab(i, tab)) ?? 0;
        }

        /// <summary>"In use 2", or "Offline –" when the count isn't available.</summary>
        public static string LabelWithCount(IEnumerable<Equipment> items, StatusTab tab)
        {
            var count = Count(items, tab);
            return $"{Label(tab)} {(count.HasValue ? count.Value.ToString() : "–")}";
        }
    }
}
