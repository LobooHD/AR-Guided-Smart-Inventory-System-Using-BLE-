using System;
using GP.AR;
using GP.Core.Domain;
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

        private IBeaconScanner _beacons;
        private BeaconCoordinator _beaconCoordinator;
        private ScreenServices _services;
        private bool _askedForBeacons;

        private async void Start()
        {
            new GameObject(nameof(MainThreadDispatcher)).AddComponent<MainThreadDispatcher>();
            arRoot.SetActive(false);
            // Ask "does this phone support AR?" now, from this object that stays switched on. The
            // AR session asks the same when it is first enabled; if that check is interrupted by
            // the AR root switching off, AR Foundation stays stuck and shuts every session down.
            StartCoroutine(UnityEngine.XR.ARFoundation.ARSession.CheckAvailability());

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

                _beacons = HardwareFactory.CreateBeaconScanner();
                var nearby = new NearbyBeacons();
                guidance.UseNearbyBeacons(nearby);
                var session = new SessionStartup(auth, new PlayerPrefsSessionPreferences());
                services = new ScreenServices(session, equipment, guidance, _beacons, nearby);
                _services = services;
                router = BuildRouter(services);
                router.Navigated += OnNavigated;

                _beaconCoordinator = new BeaconCoordinator(_beacons, services, router);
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
                ReleaseCamera = () =>
                {
                    Debug.Log("GP: AR camera off");
                    arRoot.SetActive(false);
                },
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
        private void PrepareCamera(Action<bool> onReady)
        {
            AndroidPermissionGate.RequestCamera(granted =>
            {
                Debug.Log($"GP: camera permission {(granted ? "granted" : "refused")}, AR camera {(granted ? "on" : "off")}");
                arRoot.SetActive(granted);
                onReady(granted);
            });
        }

        // Beacons are listened for while someone is signed in. Home is where every signed-in
        // session starts, so that is where we ask for Bluetooth (once per run, so a "no" is not
        // asked again every time Home opens). The login screen stops it.
        private void OnNavigated(ScreenId screen)
        {
            if (screen == ScreenId.Login)
            {
                _beacons.Stop();
                _services.Nearby.Clear();
                return;
            }
            if (screen != ScreenId.Home || _services.CurrentUser == null || !_beacons.IsSupported) return;

            if (_beacons.HasPermission)
            {
                _beacons.Start(BeaconId.ProjectUuid);
                return;
            }
            if (_askedForBeacons) return;
            _askedForBeacons = true;
            _beacons.RequestPermissions(granted =>
            {
                if (granted && _services.CurrentUser != null) _beacons.Start(BeaconId.ProjectUuid);
            });
        }

        // Scanning stops while the app is in the background, to save the battery and because
        // nobody is looking at the screen.
        private void OnApplicationPause(bool paused)
        {
            if (_beacons == null || _services == null) return;
            if (paused)
            {
                _beacons.Stop();
                _services.Nearby.Clear();
            }
            else if (_services.CurrentUser != null && _beacons.HasPermission)
            {
                _beacons.Start(BeaconId.ProjectUuid);
            }
        }

        private void OnDestroy()
        {
            _beaconCoordinator?.Dispose();
            (_beacons as IDisposable)?.Dispose();
        }
    }
}
