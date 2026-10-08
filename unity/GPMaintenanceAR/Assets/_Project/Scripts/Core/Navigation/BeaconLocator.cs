using System;
using System.Collections.Generic;

namespace GP.Core.Navigation
{
    /// <summary>Where the search for a beacon's direction stands.</summary>
    public enum BeaconSearch
    {
        /// <summary>Not enough readings from different spots yet: keep walking.</summary>
        NeedMoreWalking,

        /// <summary>The walk so far is a straight line, so the beacon could be on either side: step sideways.</summary>
        NeedSideways,

        /// <summary>There is a direction in which the signal clearly gets stronger.</summary>
        Found,
    }

    /// <summary>Which way the beacon's signal gets stronger, on the floor, in the AR session's axes.</summary>
    public readonly struct BeaconBearing
    {
        public BeaconBearing(float dirX, float dirZ, float dbPerMetre)
        {
            DirX = dirX;
            DirZ = dirZ;
            DbPerMetre = dbPerMetre;
        }

        /// <summary>Unit vector towards stronger signal.</summary>
        public float DirX { get; }
        public float DirZ { get; }

        /// <summary>How fast the signal grows that way. A few dB per metre is a clear lead.</summary>
        public float DbPerMetre { get; }
    }

    /// <summary>
    /// Works out which way to walk to a beacon from readings taken at different spots, so the AR
    /// arrow can point at a tool that isn't on its shelf.
    ///
    /// Measured on the phone, a beacon's signal jumps by 10 to 25 dB within a metre (the user's body,
    /// how the phone is held), so turning the signal into metres and drawing circles is far too rough.
    /// What does hold is the trend: over a few steps the signal is stronger on the beacon's side. So
    /// this fits a tilted plane through the recent readings (signal against position) and points
    /// along its slope, the "warmer" direction, only once the slope clearly stands out from the
    /// noise. Recent readings count more, so it keeps up with the user and with a tool someone is
    /// carrying. Pure, so it is unit tested without a phone.
    /// </summary>
    public sealed class BeaconLocator
    {
        private readonly struct Sample
        {
            public Sample(float x, float z, float rssi, double time)
            {
                X = x;
                Z = z;
                Rssi = rssi;
                Time = time;
            }

            public float X { get; }
            public float Z { get; }
            public float Rssi { get; }
            public double Time { get; }
        }

        private const int MinSamples = 6;

        private readonly List<Sample> _samples = new List<Sample>();
        private readonly float _minStepMetres;
        private readonly double _minSecondsAtOneSpot;
        private readonly double _maxAgeSeconds;
        private readonly double _halfLifeSeconds;
        private readonly int _maxSamples;
        private readonly float _minSpreadMetres;
        private readonly float _minSidewaysMetres;
        private readonly float _minDbPerMetre;
        private readonly float _minConfidence;

        /// <param name="minStepMetres">A new spot must be this far from the last one...</param>
        /// <param name="minSecondsAtOneSpot">...or this long after it, to count as a new reading.</param>
        /// <param name="maxAgeSeconds">Readings older than this are dropped.</param>
        /// <param name="halfLifeSeconds">A reading this old counts half as much as a new one.</param>
        /// <param name="maxSamples">At most this many readings are kept (oldest go first).</param>
        /// <param name="minSpreadMetres">The walk must cover about this much ground along its main line.</param>
        /// <param name="minSidewaysMetres">And about this much across it, or the beacon could be on either side.</param>
        /// <param name="minDbPerMetre">A slope gentler than this is too weak to point anywhere.</param>
        /// <param name="minConfidence">How many times its own uncertainty the slope must be.</param>
        public BeaconLocator(
            float minStepMetres = 0.25f, double minSecondsAtOneSpot = 1.0, double maxAgeSeconds = 25,
            double halfLifeSeconds = 10, int maxSamples = 60, float minSpreadMetres = 0.5f,
            float minSidewaysMetres = 0.2f, float minDbPerMetre = 1.5f, float minConfidence = 2f)
        {
            _minStepMetres = minStepMetres;
            _minSecondsAtOneSpot = minSecondsAtOneSpot;
            _maxAgeSeconds = maxAgeSeconds;
            _halfLifeSeconds = halfLifeSeconds;
            _maxSamples = Math.Max(MinSamples, maxSamples);
            _minSpreadMetres = minSpreadMetres;
            _minSidewaysMetres = minSidewaysMetres;
            _minDbPerMetre = minDbPerMetre;
            _minConfidence = minConfidence;
        }

        public int SampleCount => _samples.Count;

        public void Reset() => _samples.Clear();

        /// <summary>Adds a reading (smoothed RSSI, dBm) taken with the phone at (x, z). Returns false if too soon or too close to the last one.</summary>
        public bool AddSample(float x, float z, float rssi, double timeSeconds)
        {
            if (!IsFinite(x) || !IsFinite(z) || !IsFinite(rssi) || rssi >= 0) return false;

            Expire(timeSeconds);
            if (_samples.Count > 0)
            {
                var last = _samples[_samples.Count - 1];
                var moved = Hypot(x - last.X, z - last.Z);
                if (moved < _minStepMetres && timeSeconds - last.Time < _minSecondsAtOneSpot) return false;
            }

            _samples.Add(new Sample(x, z, rssi, timeSeconds));
            if (_samples.Count > _maxSamples) _samples.RemoveAt(0);
            return true;
        }

        /// <summary>How far the search has got, as of <paramref name="nowSeconds"/>.</summary>
        public BeaconSearch State(double nowSeconds) => Solve(nowSeconds, out _);

        /// <summary>Which way the signal gets stronger, or null until <see cref="State"/> says Found.</summary>
        public BeaconBearing? Bearing(double nowSeconds) =>
            Solve(nowSeconds, out var bearing) == BeaconSearch.Found ? bearing : (BeaconBearing?)null;

        private BeaconSearch Solve(double now, out BeaconBearing bearing)
        {
            bearing = default;
            Expire(now);
            if (_samples.Count < MinSamples) return BeaconSearch.NeedMoreWalking;

            // Weighted means; newer readings weigh more.
            double sw = 0, mx = 0, mz = 0, mr = 0;
            var weights = new double[_samples.Count];
            for (var i = 0; i < _samples.Count; i++)
            {
                var s = _samples[i];
                var w = Math.Pow(0.5, (now - s.Time) / _halfLifeSeconds);
                weights[i] = w;
                sw += w;
                mx += w * s.X;
                mz += w * s.Z;
                mr += w * s.Rssi;
            }
            mx /= sw;
            mz /= sw;
            mr /= sw;

            // Spread of the walk (weighted covariance) and the signal's covariance with position.
            double sxx = 0, szz = 0, sxz = 0, sxr = 0, szr = 0;
            for (var i = 0; i < _samples.Count; i++)
            {
                var s = _samples[i];
                var w = weights[i];
                var dx = s.X - mx;
                var dz = s.Z - mz;
                var dr = s.Rssi - mr;
                sxx += w * dx * dx;
                szz += w * dz * dz;
                sxz += w * dx * dz;
                sxr += w * dx * dr;
                szr += w * dz * dr;
            }

            var mid = (sxx + szz) / 2;
            var half = Math.Sqrt(Math.Max(0, (sxx - szz) * (sxx - szz) / 4 + sxz * sxz));
            var along = Math.Sqrt(Math.Max(0, (mid + half) / sw));
            var across = Math.Sqrt(Math.Max(0, (mid - half) / sw));
            if (along < _minSpreadMetres) return BeaconSearch.NeedMoreWalking;
            if (across < _minSidewaysMetres) return BeaconSearch.NeedSideways;

            // Least squares slope: [sxx sxz; sxz szz] * g = [sxr; szr].
            var det = sxx * szz - sxz * sxz;
            if (det <= 1e-9) return BeaconSearch.NeedSideways;
            var gx = (szz * sxr - sxz * szr) / det;
            var gz = (sxx * szr - sxz * sxr) / det;
            var slope = Math.Sqrt(gx * gx + gz * gz);
            if (slope < _minDbPerMetre) return BeaconSearch.NeedMoreWalking;

            // How sure: the slope against its own standard error, from what the plane leaves unexplained.
            double residual = 0;
            for (var i = 0; i < _samples.Count; i++)
            {
                var s = _samples[i];
                var e = (s.Rssi - mr) - gx * (s.X - mx) - gz * (s.Z - mz);
                residual += weights[i] * e * e;
            }
            var effectiveCount = sw * sw / SumOfSquares(weights);
            var variance = residual / sw * effectiveCount / Math.Max(1, effectiveCount - 3);
            // Variance of the slope along its own direction: variance * u' * inverse(S) * u.
            var ux = gx / slope;
            var uz = gz / slope;
            var alongSpread = (szz * ux * ux - 2 * sxz * ux * uz + sxx * uz * uz) / det;
            var slopeError = Math.Sqrt(Math.Max(1e-12, variance * alongSpread));
            if (slope / slopeError < _minConfidence) return BeaconSearch.NeedMoreWalking;

            bearing = new BeaconBearing((float)ux, (float)uz, (float)slope);
            return BeaconSearch.Found;
        }

        private static double SumOfSquares(double[] values)
        {
            double total = 0;
            foreach (var v in values) total += v * v;
            return total;
        }

        private void Expire(double nowSeconds) =>
            _samples.RemoveAll(s => nowSeconds - s.Time > _maxAgeSeconds);

        private static float Hypot(float dx, float dz) => (float)Math.Sqrt(dx * dx + dz * dz);

        private static bool IsFinite(float value) => !float.IsNaN(value) && !float.IsInfinity(value);
    }
}
