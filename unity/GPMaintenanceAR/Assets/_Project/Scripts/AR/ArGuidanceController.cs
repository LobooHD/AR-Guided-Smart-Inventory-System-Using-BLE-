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
    /// unit tested without a phone. Tapping the tool's RFID chip is the final, certain "reached".
    /// The tool's Bluetooth beacon, when it has one, can say "tool close" (BeaconCue), including
    /// before the marker has been seen.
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
        private bool _confirmedByTag;
        private string _targetTagId;
        private Vector3 _targetMarkerSpace;
        private GuidanceCue _lastCue = GuidanceCue.None;
        private float? _lastReportedDistance;
        private IBeaconScanner _beacons;
        private string _targetBeaconId;
        private BeaconProximity _beaconProximity = BeaconProximity.Unknown;

        public bool HasOrigin => markerOrigin.HasOrigin;

        public event Action<GuidanceCue, float?> CueChanged;
        public event Action<bool> OriginChanged;

        /// <summary>Called once by the app at start-up. Without it guidance runs on AR alone.</summary>
        public void UseBeaconScanner(IBeaconScanner beacons)
        {
            if (_beacons != null) _beacons.ProximityChanged -= OnBeaconProximity;
            _beacons = beacons;
            if (_beacons != null) _beacons.ProximityChanged += OnBeaconProximity;
        }

        public void Begin(StorageLocation target, string nfcTagId, string beaconId)
        {
            _targetMarkerSpace = new Vector3(target.X, target.Y, target.Z);
            _targetTagId = nfcTagId;
            _stabilizer.Reset();
            _lastCue = GuidanceCue.None;
            _lastReportedDistance = null;
            _confirmedByTag = false;
            _beaconProximity = BeaconProximity.Unknown;
            _targetBeaconId = BeaconId.TryNormalize(beaconId, out var normalizedBeacon) ? normalizedBeacon : null;
            if (_targetBeaconId != null) _beacons?.Start(_targetBeaconId);
            _active = true;
        }

        public bool TryConfirmTag(string normalizedTagId)
        {
            if (!_active || string.IsNullOrEmpty(_targetTagId) || normalizedTagId != _targetTagId) return false;

            // The chip only answers from a few centimetres, so a tap is proof the user is at the tool.
            _confirmedByTag = true;
            arrowView.Hide();
            Report(GuidanceCue.Reached, 0f);
            return true;
        }

        public void End()
        {
            _active = false;
            _targetTagId = null;
            _targetBeaconId = null;
            _beacons?.Stop();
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
            if (!_active || _confirmedByTag) return;

            if (!markerOrigin.HasOrigin)
            {
                // No marker yet, so no arrow and no distance; the beacon alone can still say "tool close".
                var beaconOnly = _stabilizer.Push(BeaconCue.Blend(GuidanceCue.None, _beaconProximity));
                if (beaconOnly != _lastCue) Report(beaconOnly, null);
                return;
            }

            var cam = arCamera.transform;
            var targetWorld = markerOrigin.ToWorld(_targetMarkerSpace);
            var toTarget = targetWorld - cam.position;

            var raw = BeaconCue.Blend(_resolver.Resolve(cam.forward.x, cam.forward.z, toTarget.x, toTarget.z), _beaconProximity);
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

        private void OnBeaconProximity(string beaconId, BeaconProximity proximity)
        {
            if (_active && beaconId == _targetBeaconId) _beaconProximity = proximity;
        }

        // Scanning stops while the app is in the background, to save the battery.
        private void OnApplicationPause(bool paused)
        {
            if (!_active || _targetBeaconId == null || _beacons == null) return;
            if (paused) _beacons.Stop();
            else _beacons.Start(_targetBeaconId);
        }

        private void OnDestroy() => UseBeaconScanner(null);

        // Only tell the UI about distance changes it can show (0.1 m steps), not every frame.
        private bool DistanceMovedEnough(float distance) =>
            !_lastReportedDistance.HasValue || Mathf.Abs(distance - _lastReportedDistance.Value) >= 0.1f;
    }
}
