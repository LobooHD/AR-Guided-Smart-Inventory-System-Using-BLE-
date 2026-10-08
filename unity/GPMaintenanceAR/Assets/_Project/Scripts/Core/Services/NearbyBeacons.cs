using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Navigation;

namespace GP.Core.Services
{
    /// <summary>
    /// Remembers how near each beacon is, for the "Tools near you" list. Fed from the scanner's
    /// changes; a beacon that goes quiet drops off. Pure, so it is unit tested without a phone.
    /// </summary>
    public sealed class NearbyBeacons
    {
        private readonly Dictionary<string, BeaconProximity> _proximity = new Dictionary<string, BeaconProximity>();

        /// <summary>Raised after any change, on the thread that called <see cref="Update"/>.</summary>
        public event Action Changed;

        public void Update(string beaconId, BeaconProximity proximity)
        {
            if (string.IsNullOrEmpty(beaconId)) return;

            var changed = proximity == BeaconProximity.Unknown
                ? _proximity.Remove(beaconId)
                : !_proximity.TryGetValue(beaconId, out var old) || old != proximity;
            if (proximity != BeaconProximity.Unknown) _proximity[beaconId] = proximity;
            if (changed) Changed?.Invoke();
        }

        public BeaconProximity ProximityOf(string beaconId) =>
            beaconId != null && _proximity.TryGetValue(beaconId, out var p) ? p : BeaconProximity.Unknown;

        /// <summary>Nearest first; beacons at the same step in a fixed order, so the list doesn't shuffle.</summary>
        public IReadOnlyList<KeyValuePair<string, BeaconProximity>> Nearest(int max) =>
            _proximity
                .OrderByDescending(p => p.Value)
                .ThenBy(p => p.Key, StringComparer.Ordinal)
                .Take(Math.Max(0, max))
                .ToList();

        public void Clear()
        {
            if (_proximity.Count == 0) return;
            _proximity.Clear();
            Changed?.Invoke();
        }
    }
}
