using System;
using GP.AR;
using GP.Core.Domain;
using GP.Core.Services;
using GP.Infrastructure.Android;
using GP.Infrastructure.Demo;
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
        [SerializeField] private ArFinderController arFinder;

        private IBeaconScanner _beacons;
        private BeaconCoordinator _beaconCoordinator;
        private ScreenServices _services;
        private ScreenRouter _router;
        private int _phoneMinor;
        private bool _askedForBeacons;
        private bool _recheckingSession;

        private async void Start()
        {
            new GameObject(nameof(MainThreadDispatcher)).AddComponent<MainThreadDispatcher>();

            ScreenRouter router;
            ScreenServices services;
            try
            {
                var (auth, equipment, positions, checks) = await BackendFactory.CreateAsync();
                if (auth == null)
                {
                    ShowFatal("GP couldn't start. Please reinstall or contact your admin.");
                    return;
                }

                _beacons = HardwareFactory.CreateBeaconScanner();
                var nearby = new NearbyBeacons();
                var session = new SessionStartup(auth, new PlayerPrefsSessionPreferences());
                _phoneMinor = new PhoneBeaconNumber().Minor;
                var phoneBeaconId = BeaconId.ForPhone(_phoneMinor);
                services = new ScreenServices(session, equipment, positions, _beacons, nearby, phoneBeaconId,
                    CameraView(positions, nearby, phoneBeaconId),
                    checks, AndroidPermissionGate.RequestCamera, ToolDetector);
                _services = services;
                router = BuildRouter(services);
                router.Navigated += OnNavigated;
                _router = router;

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

        // The camera view needs its objects in the scene and its layout. A scene built before the
        // view was added has neither, and the app then runs on the room map alone.
        private IArFinder CameraView(IPositionsRepository positions, NearbyBeacons nearby, string phoneBeaconId)
        {
            if (arFinder == null || layouts.arFinder == null)
            {
                Debug.LogWarning("GP: this scene has no camera view. Run GP > Build Main Scene to add it.");
                return new NullArFinder();
            }
            arFinder.Init(positions, nearby, phoneBeaconId, () => _beacons.CanAdvertise, AndroidPermissionGate.RequestCamera);
            return arFinder;
        }

        // The live camera check's detector, when the Inference Engine package is in the project.
        private static GP.UI.Components.IToolDetector ToolDetector()
        {
#if GP_INFERENCE
            return GP.Detection.InferenceToolDetector.Create();
#else
            return new GP.UI.Components.NullToolDetector("The live view isn't in this build of the app.");
#endif
        }

        private ScreenRouter BuildRouter(ScreenServices services)
        {
            var host = document.rootVisualElement;
            host.style.flexGrow = 1;
            // Screens stay clear of the camera cut-out and the gesture bar.
            GP.UI.Components.SafeArea.Apply(host);
            var router = new ScreenRouter(host);

            var tracking = new TrackingScreen(services, layouts.equipmentRow);

            router.Register(ScreenId.Login, layouts.login, new LoginScreen(services));
            router.Register(ScreenId.Home, layouts.home, new HomeScreen(services));
            router.Register(ScreenId.EquipmentList, layouts.equipmentList, new EquipmentListScreen(services, layouts.equipmentRow));
            router.Register(ScreenId.EquipmentDetail, layouts.equipmentDetail, new EquipmentDetailScreen(services));
            router.Register(ScreenId.Tracking, layouts.tracking, tracking);
            if (layouts.arFinder != null) router.Register(ScreenId.ArFinder, layouts.arFinder, new ArFinderScreen(services));
            router.Register(ScreenId.MaintenanceCheck, layouts.maintenanceCheck, new MaintenanceCheckScreen(services));
            return router;
        }

        // Beacons are listened for while someone is signed in. Home is where every signed-in
        // session starts, so that is where we ask for Bluetooth (once per run, so a "no" is not
        // asked again every time Home opens). The login screen stops it.
        private void OnNavigated(ScreenId screen)
        {
            if (screen == ScreenId.Login)
            {
                StopBeacons();
                _services.Nearby.Clear();
                return;
            }
            if (screen != ScreenId.Home || _services.CurrentUser == null || !_beacons.IsSupported) return;

            if (_beacons.HasPermission)
            {
                StartBeacons();
                return;
            }
            if (_askedForBeacons) return;
            _askedForBeacons = true;
            _beacons.RequestPermissions(granted =>
            {
                if (granted && _services.CurrentUser != null) StartBeacons();
            });
        }

        // Listening and broadcasting go together: while the phone hears the tools, the room's
        // receivers hear the phone and place the person on the room map.
        private void StartBeacons()
        {
            _beacons.Start(BeaconId.ProjectUuid);
            _beacons.StartAdvertising(BeaconId.ProjectUuid, BeaconId.PersonMajor, _phoneMinor);
        }

        private void StopBeacons()
        {
            _beacons.StopAdvertising();
            _beacons.Stop();
        }

        // Scanning stops while the app is in the background, to save the battery and because
        // nobody is looking at the screen.
        private void OnApplicationPause(bool paused)
        {
            if (_beacons == null || _services == null) return;
            if (paused)
            {
                StopBeacons();
                _services.Nearby.Clear();
            }
            else if (_services.CurrentUser != null)
            {
                if (_beacons.HasPermission) StartBeacons();
                RecheckSession();
            }
        }

        // While the app was in the background an admin may have switched the account off or changed
        // the person's role or name. Without this the app carried on as before until a write was
        // refused, and every screen kept the old role's buttons.
        private async void RecheckSession()
        {
            if (_recheckingSession || _router == null) return;
            _recheckingSession = true;
            var before = _services.CurrentUser;
            try
            {
                var fresh = await _services.Session.RecheckAsync(before);
                // Someone signed out (or in) by hand meanwhile: that answer is out of date.
                if (!ReferenceEquals(_services.CurrentUser, before) || before == null) return;
                if (fresh != null)
                {
                    _services.CurrentUser = fresh;
                    return;
                }
                _services.CurrentUser = null;
                _router.Navigate(ScreenId.Login, SignedOutNotice.Instance, clearHistory: true);
            }
            catch (Exception e)
            {
                Debug.LogWarning($"GP: session check failed ({e.GetType().Name}); keeping the session.");
            }
            finally
            {
                _recheckingSession = false;
            }
        }

        // The phone's Back button (and back gesture) arrives as Escape. Back steps through the
        // screens; on Home and Login it leaves the app, like any other Android app. Without this
        // Back did nothing anywhere.
        private void Update()
        {
            if (_router == null || !Input.GetKeyDown(KeyCode.Escape)) return;
            if (!_router.GoBack()) AndroidApp.MoveToBackground();
        }

        private void OnDestroy()
        {
            _beaconCoordinator?.Dispose();
            _services?.ReleaseToolDetector();
            (_beacons as IDisposable)?.Dispose();
        }
    }
}
