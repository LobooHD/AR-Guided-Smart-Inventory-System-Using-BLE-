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
    }
}
