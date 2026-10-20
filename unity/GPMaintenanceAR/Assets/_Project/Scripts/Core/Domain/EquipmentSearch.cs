using System;

namespace GP.Core.Domain
{
    /// <summary>
    /// The Equipment tab's search box: every word typed must appear somewhere in the tool's name,
    /// ID, category, serial number or current holder, ignoring case. A word with ":" in it is also
    /// looked for in the beacon ID ("1:3", or the whole UUID:major:minor); every tool shares one
    /// UUID, so plain words skip the beacon or "4f" would match everything. Same rules as the
    /// dashboard's search (which also ignores accents).
    /// </summary>
    public static class EquipmentSearch
    {
        public static bool Matches(Equipment item, string term)
        {
            if (item == null) return false;
            if (string.IsNullOrWhiteSpace(term)) return true;

            var haystack = string.Join(" ", item.Name, item.Id, item.Category, item.SerialNumber, item.HolderName ?? string.Empty);
            foreach (var word in term.Split((char[])null, StringSplitOptions.RemoveEmptyEntries))
            {
                var inBeacon = word.IndexOf(':') >= 0 && item.BeaconId.IndexOf(word, StringComparison.OrdinalIgnoreCase) >= 0;
                if (!inBeacon && haystack.IndexOf(word, StringComparison.OrdinalIgnoreCase) < 0) return false;
            }
            return true;
        }
    }
}
