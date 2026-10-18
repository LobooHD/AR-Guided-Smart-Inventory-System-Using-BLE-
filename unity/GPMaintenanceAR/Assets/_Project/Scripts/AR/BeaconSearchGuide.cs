using System.Collections.Generic;
using GP.Core.Navigation;
using GP.Core.Services;
using UnityEngine;

namespace GP.AR
{
    /// <summary>
    /// Finds which way a tool is by its beacon: the user turns slowly once on the spot, and
    /// <see cref="BeaconSweep"/> works out the heading where the signal is strongest (the user's
    /// body blocks it from behind). The heading comes from AR world tracking, so the arrow keeps
    /// pointing the same way in the room as the user walks. After walking a few metres the
    /// direction is out of date, so the user is asked to turn again.
    /// </summary>
    internal sealed class BeaconSearchGuide
    {
        // How far ahead of the phone the arrow's target is put, along the beacon's direction.
        private const float LookAhead = 2f;

        // The plugin's smoothing makes the signal arrive about this late, so each reading is paired
        // with where the phone was facing this long ago.
        private const double SignalLagSeconds = 1.0;

        // At most one reading per this many seconds, so a slow turn isn't dominated by one heading.
        private const double MinSampleInterval = 0.15;

        // Within this distance of where a direction was found the user is still finishing the turn,
        // so readings keep refining it. Further on they are walking, and readings taken while walking
        // all face forward, which only blurs the turn's result.
        private const float StillTurningMetres = 0.75f;

        private readonly BeaconSweep _sweep = new BeaconSweep();
        private readonly BeaconWalkCheck _walkCheck = new BeaconWalkCheck();
        private readonly Queue<(double Time, float Heading)> _headings = new Queue<(double, float)>();
        private double _lastSampleAt = double.MinValue;
        private Vector3? _direction;
        private Vector3 _foundAt;

        public BeaconSearch State { get; private set; } = BeaconSearch.NeedTurn;

        /// <summary>A point a little way off in the beacon's direction, at the phone's height; null until found.</summary>
        public Vector3? Target { get; private set; }

        /// <summary>The latest fit, for the log.</summary>
        public SweepResult? LastResult { get; private set; }

        /// <summary>True on the frame a reading was kept, so the caller can log it.</summary>
        public bool AddedSample { get; private set; }

        /// <summary>The heading the last kept reading was paired with (degrees), for the log.</summary>
        public float LastHeading { get; private set; }

        public float Coverage { get; private set; }

        public void Reset()
        {
            _sweep.Reset();
            _walkCheck.Reset();
            _headings.Clear();
            _lastSampleAt = double.MinValue;
            _direction = null;
            LastResult = null;
            Target = null;
            Coverage = 0f;
            State = BeaconSearch.NeedTurn;
        }

        /// <summary>Feeds this frame's phone pose and beacon reading. Returns true if the state changed.</summary>
        public bool Update(Vector3 phonePosition, Vector3 phoneForward, BeaconReading? reading, double now)
        {
            var before = State;
            AddedSample = false;

            var heading = Mathf.Atan2(phoneForward.x, phoneForward.z) * Mathf.Rad2Deg;
            _headings.Enqueue((now, heading));
            while (_headings.Count > 0 && now - _headings.Peek().Time > SignalLagSeconds * 3) _headings.Dequeue();

            var walked = _direction.HasValue ? Vector3.Distance(phonePosition, _foundAt) : 0f;
            if (_direction.HasValue && reading.HasValue
                && walked > BeaconWalkCheck.TurnAgainAfterMetres(reading.Value.SmoothedRssi))
            {
                // Walked on: the old direction is stale (sooner the closer the beacon is, as its
                // direction swings faster). Ask for a new turn from here.
                _direction = null;
                _sweep.Reset();
                _walkCheck.Reset();
            }

            if (_direction.HasValue && reading.HasValue
                && _walkCheck.IsWrongWay(phonePosition.x, phonePosition.z, reading.Value.SmoothedRssi))
            {
                // The signal got clearly weaker along the arrow: it was pointing the wrong way.
                _direction = null;
                _sweep.Reset();
                _walkCheck.Reset();
                Target = null;
                State = BeaconSearch.WrongWay;
                return State != before;
            }

            var turning = !_direction.HasValue || walked < StillTurningMetres;
            if (reading.HasValue && reading.Value.SmoothedRssi < 0 && now - _lastSampleAt >= MinSampleInterval)
            {
                LastHeading = HeadingAt(now - SignalLagSeconds, heading);
                // Every reading goes in the log; only those from the turn go into the sweep.
                if (!turning || _sweep.Add(LastHeading, reading.Value.SmoothedRssi, now))
                {
                    _lastSampleAt = now;
                    AddedSample = true;
                }
            }

            if (turning)
            {
                Coverage = _sweep.Coverage(now);
                LastResult = _sweep.Result(now);
                if (LastResult.HasValue && !LastResult.Value.IsTrusted && !_direction.HasValue)
                {
                    // Too far for the turn to mean anything: no arrow rather than a wrong one.
                    State = BeaconSearch.TooWeak;
                    Target = null;
                    return State != before;
                }
                if (LastResult.HasValue && LastResult.Value.IsTrusted)
                {
                    // The first direction from a turn fixes where the walk starts from.
                    if (!_direction.HasValue)
                    {
                        _foundAt = phonePosition;
                        if (reading.HasValue) _walkCheck.Start(phonePosition.x, phonePosition.z, reading.Value.SmoothedRssi);
                    }
                    var rad = LastResult.Value.HeadingDegrees * Mathf.Deg2Rad;
                    _direction = new Vector3(Mathf.Sin(rad), 0f, Mathf.Cos(rad));
                }
            }

            // After a wrong way, keep saying so until the new turn gives a direction.
            if (_direction.HasValue) State = BeaconSearch.Found;
            else if (State != BeaconSearch.WrongWay && State != BeaconSearch.TooWeak) State = BeaconSearch.NeedTurn;
            Target = _direction.HasValue ? phonePosition + _direction.Value * LookAhead : (Vector3?)null;
            return State != before;
        }

        // Where the phone was facing at `time`, from the recent history (the newest one if none is old enough).
        private float HeadingAt(double time, float fallback)
        {
            var found = fallback;
            foreach (var (t, h) in _headings)
            {
                if (t > time) break;
                found = h;
            }
            return found;
        }
    }
}
