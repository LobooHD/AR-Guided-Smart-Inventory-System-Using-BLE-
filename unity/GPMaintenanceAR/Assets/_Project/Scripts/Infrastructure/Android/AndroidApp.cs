using UnityEngine;

namespace GP.Infrastructure.Android
{
    /// <summary>Small calls into the Android activity that have nothing to do with beacons.</summary>
    public static class AndroidApp
    {
        /// <summary>
        /// What Back does at the top of an Android app: send it to the background (the app keeps its
        /// state), rather than quitting. Does nothing outside Android.
        /// </summary>
        public static void MoveToBackground()
        {
            if (Application.platform != RuntimePlatform.Android) return;
            try
            {
                using var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                using var activity = player.GetStatic<AndroidJavaObject>("currentActivity");
                activity.Call<bool>("moveTaskToBack", true);
            }
            catch (AndroidJavaException e)
            {
                Debug.LogWarning($"GP: couldn't move the app to the background ({e.Message}).");
            }
        }

        /// <summary>
        /// Opens this app's own page in the phone's Settings, where a permission the person turned
        /// down can be switched on. After "Don't allow" twice Android no longer shows its question,
        /// so this is the only way back. Does nothing outside Android.
        /// </summary>
        public static void OpenSettings()
        {
            if (Application.platform != RuntimePlatform.Android) return;
            try
            {
                using var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                using var activity = player.GetStatic<AndroidJavaObject>("currentActivity");
                using var uris = new AndroidJavaClass("android.net.Uri");
                using var page = uris.CallStatic<AndroidJavaObject>("parse", "package:" + Application.identifier);
                using var intent = new AndroidJavaObject("android.content.Intent", "android.settings.APPLICATION_DETAILS_SETTINGS", page);
                activity.Call("startActivity", intent);
            }
            catch (AndroidJavaException e)
            {
                Debug.LogWarning($"GP: couldn't open the phone's settings ({e.Message}).");
            }
        }
    }
}
