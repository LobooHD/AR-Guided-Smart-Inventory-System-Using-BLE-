using System;
using System.Collections.Generic;

namespace GP.Core.Ar
{
    /// <summary>
    /// Where the camera was over the last few minutes, on the floor plan of the AR session, so a
    /// receiver fit that arrives seconds late can be matched with where the phone was back then.
    /// </summary>
    public sealed class PoseHistory
    {
        private readonly double _keepSeconds;
        private readonly double _minStepSeconds;
        private readonly double _maxGapSeconds;
        private readonly List<Sample> _samples = new List<Sample>();
        private int _first; // samples before this index are forgotten; the list is trimmed now and then

        /// <param name="keepSeconds">How far back to remember.</param>
        /// <param name="minStepSeconds">Samples closer together than this are dropped (a camera gives 30 to 60 a second; a tenth is plenty).</param>
        /// <param name="maxGapSeconds">A hole this long means the camera wasn't tracking: nothing is read across it.</param>
        public PoseHistory(double keepSeconds = 200, double minStepSeconds = 0.09, double maxGapSeconds = 0.6)
        {
            _keepSeconds = keepSeconds;
            _minStepSeconds = minStepSeconds;
            _maxGapSeconds = maxGapSeconds;
        }

        public int Count => _samples.Count - _first;

        public void Clear()
        {
            _samples.Clear();
            _first = 0;
        }

        /// <summary>
        /// Times must not go back; one that does, or isn't a number, is ignored. The facing is the
        /// way the phone's back points along the floor, length one (or zero when unknown).
        /// </summary>
        public void Add(double seconds, FloorPoint session, FloorPoint facing = default)
        {
            if (!IsFinite(seconds) || !IsFinite(session.X) || !IsFinite(session.Z)) return;
            if (!IsFinite(facing.X) || !IsFinite(facing.Z)) facing = default;
            if (Count > 0)
            {
                var last = _samples[_samples.Count - 1].Time;
                if (seconds < last + _minStepSeconds) return;
            }
            _samples.Add(new Sample(seconds, session, facing));
            while (Count > 1 && _samples[_first].Time < seconds - _keepSeconds) _first++;
            if (_first > 1024)
            {
                _samples.RemoveRange(0, _first);
                _first = 0;
            }
        }

        /// <summary>
        /// The camera's average spot between two times. False when the history doesn't cover them
        /// (too old, not yet, or tracking was lost in between).
        /// </summary>
        public bool TryMean(double from, double to, out FloorPoint mean) => TryMean(from, to, out mean, out _);

        /// <summary>
        /// As above, with the average facing over the same time: shorter than one when the phone
        /// turned meanwhile, as the pull of its facing on the fit averages out the same way.
        /// </summary>
        public bool TryMean(double from, double to, out FloorPoint mean, out FloorPoint facing)
        {
            mean = default;
            facing = default;
            if (Count == 0 || !(to >= from)) return false;
            var oldest = _samples[_first].Time;
            var newest = _samples[_samples.Count - 1].Time;
            if (from < oldest - _maxGapSeconds || to > newest + _maxGapSeconds) return false;

            // The first sample at or after `from`.
            int lo = _first, hi = _samples.Count;
            while (lo < hi)
            {
                var mid = (lo + hi) / 2;
                if (_samples[mid].Time < from) lo = mid + 1;
                else hi = mid;
            }
            var start = Math.Max(_first, lo - 1);

            // The camera's spot is taken as moving straight from one sample to the next, and as
            // standing still before the first and after the last: the average is the area under that.
            double weight = 0, x = 0, z = 0, fx = 0, fz = 0, facingWeight = 0;
            for (var i = start; i < _samples.Count; i++)
            {
                var a = _samples[i];
                if (a.Time > to) break;
                var last = i + 1 >= _samples.Count;
                var b = last ? a : _samples[i + 1];
                if (!last && b.Time - a.Time > _maxGapSeconds && b.Time > from && a.Time < to) return false;
                var t0 = Math.Max(a.Time, from);
                var t1 = last ? to : Math.Min(b.Time, to);
                if (i == start && a.Time > from)
                {
                    AddPiece(a.Point, a.Point, from, a.Time, ref weight, ref x, ref z);
                    AddPiece(a.Facing, a.Facing, from, a.Time, ref facingWeight, ref fx, ref fz);
                }
                if (t1 <= t0) continue;
                AddPiece(At(a, b, t0), At(a, b, t1), t0, t1, ref weight, ref x, ref z);
                AddPiece(Between(a.Facing, b.Facing, a.Time, b.Time, t0), Between(a.Facing, b.Facing, a.Time, b.Time, t1), t0, t1, ref facingWeight, ref fx, ref fz);
            }
            if (weight <= 0)
            {
                // From and to are the same moment.
                mean = At(_samples[start], start + 1 < _samples.Count ? _samples[start + 1] : _samples[start], from);
                facing = _samples[start].Facing;
                return true;
            }
            mean = new FloorPoint(x / weight, z / weight);
            facing = new FloorPoint(fx / facingWeight, fz / facingWeight);
            return true;
        }

        private static void AddPiece(FloorPoint p0, FloorPoint p1, double t0, double t1, ref double weight, ref double x, ref double z)
        {
            var dt = t1 - t0;
            if (dt <= 0) return;
            weight += dt;
            x += dt * (p0.X + p1.X) / 2;
            z += dt * (p0.Z + p1.Z) / 2;
        }

        private static FloorPoint At(Sample a, Sample b, double time) => Between(a.Point, b.Point, a.Time, b.Time, time);

        // Straight from one value to the next between their two times, held outside them.
        private static FloorPoint Between(FloorPoint p0, FloorPoint p1, double t0, double t1, double time)
        {
            var span = t1 - t0;
            if (span <= 0) return p0;
            var f = Math.Min(1.0, Math.Max(0.0, (time - t0) / span));
            return new FloorPoint(p0.X + (p1.X - p0.X) * f, p0.Z + (p1.Z - p0.Z) * f);
        }

        private static bool IsFinite(double v) => !double.IsNaN(v) && !double.IsInfinity(v);

        private readonly struct Sample
        {
            public Sample(double time, FloorPoint point, FloorPoint facing)
            {
                Time = time;
                Point = point;
                Facing = facing;
            }

            public double Time { get; }
            public FloorPoint Point { get; }
            public FloorPoint Facing { get; }
        }
    }
}
