using System.Linq;
using GP.App;
using GP.AR;
using Unity.XR.CoreUtils;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UIElements;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;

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
            // The printed marker (AR/gp-storage-marker.png, 180 mm; docs/setup/gp-storage-marker-A4.pdf
            // is the page to print). Without a library the camera has nothing to recognise.
            imageManager.referenceLibrary = AssetDatabase.LoadAssetAtPath<XRReferenceImageLibrary>($"{Root}/AR/MarkerLibrary.asset");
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

            // Saved switched off, so the AR session can't start at launch. Switching it off a moment
            // later (in AppBootstrap.Start) used to cut AR Foundation's availability check short and
            // leave it stuck, after which every AR session shut itself down: a black camera view.
            arRoot.SetActive(false);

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
            var material = GuidanceMaterial();

            // The arrow floats a metre ahead, a little below eye level, tilted back so its top
            // face (and the light running along it) is easy to see.
            var holder = new GameObject("Guidance");
            holder.transform.SetParent(cameraTransform, false);
            holder.transform.localPosition = new Vector3(0f, -0.12f, 1f);

            var tilt = new GameObject("Tilt").transform;
            tilt.SetParent(holder.transform, false);
            tilt.localRotation = Quaternion.Euler(-35f, 0f, 0f);

            var arrow = MeshSlot("Arrow", tilt, material);

            // Shown on the tool's spot once you're there: a ring on the floor and a small arrow
            // hovering over it, pointing down.
            var ring = MeshSlot("Reached Ring", null, material);
            var pin = MeshSlot("Reached Pin", ring, material);
            pin.localPosition = new Vector3(0f, 0.5f, 0f);
            pin.localScale = Vector3.one * 0.8f;
            ring.gameObject.SetActive(false);

            var view = holder.AddComponent<GuidanceArrowView>();
            SetField(view, "arrow", arrow);
            SetField(view, "reachedRing", ring.gameObject);
            SetField(view, "reachedPin", pin);
            arrow.gameObject.SetActive(false);
            return view;
        }

        // An object with an empty mesh: GuidanceArrowView fills in the generated one (ArrowMeshes) at start.
        private static Transform MeshSlot(string name, Transform parent, Material material)
        {
            var slot = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
            slot.transform.SetParent(parent, false);
            var renderer = slot.GetComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            return slot.transform;
        }

        private static Material GuidanceMaterial()
        {
            const string path = Root + "/Materials/Guidance.mat";
            var existing = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (existing != null) return existing;

            var shader = Shader.Find("GP/Guidance") ?? Shader.Find("Unlit/Color");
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
