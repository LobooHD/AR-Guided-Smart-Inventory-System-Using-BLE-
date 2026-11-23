using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Services;
using GP.UI.Components;

namespace GP.UI.Screens
{
    /// <summary>
    /// The Find screen's own sentences, kept out of the screen so they can be read (and changed) in
    /// one place. Plain words only: a "tag" is the tool's beacon, "how close you are" is its signal.
    /// </summary>
    internal static class TrackingText
    {
        public const string Far = "gp-prox--far";

        /// <summary>The colour classes of the "how close" word; exactly one is on at a time.</summary>
        public static readonly string[] ProximityClasses = { "gp-prox--immediate", "gp-prox--close", "gp-prox--near", Far };

        /// <summary>The one line under the tool's name that says how to get to it from here.</summary>
        public static string Guidance(Equipment item, bool hasRoomMap)
        {
            if (string.IsNullOrEmpty(item.BeaconId)) return "This tool has no tag, so we can't follow it. Look where it's kept.";
            return hasRoomMap
                ? "Walk to the dot on the map. When you're close, hold the phone next to the tool to check it's the right one."
                : "Walk around slowly and watch how close you are. Hold the phone next to the tool to check it's the right one.";
        }

        /// <summary>
        /// The "how close you are" card: a word, a line under the bar, and the word's colour class.
        /// No reading is said as "not nearby", never guessed. A phone that can't look says what is
        /// missing, because switching Bluetooth on doesn't help one that was never allowed to use it.
        /// </summary>
        public static (string Word, string Hint, string Class) Signal(IBeaconScanner beacons, BeaconReading? reading)
        {
            if (beacons == null || !beacons.IsSupported) return ("Can't tell", "This phone can't tell how close you are.", Far);
            if (ScanState.NeedsPermission(beacons)) return ("Can't tell yet", "Allow Bluetooth to see how close you are.", Far);
            if (!ScanState.CanScan(beacons)) return ("Can't tell yet", "Turn on Bluetooth and Location to see how close you are.", Far);
            if (!reading.HasValue) return ("Not nearby", "Walk around slowly. The bar fills up as you get closer.", Far);
            var proximity = reading.Value.Proximity;
            var colour = proximity == BeaconProximity.Immediate ? "gp-prox--immediate"
                : proximity == BeaconProximity.Close ? "gp-prox--close"
                : proximity == BeaconProximity.Near ? "gp-prox--near" : Far;
            return (BeaconText.ProximityWord(proximity), "The distance is a rough guess. It changes as you move.", colour);
        }
    }
}
