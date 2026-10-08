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
    /// on, on Unity's main thread, and only when it changes.
    /// </summary>
    public sealed class AndroidBeaconScanner : IBeaconScanner, IDisposable
    {
        private const string BridgeClass = "com.gp.nativebridge.ble.BleBeaconScanner";
        private const string ListenerInterface = "com.gp.nativebridge.ble.BeaconListener";

        private readonly Dictionary<string, BeaconProximity> _last = new Dictionary<string, BeaconProximity>();
        private AndroidJavaObject _bridge;

        public event Action<string, BeaconProximity> ProximityChanged;

        public bool IsSupported => Bridge?.Call<bool>("isSupported") ?? false;
        public bool IsEnabled => Bridge?.Call<bool>("isEnabled") ?? false;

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
                if (Application.platform != RuntimePlatform.Android) return null;
                if (_bridge != null) return _bridge;

                using var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                var activity = player.GetStatic<AndroidJavaObject>("currentActivity");
                _bridge = new AndroidJavaObject(BridgeClass, activity, new Listener(OnUpdate, OnLost, OnFailed));
                return _bridge;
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
            // Everything heard so far is stale once we stop listening.
            foreach (var beaconId in new List<string>(_last.Keys)) Raise(beaconId, BeaconProximity.Unknown);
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
        private void OnUpdate(string beaconId, string proximity) =>
            MainThreadDispatcher.Post(() => Raise(beaconId, BeaconCue.Parse(proximity)));

        private void OnLost(string beaconId) =>
            MainThreadDispatcher.Post(() => Raise(beaconId, BeaconProximity.Unknown));

        private void OnFailed(int errorCode)
        {
            Debug.LogWarning($"Beacon scan failed (Android code {errorCode}); the app carries on without beacons.");
            MainThreadDispatcher.Post(Stop);
        }

        private void Raise(string rawId, BeaconProximity proximity)
        {
            if (!BeaconId.TryNormalize(rawId, out var beaconId)) return;
            var known = _last.TryGetValue(beaconId, out var previous);
            if (proximity == BeaconProximity.Unknown)
            {
                if (!known) return;
                _last.Remove(beaconId);
            }
            else
            {
                if (known && previous == proximity) return;
                _last[beaconId] = proximity;
            }
            ProximityChanged?.Invoke(beaconId, proximity);
        }

        private sealed class Listener : AndroidJavaProxy
        {
            private readonly Action<string, string> _onUpdate;
            private readonly Action<string> _onLost;
            private readonly Action<int> _onFailed;

            public Listener(Action<string, string> onUpdate, Action<string> onLost, Action<int> onFailed)
                : base(ListenerInterface)
            {
                _onUpdate = onUpdate;
                _onLost = onLost;
                _onFailed = onFailed;
            }

            // Names and signatures must match BeaconListener in Kotlin.
            public void onBeaconUpdate(string beaconId, int smoothedRssi, string proximity) => _onUpdate(beaconId, proximity);
            public void onBeaconLost(string beaconId) => _onLost(beaconId);
            public void onScanFailed(int errorCode) => _onFailed(errorCode);
        }
    }
}
