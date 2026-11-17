using System;
using System.Collections;
using GP.Core.Ar;
using GP.Core.Services;
using Unity.XR.CoreUtils;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;

namespace GP.AR
{
    /// <summary>
    /// The camera side of finding a tool (ADR 0008). All it does is switch the camera on and off,
    /// push where the camera is into <see cref="ArFinderSession"/> every frame, and draw what the
    /// session says: the deciding is in GP.Core, where it is tested without a phone. Sits on the
    /// App object, which is always active; the AR objects are saved switched off and only run
    /// during a search.
    /// </summary>
    public sealed class ArFinderController : MonoBehaviour, IArFinder
    {
        // A phone held up to look ahead is about this high. Only the ring on the floor and the
        // height of the hovering arrow depend on it; the beam shows the spot whatever the floor is.
        // UNVERIFIED: a guess, to be replaced by the floor ARCore finds if the ring reads wrong.
        private const float HandHeightMetres = 1.3f;

        [SerializeField] private GameObject arRoot;
        [SerializeField] private ARSession arSession;
        [SerializeField] private XROrigin origin;
        [SerializeField] private Camera arCamera;
        [SerializeField] private PinView pin;
        [SerializeField] private GuideArrowView arrow;

        private readonly MapJumpWatch _marks = new MapJumpWatch();
        private ARAnchorManager _anchors;
        private ArFinderSession _session;
        private Func<bool> _phoneCanBroadcast;
        private Action<Action<bool>> _requestCamera;
        private ArTrace _trace;
        private int _token;
        private bool _cameraOn, _usedBefore, _marksNoted;
        private int _sleepTimeoutBefore;
        private float? _eyeHeight;

        public ArSupport Support
        {
            get
            {
                if (_session == null) return ArSupport.Unsupported;
                switch (ARSession.state)
                {
                    case ARSessionState.None:
                    case ARSessionState.CheckingAvailability:
                        return ArSupport.Unknown;
                    case ARSessionState.Unsupported:
                        return ArSupport.Unsupported;
                    default:
                        return ArSupport.Supported;
                }
            }
        }

        public ArFinderState State => _session != null ? _session.State : ArFinderState.Off;

        /// <summary>
        /// Called once by the app at start-up. <paramref name="requestCamera"/> asks the user for
        /// the camera and answers on the main thread.
        /// </summary>
        public void Init(IPositionsRepository positions, NearbyBeacons nearby, string phoneBeaconId,
            Func<bool> phoneCanBroadcast, Action<Action<bool>> requestCamera)
        {
            if (arRoot == null || arSession == null || origin == null || arCamera == null || pin == null || arrow == null)
            {
                // Without its objects the view stays off and the app runs on the room map alone.
                Debug.LogError("GP: the camera view isn't wired up in this scene. Run GP > Build Main Scene.");
                return;
            }
            // The scene builder puts it on the origin. Without one the search runs on the jumps
            // of the camera's own pose alone.
            _anchors = origin.GetComponent<ARAnchorManager>();
            _session = new ArFinderSession(new MonotonicClock(), positions, nearby, phoneBeaconId);
            _phoneCanBroadcast = phoneCanBroadcast;
            _requestCamera = requestCamera;
            // From here, not from the AR session's own object: that one is switched off, and an
            // availability check cut short by switching its object off left AR stuck (October).
            StartCoroutine(ARSession.CheckAvailability());
        }

        public void Begin(string toolBeaconId)
        {
            End();
            if (_session == null) return;
            var token = ++_token;
            _trace = ArTrace.OpenOnDevelopmentBuilds();
            _session.Trace = _trace?.Writer;
            _session.Begin(toolBeaconId, _phoneCanBroadcast != null && _phoneCanBroadcast());
            if (ARSession.state == ARSessionState.Unsupported)
            {
                _session.Camera(ArCamera.Unavailable);
                return;
            }
            if (_requestCamera == null)
            {
                SwitchCameraOn(token);
                return;
            }
            _requestCamera(granted =>
            {
                // The user may have left the view while the question was on screen.
                if (token != _token) return;
                if (granted) SwitchCameraOn(token);
                else _session.Camera(ArCamera.NotAllowed);
            });
        }

        public void End()
        {
            _token++;
            if (_session == null) return;
            _session.End();
            _session.Trace = null;
            _trace?.Dispose();
            _trace = null;
            _marks.Clear();
            if (!_cameraOn) return;
            _cameraOn = false;
            Screen.sleepTimeout = _sleepTimeoutBefore;
            pin.Hide();
            arrow.Hide();
            arRoot.SetActive(false);
        }

        private void SwitchCameraOn(int token)
        {
            // Walking with the phone held up is not touching it: without this the screen dims mid-search.
            _sleepTimeoutBefore = Screen.sleepTimeout;
            Screen.sleepTimeout = SleepTimeout.NeverSleep;
            _eyeHeight = null;
            _cameraOn = true;
            _marksNoted = false;
            // AR Foundation switches its own component off when it comes up and can't run (the
            // install of Google Play Services for AR turned down, say), and never back on.
            arSession.enabled = true;
            arRoot.SetActive(true);
            // A second search carries on with the map of the first unless told otherwise, and that
            // map comes back wherever ARCore finds itself. A fresh one has nothing to snap back to.
            if (_usedBefore) StartCoroutine(StartAfresh(token));
        }

        private IEnumerator StartAfresh(int token)
        {
            // Not in the frame the session comes up in, and not before it runs at all (it may be
            // asking the user to install Google Play Services for AR).
            do yield return null;
            while (token == _token && _cameraOn && ARSession.state < ARSessionState.SessionInitializing);
            if (token != _token || !_cameraOn) yield break;
            arSession.Reset();
            // Frames of the old map may have come in meanwhile.
            _marks.Clear();
            _session.MapMoved();
        }

        private void Update()
        {
            if (_session == null || !_session.IsActive) return;
            if (_cameraOn) Look();
            _session.Tick();
            var shown = _session.State;
            var eye = arCamera.transform.position;
            var floor = (_eyeHeight ?? eye.y) - HandHeightMetres;
            pin.Show(shown, floor, eye);
            arrow.Show(shown, pin.Position, arCamera.transform);
        }

        // One frame of the camera: is it running, is it tracking, and where is it.
        private void Look()
        {
            var state = ARSession.state;
            var running = state == ARSessionState.SessionInitializing || state == ARSessionState.SessionTracking;
            if (running) _session.Camera(ArCamera.Running);
            // AR Foundation switches its own component off when it can't go on: the install of
            // Google Play Services for AR turned down or failed, or the camera refusing to start.
            else if (!arSession.enabled || state == ARSessionState.Unsupported) _session.Camera(ArCamera.Unavailable);
            else _session.Camera(ArCamera.Starting);
            if (!running) return;

            var eye = arCamera.transform;
            var at = eye.position;
            var tracking = state == ARSessionState.SessionTracking;
            if (tracking)
            {
                _usedBefore = true;
                // The phone bobs as the user walks; the floor shouldn't.
                _eyeHeight = _eyeHeight.HasValue ? Mathf.Lerp(_eyeHeight.Value, at.y, 0.02f) : at.y;
                if (_anchors != null && _marks.Moved(at, _anchors)) _session.MapMoved();
                if (_marks.GaveUp && !_marksNoted)
                {
                    _marksNoted = true;
                    _session.Note("marks-refused");
                }
            }
            var forward = eye.forward;
            var up = eye.up;
            // Asked of the subsystem itself: the session's own copy is only refreshed when its state changes.
            var relocalizing = !tracking && arSession.subsystem != null && arSession.subsystem.notTrackingReason == NotTrackingReason.Relocalizing;
            _session.PushPose(new FloorPoint(at.x, at.z), FloorFacing.Of(forward.x, forward.y, forward.z, up.x, up.z), tracking, relocalizing);
        }

        // Back from the background, ARCore finds its place again, and not always the same place.
        private void OnApplicationPause(bool paused)
        {
            if (paused || !_cameraOn || _session == null || !_session.IsActive) return;
            _marks.Clear();
            _session.MapMoved();
        }

        private void OnDestroy() => End();
    }
}
