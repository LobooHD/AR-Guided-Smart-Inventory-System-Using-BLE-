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

            // The camera view (ADR 0008). Everything of AR's hangs under one object that is saved
            // switched off, so nothing of it runs until a search with the camera starts.
            var arRoot = new GameObject("AR");
            var session = CreateFromMenu("GameObject/XR/AR Session");
            var origin = CreateFromMenu("GameObject/XR/XR Origin (Mobile AR)");
            session.transform.SetParent(arRoot.transform);
            origin.transform.SetParent(arRoot.transform);
            // The menu puts new objects where the Scene view happens to look. At the origin, the
            // scene is the same on every build and a recorded walk starts near zero.
            session.transform.SetPositionAndRotation(Vector3.zero, Quaternion.identity);
            origin.transform.SetPositionAndRotation(Vector3.zero, Quaternion.identity);
            // Anchors are how a re-placed camera map is noticed (MapJumpWatch); they need their manager.
            origin.AddComponent<ARAnchorManager>();
            var xrOrigin = origin.GetComponent<XROrigin>();
            var arCamera = xrOrigin.Camera;
            var material = GuidanceMaterial();
            var arrow = BuildGuideArrow(arCamera.transform, material);
            var pin = BuildPin(arRoot.transform, material);

            // The AR camera is off outside the camera view, so this one keeps the screen black
            // behind the UI. It renders nothing itself and sits below the AR camera.
            var background = new GameObject("Background Camera").AddComponent<Camera>();
            background.clearFlags = CameraClearFlags.SolidColor;
            background.backgroundColor = Color.black;
            background.cullingMask = 0;
            background.depth = -100;

            var app = new GameObject("App");
            var document = app.AddComponent<UIDocument>();
            document.panelSettings = LoadOrCreatePanelSettings();

            var finder = app.AddComponent<ArFinderController>();
            SetField(finder, "arRoot", arRoot);
            SetField(finder, "arSession", session.GetComponent<ARSession>());
            SetField(finder, "origin", xrOrigin);
            SetField(finder, "arCamera", arCamera);
            SetField(finder, "pin", pin);
            SetField(finder, "arrow", arrow);

            var bootstrap = app.AddComponent<AppBootstrap>();
            SetField(bootstrap, "document", document);
            SetField(bootstrap, "layouts", LoadOrCreateLayouts());
            SetField(bootstrap, "arFinder", finder);

            // Saved switched off, so the AR session can't start at launch. Switching it off a moment
            // after launch used to cut AR Foundation's availability check short and leave it stuck,
            // after which every AR session shut itself down: a black camera view (October).
            arRoot.SetActive(false);

            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            Debug.Log($"Built {ScenePath}.");
        }

        // AR Foundation's own menu entries build the session and the camera rig the way the
        // installed version wants them, which a hand-written copy would only match until an update.
        private static GameObject CreateFromMenu(string menuPath)
        {
            Selection.activeGameObject = null;
            if (!EditorApplication.ExecuteMenuItem(menuPath) || Selection.activeGameObject == null)
                throw new System.InvalidOperationException($"Menu '{menuPath}' made nothing. Is AR Foundation installed?");
            return Selection.activeGameObject;
        }

        private static GuideArrowView BuildGuideArrow(Transform cameraTransform, Material material)
        {
            // The arrow floats a metre ahead, a little below eye level, tilted back so its top
            // face (and the light running along it) is easy to see.
            var holder = new GameObject("Guidance");
            holder.transform.SetParent(cameraTransform, false);
            holder.transform.localPosition = new Vector3(0f, -0.12f, 1f);

            var tilt = new GameObject("Tilt").transform;
            tilt.SetParent(holder.transform, false);
            tilt.localRotation = Quaternion.Euler(-35f, 0f, 0f);

            var arrow = MeshSlot("Arrow", tilt, material);
            arrow.gameObject.SetActive(false);

            var view = holder.AddComponent<GuideArrowView>();
            SetField(view, "arrow", arrow);
            return view;
        }

        // The pin over the tool's spot: a ring on the floor, a beam standing on it and a small
        // arrow hovering over it. PinView moves and sizes them; here they are only empty slots.
        private static PinView BuildPin(Transform parent, Material material)
        {
            var root = new GameObject("Pin");
            root.transform.SetParent(parent, false);
            var view = root.AddComponent<PinView>();
            SetField(view, "ring", MeshSlot("Ring", root.transform, material));
            SetField(view, "beam", MeshSlot("Beam", root.transform, material));
            var marker = MeshSlot("Marker", root.transform, material);
            marker.localScale = Vector3.one * 0.8f;
            SetField(view, "marker", marker);
            root.SetActive(false);
            return view;
        }

        // An object with an empty mesh: the views fill in the generated ones (ArrowMeshes) when first shown.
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

            var shader = Shader.Find("GP/Guidance");
            if (shader == null) throw new System.InvalidOperationException("Shader 'GP/Guidance' not found (Assets/_Project/Shaders/Guidance.shader).");
            var material = new Material(shader) { color = PinView.Lime };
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
            settings.clearColor = false; // the camera picture shows through the camera view's screen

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
            layouts.arFinder = Uxml("ArFinder");
            layouts.equipmentRow = Uxml("EquipmentRow");
            layouts.maintenanceCheck = Uxml("MaintenanceCheck");
            layouts.assistant = Uxml("Assistant");
            layouts.banner = Uxml("Banner");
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
