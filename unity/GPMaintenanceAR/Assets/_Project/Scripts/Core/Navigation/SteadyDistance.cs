using System;
using System.Collections.Generic;

namespace GP.Core.Navigation
{
    /// <summary>
    /// The signal strength the distance on screen is worked out from, kept steady. Indoors a beacon's
    /// signal wobbles by a few dB even with nobody moving, which made the distance hop between
    /// neighbouring numbers. This averages the last few readings and only lets the number move once
    /// the average has changed by <see cref="DeadbandDb"/> (about a fifth of the distance), so it
    /// changes when the user walks, not when the signal flickers. Pure, so it is unit tested.
    /// </summary>
    public sealed class SteadyDistance
    {
        /// <summary>How far the average must move before the distance does (dB).</summary>
        public const double DeadbandDb = 2.0;

        private const int Window = 8;

        private readonly Queue<int> _recent = new Queue<int>();
        private int _sum;
        private double? _held;

        /// <summary>Adds a smoothed reading (dBm) and returns the steady value to show a distance for.</summary>
        public double Push(int smoothedRssi)
        {
            _recent.Enqueue(smoothedRssi);
            _sum += smoothedRssi;
            if (_recent.Count > Window) _sum -= _recent.Dequeue();

            var average = _sum / (double)_recent.Count;
            if (!_held.HasValue || Math.Abs(average - _held.Value) >= DeadbandDb) _held = average;
            return _held.Value;
        }
    }
}
