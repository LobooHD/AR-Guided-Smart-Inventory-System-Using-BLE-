using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine.SceneManagement;

namespace GP.Editor
{
    /// <summary>
    /// Pressing Play always runs the app (Main.unity), whatever scene is open in the editor, and an
    /// editor that starts on an empty "Untitled" scene opens Main instead. Without this, Play in an
    /// empty scene shows only the sky.
    /// </summary>
    [InitializeOnLoad]
    internal static class PlayModeStartScene
    {
        private const string ScenePath = "Assets/_Project/Scenes/Main.unity";

        static PlayModeStartScene()
        {
            EditorApplication.delayCall += Apply;
        }

        private static void Apply()
        {
            var main = AssetDatabase.LoadAssetAtPath<SceneAsset>(ScenePath);
            if (main == null) return; // not built yet: GP > Build Main Scene
            EditorSceneManager.playModeStartScene = main;

            // Only swap an empty, unsaved scene, never one someone is working on.
            if (EditorApplication.isPlayingOrWillChangePlaymode) return;
            var active = SceneManager.GetActiveScene();
            if (SceneManager.sceneCount == 1 && string.IsNullOrEmpty(active.path) && !active.isDirty)
            {
                EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
            }
        }
    }
}
