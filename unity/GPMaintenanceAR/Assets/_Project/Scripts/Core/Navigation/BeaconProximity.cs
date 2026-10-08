namespace GP.Core.Navigation
{
    /// <summary>
    /// How near the tracked tool's beacon is, from its smoothed signal strength (worked out in the
    /// Android plugin). Coarse on purpose: indoors a phone can't tell metres from Bluetooth.
    /// </summary>
    public enum BeaconProximity
    {
        /// <summary>No beacon on this tool, no permission, or not heard for a few seconds.</summary>
        Unknown,
        Far,
        Near,
        Close,
    }

    /// <summary>Combines the AR arrow with what the tool's beacon says.</summary>
    public static class BeaconCue
    {
        /// <summary>
        /// A beacon reading "close" turns the cue into "tool close", even when the AR arrow still
        /// points somewhere (a stored position can be off by a shelf) or there is no arrow yet
        /// (marker not seen). It never says "reached": only the chip tap or the AR distance can.
        /// </summary>
        public static GuidanceCue Blend(GuidanceCue arCue, BeaconProximity proximity)
        {
            if (arCue == GuidanceCue.Reached) return arCue;
            return proximity == BeaconProximity.Close ? GuidanceCue.ToolClose : arCue;
        }

        /// <summary>Reads the plugin's "FAR", "NEAR" or "CLOSE"; anything else is Unknown.</summary>
        public static BeaconProximity Parse(string text) => text switch
        {
            "FAR" => BeaconProximity.Far,
            "NEAR" => BeaconProximity.Near,
            "CLOSE" => BeaconProximity.Close,
            _ => BeaconProximity.Unknown,
        };
    }
}
