using System;
using GP.Infrastructure.Threading;
using UnityEngine;
using UnityEngine.Android;

namespace GP.Infrastructure.Android
{
    /// <summary>
    /// Asks for camera access right before AR tracking starts (not at launch), so the user sees
    /// why we are asking. Reading RFID chips needs no runtime permission, and we never ask for
    /// location or Bluetooth.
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
    }
}
