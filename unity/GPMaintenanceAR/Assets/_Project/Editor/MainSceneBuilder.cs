using System.Linq;
using GP.App;
using GP.AR;
using Unity.XR.CoreUtils;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UIElements;
using UnityEngine.XR.ARFoundation;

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

            var arRoot = new GameObject("AR");
            var session = CreateFromMenu("GameObject/XR/AR Session", "AR Session");
            var origin = CreateFromMenu("GameObject/XR/XR Origin (Mobile AR)", "XR Origin");
            session.transform.SetParent(arRoot.transform);
            origin.transform.SetParent(arRoot.transform);

            var imageManager = origin.AddComponent<ARTrackedImageManager>();
            var markerOrigin = origin.AddComponent<MarkerOrigin>();
            SetField(markerOrigin, "imageManager", imageManager);

            var camera = origin.GetComponent<XROrigin>().Camera;
            var arrows = BuildArrowView(camera.transform);

            // The AR camera is off outside the Tracking screen, so this one keeps the screen black
            // behind the UI. It renders nothing itself and sits below the AR camera.
            var background = new GameObject("Background Camera").AddComponent<Camera>();
            background.clearFlags = CameraClearFlags.SolidColor;
            background.backgroundColor = Color.black;
            background.cullingMask = 0;
            background.depth = -100;

            var app = new GameObject("App");
            var document = app.AddComponent<UIDocument>();
            document.panelSettings = LoadOrCreatePanelSettings();

            var guidance = app.AddComponent<ArGuidanceController>();
            SetField(guidance, "arCamera", camera);
            SetField(guidance, "markerOrigin", markerOrigin);
            SetField(guidance, "arrowView", arrows);

            var bootstrap = app.AddComponent<AppBootstrap>();
            SetField(bootstrap, "document", document);
            SetField(bootstrap, "layouts", LoadOrCreateLayouts());
            SetField(bootstrap, "guidance", guidance);
            SetField(bootstrap, "arRoot", arRoot);

            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            Debug.Log($"Built {ScenePath}. Next: add your marker image to the tracked image library (see docs/setup).");
        }

        private static GameObject CreateFromMenu(string menuPath, string fallbackName)
        {
            Selection.activeGameObject = null;
            if (!EditorApplication.ExecuteMenuItem(menuPath))
            {
                Debug.LogError($"Menu '{menuPath}' not found. Is AR Foundation installed?");
                return new GameObject(fallbackName);
            }
            return Selection.activeGameObject;
        }

        private static GuidanceArrowView BuildArrowView(Transform cameraTransform)
        {
            var material = CyanMaterial();

            // Arrow sits a metre ahead and a little below eye level, where it is easy to glance at.
            var holder = new GameObject("Guidance");
            holder.transform.SetParent(cameraTransform, false);
            holder.transform.localPosition = new Vector3(0f, -0.25f, 1f);

            var arrow = new GameObject("Arrow").transform;
            arrow.SetParent(holder.transform, false);
            AddPart(PrimitiveType.Cube, arrow, new Vector3(0f, 0f, -0.05f), new Vector3(0.04f, 0.02f, 0.2f), Quaternion.identity, material);
            AddPart(PrimitiveType.Cube, arrow, new Vector3(0.035f, 0f, 0.06f), new Vector3(0.03f, 0.02f, 0.12f), Quaternion.Euler(0f, -40f, 0f), material);
            AddPart(PrimitiveType.Cube, arrow, new Vector3(-0.035f, 0f, 0.06f), new Vector3(0.03f, 0.02f, 0.12f), Quaternion.Euler(0f, 40f, 0f), material);

            var ring = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            ring.name = "Reached Ring";
            Object.DestroyImmediate(ring.GetComponent<Collider>());
            ring.transform.localScale = new Vector3(0.6f, 0.01f, 0.6f);
            ring.GetComponent<Renderer>().sharedMaterial = material;
            ring.SetActive(false);

            var view = holder.AddComponent<GuidanceArrowView>();
            SetField(view, "arrow", arrow);
            SetField(view, "reachedRing", ring);
            arrow.gameObject.SetActive(false);
            return view;
        }

        private static void AddPart(PrimitiveType type, Transform parent, Vector3 position, Vector3 scale, Quaternion rotation, Material material)
        {
            var part = GameObject.CreatePrimitive(type);
            Object.DestroyImmediate(part.GetComponent<Collider>());
            part.transform.SetParent(parent, false);
            part.transform.localPosition = position;
            part.transform.localRotation = rotation;
            part.transform.localScale = scale;
            part.GetComponent<Renderer>().sharedMaterial = material;
        }

        private static Material CyanMaterial()
        {
            const string path = Root + "/Materials/GuidanceCyan.mat";
            var existing = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (existing != null) return existing;

            var shader = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color");
            var material = new Material(shader) { color = new Color(0f, 0.898f, 1f) };
            AssetDatabase.CreateAsset(material, path);
            return material;
        }

        private static PanelSettings LoadOrCreatePanelSettings()
        {
            var settings = AssetDatabase.LoadAssetAtPath<PanelSettings>(PanelPath);
            if (settings != null) return settings;

            settings = ScriptableObject.CreateInstance<PanelSettings>();
            settings.scaleMode = PanelScaleMode.ScaleWithScreenSize;
            settings.referenceResolution = new Vector2Int(1080, 2340);
            settings.match = 0.5f;
            settings.clearColor = false; // let the AR camera show through transparent screens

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
