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
        private GuidanceCue _lastCue = GuidanceCue.None;
        private float? _lastReportedDistance;
        private NearbyBeacons _nearby;
        private string _targetBeaconId;

        public bool HasOrigin => markerOrigin.HasOrigin;

        public event Action<GuidanceCue, float?> CueChanged;
        public event Action<bool> OriginChanged;

        /// <summary>Called once by the app at start-up. Without it guidance runs on AR alone.</summary>
        public void UseNearbyBeacons(NearbyBeacons nearby) => _nearby = nearby;

        public void Begin(StorageLocation target, string beaconId)
        {
            _targetMarkerSpace = new Vector3(target.X, target.Y, target.Z);
            _stabilizer.Reset();
            _lastCue = GuidanceCue.None;
            _lastReportedDistance = null;
            _targetBeaconId = BeaconId.TryNormalize(beaconId, out var normalizedBeacon) ? normalizedBeacon : null;
            _active = true;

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
            _targetBeaconId = null;
            arrowView.Hide();
        }

        private void Awake()
        {
            _resolver = new DirectionResolver(_settings);
            _stabilizer = new CueStabilizer(_settings.FramesToConfirmChange);
            markerOrigin.OriginChanged += has => OriginChanged?.Invoke(has);
        }

        private void Update()
        {
            if (!_active) return;

            // The app listens to beacons all the time, so this is already up to date when tracking starts.
            var beacon = _nearby?.ProximityOf(_targetBeaconId) ?? BeaconProximity.Unknown;

            if (!markerOrigin.HasOrigin)
            {
                // No marker yet, so no arrow and no distance; the beacon alone can still say "tool close" or "reached".
                var beaconOnly = _stabilizer.Push(BeaconCue.Blend(GuidanceCue.None, beacon));
                if (beaconOnly != _lastCue) Report(beaconOnly, null);
                return;
            }

            var cam = arCamera.transform;
            var targetWorld = markerOrigin.ToWorld(_targetMarkerSpace);
            var toTarget = targetWorld - cam.position;

            var raw = BeaconCue.Blend(_resolver.Resolve(cam.forward.x, cam.forward.z, toTarget.x, toTarget.z), beacon);
            var cue = _stabilizer.Push(raw);
            arrowView.Show(cue, targetWorld);

            var distance = new Vector2(toTarget.x, toTarget.z).magnitude;
            if (cue != _lastCue || DistanceMovedEnough(distance)) Report(cue, distance);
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
