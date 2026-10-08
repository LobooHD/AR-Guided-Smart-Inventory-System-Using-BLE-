using System;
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
        private IBeaconScanner _beacons;
        private ScanCoordinator _scans;

        private async void Start()
        {
            new GameObject(nameof(MainThreadDispatcher)).AddComponent<MainThreadDispatcher>();
            arRoot.SetActive(false);

            ScreenRouter router;
            ScreenServices services;
            try
            {
                var (auth, equipment) = await BackendFactory.CreateAsync();
                if (auth == null)
                {
                    ShowFatal("GP couldn't start. Please reinstall or contact your admin.");
                    return;
                }

                _tagReader = HardwareFactory.CreateTagReader();
                _beacons = HardwareFactory.CreateBeaconScanner();
                guidance.UseBeaconScanner(_beacons);
                var session = new SessionStartup(auth, new PlayerPrefsSessionPreferences());
                services = new ScreenServices(session, equipment, guidance, _tagReader);
                router = BuildRouter(services);

                _scans = new ScanCoordinator(_tagReader, services, router);
                _tagReader.StartListening();
            }
            catch (Exception e)
            {
                // An exception in async void Start would otherwise leave a blank screen.
                Debug.LogException(e);
                ShowFatal("GP couldn't start. Please restart the app or contact your admin.");
                return;
            }

            try
            {
                services.CurrentUser = await services.Session.TryResumeAsync();
            }
            catch (Exception e)
            {
                // A stored session that can't be checked is no reason to stay stuck: show the login screen.
                Debug.LogException(e);
                services.CurrentUser = null;
            }
            router.Navigate(services.CurrentUser != null ? ScreenId.Home : ScreenId.Login, clearHistory: true);
        }

        private void ShowFatal(string message)
        {
            var label = new Label(message);
            label.AddToClassList("gp-label--error");
            document.rootVisualElement.Add(label);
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
        // The AR root only switches on once access is granted. Bluetooth and location are asked
        // next, for the tool's beacon; saying no to them still leaves the AR arrows working.
        private void PrepareCamera(Action<bool> onReady)
        {
            AndroidPermissionGate.RequestCamera(granted =>
            {
                arRoot.SetActive(granted);
                if (!granted || !_beacons.IsSupported)
                {
                    onReady(granted);
                    return;
                }
                _beacons.RequestPermissions(_ => onReady(true));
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
            (_tagReader as IDisposable)?.Dispose();
            (_beacons as IDisposable)?.Dispose();
        }
    }
}
