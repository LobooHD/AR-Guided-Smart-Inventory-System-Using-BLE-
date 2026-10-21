using System;
using System.Collections.Generic;

namespace GP.Core.Navigation
{
    /// <summary>Where the search for a beacon's direction stands.</summary>
    public enum BeaconSearch
    {
        /// <summary>No direction yet: the user should turn slowly once in a full circle.</summary>
        NeedTurn,

        /// <summary>There is a direction in which the beacon is.</summary>
        Found,

        /// <summary>Two turns crossed: the beacon's spot is known, and the arrow points at it without more turns.</summary>
        Located,

        /// <summary>The signal got weaker along the arrow, so the direction was wrong: turn once more.</summary>
        WrongWay,

        /// <summary>
        /// The turn was too far from the beacon to trust: walk until the signal is stronger, then turn.
        /// </summary>
        TooWeak,
    }

    /// <summary>Which way a beacon is, from a turn on the spot.</summary>
    public readonly struct SweepResult
    {
        public SweepResult(float headingDegrees, float amplitudeDb, float coverageDegrees, float meanRssi = 0f)
        {
            HeadingDegrees = headingDegrees;
            AmplitudeDb = amplitudeDb;
            CoverageDegrees = coverageDegrees;
            MeanRssi = meanRssi;
        }

        /// <summary>The turn's average signal (dBm): how far away the beacon was.</summary>
        public float MeanRssi { get; }

        /// <summary>
        /// Below this average signal a turn's direction is not worth showing. From the walks so far:
        /// turns at -77 to -79 dBm were within 15 degrees, at -84 to -88 dBm 55 and 106 degrees off,
        /// because far away the echoes off the walls are as strong as the signal itself. A turn at
        /// -80 dBm on 21 October pointed 100 degrees off, so the line is drawn a little nearer.
        /// </summary>
        public const float WeakestTrusted = -79f;

        public bool IsTrusted => MeanRssi >= WeakestTrusted;

        /// <summary>The heading with the strongest signal: 0 is the AR session's +Z, 90 is +X.</summary>
        public float HeadingDegrees { get; }

        /// <summary>How much stronger the signal is facing the beacon than facing away, halved (dB).</summary>
        public float AmplitudeDb { get; }

        public float CoverageDegrees { get; }
    }

    /// <summary>
    /// Finds which way a beacon is while the user turns slowly on the spot. The user's body blocks
    /// part of the signal when the beacon is behind them, so the reading is strongest facing the
    /// beacon and weakest facing away. This fits a single smooth wave (signal against heading)
    /// through the readings of the turn and takes its peak, which uses every reading rather than
    /// trusting the single strongest one. It only answers once the turn covered most of a circle
    /// and the wave clearly stands out from the noise. Pure, so it is unit tested without a phone.
    /// </summary>
    public sealed class BeaconSweep
    {
        private readonly struct Sample
        {
            public Sample(float heading, float rssi, double time)
            {
                Heading = heading;
                Rssi = rssi;
                Time = time;
            }

            public float Heading { get; }
            public float Rssi { get; }
            public double Time { get; }
        }

        private readonly List<Sample> _samples = new List<Sample>();
        private readonly double _windowSeconds;
        private readonly float _minCoverageDegrees;
        private readonly float _minAmplitudeDb;
        private readonly int _minSamples;
        private readonly float _minConfidence;

        /// <param name="windowSeconds">Only readings this recent count; one slow turn fits in it.</param>
        /// <param name="minCoverageDegrees">How much of a full circle the turn must cover.</param>
        /// <param name="minAmplitudeDb">A wave flatter than this is too weak to point anywhere.</param>
        /// <param name="minSamples">At least this many readings.</param>
        /// <param name="minConfidence">How many times its own uncertainty the wave must be.</param>
        // Three quarters of a circle is enough to place the wave's peak; the arrow then shows while
        // the user finishes the turn, and the rest of the turn refines it.
        // The window must hold a whole slow turn: my slowest on 21 October took 34 s.
        public BeaconSweep(double windowSeconds = 40, float minCoverageDegrees = 270, float minAmplitudeDb = 1.5f,
            int minSamples = 8, float minConfidence = 3f)
        {
            _windowSeconds = windowSeconds;
            _minCoverageDegrees = minCoverageDegrees;
            _minAmplitudeDb = minAmplitudeDb;
            _minSamples = minSamples;
            _minConfidence = minConfidence;
        }

        public int SampleCount => _samples.Count;

        public void Reset() => _samples.Clear();

        /// <summary>Adds a reading (smoothed RSSI, dBm) taken facing <paramref name="headingDegrees"/>.</summary>
        public bool Add(float headingDegrees, float rssi, double timeSeconds)
        {
            if (float.IsNaN(headingDegrees) || float.IsInfinity(headingDegrees) || float.IsNaN(rssi) || rssi >= 0) return false;
            _samples.Add(new Sample(Normalize(headingDegrees), rssi, timeSeconds));
            Expire(timeSeconds);
            return true;
        }

        /// <summary>
        /// How much of a circle the recent readings cover, in degrees: a full circle minus the
        /// widest stretch with no reading (readings can be 10 to 30 degrees apart when turning).
        /// </summary>
        public float Coverage(double nowSeconds)
        {
            Expire(nowSeconds);
            if (_samples.Count < 2) return 0f;
            var headings = new List<float>(_samples.Count);
            foreach (var s in _samples) headings.Add(s.Heading);
            headings.Sort();
            var widestGap = 360f - headings[headings.Count - 1] + headings[0];
            for (var i = 1; i < headings.Count; i++) widestGap = Math.Max(widestGap, headings[i] - headings[i - 1]);
            return 360f - widestGap;
        }

        /// <summary>The direction of the beacon, or null until the turn is enough to tell.</summary>
        public SweepResult? Result(double nowSeconds)
        {
            var coverage = Coverage(nowSeconds);
            if (_samples.Count < _minSamples || coverage < _minCoverageDegrees) return null;

            // Least squares fit of rssi = a + b*cos(h) + c*sin(h).
            var m = new double[3, 3];
            var v = new double[3];
            foreach (var s in _samples)
            {
                var rad = s.Heading * Math.PI / 180;
                var row = new[] { 1, Math.Cos(rad), Math.Sin(rad) };
                for (var i = 0; i < 3; i++)
                {
                    v[i] += row[i] * s.Rssi;
                    for (var j = 0; j < 3; j++) m[i, j] += row[i] * row[j];
                }
            }
            if (!Solve(m, v, out var coef)) return null;

            var amplitude = Math.Sqrt(coef[1] * coef[1] + coef[2] * coef[2]);
            if (amplitude < _minAmplitudeDb) return null;

            // Noise left over after the wave; the amplitude's error is about noise * sqrt(2 / n).
            double residual = 0;
            foreach (var s in _samples)
            {
                var rad = s.Heading * Math.PI / 180;
                var e = s.Rssi - (coef[0] + coef[1] * Math.Cos(rad) + coef[2] * Math.Sin(rad));
                residual += e * e;
            }
            var noise = Math.Sqrt(residual / Math.Max(1, _samples.Count - 3));
            var amplitudeError = Math.Max(1e-6, noise * Math.Sqrt(2.0 / _samples.Count));
            if (amplitude / amplitudeError < _minConfidence) return null;

            var heading = (float)(Math.Atan2(coef[2], coef[1]) * 180 / Math.PI);
            return new SweepResult(Normalize(heading), (float)amplitude, coverage, (float)coef[0]);
        }

        // Solves the 3x3 system m * x = v by Gaussian elimination with pivoting.
        private static bool Solve(double[,] m, double[] v, out double[] x)
        {
            x = new double[3];
            var a = (double[,])m.Clone();
            var b = (double[])v.Clone();
            for (var col = 0; col < 3; col++)
            {
                var pivot = col;
                for (var r = col + 1; r < 3; r++) if (Math.Abs(a[r, col]) > Math.Abs(a[pivot, col])) pivot = r;
                if (Math.Abs(a[pivot, col]) < 1e-9) return false;
                if (pivot != col)
                {
                    for (var c = 0; c < 3; c++) (a[col, c], a[pivot, c]) = (a[pivot, c], a[col, c]);
                    (b[col], b[pivot]) = (b[pivot], b[col]);
                }
                for (var r = col + 1; r < 3; r++)
                {
                    var f = a[r, col] / a[col, col];
                    for (var c = col; c < 3; c++) a[r, c] -= f * a[col, c];
                    b[r] -= f * b[col];
                }
            }
            for (var r = 2; r >= 0; r--)
            {
                var sum = b[r];
                for (var c = r + 1; c < 3; c++) sum -= a[r, c] * x[c];
                x[r] = sum / a[r, r];
            }
            return true;
        }

        private void Expire(double nowSeconds) => _samples.RemoveAll(s => nowSeconds - s.Time > _windowSeconds);

        private static float Normalize(float degrees)
        {
            var d = degrees % 360f;
            return d < 0 ? d + 360f : d;
        }
    }
}
