using GP.Core.Services;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// Whether this phone can look for tools nearby right now, worded for a short status with a
    /// coloured dot (.gp-state). Read from the real scanner every time; nothing is assumed. Every
    /// line that reports a problem also says what to do about it.
    /// </summary>
    public static class ScanState
    {
        public enum Level { Ok, Warning, Off }

        public static (string Text, Level Level) Describe(IBeaconScanner beacons, int heard)
        {
            // Also what a phone whose Bluetooth part failed to load gets, so it claims no more than this.
            if (beacons == null || !beacons.IsSupported) return ("This phone can't find tools nearby. You can still pick a tool from the list.", Level.Off);
            if (!beacons.IsEnabled) return ("Bluetooth is off. Turn it on to find tools near you.", Level.Off);
            if (!beacons.HasPermission) return ("Shelfinder needs Bluetooth and Location to find tools near you.", Level.Warning);
            // Android hands over no scan results at all while Location is off, so without this the
            // screen said it was looking and simply never found anything.
            if (!beacons.IsLocationOn) return ("Location is off. Turn it on to find tools near you.", Level.Off);
            if (heard == 0) return ("Looking for tools near you.", Level.Ok);
            return (heard == 1 ? "1 tool near you" : $"{heard} tools near you", Level.Ok);
        }

        /// <summary>True when the scanner can actually hear the tools (supported, on, allowed, location on).</summary>
        public static bool CanScan(IBeaconScanner beacons) =>
            beacons != null && beacons.IsSupported && beacons.IsEnabled && beacons.HasPermission && beacons.IsLocationOn;

        /// <summary>True when the only thing missing is the person's permission, which a button can ask for.</summary>
        public static bool NeedsPermission(IBeaconScanner beacons) =>
            beacons != null && beacons.IsSupported && beacons.IsEnabled && !beacons.HasPermission;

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
