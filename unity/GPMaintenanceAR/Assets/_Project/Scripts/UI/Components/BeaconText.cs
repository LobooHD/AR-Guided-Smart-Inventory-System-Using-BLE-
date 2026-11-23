using System.Globalization;
using GP.Core.Navigation;
using GP.Core.Services;

namespace GP.UI.Components
{
    /// <summary>
    /// How the app words how near a tool's tag is. Distances come from signal strength, which is only
    /// good to a metre or so indoors, so they are rounded to half metres and said as "about".
    /// </summary>
    public static class BeaconText
    {
        /// <summary>Short form for a list row: "Right here", "About 2.5 m".</summary>
        public static string Short(BeaconReading reading)
        {
            if (reading.Proximity == BeaconProximity.Immediate) return "Right here";
            var metres = reading.Metres;
            if (!metres.HasValue) return ProximityWord(reading.Proximity);
            if (metres.Value < 1f) return "Under 1 m";
            if (metres.Value > 10f) return "Over 10 m";
            return $"About {Round(metres.Value)} m";
        }

        /// <summary>Big number for the "how close you are" card: "3 m", "Under 1 m", "Here", or nothing without a reading.</summary>
        public static string Meter(BeaconReading? reading)
        {
            if (!reading.HasValue) return string.Empty;
            var r = reading.Value;
            if (r.Proximity == BeaconProximity.Immediate) return "Here";
            var metres = r.Metres;
            if (!metres.HasValue) return string.Empty;
            if (metres.Value < 1f) return "Under 1 m";
            if (metres.Value > 10f) return "Over 10 m";
            return $"{Round(metres.Value)} m";
        }

        /// <summary>One word for how near: "Right here", "Close", "Nearby", "Far".</summary>
        public static string ProximityWord(BeaconProximity proximity) => proximity switch
        {
            BeaconProximity.Immediate => "Right here",
            BeaconProximity.Close => "Close",
            BeaconProximity.Near => "Nearby",
            _ => "Far",
        };

        // Half metres: finer than that would only show the signal flickering.
        private static string Round(float metres) =>
            (System.Math.Round(metres * 2, System.MidpointRounding.AwayFromZero) / 2).ToString("0.#", CultureInfo.InvariantCulture);
    }
}
