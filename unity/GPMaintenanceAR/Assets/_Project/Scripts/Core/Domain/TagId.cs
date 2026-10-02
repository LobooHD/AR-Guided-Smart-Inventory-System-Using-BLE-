using System;
using System.Text;

namespace GP.Core.Domain
{
    /// <summary>
    /// NFC tag UIDs arrive in different shapes ("04:a1:b2", "04-A1-B2", "04a1b2").
    /// We store one shape only: uppercase hex, no separators.
    /// </summary>
    public static class TagId
    {
        // ISO 14443 chips (NTAG, MIFARE) have 4, 7 or 10 byte UIDs; ISO 15693 and FeliCa chips,
        // which the reader also accepts, have 8. Anything outside 4 to 10 whole bytes is not a chip.
        // firestore.rules checks the same shape for tags/{id}.
        private const int MinHexLength = 8;
        private const int MaxHexLength = 20;

        public static bool TryNormalize(string raw, out string normalized)
        {
            normalized = null;
            if (string.IsNullOrWhiteSpace(raw)) return false;

            var builder = new StringBuilder(raw.Length);
            foreach (var c in raw)
            {
                if (c == ':' || c == '-' || c == ' ') continue;
                if (!Uri.IsHexDigit(c)) return false;
                builder.Append(char.ToUpperInvariant(c));
            }

            if (builder.Length < MinHexLength || builder.Length > MaxHexLength || builder.Length % 2 != 0)
                return false;

            normalized = builder.ToString();
            return true;
        }
    }
}
