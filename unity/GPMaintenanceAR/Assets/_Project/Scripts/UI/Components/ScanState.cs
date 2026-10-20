using GP.Core.Services;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// Whether this phone can listen for tool beacons right now, worded for a one-line status with a
    /// coloured dot (.gp-state). Read from the real scanner every time; nothing is assumed.
    /// </summary>
    public static class ScanState
    {
        public enum Level { Ok, Warning, Off }

        public static (string Text, Level Level) Describe(IBeaconScanner beacons, int heard)
        {
            if (beacons == null || !beacons.IsSupported) return ("This phone has no Bluetooth LE, so beacons can't be read here.", Level.Off);
            if (!beacons.IsEnabled) return ("Bluetooth is off. Turn it on in the phone's Settings to read beacons.", Level.Off);
            if (!beacons.HasPermission) return ("Allow Bluetooth and location for Shelfinder in the phone's Settings to read beacons.", Level.Warning);
            // Android hands over no scan results at all while Location is off, so without this the
            // screen said "listening" and simply never heard anything.
            if (!beacons.IsLocationOn) return ("Location is off. Turn it on in the phone's quick settings to read beacons.", Level.Off);
            if (heard == 0) return ("Bluetooth on · listening, no tool beacons heard yet", Level.Ok);
            return ($"Bluetooth on · {heard} tool beacon{(heard == 1 ? "" : "s")} heard nearby", Level.Ok);
        }

        /// <summary>True when the scanner can actually hear beacons (supported, on, allowed, location on).</summary>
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
