using System;
using GP.Core.Domain;
using GP.Core.Services;
using GP.Infrastructure.Threading;
using UnityEngine;

namespace GP.Infrastructure.Android
{
    /// <summary>
    /// Talks to NfcReaderBridge in the gp-native Android library (android/gp-native).
    /// Reader mode only works while the app is in the foreground, so the owner must call
    /// StartListening again when the app resumes.
    /// </summary>
    public sealed class AndroidNfcTagReader : ITagReader, IDisposable
    {
        private const string BridgeClass = "com.gp.nativebridge.nfc.NfcReaderBridge";
        private const string ListenerInterface = "com.gp.nativebridge.nfc.TagListener";

        private AndroidJavaObject _bridge;

        public event Action<string> TagScanned;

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
                _bridge = new AndroidJavaObject(BridgeClass, activity, new Listener(OnRawTag));
                return _bridge;
            }
        }

        public void StartListening() => Bridge?.Call("start");

        public void StopListening() => Bridge?.Call("stop");

        public void Dispose()
        {
            // Only stop a bridge that exists; going through Bridge here would create one just to stop it.
            _bridge?.Call("stop");
            _bridge?.Dispose();
            _bridge = null;
        }

        // Called on an Android binder thread.
        private void OnRawTag(string rawHex)
        {
            if (!TagId.TryNormalize(rawHex, out var tagId)) return;
            MainThreadDispatcher.Post(() => TagScanned?.Invoke(tagId));
        }

        private sealed class Listener : AndroidJavaProxy
        {
            private readonly Action<string> _onTag;

            public Listener(Action<string> onTag) : base(ListenerInterface) => _onTag = onTag;

            // Name and signature must match TagListener.onTagScanned in Kotlin.
            public void onTagScanned(string uidHex) => _onTag(uidHex);
        }
    }
}
