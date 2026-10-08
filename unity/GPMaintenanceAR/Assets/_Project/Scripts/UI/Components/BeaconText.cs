using System.Globalization;
using GP.Core.Navigation;
using GP.Core.Services;

namespace GP.UI.Components
{
    /// <summary>
    /// How the app words a beacon reading. Distances come from signal strength, which is only good
    /// to a metre or so indoors, so they are rounded to half metres and always said as "about".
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

        /// <summary>Sentence for the Tracking screen: "About 2.5 m away (from the tool's beacon)".</summary>
        public static string Distance(BeaconReading? reading)
        {
            if (!reading.HasValue) return "No signal from the tool's beacon yet";
            var r = reading.Value;
            if (r.Proximity == BeaconProximity.Immediate) return "Right next to you";
            var metres = r.Metres;
            if (!metres.HasValue) return string.Empty;
            if (metres.Value < 1f) return "Less than 1 m away (from the tool's beacon)";
            if (metres.Value > 10f) return "More than 10 m away (from the tool's beacon)";
            return $"About {Round(metres.Value)} m away (from the tool's beacon)";
        }

        /// <summary>Big number for the signal meter: "3 m", "Under 1 m", "Here", or a dash without a signal.</summary>
        public static string Meter(BeaconReading? reading)
        {
            if (!reading.HasValue) return "–";
            var r = reading.Value;
            if (r.Proximity == BeaconProximity.Immediate) return "Here";
            var metres = r.Metres;
            if (!metres.HasValue) return "–";
            if (metres.Value < 1f) return "Under 1 m";
            if (metres.Value > 10f) return "10+ m";
            return $"{Round(metres.Value)} m";
        }

        private static string ProximityWord(BeaconProximity proximity) => proximity switch
        {
            BeaconProximity.Close => "Close",
            BeaconProximity.Near => "Nearby",
            _ => "Far",
        };

        // Half metres: finer than that would only show the signal flickering.
        private static string Round(float metres) =>
            (System.Math.Round(metres * 2, System.MidpointRounding.AwayFromZero) / 2).ToString("0.#", CultureInfo.InvariantCulture);
    }
}
