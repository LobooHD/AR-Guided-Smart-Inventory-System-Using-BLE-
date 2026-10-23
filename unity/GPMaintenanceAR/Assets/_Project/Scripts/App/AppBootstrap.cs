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
        private ScreenRouter _router;
        private bool _askedForBeacons;
        private bool _recheckingSession;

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
                var (auth, equipment, positions) = await BackendFactory.CreateAsync();
                if (auth == null)
                {
                    ShowFatal("GP couldn't start. Please reinstall or contact your admin.");
                    return;
                }

                _beacons = HardwareFactory.CreateBeaconScanner();
                var nearby = new NearbyBeacons();
                guidance.UseNearbyBeacons(nearby);
                var session = new SessionStartup(auth, new PlayerPrefsSessionPreferences());
                services = new ScreenServices(session, equipment, positions, guidance, _beacons, nearby);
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

        private ScreenRouter BuildRouter(ScreenServices services)
        {
            var host = document.rootVisualElement;
            host.style.flexGrow = 1;
            // Screens stay clear of the camera cut-out and the gesture bar.
            GP.UI.Components.SafeArea.Apply(host);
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
            else if (_services.CurrentUser != null)
            {
                if (_beacons.HasPermission) _beacons.Start(BeaconId.ProjectUuid);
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
            (_beacons as IDisposable)?.Dispose();
        }
    }
}
