using System;
using System.Globalization;

namespace GP.Core.Domain
{
    /// <summary>
    /// A tool's Bluetooth beacon, as its iBeacon numbers written "UUID:major:minor", for example
    /// "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:3". One shape everywhere: UUID uppercase with dashes,
    /// numbers 0 to 65535 without leading zeros. Matches IBeaconId.kt in the Android plugin and
    /// isBeaconId in firestore.rules.
    /// </summary>
    public static class BeaconId
    {
        /// <summary>
        /// The UUID every GP beacon broadcasts (docs/setup/ble-beacons.md). The app only listens for
        /// beacons with this UUID; the major and minor numbers tell the tools apart.
        /// </summary>
        public const string ProjectUuid = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C";

        /// <summary>
        /// The major number the phone broadcasts with, so the fixed receivers tell a person from a
        /// tool (the tools' beacons use major 1). The minor is the phone's own number.
        /// </summary>
        public const int PersonMajor = 2;

        private const int UuidHexLength = 32;
        private const int MaxNumber = 0xFFFF;

        /// <summary>
        /// The id a phone with <paramref name="minor"/> broadcasts: the project UUID, <see cref="PersonMajor"/>,
        /// the minor, in the one canonical shape. Throws for a minor outside 0 to 65535.
        /// </summary>
        public static string ForPhone(int minor)
        {
            if (!TryNormalize($"{ProjectUuid}:{PersonMajor}:{minor.ToString(CultureInfo.InvariantCulture)}", out var id))
            {
                throw new ArgumentOutOfRangeException(nameof(minor), minor, "A beacon minor is 0 to 65535.");
            }
            return id;
        }

        /// <summary>Accepts a lowercase UUID or one without dashes; refuses anything else.</summary>
        public static bool TryNormalize(string raw, out string normalized)
        {
            normalized = null;
            if (string.IsNullOrWhiteSpace(raw)) return false;

            var parts = raw.Trim().Split(':');
            if (parts.Length != 3) return false;

            var hex = parts[0].Replace("-", string.Empty).ToUpperInvariant();
            if (hex.Length != UuidHexLength) return false;
            foreach (var c in hex)
            {
                if (!Uri.IsHexDigit(c)) return false;
            }

            if (!TryNumber(parts[1], out var major) || !TryNumber(parts[2], out var minor)) return false;

            var uuid = $"{hex.Substring(0, 8)}-{hex.Substring(8, 4)}-{hex.Substring(12, 4)}-{hex.Substring(16, 4)}-{hex.Substring(20)}";
            normalized = $"{uuid}:{major.ToString(CultureInfo.InvariantCulture)}:{minor.ToString(CultureInfo.InvariantCulture)}";
            return true;
        }

        // Digits only: int.TryParse would also take signs, spaces and other number styles.
        private static bool TryNumber(string text, out int value)
        {
            value = 0;
            if (text.Length == 0 || text.Length > 5) return false;
            foreach (var c in text)
            {
                if (c < '0' || c > '9') return false;
                value = value * 10 + (c - '0');
            }
            return value <= MaxNumber;
        }
    }
}
