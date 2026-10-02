using GP.AR;
using GP.Core.Services;
using GP.Infrastructure.Android;
using GP.Infrastructure.Persistence;
using GP.Infrastructure.Threading;
using GP.UI;
using GP.UI.Screens;
using UnityEngine;
using UnityEngine.UIElements;

namespace GP.App
{
    /// <summary>
    /// Composition root: the only place that knows which concrete classes the app uses.
    /// Everything else receives what it needs through its constructor or Init method.
    /// </summary>
    public sealed class AppBootstrap : MonoBehaviour
    {
        [SerializeField] private UIDocument document;
        [SerializeField] private ScreenLayouts layouts;
        [SerializeField] private ArGuidanceController guidance;

        [Tooltip("Parent of AR Session and XR Origin. Kept off until the Tracking screen needs the camera.")]
        [SerializeField] private GameObject arRoot;

        private ITagReader _tagReader;
        private ScanCoordinator _scans;

        private async void Start()
        {
            new GameObject(nameof(MainThreadDispatcher)).AddComponent<MainThreadDispatcher>();
            arRoot.SetActive(false);

            var (auth, equipment) = await BackendFactory.CreateAsync();
            if (auth == null)
            {
                document.rootVisualElement.Add(new Label("GP couldn't start. Please reinstall or contact your admin."));
                return;
            }

            var session = new SessionStartup(auth, new PlayerPrefsSessionPreferences());
            var services = new ScreenServices(session, equipment, guidance);
            var router = BuildRouter(services);

            _tagReader = HardwareFactory.CreateTagReader();
            _scans = new ScanCoordinator(_tagReader, services, router);
            _tagReader.StartListening();

            services.CurrentUser = await session.TryResumeAsync();
            router.Navigate(services.CurrentUser != null ? ScreenId.Home : ScreenId.Login, clearHistory: true);
        }

        private ScreenRouter BuildRouter(ScreenServices services)
        {
            var host = document.rootVisualElement;
            host.style.flexGrow = 1;
            var router = new ScreenRouter(host);

            var tracking = new TrackingScreen(services, layouts.equipmentRow)
            {
                PrepareCamera = PrepareCamera,
                ReleaseCamera = () => arRoot.SetActive(false),
            };

            router.Register(ScreenId.Login, layouts.login, new LoginScreen(services));
            router.Register(ScreenId.Home, layouts.home, new HomeScreen(services));
            router.Register(ScreenId.EquipmentList, layouts.equipmentList, new EquipmentListScreen(services, layouts.equipmentRow));
            router.Register(ScreenId.EquipmentDetail, layouts.equipmentDetail, new EquipmentDetailScreen(services));
            router.Register(ScreenId.Tracking, layouts.tracking, tracking);
            return router;
        }

        // Asks right before the camera is needed, so the reason is obvious.
        // The AR root only switches on once access is granted.
        private void PrepareCamera(System.Action<bool> onReady)
        {
            AndroidPermissionGate.RequestCamera(granted =>
            {
                arRoot.SetActive(granted);
                onReady(granted);
            });
        }

        // Android reader mode stops when the app leaves the foreground, so re-arm it on return.
        private void OnApplicationPause(bool paused)
        {
            if (_tagReader == null) return;
            if (paused) _tagReader.StopListening();
            else _tagReader.StartListening();
        }

        private void OnDestroy()
        {
            _scans?.Dispose();
            (_tagReader as System.IDisposable)?.Dispose();
        }
    }
}
