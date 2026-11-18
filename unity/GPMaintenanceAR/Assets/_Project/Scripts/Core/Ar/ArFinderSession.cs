using System;
using System.Diagnostics;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Services;
using static GP.Core.Ar.ArFinderTuning;

namespace GP.Core.Ar
{
    /// <summary>
    /// One search with the camera view (ADR 0008): watches where the receivers place the tool and
    /// this phone, feeds the phone's track and the camera's path to the <see cref="WalkAligner"/>,
    /// and says what to show. No Unity and no Firebase, so the whole flow is unit tested; the Unity
    /// side only pushes the camera's pose in and draws <see cref="State"/>. Main thread only.
    /// </summary>
    public sealed class ArFinderSession
    {
        private const double RefreshSeconds = 0.1;

        // The camera gives a pose every frame; the line-up needs far fewer, and every one kept
        // is looked at again on each solve.
        private const double PoseEverySeconds = 0.045;

        private readonly IClock _clock;
        private readonly NearbyBeacons _nearby;
        private readonly Func<DateTime> _utcNow;
        private readonly FinderFeed _feed;
        private readonly WalkAligner _aligner = new WalkAligner();
        private readonly CameraPath _path = new CameraPath();
        private readonly PinPlacer _pin = new PinPlacer();
        private readonly ToolSignal _signal = new ToolSignal();
        private readonly PinReach _reach = new PinReach();

        private string _toolBeaconId;
        private bool _phoneCanBroadcast, _toolCarriesPin;
        private ArCamera _camera;
        private double _lastTrackAt, _beganAt, _cameraSince, _poseKeptAt;
        private double _refreshedAt = double.NegativeInfinity;

        public ArFinderSession(IClock clock, IPositionsRepository positions, NearbyBeacons nearby, string phoneBeaconId, Func<DateTime> utcNow = null)
        {
            _clock = clock ?? throw new ArgumentNullException(nameof(clock));
            _nearby = nearby ?? throw new ArgumentNullException(nameof(nearby));
            _utcNow = utcNow ?? (() => DateTime.UtcNow);
            _feed = new FinderFeed(positions, phoneBeaconId);
        }

        public ArFinderState State { get; private set; } = ArFinderState.Off;

        public bool IsActive => _toolBeaconId != null;

        /// <summary>Set while a walk is being recorded; null otherwise.</summary>
        public WalkTraceWriter Trace { get; set; }

        /// <summary>Starts watching. The camera is reported separately as it comes up (<see cref="Camera"/>).</summary>
        public void Begin(string toolBeaconId, bool phoneCanBroadcast)
        {
            End();
            _toolBeaconId = toolBeaconId ?? string.Empty;
            _phoneCanBroadcast = phoneCanBroadcast;
            _camera = ArCamera.Starting;
            _beganAt = _cameraSince = _clock.Seconds;
            _aligner.ResetSession();
            _feed.Start(_toolBeaconId, OnTool, OnTrack);
            Refresh(_clock.Seconds);
        }

        /// <summary>Stops watching and forgets the search. Safe to call twice.</summary>
        public void End()
        {
            _feed.Stop();
            _toolBeaconId = null;
            _toolCarriesPin = false;
            _lastTrackAt = double.NegativeInfinity;
            _path.Reset();
            _signal.Reset();
            ForgetLineUp();
            State = ArFinderState.Off;
        }

        public void Camera(ArCamera camera)
        {
            if (!IsActive || camera == _camera) return;
            // A camera that stopped comes back on a map of its own: nothing from before holds.
            if (_camera == ArCamera.Running)
            {
                _path.Break();
                ForgetLineUp();
            }
            _camera = camera;
            _cameraSince = _clock.Seconds;
            Trace?.Event(_cameraSince, "camera " + camera);
            Refresh(_cameraSince);
        }

        /// <summary>
        /// Every frame, camera or not. Without a running camera no pose comes in, and the signal
        /// and the sentences would otherwise stand still.
        /// </summary>
        public void Tick()
        {
            if (!IsActive) return;
            var now = _clock.Seconds;
            if (now - _refreshedAt >= RefreshSeconds) Refresh(now);
        }

        /// <summary>
        /// Every frame while the camera runs: where it is on the AR session's floor plan and which
        /// way the phone's back points along the floor. <paramref name="relocalizing"/>: the
        /// camera says it is finding its place again, after which its path is not the one it was.
        /// </summary>
        public void PushPose(FloorPoint session, FloorPoint facing, bool tracking, bool relocalizing = false)
        {
            if (!IsActive || _camera != ArCamera.Running) return;
            var now = _clock.Seconds;
            // A pose that isn't a number is a frame the camera didn't know where it was.
            tracking = tracking && session.IsNumber && facing.IsNumber;
            var change = _path.Push(now, session, facing, tracking, relocalizing, _signal.Held, out var broke);
            if (change != null) Trace?.Event(now, change);
            if (broke) ForgetLineUp();
            if (tracking && now - _poseKeptAt >= PoseEverySeconds)
            {
                _poseKeptAt = now;
                _aligner.AddPose(now, session, facing);
                Trace?.Pose(now, session, facing);
            }
            if (now - _refreshedAt >= RefreshSeconds) Refresh(now);
        }

        /// <summary>
        /// The camera's map is not where it was (an anchor moved, the app came back from the
        /// background): everything lined up so far is void, and walking lines it up again.
        /// </summary>
        public void MapMoved()
        {
            if (!IsActive) return;
            Trace?.Event(_clock.Seconds, "map-moved");
            _path.Break();
            ForgetLineUp();
            Refresh(_clock.Seconds);
        }

        /// <summary>Something the camera side wants in the walk's record (its map marks were refused, say).</summary>
        public void Note(string what)
        {
            if (IsActive) Trace?.Event(_clock.Seconds, what);
        }

        private void ForgetLineUp()
        {
            // In the trace too: a replay has to forget at the same moments.
            if (IsActive) Trace?.Event(_clock.Seconds, "forget");
            _aligner.ResetSession();
            _pin.Forget();
            _reach.Forget();
            _poseKeptAt = double.NegativeInfinity;
        }

        private void OnTool(ToolPosition position)
        {
            if (position == null) Trace?.Event(_clock.Seconds, "tool-unplaced");
            else Trace?.Tool(_clock.Seconds, position, position.At.HasValue ? (_utcNow() - position.At.Value).TotalSeconds : double.NaN);
        }

        private void OnTrack(PhoneTrack track)
        {
            // First statement: the arrival time is what the clocks are lined up with.
            var now = _clock.Seconds;
            _lastTrackAt = now;
            Trace?.Document(now, track);
            var started = Trace != null ? Stopwatch.GetTimestamp() : 0;
            _aligner.AddTrack(track, now);
            _aligner.Solve();
            // How long a solve takes on the phone is not known yet; the recorded walks will say.
            Trace?.Solved(now, (Stopwatch.GetTimestamp() - started) * 1000.0 / Stopwatch.Frequency, _aligner.FitCount, _aligner.Current);
        }

        private void Refresh(double now)
        {
            _refreshedAt = now;
            if (!IsActive) return;
            _signal.Read(_nearby, _toolBeaconId, now);
            if (_signal.Heard) Trace?.Reading(now, _signal.Rssi, (int)_signal.Proximity);
            if (_camera != ArCamera.Running || !_path.EverTracked)
            {
                Show(WithoutCamera(now), now);
                return;
            }

            // Held against the tool, the phone's own spot is a better pin than anything the
            // receivers say. The tool covers the lens, so the spot is often the last one the
            // camera saw before it went dark: still on its current map, and the phone hasn't left.
            if (_signal.Against && _path.HasPose) _pin.Reached(_path.Pose, _feed.Tool);
            _pin.ToolNow(_feed.Tool);

            var estimate = _aligner.Current;
            // Until the tool's place has been asked for and answered, nothing is said about it.
            var toolIssue = _feed.CannotRead ? ArFinderIssue.CannotRead
                : _feed.ToolAnswered ? ToolPin.Check(_feed.Tool, _feed.Phone, _utcNow(), _toolCarriesPin) : ArFinderIssue.None;
            _toolCarriesPin = _feed.ToolAnswered && toolIssue == ArFinderIssue.None;
            _pin.Place(estimate, toolIssue == ArFinderIssue.None ? _feed.Tool : null, _path.HasPose ? _path.Pose : (FloorPoint?)null);

            if (!_path.Tracking)
            {
                // The camera's pose means nothing just now, so nothing is drawn in its view. Held
                // against the tool is exactly when the camera sees nothing, and it still counts.
                if (_signal.Held) Show(Words(ArFinderStatus.Found, ArFinderIssue.None), now);
                // A blink of the camera leaves what is shown as it is.
                else if (now - _path.LostAt >= LossShownAfterSeconds) Show(Words(ArFinderStatus.LiningUp, ArFinderIssue.CameraLost), now);
                return;
            }

            double? distance = null, bearing = null;
            if (_pin.HasPin) distance = _path.DistanceTo(_pin.Pin, out bearing);
            _reach.Look(_pin.HasPin, _pin.Pin, distance, _pin.RadiusMetres, _signal.CloseBy, _pin.IsTouchedSpot);

            ArFinderStatus shown;
            var issue = ArFinderIssue.None;
            if (_signal.Held) shown = ArFinderStatus.Found;
            else if (_pin.HasPin) shown = _reach.Shown;
            else if (toolIssue != ArFinderIssue.None)
            {
                shown = ArFinderStatus.NoPin;
                issue = toolIssue;
            }
            else
            {
                shown = ArFinderStatus.LiningUp;
                var silent = now - Math.Max(_lastTrackAt, _beganAt) > TrackSilenceSeconds;
                issue = !_phoneCanBroadcast ? ArFinderIssue.PhoneCannotBroadcast
                    : silent ? ArFinderIssue.WaitingForReceivers : ArFinderIssue.Walk;
            }

            Show(new ArFinderState(shown, issue, _pin.HasPin, _pin.Pin, _pin.RadiusMetres, distance, bearing,
                _pin.LineUpProgress(estimate, _aligner.FitCount), _signal.Heard, _signal.Strength, _feed.ToolRoomName(), _reach.InCircle, _signal.CloseBy,
                _reach.ArrowLeads && shown != ArFinderStatus.Found), now);
        }

        // The camera gives no picture of where it is (yet, or at all): words and the signal only.
        private ArFinderState WithoutCamera(double now)
        {
            if (_signal.Held) return Words(ArFinderStatus.Found, ArFinderIssue.None);
            if (_camera == ArCamera.NotAllowed) return Words(ArFinderStatus.NeedsCamera, ArFinderIssue.None);
            if (_camera == ArCamera.Unavailable) return Words(ArFinderStatus.Unavailable, ArFinderIssue.None);
            if (_camera == ArCamera.Running && now - _cameraSince > StartPatienceSeconds)
                return Words(ArFinderStatus.LiningUp, ArFinderIssue.CameraLost);
            return Words(ArFinderStatus.Starting, ArFinderIssue.None);
        }

        private ArFinderState Words(ArFinderStatus status, ArFinderIssue issue) =>
            new ArFinderState(status, issue, heard: _signal.Heard, signal: _signal.Strength, loud: _signal.CloseBy);

        private void Show(ArFinderState state, double now)
        {
            // What was on screen can't be worked out again from a recorded walk, so it is written down.
            if (state.Status != State.Status || state.Issue != State.Issue) Trace?.Event(now, $"shown {state.Status} {state.Issue}");
            State = state;
        }
    }
}
