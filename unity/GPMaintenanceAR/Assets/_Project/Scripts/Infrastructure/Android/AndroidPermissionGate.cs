using System;
using GP.Infrastructure.Threading;
using UnityEngine;
using UnityEngine.Android;

namespace GP.Infrastructure.Android
{
    /// <summary>
    /// Asks for camera access, and for Bluetooth scan and location (the tool's beacon), right before
    /// AR tracking starts (not at launch), so the user sees why we are asking. Reading RFID chips
    /// needs no runtime permission.
    /// </summary>
    public static class AndroidPermissionGate
    {
        public static void RequestCamera(Action<bool> onDone)
        {
            if (Application.platform != RuntimePlatform.Android || Permission.HasUserAuthorizedPermission(Permission.Camera))
            {
                onDone?.Invoke(true);
                return;
            }

            var answered = false;
            var callbacks = new PermissionCallbacks();
            callbacks.PermissionGranted += _ => Answer(true);
            callbacks.PermissionDenied += _ => Answer(false);
            // The dialog can also close without an answer (rotating the phone, back button). Without
            // this the Tracking screen waited forever on "Starting camera...".
            callbacks.PermissionRequestDismissed += _ => Answer(false);
            Permission.RequestUserPermission(Permission.Camera, callbacks);

            void Answer(bool granted)
            {
                if (answered) return;
                answered = true;
                // Android may answer off the main thread; hand the result back to Unity's thread.
                MainThreadDispatcher.Post(() => onDone?.Invoke(granted));
            }
        }

        /// <summary>Asks for several permissions in one go; true only if every one is granted.</summary>
        public static void RequestAll(string[] permissions, Action<bool> onDone)
        {
            var missing = Array.FindAll(permissions ?? Array.Empty<string>(), p => !Permission.HasUserAuthorizedPermission(p));
            if (Application.platform != RuntimePlatform.Android || missing.Length == 0)
            {
                onDone?.Invoke(true);
                return;
            }

            // Android answers each permission separately; wait for all of them.
            var waiting = missing.Length;
            var allGranted = true;
            var callbacks = new PermissionCallbacks();
            callbacks.PermissionGranted += _ => Answer(true);
            callbacks.PermissionDenied += _ => Answer(false);
            callbacks.PermissionRequestDismissed += _ => Answer(false);
            Permission.RequestUserPermissions(missing, callbacks);

            void Answer(bool granted)
            {
                if (waiting == 0) return;
                allGranted &= granted;
                if (--waiting > 0) return;
                var result = allGranted;
                MainThreadDispatcher.Post(() => onDone?.Invoke(result));
            }
        }
    }
}
