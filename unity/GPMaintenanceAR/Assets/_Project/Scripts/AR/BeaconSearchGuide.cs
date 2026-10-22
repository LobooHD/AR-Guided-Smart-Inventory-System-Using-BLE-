using System.Collections.Generic;
using GP.Core.Navigation;
using GP.Core.Services;
using UnityEngine;

namespace GP.AR
{
    /// <summary>
    /// Finds where a tool is by its beacon. The user turns slowly on the spot, and
    /// <see cref="BeaconSweep"/> works out the heading where the signal is strongest (the user's
    /// body blocks it from behind). The heading comes from AR world tracking, so the arrow keeps
    /// pointing the same way in the room as the user walks. A second turn from somewhere else
    /// crosses the first (<see cref="BeaconFix"/>), which pins the beacon to a spot; from then on
    /// the arrow points at that spot with no more turns. Until then, after walking a few metres the
    /// direction is out of date and the user is asked to turn again.
    /// </summary>
    internal sealed class BeaconSearchGuide
    {
        // How far ahead of the phone the arrow's target is put, along the beacon's direction.
        private const float LookAhead = 2f;

        // The plugin's smoothing makes the signal arrive about this late, so each reading is paired
        // with where the phone was facing this long ago. Measured on 21 October from 25 turns that
        // each started facing the beacon (15 clockwise, 10 anticlockwise, 10 to 34 s per turn): the
        // clockwise peaks sat 16 degrees further right than the anticlockwise ones, which at the
        // usual 20 degrees a second is 0.4 s on top of the plugin's own 0.5 s.
        private const double SignalLagSeconds = 0.9;

        // The same turns all put the signal's peak to the right of the beacon whichever way the user
        // turned, so it isn't timing: the phone sits to one side of the body's centre (and its
        // antenna in one corner), so the body shades it unevenly. How far depends on the hold: 42
        // degrees in the right hand, about 8 with both hands in front of the chest (22 October).
        // Workers can't be told how to hold a phone, so the offset is learned: each time the user
        // reaches the tool, every turn made on the way is scored against where the tool really was.
        private readonly HoldOffsetLearner _hold;
        private readonly List<(Vector3 At, float RawPeak)> _turnsThisWalk = new List<(Vector3, float)>();
        private const float LessonMinMetres = 1.5f;
        private bool _reached;

        public BeaconSearchGuide(HoldOffsetLearner hold = null)
        {
            _hold = hold ?? new HoldOffsetLearner();
        }

        /// <summary>The correction taken off each turn's peak (degrees), for the log and for saving.</summary>
        public float HoldOffsetDegrees => _hold.OffsetDegrees;

        public float HoldOffsetWeight => _hold.Weight;

        /// <summary>True on the frame the user reached the tool and the turns of this walk taught the offset something.</summary>
        public bool LearnedThisFrame { get; private set; }

        // At most one reading per this many seconds, so a slow turn isn't dominated by one heading.
        private const double MinSampleInterval = 0.15;

        // Within this distance of where a direction was found the user is still finishing the turn,
        // so readings keep refining it. Further on they are walking, and readings taken while walking
        // all face forward, which only blurs the turn's result.
        private const float StillTurningMetres = 0.75f;

        // Moving less than this over the last few seconds counts as standing still, so a new turn
        // can start anywhere once the beacon is located.
        private const float StandingStillMetres = 0.5f;
        private const double StandingStillSeconds = 3.0;

        // A pause this long between readings into the sweep means a new turn is starting.
        private const double NewTurnAfterSeconds = 3.0;

        // Once a turn has covered this much, its direction is final and the sweep starts afresh for
        // the next turn. Left running, the fit kept swinging through 60 degrees as a second turn's
        // readings mixed with the first's (21 October), and a half-formed value crossed the other
        // line 3 m from the beacon.
        private const float TurnCompleteDegrees = 350f;

        // Standing on the located spot with a signal this weak means the spot was wrong (1 m reads
        // about -66 dBm, see BeaconDistance).
        private const float AtSpotMetres = 0.75f;
        private const int WeakAtSpotRssi = -72;

        // Nobody walks this far in one frame: a jump like this is AR re-placing the map after it
        // lost tracking (22 October: 2 to 4 m jumps in six of nine walks). Everything found in the
        // old map is then in the wrong place, so the search starts over.
        private const float MapJumpMetres = 1.0f;
        private Vector3? _lastPosition;

        private readonly BeaconSweep _sweep = new BeaconSweep();
        private readonly BeaconFix _fix = new BeaconFix();
        private readonly BeaconWalkCheck _walkCheck = new BeaconWalkCheck();
        private readonly Queue<(double Time, float Heading)> _headings = new Queue<(double, float)>();
        private readonly Queue<(double Time, Vector3 Position)> _positions = new Queue<(double, Vector3)>();
        private double _lastSampleAt = double.MinValue;
        private double _lastSweepAddAt = double.MinValue;
        private Vector3? _direction;
        private Vector3 _foundAt;
        private bool _turnHasResult;
        private bool _walkStarted;

        // A walk along the arrow during which the signal clearly rose is proof the arrow was about
        // right: a later turn that points well away from that walk is the one that's wrong.
        private const float ConfirmWalkMetres = 2f;
        private const float ConfirmRiseDb = 5f;
        private const float ContradictsWalkDegrees = 60f;
        private Vector3 _walkFrom;
        private float _walkFromRssi;
        private bool _walkConfirmed;
        private Vector3 _confirmedDirection;

        public BeaconSearch State { get; private set; } = BeaconSearch.NeedTurn;

        /// <summary>Where the arrow points: the located spot, or a point a little way off in the beacon's direction; null until found.</summary>
        public Vector3? Target { get; private set; }

        /// <summary>The latest fit, for the log.</summary>
        public SweepResult? LastResult { get; private set; }

        /// <summary>True on the frame a reading was kept, so the caller can log it.</summary>
        public bool AddedSample { get; private set; }

        /// <summary>The heading the last kept reading was paired with (degrees), for the log.</summary>
        public float LastHeading { get; private set; }

        public float Coverage { get; private set; }

        /// <summary>How many turns the located spot rests on, for the log.</summary>
        public int TurnsUsed => _fix.Count;

        /// <summary>How often AR re-placed the map this walk, for the log.</summary>
        public int MapJumps { get; private set; }

        public void Reset()
        {
            _sweep.Reset();
            _fix.Reset();
            _walkCheck.Reset();
            _headings.Clear();
            _positions.Clear();
            _lastSampleAt = double.MinValue;
            _lastSweepAddAt = double.MinValue;
            _lastPosition = null;
            MapJumps = 0;
            _turnsThisWalk.Clear();
            _reached = false;
            _direction = null;
            _turnHasResult = false;
            _walkStarted = false;
            _walkConfirmed = false;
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
            LearnedThisFrame = false;

            var jumped = _lastPosition.HasValue && Vector3.Distance(_lastPosition.Value, phonePosition) > MapJumpMetres;
            _lastPosition = phonePosition;
            if (jumped)
            {
                StartOver();
                _headings.Clear();
                _positions.Clear();
                // The turns so far were placed in a map that no longer exists; they can't teach anything.
                _turnsThisWalk.Clear();
                MapJumps++;
                State = BeaconSearch.NeedTurn;
                return State != before;
            }

            if (!_reached && reading.HasValue && reading.Value.Proximity == BeaconProximity.Immediate)
            {
                // The tool is right here, so now every turn of this walk can be marked against the
                // truth. A walk counts as one lesson however many turns it had.
                _reached = true;
                LearnFrom(phonePosition);
            }

            var heading = Mathf.Atan2(phoneForward.x, phoneForward.z) * Mathf.Rad2Deg;
            _headings.Enqueue((now, heading));
            while (_headings.Count > 0 && now - _headings.Peek().Time > SignalLagSeconds * 3) _headings.Dequeue();
            _positions.Enqueue((now, phonePosition));
            while (_positions.Count > 1 && now - _positions.Peek().Time > StandingStillSeconds) _positions.Dequeue();
            var standingStill = Vector3.Distance(_positions.Peek().Position, phonePosition) < StandingStillMetres;

            var located = _fix.Position;
            var walked = _direction.HasValue ? Vector3.Distance(phonePosition, _foundAt) : 0f;

            if (located.HasValue && reading.HasValue
                && Vector3.Distance(phonePosition, SpotAt(located.Value, phonePosition.y)) < AtSpotMetres
                && reading.Value.SmoothedRssi < WeakAtSpotRssi)
            {
                // Standing where the turns said the tool is, but the signal says otherwise: the
                // turns crossed in the wrong place. Start over from here.
                StartOver();
                State = BeaconSearch.NeedTurn;
                return State != before;
            }

            // The walk check starts once the user has left the turn's spot. Started at the turn, it
            // kept the peak from facing the beacon mid-turn as its "best", and walking on (phone now
            // pointing ahead, a few dB lower) read as the wrong way: a false alarm on 21 October.
            if (_direction.HasValue && reading.HasValue && !_walkStarted && walked >= StillTurningMetres)
            {
                _walkCheck.Start(phonePosition.x, phonePosition.z, reading.Value.SmoothedRssi);
                _walkStarted = true;
                _walkFrom = phonePosition;
                _walkFromRssi = reading.Value.SmoothedRssi;
                _walkConfirmed = false;
            }

            if (_walkStarted && reading.HasValue && !_walkConfirmed)
            {
                var along = phonePosition - _walkFrom;
                along.y = 0f;
                if (along.magnitude >= ConfirmWalkMetres && reading.Value.SmoothedRssi - _walkFromRssi >= ConfirmRiseDb)
                {
                    _walkConfirmed = true;
                    _confirmedDirection = along.normalized;
                }
            }

            if (_walkStarted && reading.HasValue
                && _walkCheck.IsWrongWay(phonePosition.x, phonePosition.z, reading.Value.SmoothedRssi, now))
            {
                // The signal got clearly weaker along the arrow: it was pointing the wrong way.
                StartOver();
                State = BeaconSearch.WrongWay;
                return State != before;
            }

            if (!located.HasValue && _direction.HasValue && reading.HasValue
                && walked > BeaconWalkCheck.TurnAgainAfterMetres(reading.Value.SmoothedRssi))
            {
                // Walked on with only one turn's direction: it is stale (sooner the closer the beacon
                // is, as its direction swings faster). Ask for a new turn from here; it will cross the
                // last one.
                _direction = null;
                _sweep.Reset();
                _walkCheck.Reset();
                _turnHasResult = false;
                _walkStarted = false;
            }

            // Readings go into the sweep while the user turns: before any direction, while finishing
            // the turn that gave one, or whenever they stop and turn again somewhere else. (My run on
            // 21 October: the second turn, 1.5 m along the arrow, was ignored because the first
            // direction hadn't expired yet, so the two never crossed.)
            var turning = !_direction.HasValue || walked < StillTurningMetres || standingStill;
            if (reading.HasValue && reading.Value.SmoothedRssi < 0 && now - _lastSampleAt >= MinSampleInterval)
            {
                LastHeading = HeadingAt(now - SignalLagSeconds, heading);
                if (turning)
                {
                    if (now - _lastSweepAddAt > NewTurnAfterSeconds)
                    {
                        // A fresh turn: readings from the walk here would only blur it.
                        _sweep.Reset();
                        _turnHasResult = false;
                        _walkStarted = false;
                    }
                    if (_sweep.Add(LastHeading, reading.Value.SmoothedRssi, now)) _lastSweepAddAt = now;
                }
                // Every reading goes in the log, whether or not it went into the sweep.
                _lastSampleAt = now;
                AddedSample = true;
            }

            if (turning)
            {
                Coverage = _sweep.Coverage(now);
                LastResult = _sweep.Result(now);
                if (LastResult.HasValue && !LastResult.Value.IsTrusted && !_direction.HasValue && !located.HasValue)
                {
                    // Too far for the turn to mean anything: no arrow rather than a wrong one.
                    State = BeaconSearch.TooWeak;
                    Target = null;
                    // This turn is spent; the next one (hopefully nearer) is judged on its own.
                    if (Coverage >= TurnCompleteDegrees) _sweep.Reset();
                    return State != before;
                }
                if (LastResult.HasValue && LastResult.Value.IsTrusted)
                {
                    // The first direction from a turn fixes where that turn was made.
                    if (!_turnHasResult)
                    {
                        _turnHasResult = true;
                        _foundAt = phonePosition;
                    }
                    var beaconHeading = LastResult.Value.HeadingDegrees - _hold.OffsetDegrees;
                    var rad = beaconHeading * Mathf.Deg2Rad;
                    var turnDirection = new Vector3(Mathf.Sin(rad), 0f, Mathf.Cos(rad));
                    // Each refinement replaces this turn's line; a turn from elsewhere adds a second line.
                    _fix.Add(_foundAt.x, _foundAt.z, beaconHeading);
                    if (!_fix.Position.HasValue && _walkConfirmed && _fix.Count >= 2
                        && Vector3.Angle(turnDirection, _confirmedDirection) > ContradictsWalkDegrees)
                    {
                        // This turn points well away from a walk the signal confirmed, and doesn't
                        // cross the earlier line either: the turn is the odd one out (a turn 2 m from
                        // the beacon on 21 October pointed 46 degrees off after a confirmed walk).
                        // Keep going the way the walk proved.
                        _fix.RemoveLast();
                        _direction = _confirmedDirection;
                    }
                    else
                    {
                        _direction = turnDirection;
                    }
                    located = _fix.Position;

                    if (Coverage >= TurnCompleteDegrees)
                    {
                        // This turn is done: keep its line, and let the next turn start clean.
                        _turnsThisWalk.Add((_foundAt, LastResult.Value.HeadingDegrees));
                        _sweep.Reset();
                        _turnHasResult = false;
                    }
                }
            }

            if (located.HasValue) State = BeaconSearch.Located;
            else if (_direction.HasValue) State = BeaconSearch.Found;
            // After a wrong way or a too-weak turn, keep saying so until a new turn gives a direction.
            else if (State != BeaconSearch.WrongWay && State != BeaconSearch.TooWeak) State = BeaconSearch.NeedTurn;

            if (located.HasValue) Target = SpotAt(located.Value, phonePosition.y);
            else if (_direction.HasValue) Target = phonePosition + _direction.Value * LookAhead;
            else Target = null;
            return State != before;
        }

        private void StartOver()
        {
            _direction = null;
            _sweep.Reset();
            _fix.Reset();
            _walkCheck.Reset();
            _turnHasResult = false;
            _walkStarted = false;
            _walkConfirmed = false;
            Target = null;
        }

        // Scores each turn of this walk against the tool's true spot and teaches the hold offset.
        private void LearnFrom(Vector3 toolAt)
        {
            var lessons = new List<float>();
            foreach (var (at, rawPeak) in _turnsThisWalk)
            {
                var dx = toolAt.x - at.x;
                var dz = toolAt.z - at.z;
                // A turn made right next to the tool has no meaningful direction to score.
                if (Mathf.Sqrt(dx * dx + dz * dz) < LessonMinMetres) continue;
                var truth = Mathf.Atan2(dx, dz) * Mathf.Rad2Deg;
                lessons.Add(Mathf.DeltaAngle(truth, rawPeak));
            }
            if (lessons.Count == 0) return;
            foreach (var error in lessons) _hold.Observe(error, 1f / lessons.Count);
            LearnedThisFrame = true;
        }

        private static Vector3 SpotAt((float X, float Z) spot, float height) => new Vector3(spot.X, height, spot.Z);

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
