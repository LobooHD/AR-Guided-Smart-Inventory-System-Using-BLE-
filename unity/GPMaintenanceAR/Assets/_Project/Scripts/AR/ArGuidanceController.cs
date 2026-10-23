using System;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Services;
using UnityEngine;

namespace GP.AR
{
    /// <summary>
    /// Runs guidance every frame: where is the camera, where is the tool, and which arrow should
    /// show. The decision-making lives in GP.Core (DirectionResolver, CueStabilizer) so it can be
    /// unit tested without a phone. The tool's Bluetooth beacon, when it has one, says "tool close"
    /// and, with the phone held against it, "reached" (BeaconCue), even before the marker is seen.
    /// </summary>
    public sealed class ArGuidanceController : MonoBehaviour, IGuidanceSession
    {
        [SerializeField] private Camera arCamera;
        [SerializeField] private MarkerOrigin markerOrigin;
        [SerializeField] private GuidanceArrowView arrowView;

        private readonly GuidanceSettings _settings = new GuidanceSettings();
        private DirectionResolver _resolver;
        private CueStabilizer _stabilizer;

        private bool _active;
        private Vector3 _targetMarkerSpace;
        // Where the receivers last put the tool. The arrow's target slides there over about a
        // second rather than snapping, so a 0.2 m update reads as the tool moving, not a jerk.
        private Vector3 _targetGoal;
        private const float SlideMetresPerSecond = 0.6f;
        private GuidanceCue _lastCue = GuidanceCue.None;
        private float? _lastReportedDistance;
        private NearbyBeacons _nearby;
        private string _targetBeaconId;

        public bool HasOrigin => markerOrigin.HasOrigin;

        public event Action<GuidanceCue, float?> CueChanged;
        public event Action<bool> OriginChanged;
        public event Action<BeaconSearch> BeaconSearchChanged;

        private BeaconSearchGuide _search;
        private bool _beaconOnly;
        // The target is the receivers' estimate, good to about a metre: close enough to say "tool
        // close", never "reached" (the beacon says that).
        private bool _approximate;

        // The learned hold offset outlives the app: see BeaconSearchGuide and HoldOffsetLearner.
        private const string HoldOffsetKey = "gp.beacon.holdOffsetDegrees";
        private const string HoldWeightKey = "gp.beacon.holdOffsetWeight";

        /// <summary>Called once by the app at start-up. Without it guidance runs on AR alone.</summary>
        public void UseNearbyBeacons(NearbyBeacons nearby) => _nearby = nearby;

        public void BeginBeaconOnly(string beaconId)
        {
            BeginGuidance(Vector3.zero, beaconId, beaconOnly: true);
            _search.Reset();
            BeaconTrace.StartWalk();
            BeaconSearchChanged?.Invoke(_search.State);
        }

        public void Begin(StorageLocation target, string beaconId) =>
            BeginGuidance(new Vector3(target.X, target.Y, target.Z), beaconId, beaconOnly: false);

        public void BeginAtPosition(float markerX, float markerZ, string beaconId) =>
            BeginGuidance(new Vector3(markerX, 0f, markerZ), beaconId, beaconOnly: false, approximate: true);

        // A phone held up to look ahead is about this high; a few centimetres either way only move
        // the floor ring, never the arrow's direction.
        private const float HandHeightMetres = 1.3f;

        public void SetOriginHere() => markerOrigin.SetOriginFromCamera(arCamera.transform, HandHeightMetres);

        public void MoveTarget(float markerX, float markerZ)
        {
            if (!_active || _beaconOnly) return;
            _targetGoal = new Vector3(markerX, 0f, markerZ);
        }

        private void BeginGuidance(Vector3 targetMarkerSpace, string beaconId, bool beaconOnly, bool approximate = false)
        {
            _beaconOnly = beaconOnly;
            _approximate = approximate;
            _targetMarkerSpace = targetMarkerSpace;
            _targetGoal = targetMarkerSpace;
            _stabilizer.Reset();
            _lastCue = GuidanceCue.None;
            _lastReportedDistance = null;
            _targetBeaconId = BeaconId.TryNormalize(beaconId, out var normalizedBeacon) ? normalizedBeacon : null;
            _active = true;
            if (_beaconOnly) return;

#if UNITY_EDITOR
            // No phone in the Editor: walk to the tool with the keyboard instead.
            EditorGuidanceSimulator.BeginIfNoAr(markerOrigin, arCamera, _targetMarkerSpace);
#endif
        }

        public bool IsTracking(string normalizedBeaconId) =>
            _active && _targetBeaconId != null && normalizedBeaconId == _targetBeaconId;

        public void End()
        {
            _active = false;
            _beaconOnly = false;
            _approximate = false;
            _targetBeaconId = null;
            arrowView.Hide();
        }

        private void Awake()
        {
            _resolver = new DirectionResolver(_settings);
            _stabilizer = new CueStabilizer(_settings.FramesToConfirmChange);
            _search = new BeaconSearchGuide(new HoldOffsetLearner(
                PlayerPrefs.GetFloat(HoldOffsetKey, HoldOffsetLearner.DefaultOffsetDegrees),
                PlayerPrefs.GetFloat(HoldWeightKey, 0f)));
            markerOrigin.OriginChanged += has => OriginChanged?.Invoke(has);
            // In the phone's log (development builds), so a camera that won't start can be traced.
            UnityEngine.XR.ARFoundation.ARSession.stateChanged += e => Debug.Log($"GP: AR session {e.state}");
        }

        private void Update()
        {
            if (!_active) return;

            // The app listens to beacons all the time, so this is already up to date when tracking starts.
            var beacon = _nearby?.ProximityOf(_targetBeaconId) ?? BeaconProximity.Unknown;

            if (_beaconOnly)
            {
                UpdateBeaconOnly(beacon);
                return;
            }

            if (!markerOrigin.HasOrigin)
            {
                // No marker yet, so no arrow and no distance; the beacon alone can still say "tool close" or
                // "reached". It is the only source here, so once it stops saying close the cue goes too.
                var beaconOnly = _stabilizer.PushOrClear(BeaconCue.Blend(GuidanceCue.None, beacon));
                if (beaconOnly != _lastCue) Report(beaconOnly, null);
                return;
            }

            if (_targetMarkerSpace != _targetGoal)
                _targetMarkerSpace = Vector3.MoveTowards(_targetMarkerSpace, _targetGoal, SlideMetresPerSecond * Time.deltaTime);

            var cam = arCamera.transform;
            var targetWorld = markerOrigin.ToWorld(_targetMarkerSpace);
            var toTarget = targetWorld - cam.position;

            var arCue = _resolver.Resolve(cam.forward.x, cam.forward.z, toTarget.x, toTarget.z);
            if (_approximate && arCue == GuidanceCue.Reached) arCue = GuidanceCue.ToolClose;
            var raw = BeaconCue.Blend(arCue, beacon);
            var cue = _stabilizer.Push(raw);
            arrowView.Show(cue, targetWorld);

            var distance = new Vector2(toTarget.x, toTarget.z).magnitude;
            if (cue != _lastCue || DistanceMovedEnough(distance)) Report(cue, distance);
        }

        // The arrow points at where the readings so far put the beacon. Its distance is too rough to
        // say "reached"; the beacon's own close and held-against-it steps do that.
        private void UpdateBeaconOnly(BeaconProximity beacon)
        {
            // While AR has lost its bearings (camera on the floor, a fast turn) the phone's position
            // is fiction: on 21 October two spots 3 m apart both read as "at the beacon". Hold the
            // search until tracking is back rather than feed it those positions.
            if (UnityEngine.XR.ARFoundation.ARSession.state != UnityEngine.XR.ARFoundation.ARSessionState.SessionTracking) return;

            var cam = arCamera.transform;
            var reading = _nearby?.ReadingOf(_targetBeaconId);
            if (_search.Update(cam.position, cam.forward, reading, Time.timeAsDouble))
                BeaconSearchChanged?.Invoke(_search.State);
            if (_search.AddedSample) LogBeaconSample(cam.position, reading);
            if (_search.LearnedThisFrame)
            {
                PlayerPrefs.SetFloat(HoldOffsetKey, _search.HoldOffsetDegrees);
                PlayerPrefs.SetFloat(HoldWeightKey, _search.HoldOffsetWeight);
                PlayerPrefs.Save();
                Debug.Log($"GP: hold offset learned: {_search.HoldOffsetDegrees:0.0} deg (weight {_search.HoldOffsetWeight:0.0})");
            }

            var direction = GuidanceCue.None;
            var target = _search.Target;
            if (target.HasValue)
            {
                var toTarget = target.Value - cam.position;
                direction = _resolver.ResolveDirection(cam.forward.x, cam.forward.z, toTarget.x, toTarget.z);
            }

            // No direction yet and the beacon not close: say so, instead of keeping an old cue on screen
            // (the stabilizer holds the last cue through empty frames, which suits AR but not this).
            var cue = _stabilizer.PushOrClear(BeaconCue.Blend(direction, beacon));
            // Without an estimate there is nowhere to point, so no arrow (an arrow straight ahead
            // would look like a direction); the text still says "tool close" or "reached".
            // "Reached" shows no ring either: the ring marks a stored spot on the floor, and a tool found
            // by its beacon has none, so it only floated in front of the camera. The green message says it.
            if (cue != GuidanceCue.Reached && target.HasValue) arrowView.ShowPointing(target.Value, cue == GuidanceCue.ToolClose);
            else arrowView.Hide();
            if (cue != _lastCue) Report(cue, null);
        }

        // One line per kept reading in the phone's log (development builds), to tune the search on site.
        private void LogBeaconSample(Vector3 phone, BeaconReading? reading)
        {
            var result = _search.LastResult;
            // The AR tracking state goes in too: on 22 October the map re-placed itself mid-walk in
            // six walks out of nine, and that is only visible from here.
            var tracking = UnityEngine.XR.ARFoundation.ARSession.state == UnityEngine.XR.ARFoundation.ARSessionState.SessionTracking
                ? "ok" : UnityEngine.XR.ARFoundation.ARSession.notTrackingReason.ToString();
            BeaconTrace.Add(Time.timeAsDouble, phone, _search.LastHeading, reading?.SmoothedRssi, reading?.Proximity.ToString(),
                _search.State.ToString(), _search.Coverage, result?.HeadingDegrees, result?.AmplitudeDb, tracking, _search.MapJumps);
            // Release builds log to the phone too; up to seven lines a second there is only noise.
            if (!Debug.isDebugBuild) return;
            Debug.LogFormat(LogType.Log, LogOption.NoStacktrace, null, "{0}", $"GP: beacon sample phone=({phone.x:0.00},{phone.z:0.00}) " +
                      $"heading={_search.LastHeading:0} rssi={reading?.SmoothedRssi} {reading?.Proximity} state={_search.State} " +
                      $"coverage={_search.Coverage:0} turns={_search.TurnsUsed} offset={_search.HoldOffsetDegrees:0} " +
                      (result.HasValue ? $"beacon at {result.Value.HeadingDegrees:0} deg, {result.Value.AmplitudeDb:0.0} dB" : "beacon at ?") +
                      (_search.Target.HasValue ? $" target=({_search.Target.Value.x:0.00},{_search.Target.Value.z:0.00})" : ""));
        }

        private void Report(GuidanceCue cue, float? distance)
        {
            _lastCue = cue;
            _lastReportedDistance = distance;
            CueChanged?.Invoke(cue, distance);
        }

        // Only tell the UI about distance changes it can show (0.1 m steps), not every frame.
        private bool DistanceMovedEnough(float distance) =>
            !_lastReportedDistance.HasValue || Mathf.Abs(distance - _lastReportedDistance.Value) >= 0.1f;
    }
}
