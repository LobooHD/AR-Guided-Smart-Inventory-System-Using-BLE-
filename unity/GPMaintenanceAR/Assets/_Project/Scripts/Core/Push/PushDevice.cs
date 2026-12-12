using System.Text;

namespace GP.Core.Push
{
    /// <summary>
    /// Names for this phone's alert registration, <c>pushTokens/{uid}_{device}</c>. The device part is
    /// fixed for the installation and must match <c>^[A-Za-z0-9-]{1,64}$</c> (firestore.rules and the
    /// alert service check the same pattern).
    /// </summary>
    public static class PushDevice
    {
        public const int MaxDeviceLength = 64;
        public const int MaxTokenLength = 4096;

        /// <summary>Keeps only letters, digits and dashes, cut to 64. Null when nothing usable is left.</summary>
        public static string Clean(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return null;
            var kept = new StringBuilder(MaxDeviceLength);
            foreach (var c in raw)
            {
                if (!IsAllowed(c)) continue;
                kept.Append(c);
                if (kept.Length == MaxDeviceLength) break;
            }
            return kept.Length == 0 ? null : kept.ToString();
        }

        public static bool IsValidDevice(string device)
        {
            if (string.IsNullOrEmpty(device) || device.Length > MaxDeviceLength) return false;
            foreach (var c in device)
                if (!IsAllowed(c)) return false;
            return true;
        }

        public static bool IsValidToken(string token) =>
            !string.IsNullOrWhiteSpace(token) && token.Length <= MaxTokenLength;

        /// <summary>The document id, or null when the uid or device can't make a valid one.</summary>
        public static string DocumentId(string uid, string device)
        {
            if (string.IsNullOrEmpty(uid) || uid.IndexOf('/') >= 0 || !IsValidDevice(device)) return null;
            return uid + "_" + device;
        }

        private static bool IsAllowed(char c) =>
            c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-';
    }
}
