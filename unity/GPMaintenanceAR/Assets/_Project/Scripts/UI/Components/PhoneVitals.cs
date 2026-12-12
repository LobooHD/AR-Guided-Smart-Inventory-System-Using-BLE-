using System;
using GP.Core.Domain;
using UnityEngine;

namespace GP.UI.Components
{
    /// <summary>
    /// What the phone says about its own heat and battery, read from Android (PowerManager and
    /// BatteryManager) at most once every ten seconds: Android answers NaN when the headroom is
    /// asked for more often. The live view slows its detector as the phone warms
    /// (<see cref="LivePowerPolicy"/>) and writes these numbers in its log line. Outside Android,
    /// or when a call fails, everything stays "not known" and the live view runs as usual.
    /// </summary>
    public static class PhoneVitals
    {
        private const float Every = 10f;

        /// <summary>PowerManager.getCurrentThermalStatus (0 none ... 3 severe ...); -1 when not known.</summary>
        public static int ThermalStatus { get; private set; } = LivePowerPolicy.ThermalUnknown;

        /// <summary>PowerManager.getThermalHeadroom(10): 1 is where heavy throttling starts; NaN when not known.</summary>
        public static float Headroom { get; private set; } = float.NaN;

        /// <summary>BatteryManager's charge counter in microampere-hours; 0 when not known.</summary>
        public static int ChargeMicroAh { get; private set; }

        /// <summary>BatteryManager's instantaneous current as the phone reports it (the unit and sign
        /// differ between makers: compare runs on the same phone only); 0 when not known.</summary>
        public static int CurrentNow { get; private set; }

        private static float _readAt = -1000f;
        private static bool _failed;
        private static AndroidJavaObject _power, _battery;
        private static int _sdk;

        /// <summary>Reads the numbers again if the last read is old enough. Cheap to call every frame.</summary>
        public static void Refresh(float now)
        {
            if (_failed || now - _readAt < Every) return;
            _readAt = now;
            if (Application.platform != RuntimePlatform.Android) return;
            try
            {
                if (_power == null)
                {
                    using var version = new AndroidJavaClass("android.os.Build$VERSION");
                    _sdk = version.GetStatic<int>("SDK_INT");
                    using var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                    using var activity = player.GetStatic<AndroidJavaObject>("currentActivity");
                    _power = activity.Call<AndroidJavaObject>("getSystemService", "power");
                    _battery = activity.Call<AndroidJavaObject>("getSystemService", "batterymanager");
                }
                // getCurrentThermalStatus: Android 10 (API 29). getThermalHeadroom: Android 11 (API 30).
                if (_sdk >= 29) ThermalStatus = _power.Call<int>("getCurrentThermalStatus");
                if (_sdk >= 30) Headroom = _power.Call<float>("getThermalHeadroom", 10);
                if (_battery != null)
                {
                    // BATTERY_PROPERTY_CHARGE_COUNTER = 1, BATTERY_PROPERTY_CURRENT_NOW = 2.
                    ChargeMicroAh = _battery.Call<int>("getIntProperty", 1);
                    CurrentNow = _battery.Call<int>("getIntProperty", 2);
                }
            }
            catch (Exception e)
            {
                // Never worth a crash or a retry every frame: the live view just runs without them.
                _failed = true;
                ThermalStatus = LivePowerPolicy.ThermalUnknown;
                Headroom = float.NaN;
                Debug.LogWarning($"GP: the phone's heat and battery can't be read ({e.GetType().Name}: {e.Message}).");
            }
        }

        /// <summary>", heat 0 headroom 0.62, charge 2345 mAh, current -412000" for the log; empty when nothing is known.</summary>
        public static string LogText()
        {
            if (ThermalStatus < 0 && ChargeMicroAh == 0) return string.Empty;
            var headroom = float.IsNaN(Headroom) ? "?" : Headroom.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture);
            return $", heat {ThermalStatus} headroom {headroom}, charge {ChargeMicroAh / 1000} mAh, current {CurrentNow}";
        }
    }
}
