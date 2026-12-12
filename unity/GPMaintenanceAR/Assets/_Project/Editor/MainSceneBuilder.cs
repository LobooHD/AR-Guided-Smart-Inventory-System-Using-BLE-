using System.Linq;
using GP.App;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UIElements;

namespace GP.Editor
{
    /// <summary>
    /// Builds Main.unity from code (menu: GP > Build Main Scene). Scene files are large YAML that
    /// merge badly in git, so the scene is generated instead of hand-edited; run this again after
    /// pulling changes to the scene setup.
    /// </summary>
    public static class MainSceneBuilder
    {
        private const string Root = "Assets/_Project";
        private const string ScenePath = Root + "/Scenes/Main.unity";
        private const string LayoutsPath = Root + "/UI/ScreenLayouts.asset";
        private const string PanelPath = Root + "/UI/PanelSettings.asset";

        [MenuItem("GP/Build Main Scene")]
        public static void Build()
        {
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            // The app is UI Toolkit from top to bottom; this camera only clears the screen behind it.
            var background = new GameObject("Background Camera").AddComponent<Camera>();
            background.clearFlags = CameraClearFlags.SolidColor;
            background.backgroundColor = Color.black;
            background.cullingMask = 0;
            background.depth = -100;

            var app = new GameObject("App");
            var document = app.AddComponent<UIDocument>();
            document.panelSettings = LoadOrCreatePanelSettings();

            var bootstrap = app.AddComponent<AppBootstrap>();
            SetField(bootstrap, "document", document);
            SetField(bootstrap, "layouts", LoadOrCreateLayouts());

            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            Debug.Log($"Built {ScenePath}.");
        }

        private static PanelSettings LoadOrCreatePanelSettings()
        {
            var settings = AssetDatabase.LoadAssetAtPath<PanelSettings>(PanelPath);
            if (settings != null) return settings;

            settings = ScriptableObject.CreateInstance<PanelSettings>();
            settings.scaleMode = PanelScaleMode.ScaleWithScreenSize;
            settings.referenceResolution = new Vector2Int(1080, 2340);
            settings.match = 0.5f;

            var theme = AssetDatabase.FindAssets("t:ThemeStyleSheet")
                .Select(AssetDatabase.GUIDToAssetPath)
                .Select(AssetDatabase.LoadAssetAtPath<ThemeStyleSheet>)
                .FirstOrDefault();
            if (theme != null) settings.themeStyleSheet = theme;
            else Debug.LogWarning("No runtime theme found. Create one: Assets > Create > UI Toolkit > Default Runtime Theme File, then assign it to PanelSettings.");

            AssetDatabase.CreateAsset(settings, PanelPath);
            return settings;
        }

        private static ScreenLayouts LoadOrCreateLayouts()
        {
            var layouts = AssetDatabase.LoadAssetAtPath<ScreenLayouts>(LayoutsPath);
            if (layouts == null)
            {
                layouts = ScriptableObject.CreateInstance<ScreenLayouts>();
                AssetDatabase.CreateAsset(layouts, LayoutsPath);
            }

            layouts.login = Uxml("Login");
            layouts.home = Uxml("Home");
            layouts.equipmentList = Uxml("EquipmentList");
            layouts.equipmentDetail = Uxml("EquipmentDetail");
            layouts.tracking = Uxml("Tracking");
            layouts.equipmentRow = Uxml("EquipmentRow");
            layouts.maintenanceCheck = Uxml("MaintenanceCheck");
            EditorUtility.SetDirty(layouts);
            AssetDatabase.SaveAssets();
            return layouts;
        }

        private static VisualTreeAsset Uxml(string name) =>
            AssetDatabase.LoadAssetAtPath<VisualTreeAsset>($"{Root}/UI/Screens/{name}.uxml");

        // Private [SerializeField]s are set through SerializedObject, the same way the Inspector does it.
        private static void SetField(Object target, string field, Object value)
        {
            var serialized = new SerializedObject(target);
            var property = serialized.FindProperty(field);
            if (property == null)
            {
                Debug.LogError($"{target.GetType().Name} has no field '{field}'.");
                return;
            }
            property.objectReferenceValue = value;
            serialized.ApplyModifiedPropertiesWithoutUndo();
        }
    }
}
