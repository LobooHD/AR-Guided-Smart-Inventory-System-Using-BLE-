using System;

namespace GP.Core.Ar
{
    /// <summary>
    /// How far the phone's clock is from the laptop's, without ever comparing the two. Each document
    /// says when the laptop wrote it; the phone notes when it arrived; the difference is the offset
    /// plus the trip. A trip only ever adds time, so the smallest difference seen is the best
    /// answer, wrong by the fastest trip (a few tenths of a second), the same for every fit.
    /// </summary>
    public sealed class ClockOffset
    {
        /// <summary>The offset is trusted from this many documents on: one alone may be an old one arriving late.</summary>
        public const int SamplesNeeded = 2;

        /// <summary>
        /// The answer creeps up by this much a second, so a fastest trip that got slower (Wi-Fi to
        /// mobile data) is followed in time instead of being remembered forever.
        /// </summary>
        public const double CreepPerSecond = 0.0005;

        /// <summary>
        /// Documents this much later than expected, several in a row, mean the laptop's clock moved:
        /// start again. Only for a service that stamps with its time of day; one that sends a
        /// steady clock can't step, so there a late document is only ever a slow trip.
        /// </summary>
        public const double StepSeconds = 1.0;

        private const int StepSamples = 3;

        private string _run;
        private double _offset;
        private double _lastArrival;
        private int _samples;
        private int _late;
        private double _lateSmallest;

        public bool HasValue => _samples >= SamplesNeeded;

        /// <summary>Add to a laptop time in seconds to get the phone's clock.</summary>
        public double Seconds => _offset;

        /// <summary>
        /// Goes up each time the offset started again or moved by a clock step. Fits placed with an
        /// older version sit at the wrong times and must go.
        /// </summary>
        public int Version { get; private set; }

        public double ToPhoneSeconds(double laptopMs) => laptopMs / 1000.0 + _offset;

        /// <summary>
        /// One document: when it arrived on the phone's clock, when the laptop says it wrote it,
        /// which run of the service wrote it, and whether that time is on the service's steady clock.
        /// </summary>
        public void Add(double arrivedAtSeconds, double sentMs, string run, bool steady = false)
        {
            if (double.IsNaN(arrivedAtSeconds) || double.IsInfinity(arrivedAtSeconds) || double.IsNaN(sentMs) || double.IsInfinity(sentMs)) return;
            run = run ?? "";
            var sample = arrivedAtSeconds - sentMs / 1000.0;
            // Another run of the service has another clock; the phone's clock going back is a new clock too.
            if (_samples == 0 || run != _run || arrivedAtSeconds < _lastArrival)
            {
                Restart(sample, arrivedAtSeconds, run);
                return;
            }

            var crept = _offset + CreepPerSecond * (arrivedAtSeconds - _lastArrival);
            _lastArrival = arrivedAtSeconds;
            _samples++;
            if (steady)
            {
                // Neither clock can step, so the smallest difference is simply the best one. The
                // fits keep the laptop's times and are placed afresh at every solve, so a better
                // offset needs nothing thrown away.
                _offset = Math.Min(sample, crept);
                return;
            }
            if (sample < crept - StepSeconds)
            {
                // Far earlier than any trip allows: the laptop's clock leapt ahead.
                Restart(sample, arrivedAtSeconds, run);
                return;
            }
            if (sample <= crept)
            {
                _offset = sample;
                _late = 0;
                return;
            }
            _offset = crept;
            if (sample - crept <= StepSeconds)
            {
                _late = 0;
                return;
            }
            // One late document is a slow trip. Several in a row are a clock that moved.
            _lateSmallest = _late == 0 ? sample : Math.Min(_lateSmallest, sample);
            if (++_late >= StepSamples) Restart(_lateSmallest, arrivedAtSeconds, run);
        }

        public void Clear()
        {
            if (_samples > 0) Version++;
            _samples = 0;
            _late = 0;
            _run = null;
        }

        private void Restart(double sample, double arrivedAtSeconds, string run)
        {
            if (_samples > 0) Version++;
            _run = run;
            _offset = sample;
            _lastArrival = arrivedAtSeconds;
            _samples = 1;
            _late = 0;
        }
    }
}
