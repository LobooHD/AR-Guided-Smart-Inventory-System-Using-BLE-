using GP.Core.Services;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// Whether this phone can find tools nearby right now, worded for a one-line status with a
    /// coloured dot (.gp-state). Read from the real scanner every time; nothing is assumed.
    /// </summary>
    public static class ScanState
    {
        public enum Level { Ok, Warning, Off }

        public static (string Text, Level Level) Describe(IBeaconScanner beacons, int heard)
        {
            if (beacons == null || !beacons.IsSupported) return ("This phone can't detect tools.", Level.Off);
            if (!beacons.IsEnabled) return ("Bluetooth is off. Turn it on in Settings.", Level.Off);
            if (!beacons.HasPermission) return ("Allow Bluetooth and Location for Shelfinder in Settings.", Level.Warning);
            // Android hands over no scan results at all while Location is off, so without this the
            // screen said "listening" and simply never heard anything.
            if (!beacons.IsLocationOn) return ("Location is off. Turn it on in Settings.", Level.Off);
            if (heard == 0) return ("No tools nearby", Level.Ok);
            return ($"{heard} tool{(heard == 1 ? "" : "s")} nearby", Level.Ok);
        }

        /// <summary>True when the scanner can actually hear tool tags (supported, on, allowed, location on).</summary>
        public static bool CanScan(IBeaconScanner beacons) =>
            beacons != null && beacons.IsSupported && beacons.IsEnabled && beacons.HasPermission && beacons.IsLocationOn;

        /// <summary>Writes the state into a .gp-state row (dot plus label).</summary>
        public static void Show(VisualElement row, Label text, IBeaconScanner beacons, int heard)
        {
            var (message, level) = Describe(beacons, heard);
            text.text = message;
            row.EnableInClassList("gp-state--ok", level == Level.Ok);
            row.EnableInClassList("gp-state--warn", level == Level.Warning);
            row.EnableInClassList("gp-state--off", level == Level.Off);
        }
    }
}
