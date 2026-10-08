using System;
using System.IO;
using UnityEngine;

namespace GP.AR
{
    /// <summary>
    /// Keeps the beacon readings from a tracking walk in a file on the phone, so they can be read
    /// afterwards to tune the direction finding. The phone's own log is overwritten within minutes
    /// by AR messages, which lost a whole test walk. Development builds only; nothing is uploaded.
    ///
    /// The file is Android/data/com.gp.maintenancear/files/beacon-trace.csv; read it with
    /// <c>adb pull /sdcard/Android/data/com.gp.maintenancear/files/beacon-trace.csv</c>.
    /// </summary>
    internal static class BeaconTrace
    {
        private const long MaxBytes = 1_000_000;
        private const string Header = "time,phoneX,phoneZ,heading,rssi,proximity,state,coverage,beaconHeading,amplitudeDb";

        private static string Path => System.IO.Path.Combine(Application.persistentDataPath, "beacon-trace.csv");

        public static void StartWalk()
        {
            if (!Debug.isDebugBuild) return;
            Write($"# walk started {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
        }

        public static void Add(double time, Vector3 phone, float heading, int? rssi, string proximity, string state,
            float coverage, float? beaconHeading, float? amplitude)
        {
            if (!Debug.isDebugBuild) return;
            Write(FormattableString.Invariant(
                $"{time:0.00},{phone.x:0.00},{phone.z:0.00},{heading:0},{rssi},{proximity},{state},{coverage:0},{beaconHeading:0},{amplitude:0.0}"));
        }

        private static void Write(string line)
        {
            try
            {
                var file = new FileInfo(Path);
                // Start a fresh file rather than letting it grow without end.
                if (file.Exists && file.Length > MaxBytes) file.Delete();
                if (!File.Exists(Path)) File.WriteAllText(Path, Header + Environment.NewLine);
                File.AppendAllText(Path, line + Environment.NewLine);
            }
            catch (IOException e)
            {
                // A full disk must never break tracking.
                Debug.LogWarning($"GP: beacon trace not written: {e.Message}");
            }
        }
    }
}
