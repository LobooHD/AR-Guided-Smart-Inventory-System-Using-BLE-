using System;
using GP.Infrastructure.Threading;
using UnityEngine;
using UnityEngine.Android;

namespace GP.Infrastructure.Android
{
    /// <summary>
    /// Asks for permissions right when they are needed, not at launch, so the user sees why we are
    /// asking: Bluetooth scan and location after sign-in (the tools' beacons), the camera right
    /// before AR tracking starts.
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
            // A dismissed dialog (rotating the phone, back) ends the whole request, whether Android reports
            // it once or once per permission. Counting it as one answer left the app waiting for the rest
            // forever, so beacons never started that run.
            callbacks.PermissionRequestDismissed += _ => Finish(false);
            Permission.RequestUserPermissions(missing, callbacks);

            void Answer(bool granted)
            {
                if (waiting <= 0) return;
                allGranted &= granted;
                if (--waiting > 0) return;
                Finish(allGranted);
            }

            void Finish(bool result)
            {
                if (waiting < 0) return;
                waiting = -1;
                MainThreadDispatcher.Post(() => onDone?.Invoke(result));
            }
        }
    }
}
