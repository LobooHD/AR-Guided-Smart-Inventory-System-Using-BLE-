using System;
using System.Linq;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace GP.Editor
{
    /// <summary>
    /// Builds a test APK in one step: applies the Android settings, lets the External Dependency
    /// Manager fetch the Android libraries (Firebase, Kotlin runtime), then builds every scene in
    /// Build Settings. Run it from GP > Build Test APK, or in batch mode with
    /// -executeMethod GP.Editor.AndroidApkBuilder.Build.
    /// </summary>
    public static class AndroidApkBuilder
    {
        public const string OutputPath = "Builds/Shelfinder-test.apk";

        [MenuItem("GP/Build Test APK")]
        public static void Build() => Build(Environment.GetCommandLineArgs().Contains("-release"));

        /// <summary>A release build: faster and lighter on the battery, with fewer logs. In batch mode, pass -release.</summary>
        [MenuItem("GP/Build Release APK")]
        public static void BuildRelease() => Build(true);

        private static void Build(bool release)
        {
            AndroidBuildSettings.Apply();
            ResolveAndroidLibraries();

            var scenes = EditorBuildSettings.scenes.Where(s => s.enabled).Select(s => s.path).ToArray();
            if (scenes.Length == 0) throw new InvalidOperationException("No scenes in Build Settings. Run GP > Build Main Scene first.");

            var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = scenes,
                locationPathName = OutputPath,
                target = BuildTarget.Android,
                // A development build keeps the logs readable while we test on the phone. Pass
                // -cleanBuild on the command line to rebuild everything instead of reusing the cache.
                // A release build drops the development overhead (and the on-screen dev console).
                options = (release ? BuildOptions.None : BuildOptions.Development)
                          | (Environment.GetCommandLineArgs().Contains("-cleanBuild") ? BuildOptions.CleanBuildCache : BuildOptions.None),
            });

            var summary = report.summary;
            Debug.Log($"GP: {(release ? "release" : "development")} build {summary.result}, {summary.totalErrors} errors, {summary.totalSize / (1024 * 1024)} MB at {OutputPath}");
            if (Application.isBatchMode && summary.result != BuildResult.Succeeded) EditorApplication.Exit(1);
        }

        // The resolver ships with the Firebase SDK, so it's called by name: this file still
        // compiles on a machine that hasn't installed the SDK yet.
        private static void ResolveAndroidLibraries()
        {
            var resolver = AppDomain.CurrentDomain.GetAssemblies()
                .Select(a => a.GetType("GooglePlayServices.PlayServicesResolver"))
                .FirstOrDefault(t => t != null);
            var resolveSync = resolver?.GetMethod("ResolveSync", new[] { typeof(bool) });
            if (resolveSync == null)
            {
                Debug.LogWarning("GP: External Dependency Manager not found; Android libraries were not resolved.");
                return;
            }
            var ok = (bool)resolveSync.Invoke(null, new object[] { true });
            Debug.Log($"GP: Android libraries resolved: {ok}");
        }
    }
}
