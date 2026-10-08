using System.Linq;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.XR.Management;
using UnityEngine;
using UnityEngine.Rendering;

namespace GP.Editor
{
    /// <summary>
    /// Puts the Android player settings the phone build needs in one place, so they don't depend on
    /// someone remembering which boxes to tick. Run it from GP > Apply Android Settings, or in batch
    /// mode with -executeMethod GP.Editor.AndroidBuildSettings.Apply.
    /// </summary>
    public static class AndroidBuildSettings
    {
        /// <summary>
        /// The Android package name. The Android app registered in the Firebase console must use
        /// exactly this, or google-services.json won't match the build.
        /// </summary>
        public const string PackageName = "com.gp.maintenancear";

        private const string ArCoreLoader = "UnityEngine.XR.ARCore.ARCoreLoader";

        [MenuItem("GP/Apply Android Settings")]
        public static void Apply()
        {
            var android = NamedBuildTarget.Android;

            PlayerSettings.companyName = "GP";
            // The name under the icon on the phone. The package name below stays, so Firebase is unaffected.
            PlayerSettings.productName = "Shelfinder";
            PlayerSettings.SetApplicationIdentifier(android, PackageName);

            // ARCore runs on 64-bit ARM only, and 64-bit Android builds need IL2CPP.
            PlayerSettings.SetScriptingBackend(android, ScriptingImplementation.IL2CPP);
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
            PlayerSettings.Android.targetSdkVersion = AndroidSdkVersions.AndroidApiLevelAuto;

            // OpenGL ES 3 is the graphics API every ARCore phone supports.
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.Android, false);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.Android, new[] { GraphicsDeviceType.OpenGLES3 });

            AssetDatabase.SaveAssets();
            Debug.Log($"GP: Android settings applied (package {PackageName}, IL2CPP, ARM64, OpenGL ES 3).");

            if (!ArCoreEnabled())
            {
                Debug.LogWarning("GP: ARCore is not switched on for Android. Open Edit > Project Settings > " +
                                 "XR Plug-in Management, choose the Android tab and tick ARCore.");
            }
        }

        private static bool ArCoreEnabled()
        {
            var loaders = XRGeneralSettingsPerBuildTarget.XRGeneralSettingsForBuildTarget(BuildTargetGroup.Android)
                ?.AssignedSettings?.activeLoaders;
            return loaders != null && loaders.Any(l => l != null && l.GetType().FullName == ArCoreLoader);
        }
    }
}
