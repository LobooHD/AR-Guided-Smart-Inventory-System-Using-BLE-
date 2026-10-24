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

        /// <summary>The phone is held right next to the beacon: opens the tool, or means "reached".</summary>
        Immediate,
    }

    /// <summary>What the Android plugin says about a beacon, in this app's words.</summary>
    public static class BeaconCue
    {
        /// <summary>Reads the plugin's "FAR", "NEAR", "CLOSE" or "IMMEDIATE"; anything else is Unknown.</summary>
        public static BeaconProximity Parse(string text) => text switch
        {
            "FAR" => BeaconProximity.Far,
            "NEAR" => BeaconProximity.Near,
            "CLOSE" => BeaconProximity.Close,
            "IMMEDIATE" => BeaconProximity.Immediate,
            _ => BeaconProximity.Unknown,
        };
    }
}
