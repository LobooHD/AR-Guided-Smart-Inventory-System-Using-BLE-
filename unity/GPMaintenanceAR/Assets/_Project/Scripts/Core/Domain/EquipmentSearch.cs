using System;

namespace GP.Core.Domain
{
    /// <summary>
    /// The Equipment tab's search box: every word typed must appear somewhere in the tool's name,
    /// category, serial number or holder, ignoring case. Same idea as the dashboard's search.
    /// </summary>
    public static class EquipmentSearch
    {
        public static bool Matches(Equipment item, string term)
        {
            if (item == null) return false;
            if (string.IsNullOrWhiteSpace(term)) return true;

            var haystack = string.Join(" ", item.Name, item.Category, item.SerialNumber, item.HolderName ?? string.Empty);
            foreach (var word in term.Split((char[])null, StringSplitOptions.RemoveEmptyEntries))
            {
                if (haystack.IndexOf(word, StringComparison.OrdinalIgnoreCase) < 0) return false;
            }
            return true;
        }
    }
}
