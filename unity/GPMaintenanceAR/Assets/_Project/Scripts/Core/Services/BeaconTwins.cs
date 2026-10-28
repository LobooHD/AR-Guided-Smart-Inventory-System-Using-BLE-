using System.Collections.Generic;
using GP.Core.Domain;
using GP.Core.Navigation;

namespace GP.Core.Services
{
    /// <summary>
    /// Folds a tool's channel sets (BeaconId.ChannelMajors) into the one tool the rest of the app
    /// knows. The plugin smooths each set on its own; the tool reads as its strongest set, and is
    /// lost only when every set is. Without this, holding the phone to a tool with three sets would
    /// open the tool and then "unknown beacon" twice.
    /// </summary>
    public sealed class BeaconTwins
    {
        // tool id -> (set id -> latest reading)
        private readonly Dictionary<string, Dictionary<string, (BeaconProximity Proximity, int Rssi)>> _sets =
            new Dictionary<string, Dictionary<string, (BeaconProximity, int)>>();

        /// <summary>
        /// Takes one set's reading (Unknown when the plugin lost it) and returns the tool's id with
        /// its combined reading: the strongest set's, or Unknown once no set is heard.
        /// </summary>
        public (string ToolId, BeaconProximity Proximity, int Rssi) Update(string normalizedId, BeaconProximity proximity, int rssi)
        {
            var toolId = BeaconId.ToolOf(normalizedId);
            if (!_sets.TryGetValue(toolId, out var sets))
            {
                if (proximity == BeaconProximity.Unknown) return (toolId, BeaconProximity.Unknown, 0);
                _sets[toolId] = sets = new Dictionary<string, (BeaconProximity, int)>();
            }

            if (proximity == BeaconProximity.Unknown) sets.Remove(normalizedId);
            else sets[normalizedId] = (proximity, rssi);

            if (sets.Count == 0)
            {
                _sets.Remove(toolId);
                return (toolId, BeaconProximity.Unknown, 0);
            }

            var best = (Proximity: BeaconProximity.Unknown, Rssi: int.MinValue);
            foreach (var reading in sets.Values)
            {
                if (reading.Rssi > best.Rssi) best = reading;
            }
            return (toolId, best.Proximity, best.Rssi);
        }

        /// <summary>Forgets everything, as when scanning stops.</summary>
        public void Clear() => _sets.Clear();
    }
}
