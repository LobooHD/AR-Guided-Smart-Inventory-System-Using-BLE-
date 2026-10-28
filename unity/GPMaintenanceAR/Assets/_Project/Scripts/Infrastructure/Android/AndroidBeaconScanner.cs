using System;
using System.Collections.Generic;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Services;
using GP.Infrastructure.Threading;
using UnityEngine;
using UnityEngine.Android;

namespace GP.Infrastructure.Android
{
    /// <summary>
    /// Talks to BleBeaconScanner in the gp-native Android library (android/gp-native). The plugin
    /// smooths the signal and decides far, near, close or immediate; this class only passes that
    /// and the smoothed signal on, on Unity's main thread, and only when something changed.
    /// </summary>
    public sealed class AndroidBeaconScanner : IBeaconScanner, IDisposable
    {
        private const string BridgeClass = "com.gp.nativebridge.ble.BleBeaconScanner";
        private const string ListenerInterface = "com.gp.nativebridge.ble.BeaconListener";

        private readonly Dictionary<string, (BeaconProximity Proximity, int Rssi)> _last =
            new Dictionary<string, (BeaconProximity, int)>();
        private readonly BeaconTwins _twins = new BeaconTwins();
        private AndroidJavaObject _bridge;
        private bool _bridgeFailed;

        public event Action<string, BeaconProximity, int> BeaconUpdated;

        public bool IsSupported => Ask("isSupported", false);
        public bool IsEnabled => Ask("isEnabled", false);

        // "On" if the plugin can't say (an older AAR without the method): better a missed hint than a
        // false "Location is off".
        public bool IsLocationOn => Ask("isLocationEnabled", true);

        public bool CanAdvertise => Ask("canAdvertise", false);

        public bool HasPermission
        {
            get
            {
                var permissions = RequiredPermissions();
                return permissions != null && Array.TrueForAll(permissions, Permission.HasUserAuthorizedPermission);
            }
        }

        private AndroidJavaObject Bridge
        {
            get
            {
                if (Application.platform != RuntimePlatform.Android || _bridgeFailed) return null;
                if (_bridge != null) return _bridge;

                try
                {
                    using var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                    var activity = player.GetStatic<AndroidJavaObject>("currentActivity");
                    _bridge = new AndroidJavaObject(BridgeClass, activity, new Listener(OnUpdate, OnLost, OnFailed));
                }
                catch (Exception e)
                {
                    // A build without the gp-native AAR. These properties are read while screens open,
                    // so throwing here broke navigation; carry on without beacons instead, and only try once.
                    _bridgeFailed = true;
                    Debug.LogWarning($"Beacon plugin not available ({e.GetType().Name}); the app carries on without beacons.");
                }
                return _bridge;
            }
        }

        private bool Ask(string method, bool fallback)
        {
            var bridge = Bridge;
            if (bridge == null) return fallback;
            try
            {
                return bridge.Call<bool>(method);
            }
            catch (AndroidJavaException)
            {
                return fallback;
            }
        }

        public void RequestPermissions(Action<bool> onDone)
        {
            var permissions = RequiredPermissions();
            if (permissions == null)
            {
                onDone?.Invoke(false);
                return;
            }
            AndroidPermissionGate.RequestAll(permissions, onDone);
        }

        public void Start(string projectUuid)
        {
            if (!IsSupported) return;
            Bridge.Call("start", projectUuid);
        }

        public void Stop()
        {
            _bridge?.Call("stop");
            // Everything heard so far is stale once we stop listening, every channel set included.
            _twins.Clear();
            foreach (var beaconId in new List<string>(_last.Keys)) Raise(beaconId, BeaconProximity.Unknown, 0);
        }

        public void StartAdvertising(string projectUuid, int major, int minor)
        {
            if (!IsSupported) return;
            Tell("startAdvertising", projectUuid, major, minor);
        }

        public void StopAdvertising()
        {
            if (_bridge != null) Tell("stopAdvertising");
        }

        // An older AAR without the advertising methods must not take the app down with it: the map is
        // drawn from the receivers' side, so the phone just isn't on it.
        private void Tell(string method, params object[] args)
        {
            var bridge = Bridge;
            if (bridge == null) return;
            try
            {
                bridge.Call(method, args);
            }
            catch (AndroidJavaException e)
            {
                Debug.LogWarning($"Beacon plugin has no {method} ({e.GetType().Name}); the phone won't be on the room map.");
            }
        }

        public void Dispose()
        {
            _bridge?.Call("stop");
            _bridge?.Dispose();
            _bridge = null;
        }

        // The plugin knows which permissions this Android version needs (Bluetooth scan exists from Android 12).
        private string[] RequiredPermissions() => Bridge?.Call<string[]>("requiredPermissions");

        // The three callbacks below arrive on Android's main thread, not Unity's.
        private void OnUpdate(string beaconId, int smoothedRssi, string proximity) =>
            MainThreadDispatcher.Post(() => Raise(beaconId, BeaconCue.Parse(proximity), smoothedRssi));

        private void OnLost(string beaconId) =>
            MainThreadDispatcher.Post(() => Raise(beaconId, BeaconProximity.Unknown, 0));

        private void OnFailed(int errorCode)
        {
            Debug.LogWarning($"Beacon scan failed (Android code {errorCode}); the app carries on without beacons.");
            MainThreadDispatcher.Post(Stop);
        }

        private void Raise(string rawId, BeaconProximity proximity, int rssi)
        {
            if (!BeaconId.TryNormalize(rawId, out var setId)) return;
            // A tool's channel sets are one tool to everything above this class.
            var (beaconId, toolProximity, toolRssi) = _twins.Update(setId, proximity, rssi);
            proximity = toolProximity;
            rssi = toolRssi;
            var known = _last.TryGetValue(beaconId, out var previous);
            if (proximity == BeaconProximity.Unknown)
            {
                if (!known) return;
                _last.Remove(beaconId);
            }
            else
            {
                if (known && previous.Proximity == proximity && previous.Rssi == rssi) return;
                _last[beaconId] = (proximity, rssi);
            }
            BeaconUpdated?.Invoke(beaconId, proximity, rssi);
        }

        private sealed class Listener : AndroidJavaProxy
        {
            private readonly Action<string, int, string> _onUpdate;
            private readonly Action<string> _onLost;
            private readonly Action<int> _onFailed;

            public Listener(Action<string, int, string> onUpdate, Action<string> onLost, Action<int> onFailed)
                : base(ListenerInterface)
            {
                _onUpdate = onUpdate;
                _onLost = onLost;
                _onFailed = onFailed;
            }

            // Names and signatures must match BeaconListener in Kotlin.
            public void onBeaconUpdate(string beaconId, int smoothedRssi, string proximity) => _onUpdate(beaconId, smoothedRssi, proximity);
            public void onBeaconLost(string beaconId) => _onLost(beaconId);
            public void onScanFailed(int errorCode) => _onFailed(errorCode);
        }
    }
}
