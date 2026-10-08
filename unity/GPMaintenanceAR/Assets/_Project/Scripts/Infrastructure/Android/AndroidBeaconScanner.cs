using System;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Services;
using GP.Infrastructure.Threading;
using UnityEngine;

namespace GP.Infrastructure.Android
{
    /// <summary>
    /// Talks to BleBeaconScanner in the gp-native Android library (android/gp-native). The plugin
    /// smooths the signal and decides far, near or close; this class only passes that on, on
    /// Unity's main thread, and only when it changes.
    /// </summary>
    public sealed class AndroidBeaconScanner : IBeaconScanner, IDisposable
    {
        private const string BridgeClass = "com.gp.nativebridge.ble.BleBeaconScanner";
        private const string ListenerInterface = "com.gp.nativebridge.ble.BeaconListener";

        private AndroidJavaObject _bridge;
        private string _beaconId;
        private BeaconProximity _lastProximity = BeaconProximity.Unknown;

        public event Action<string, BeaconProximity> ProximityChanged;

        public bool IsSupported => Bridge?.Call<bool>("isSupported") ?? false;
        public bool IsEnabled => Bridge?.Call<bool>("isEnabled") ?? false;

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
            // The plugin knows which permissions this Android version needs (Bluetooth scan exists from Android 12).
            var permissions = Bridge?.Call<string[]>("requiredPermissions");
            if (permissions == null)
            {
                onDone?.Invoke(false);
                return;
            }
            AndroidPermissionGate.RequestAll(permissions, onDone);
        }

        public void Start(string beaconId)
        {
            Stop();
            if (!BeaconId.TryNormalize(beaconId, out var id) || !IsSupported) return;

            _beaconId = id;
            _lastProximity = BeaconProximity.Unknown;
            // Wrapped in object[] so Unity passes one Java String[] instead of spreading it into arguments.
            Bridge.Call("watch", new object[] { new[] { id } });
            Bridge.Call("start");
        }

        public void Stop()
        {
            _beaconId = null;
            _bridge?.Call("stop");
        }

        public void Dispose()
        {
            Stop();
            _bridge?.Dispose();
            _bridge = null;
        }

        // The three callbacks below arrive on Android's main thread, not Unity's.
        private void OnUpdate(string beaconId, string proximity) =>
            MainThreadDispatcher.Post(() => Raise(beaconId, BeaconCue.Parse(proximity)));

        private void OnLost(string beaconId) =>
            MainThreadDispatcher.Post(() => Raise(beaconId, BeaconProximity.Unknown));

        private void OnFailed(int errorCode)
        {
            Debug.LogWarning($"Beacon scan failed (Android code {errorCode}); guidance continues with AR only.");
            MainThreadDispatcher.Post(() => Raise(_beaconId, BeaconProximity.Unknown));
        }

        private void Raise(string beaconId, BeaconProximity proximity)
        {
            // Ignore late reports for a beacon we have stopped tracking.
            if (beaconId == null || beaconId != _beaconId || proximity == _lastProximity) return;
            _lastProximity = proximity;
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
