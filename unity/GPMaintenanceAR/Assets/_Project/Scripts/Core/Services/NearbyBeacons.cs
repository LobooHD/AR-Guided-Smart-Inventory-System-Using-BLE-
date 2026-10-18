using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Navigation;

namespace GP.Core.Services
{
    /// <summary>How near one beacon is: the plugin's step and the smoothed signal strength.</summary>
    public readonly struct BeaconReading
    {
        public BeaconReading(string beaconId, BeaconProximity proximity, int smoothedRssi, double? steadyRssi = null)
        {
            BeaconId = beaconId;
            Proximity = proximity;
            SmoothedRssi = smoothedRssi;
            SteadyRssi = steadyRssi ?? smoothedRssi;
        }

        public string BeaconId { get; }
        public BeaconProximity Proximity { get; }
        public int SmoothedRssi { get; }

        /// <summary>The signal held steady for the distance on screen (see <see cref="SteadyDistance"/>).</summary>
        public double SteadyRssi { get; }

        /// <summary>Rough metres from the steady signal, or null without a reading.</summary>
        public float? Metres => BeaconDistance.Estimate(SteadyRssi);
    }

    /// <summary>
    /// Remembers how near each beacon is, for "Tools near you" and for tracking a tool by its
    /// beacon. Fed from the scanner; a beacon that goes quiet drops off. Pure, so it is unit tested
    /// without a phone.
    /// </summary>
    public sealed class NearbyBeacons
    {
        private readonly Dictionary<string, BeaconReading> _readings = new Dictionary<string, BeaconReading>();
        private readonly Dictionary<string, SteadyDistance> _steady = new Dictionary<string, SteadyDistance>();

        /// <summary>Raised after any change, on the thread that called <see cref="Update"/>.</summary>
        public event Action Changed;

        public void Update(string beaconId, BeaconProximity proximity, int smoothedRssi)
        {
            if (string.IsNullOrEmpty(beaconId)) return;

            bool changed;
            if (proximity == BeaconProximity.Unknown)
            {
                changed = _readings.Remove(beaconId);
                _steady.Remove(beaconId);
            }
            else
            {
                if (!_steady.TryGetValue(beaconId, out var steady)) _steady[beaconId] = steady = new SteadyDistance();
                var next = new BeaconReading(beaconId, proximity, smoothedRssi, steady.Push(smoothedRssi));
                changed = !_readings.TryGetValue(beaconId, out var old)
                          || old.Proximity != proximity || old.SmoothedRssi != smoothedRssi;
                _readings[beaconId] = next;
            }
            if (changed) Changed?.Invoke();
        }

        public BeaconProximity ProximityOf(string beaconId) =>
            beaconId != null && _readings.TryGetValue(beaconId, out var r) ? r.Proximity : BeaconProximity.Unknown;

        /// <summary>The latest reading, or null if the beacon isn't heard right now.</summary>
        public BeaconReading? ReadingOf(string beaconId) =>
            beaconId != null && _readings.TryGetValue(beaconId, out var r) ? r : (BeaconReading?)null;

        /// <summary>Nearest first (strongest signal); ties in a fixed order, so the list doesn't shuffle.</summary>
        public IReadOnlyList<BeaconReading> Nearest(int max) =>
            _readings.Values
                .OrderByDescending(r => r.Proximity)
                .ThenByDescending(r => r.SmoothedRssi)
                .ThenBy(r => r.BeaconId, StringComparer.Ordinal)
                .Take(Math.Max(0, max))
                .ToList();

        public void Clear()
        {
            _steady.Clear();
            if (_readings.Count == 0) return;
            _readings.Clear();
            Changed?.Invoke();
        }
    }
}
