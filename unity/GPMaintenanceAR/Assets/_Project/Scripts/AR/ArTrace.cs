using System;
using System.IO;
using System.Text;
using GP.Core.Ar;
using UnityEngine;

namespace GP.AR
{
    /// <summary>
    /// The file a search with the camera view is written down in, on development builds only (the
    /// test APK is one): the app's own files folder, walks/walk-date-time.csv. Pulled off the
    /// phone after a test, a walk can be played back through the alignment (WalkTraceWriter).
    /// </summary>
    internal sealed class ArTrace : IDisposable
    {
        private readonly StreamWriter _file;

        private ArTrace(StreamWriter file)
        {
            _file = file;
            Writer = new WalkTraceWriter(file);
        }

        public WalkTraceWriter Writer { get; }

        /// <summary>Null on a release build, and when the file can't be made: a search runs the same without it.</summary>
        public static ArTrace OpenOnDevelopmentBuilds()
        {
            if (!Debug.isDebugBuild) return null;
            try
            {
                var folder = Path.Combine(Application.persistentDataPath, "walks");
                Directory.CreateDirectory(folder);
                var path = Path.Combine(folder, $"walk-{DateTime.Now:yyyyMMdd-HHmmss}.csv");
                // Flushed line by line: a test that ends with the app being closed keeps its walk.
                var file = new StreamWriter(path, false, new UTF8Encoding(false)) { AutoFlush = true };
                Debug.Log($"GP: recording this search to {path}");
                return new ArTrace(file);
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                Debug.LogWarning($"GP: can't record this search ({e.GetType().Name}).");
                return null;
            }
        }

        public void Dispose() => _file.Dispose();
    }
}
