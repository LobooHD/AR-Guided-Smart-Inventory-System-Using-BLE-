using System;
using System.Globalization;
using GP.Core.Domain;

namespace GP.UI.Components
{
    /// <summary>
    /// Small pieces of wording more than one screen needs, so a tool's place, a person's role and
    /// "couldn't load" read the same on every screen.
    /// </summary>
    public static class ToolText
    {
        /// <summary>The list of tools didn't arrive. Shown with a "Try again" button.</summary>
        public const string ListFailed = "We couldn't load the tools. Check the phone's internet.";

        /// <summary>"Shelf A, Zone 2", or just the name when the place has no zone.</summary>
        public static string Place(StorageLocation location) =>
            string.IsNullOrEmpty(location.Zone) ? location.Name : $"{location.Name}, {location.Zone}";

        /// <summary>The second line of a tool's row: who has it, else what kind of tool it is. Never its id.</summary>
        public static string RowDetail(Equipment item) =>
            item.IsIssued && !string.IsNullOrEmpty(item.HolderName) ? $"With {item.HolderName}" : item.Category;

        public static string Role(UserRole role) => role switch
        {
            UserRole.Technician => "Technician",
            UserRole.Admin => "Admin",
            _ => "Employee",
        };

        /// <summary>
        /// When a note was written, the way a person would say it: "today 14:30", "yesterday 09:10",
        /// "20 Nov". English month names whatever the phone's language, like the rest of the app.
        /// </summary>
        public static string NoteWhen(DateTime? createdAtUtc, DateTime nowLocal)
        {
            // A note still on its way to the server has no time yet.
            if (!createdAtUtc.HasValue) return "just now";
            var local = createdAtUtc.Value.ToLocalTime();
            var time = local.ToString("HH:mm", CultureInfo.InvariantCulture);
            if (local.Date == nowLocal.Date) return $"today {time}";
            if (local.Date == nowLocal.Date.AddDays(-1)) return $"yesterday {time}";
            return local.ToString(local.Year == nowLocal.Year ? "d MMM" : "d MMM yyyy", CultureInfo.InvariantCulture);
        }
    }
}
