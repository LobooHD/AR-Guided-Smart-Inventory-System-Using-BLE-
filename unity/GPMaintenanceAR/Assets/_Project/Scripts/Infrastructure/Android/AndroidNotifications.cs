using System;
using GP.Infrastructure.Threading;
using UnityEngine;
using UnityEngine.Android;

namespace GP.Infrastructure.Android
{
    /// <summary>
    /// The Android side of check alerts that the Firebase Unity SDK leaves to the app: the "checks"
    /// notification channel the alert service names, and the notification permission of Android 13+.
    /// The SDK's own RequestPermissionAsync only asks on iOS. Everything here does nothing off Android.
    /// </summary>
    public static class AndroidNotifications
    {
        public const string ChecksChannelId = "checks";
        public const string PostNotifications = "android.permission.POST_NOTIFICATIONS";

        private const string AskedKey = "gp.push.asked";

        /// <summary>The phone's Android API level, or 0 off Android.</summary>
        public static int ApiLevel
        {
            get
            {
                if (_apiLevel >= 0) return _apiLevel;
                _apiLevel = 0;
                if (Application.platform != RuntimePlatform.Android) return _apiLevel;
                try
                {
                    using var version = new AndroidJavaClass("android.os.Build$VERSION");
                    _apiLevel = version.GetStatic<int>("SDK_INT");
                }
                catch (Exception e)
                {
                    Debug.LogWarning($"GP: couldn't read the Android version ({e.GetType().Name}).");
                }
                return _apiLevel;
            }
        }

        private static int _apiLevel = -1;

        /// <summary>True when the app may show notifications (always below Android 13, and off Android).</summary>
        public static bool Allowed =>
            Application.platform != RuntimePlatform.Android || ApiLevel < 33 || Permission.HasUserAuthorizedPermission(PostNotifications);

        /// <summary>Whether the permission was asked for on this installation before (asked once, never again).</summary>
        public static bool AskedBefore => PlayerPrefs.GetInt(AskedKey, 0) == 1;

        /// <summary>Asks for the notification permission and remembers that it asked. Answers on the main thread.</summary>
        public static void Ask(Action<bool> onDone)
        {
            PlayerPrefs.SetInt(AskedKey, 1);
            PlayerPrefs.Save();
            if (Allowed)
            {
                onDone?.Invoke(true);
                return;
            }
            var answered = false;
            var callbacks = new PermissionCallbacks();
            callbacks.PermissionGranted += _ => Answer(true);
            callbacks.PermissionDenied += _ => Answer(false);
            callbacks.PermissionRequestDismissed += _ => Answer(false);
            Permission.RequestUserPermission(PostNotifications, callbacks);

            void Answer(bool granted)
            {
                if (answered) return;
                answered = true;
                MainThreadDispatcher.Post(() => onDone?.Invoke(granted));
            }
        }

        /// <summary>
        /// Makes the "checks" channel (Android 8+), so alerts sent to it show under a name the person
        /// understands in the phone's settings. Making it again changes nothing.
        /// </summary>
        public static void EnsureChecksChannel()
        {
            if (Application.platform != RuntimePlatform.Android || ApiLevel < 26) return;
            try
            {
                using var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                using var activity = player.GetStatic<AndroidJavaObject>("currentActivity");
                using var manager = activity.Call<AndroidJavaObject>("getSystemService", "notification");
                // NotificationManager.IMPORTANCE_DEFAULT: makes a sound, doesn't pop over the screen.
                using var channel = new AndroidJavaObject("android.app.NotificationChannel", ChecksChannelId, "Maintenance checks", 3);
                channel.Call("setDescription", "When a photo check needs a technician to look at it.");
                manager.Call("createNotificationChannel", channel);
            }
            catch (Exception e)
            {
                Debug.LogWarning($"GP: couldn't set up the alerts channel ({e.GetType().Name}); alerts use the default one.");
            }
        }
    }
}
