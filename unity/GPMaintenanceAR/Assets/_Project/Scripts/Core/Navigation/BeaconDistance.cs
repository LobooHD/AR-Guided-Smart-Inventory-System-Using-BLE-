using System;

namespace GP.Core.Navigation
{
    /// <summary>
    /// A rough distance from a beacon's signal strength, for "about 2.5 m away" when AR has no
    /// distance (marker not seen, or a tool that isn't on its shelf).
    ///
    /// Uses the usual log-distance model: distance = 10 ^ ((power at 1 m - RSSI) / (10 * n)).
    /// Indoors this is only good to a metre or so, and worse behind metal shelves, so the UI always
    /// says "about" and rounds to half metres.
    /// </summary>
    public static class BeaconDistance
    {
        /// <summary>What every GP beacon is set to broadcast as its 1 m signal (docs/setup/ble-beacons.md).</summary>
        public const int MeasuredPowerAt1M = -59;

        /// <summary>How fast the signal fades indoors: 2 is open air, 2.5 to 3 a room with furniture.</summary>
        public const double PathLossExponent = 2.5;

        private const float Nearest = 0.1f;
        private const float Farthest = 30f;

        // The signal range the meter shows: about 15 m away at the weak end, against the tool at the strong end.
        private const int WeakestShown = -95;
        private const int StrongestShown = -40;

        /// <summary>
        /// How full the signal meter is, from 0 (barely heard) to 1 (phone against the tool).
        /// Straight from the signal rather than from metres, so it moves evenly as you walk.
        /// </summary>
        public static float Strength(int smoothedRssi)
        {
            if (smoothedRssi >= 0) return 0f;
            var fraction = (smoothedRssi - WeakestShown) / (float)(StrongestShown - WeakestShown);
            return Math.Min(1f, Math.Max(0f, fraction));
        }

        /// <summary>Metres, between 0.1 and 30. Returns null for a reading that can't be a real one.</summary>
        public static float? Estimate(double smoothedRssi, int measuredPowerAt1M = MeasuredPowerAt1M, double pathLossExponent = PathLossExponent)
        {
            // RSSI is always negative; 0 or above means "no reading".
            if (smoothedRssi >= 0 || pathLossExponent <= 0) return null;
            var metres = Math.Pow(10, (measuredPowerAt1M - smoothedRssi) / (10 * pathLossExponent));
            return (float)Math.Min(Farthest, Math.Max(Nearest, metres));
        }
    }
}
