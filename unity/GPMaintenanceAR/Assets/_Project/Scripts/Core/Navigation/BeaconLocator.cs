using System;
using System.Collections.Generic;

namespace GP.Core.Navigation
{
    /// <summary>Where the search for a beacon's position stands.</summary>
    public enum BeaconSearch
    {
        /// <summary>Not enough readings from different spots yet: keep walking.</summary>
        NeedMoreWalking,

        /// <summary>The walk so far is a straight line, so the beacon could be on either side: step sideways.</summary>
        NeedSideways,

        /// <summary>There is an estimate of where the beacon is.</summary>
        Found,
    }

    /// <summary>An estimated beacon position on the floor, in the AR session's metres.</summary>
    public readonly struct BeaconEstimate
    {
        public BeaconEstimate(float x, float z, float errorMetres)
        {
            X = x;
            Z = z;
            ErrorMetres = errorMetres;
        }

        public float X { get; }
        public float Z { get; }

        /// <summary>How badly the readings disagree with this spot (root mean square, metres).</summary>
        public float ErrorMetres { get; }
    }

    /// <summary>
    /// Works out where a beacon is from distance readings taken at different spots, so the AR arrow
    /// can point at a tool that isn't on its shelf. One reading only says "about 3 m away, somewhere
    /// around you"; readings from spots a few steps apart narrow that down to one place, the way
    /// circles drawn around each spot cross.
    ///
    /// The phone's position comes from AR world tracking (no marker needed), the distance from the
    /// beacon's signal (<see cref="BeaconDistance"/>). Both are rough, so the answer is the spot that
    /// fits all readings best, found by searching a grid, with near readings counting more because
    /// they are more accurate. Old readings are dropped, so the estimate follows a tool someone is
    /// carrying around. Pure, so it is unit tested without a phone.
    /// </summary>
    public sealed class BeaconLocator
    {
        private readonly struct Sample
        {
            public Sample(float x, float z, float distance, double time)
            {
                X = x;
                Z = z;
                Distance = distance;
                Time = time;
            }

            public float X { get; }
            public float Z { get; }
            public float Distance { get; }
            public double Time { get; }
        }

        private const int MinSamples = 5;
        private const float SearchMargin = 2f;
        private const float MaxSearchRadius = 25f;
        private const float CoarseStep = 0.5f;
        private const float FineStep = 0.1f;

        private readonly List<Sample> _samples = new List<Sample>();
        private readonly float _minStepMetres;
        private readonly double _minSecondsAtOneSpot;
        private readonly double _maxAgeSeconds;
        private readonly int _maxSamples;
        private readonly float _minSpreadMetres;
        private readonly float _minSidewaysMetres;

        /// <param name="minStepMetres">A new spot must be this far from the last one...</param>
        /// <param name="minSecondsAtOneSpot">...or this long after it, to count as a new reading.</param>
        /// <param name="maxAgeSeconds">Readings older than this are dropped.</param>
        /// <param name="maxSamples">At most this many readings are kept (oldest go first).</param>
        /// <param name="minSpreadMetres">The walk must cover about this much ground along its main line.</param>
        /// <param name="minSidewaysMetres">And about this much across it, or the beacon could be on either side.</param>
        public BeaconLocator(
            float minStepMetres = 0.3f, double minSecondsAtOneSpot = 1.0, double maxAgeSeconds = 45,
            int maxSamples = 60, float minSpreadMetres = 0.6f, float minSidewaysMetres = 0.25f)
        {
            _minStepMetres = minStepMetres;
            _minSecondsAtOneSpot = minSecondsAtOneSpot;
            _maxAgeSeconds = maxAgeSeconds;
            _maxSamples = Math.Max(MinSamples, maxSamples);
            _minSpreadMetres = minSpreadMetres;
            _minSidewaysMetres = minSidewaysMetres;
        }

        public int SampleCount => _samples.Count;

        public void Reset() => _samples.Clear();

        /// <summary>Adds a reading taken with the phone at (x, z). Returns false if it was too soon or too close to the last one.</summary>
        public bool AddSample(float x, float z, float distanceMetres, double timeSeconds)
        {
            if (!IsFinite(x) || !IsFinite(z) || !IsFinite(distanceMetres) || distanceMetres <= 0) return false;

            Expire(timeSeconds);
            if (_samples.Count > 0)
            {
                var last = _samples[_samples.Count - 1];
                var moved = Hypot(x - last.X, z - last.Z);
                if (moved < _minStepMetres && timeSeconds - last.Time < _minSecondsAtOneSpot) return false;
            }

            _samples.Add(new Sample(x, z, distanceMetres, timeSeconds));
            if (_samples.Count > _maxSamples) _samples.RemoveAt(0);
            return true;
        }

        /// <summary>How far the search has got, as of <paramref name="nowSeconds"/>.</summary>
        public BeaconSearch State(double nowSeconds)
        {
            Expire(nowSeconds);
            if (_samples.Count < MinSamples) return BeaconSearch.NeedMoreWalking;

            Spread(out var along, out var across);
            if (along < _minSpreadMetres) return BeaconSearch.NeedMoreWalking;
            if (across < _minSidewaysMetres) return BeaconSearch.NeedSideways;
            return BeaconSearch.Found;
        }

        /// <summary>The best guess of where the beacon is, or null until <see cref="State"/> says Found.</summary>
        public BeaconEstimate? Estimate(double nowSeconds)
        {
            if (State(nowSeconds) != BeaconSearch.Found) return null;

            float minX = float.MaxValue, maxX = float.MinValue, minZ = float.MaxValue, maxZ = float.MinValue, maxD = 0f;
            foreach (var s in _samples)
            {
                minX = Math.Min(minX, s.X);
                maxX = Math.Max(maxX, s.X);
                minZ = Math.Min(minZ, s.Z);
                maxZ = Math.Max(maxZ, s.Z);
                maxD = Math.Max(maxD, s.Distance);
            }
            var reach = Math.Min(MaxSearchRadius, maxD + SearchMargin);

            // Coarse pass over everywhere the beacon could be, then a fine pass around the best cell.
            var best = Search(minX - reach, maxX + reach, minZ - reach, maxZ + reach, CoarseStep, out var bestX, out var bestZ);
            best = Search(bestX - CoarseStep, bestX + CoarseStep, bestZ - CoarseStep, bestZ + CoarseStep, FineStep, out bestX, out bestZ);

            var totalWeight = 0.0;
            foreach (var s in _samples) totalWeight += Weight(s);
            return new BeaconEstimate(bestX, bestZ, (float)Math.Sqrt(best / totalWeight));
        }

        private double Search(float x0, float x1, float z0, float z1, float step, out float bestX, out float bestZ)
        {
            var bestCost = double.MaxValue;
            bestX = x0;
            bestZ = z0;
            for (var x = x0; x <= x1 + step * 0.5f; x += step)
            {
                for (var z = z0; z <= z1 + step * 0.5f; z += step)
                {
                    var cost = Cost(x, z);
                    if (cost < bestCost)
                    {
                        bestCost = cost;
                        bestX = x;
                        bestZ = z;
                    }
                }
            }
            return bestCost;
        }

        // How badly a beacon at (x, z) disagrees with the readings.
        private double Cost(float x, float z)
        {
            var cost = 0.0;
            foreach (var s in _samples)
            {
                var miss = Hypot(x - s.X, z - s.Z) - s.Distance;
                cost += Weight(s) * miss * miss;
            }
            return cost;
        }

        // A signal-strength distance is far more trustworthy at 1 m than at 8 m.
        private static double Weight(Sample s) => 1.0 / (0.5 + s.Distance);

        // Standard deviation of the walk along its main line and across it (the 2x2 covariance's eigenvalues).
        private void Spread(out float along, out float across)
        {
            double mx = 0, mz = 0;
            foreach (var s in _samples)
            {
                mx += s.X;
                mz += s.Z;
            }
            mx /= _samples.Count;
            mz /= _samples.Count;

            double sxx = 0, szz = 0, sxz = 0;
            foreach (var s in _samples)
            {
                var dx = s.X - mx;
                var dz = s.Z - mz;
                sxx += dx * dx;
                szz += dz * dz;
                sxz += dx * dz;
            }
            sxx /= _samples.Count;
            szz /= _samples.Count;
            sxz /= _samples.Count;

            var mid = (sxx + szz) / 2;
            var half = Math.Sqrt(Math.Max(0, (sxx - szz) * (sxx - szz) / 4 + sxz * sxz));
            along = (float)Math.Sqrt(Math.Max(0, mid + half));
            across = (float)Math.Sqrt(Math.Max(0, mid - half));
        }

        private void Expire(double nowSeconds) =>
            _samples.RemoveAll(s => nowSeconds - s.Time > _maxAgeSeconds);

        private static float Hypot(float dx, float dz) => (float)Math.Sqrt(dx * dx + dz * dz);

        private static bool IsFinite(float value) => !float.IsNaN(value) && !float.IsInfinity(value);
    }
}
