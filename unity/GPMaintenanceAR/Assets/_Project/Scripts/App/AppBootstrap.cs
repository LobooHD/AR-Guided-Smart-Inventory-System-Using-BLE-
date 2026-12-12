using System;
using GP.AR;
using GP.Core.Domain;
using GP.Core.Push;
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
        private IPushService _push;
        private GP.UI.Components.CheckBanner _banner;
        private OpenCheck _pendingCheck;
        private bool _ready, _askingForAlerts, _alertChannelMade;

        private async void Start()
        {
            new GameObject(nameof(MainThreadDispatcher)).AddComponent<MainThreadDispatcher>();

            ScreenRouter router;
            ScreenServices services;
            try
            {
                var (auth, equipment, positions, checks, assistant, push) = await BackendFactory.CreateAsync();
                if (auth == null)
                {
                    ShowFatal("Shelfinder couldn't start. Reinstall the app or ask your admin.");
                    return;
                }

                _beacons = HardwareFactory.CreateBeaconScanner();
                var nearby = new NearbyBeacons();
                var session = new SessionStartup(auth, new PlayerPrefsSessionPreferences());
                _phoneMinor = new PhoneBeaconNumber().Minor;
                var phoneBeaconId = BeaconId.ForPhone(_phoneMinor);
                services = new ScreenServices(session, equipment, positions, _beacons, nearby, phoneBeaconId,
                    CameraView(positions, nearby, phoneBeaconId),
                    checks, assistant, AndroidPermissionGate.RequestCamera, ToolDetector, new PushSession(push));
                _services = services;
                router = BuildRouter(services);
                router.Navigated += OnNavigated;
                _router = router;

                // Alerts may come on FCM's thread; the tap that started the app is handed over right here.
                _push = push;
                _push.AlertReceived += alert => MainThreadDispatcher.Post(() => OnAlert(alert));

                _beaconCoordinator = new BeaconCoordinator(_beacons, services, router);
            }
            catch (Exception e)
            {
                // An exception in async void Start would otherwise leave a blank screen.
                Debug.LogException(e);
                ShowFatal("Shelfinder couldn't start. Restart the app or ask your admin.");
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
            _ready = true;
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
            return new GP.UI.Components.NullToolDetector("Live view isn't available on this phone.");
#endif
        }

        private ScreenRouter BuildRouter(ScreenServices services)
        {
            var host = document.rootVisualElement;
            host.style.flexGrow = 1;
            // Screens stay clear of the camera cut-out and the gesture bar.
            GP.UI.Components.SafeArea.Apply(host);
            var router = new ScreenRouter(host);
            // The safe-area strips are painted like the screens, except over the camera view.
            router.Navigated += screen => GP.UI.Components.SafeArea.Paint(host, screen != ScreenId.ArFinder);

            var tracking = new TrackingScreen(services, layouts.equipmentRow);

            router.Register(ScreenId.Login, layouts.login, new LoginScreen(services));
            router.Register(ScreenId.Home, layouts.home, new HomeScreen(services));
            router.Register(ScreenId.EquipmentList, layouts.equipmentList, new EquipmentListScreen(services, layouts.equipmentRow));
            router.Register(ScreenId.EquipmentDetail, layouts.equipmentDetail, new EquipmentDetailScreen(services));
            router.Register(ScreenId.Tracking, layouts.tracking, tracking);
            if (layouts.arFinder != null) router.Register(ScreenId.ArFinder, layouts.arFinder, new ArFinderScreen(services));
            router.Register(ScreenId.MaintenanceCheck, layouts.maintenanceCheck, new MaintenanceCheckScreen(services));
            router.Register(ScreenId.Assistant, layouts.assistant, new AssistantScreen(services));
            if (layouts.banner != null) _banner = new GP.UI.Components.CheckBanner(host, layouts.banner);
            else Debug.LogWarning("GP: this scene has no alert banner layout. Run GP > Build Main Scene to add it.");
            return router;
        }

        // Beacons are listened for while someone is signed in. Home is where every signed-in
        // session starts, so that is where we ask for Bluetooth (once per run, so a "no" is not
        // asked again every time Home opens). The login screen stops it.
        private void OnNavigated(ScreenId screen)
        {
            _screen = screen;
            // Signed in and on Home: get the live view's detector ready shortly, in the background.
            if (screen == ScreenId.Home && _warmStage == 0 && _services.CurrentUser != null)
            {
                _warmStage = 1;
                _warmAt = Time.realtimeSinceStartup + WarmDelay;
            }
            if (screen == ScreenId.Login)
            {
                StopBeacons();
                _services.Nearby.Clear();
                _banner?.Hide();
                return;
            }
            if (screen != ScreenId.Home || _services.CurrentUser == null) return;

            // Every signed-in session passes Home: register for check alerts (once a sign-in), and open
            // a check whose alert was tapped before anyone was signed in. After this navigation, not in it.
            RegisterForAlerts(_services.CurrentUser);
            MainThreadDispatcher.Post(OpenPendingCheck);

            // One permission dialog at a time: the notification question waits for Bluetooth's.
            if (!_beacons.IsSupported)
            {
                AskForAlertsOnce();
                return;
            }
            if (_beacons.HasPermission)
            {
                StartBeacons();
                AskForAlertsOnce();
                return;
            }
            if (_askedForBeacons)
            {
                AskForAlertsOnce();
                return;
            }
            _askedForBeacons = true;
            _beacons.RequestPermissions(granted =>
            {
                if (granted && _services.CurrentUser != null) StartBeacons();
                AskForAlertsOnce();
            });
        }

        // ---------- check alerts ----------

        private async void RegisterForAlerts(UserProfile user)
        {
            if (!PushPolicy.ShouldRegister(user)) return;
            if (!_alertChannelMade)
            {
                _alertChannelMade = true;
                AndroidNotifications.EnsureChecksChannel();
            }
            try
            {
                if (await _services.Push.SignedInAsync(user)) Debug.Log("GP: this phone gets check alerts.");
            }
            catch (Exception e)
            {
                Debug.LogWarning($"GP: couldn't sign this phone up for check alerts ({e.GetType().Name}); trying again when Home opens.");
            }
        }

        private async void AlertsProfileChanged(UserProfile fresh)
        {
            try
            {
                await _services.Push.ProfileChangedAsync(fresh);
            }
            catch (Exception e)
            {
                Debug.LogWarning($"GP: couldn't update this phone's check alerts ({e.GetType().Name}).");
            }
        }

        // Right after a technician or admin signs in, once per installation. A "no" is not asked again.
        private void AskForAlertsOnce()
        {
            var user = _services.CurrentUser;
            if (_askingForAlerts || !PushPolicy.ShouldAskForPermission(user, AndroidNotifications.ApiLevel,
                    AndroidNotifications.Allowed, AndroidNotifications.AskedBefore)) return;
            _askingForAlerts = true;
            AndroidNotifications.Ask(granted =>
            {
                _askingForAlerts = false;
                Debug.Log(granted ? "GP: check alerts allowed." : "GP: check alerts not allowed; not asking again.");
            });
        }

        private void OnAlert(CheckAlert alert)
        {
            if (alert == null || _services == null) return;
            if (alert.Tapped)
            {
                _pendingCheck = alert.Check;
                OpenPendingCheck();
                return;
            }
            // While the app is open Android shows nothing, so the banner does; not on the sign-in screen.
            var user = _services.CurrentUser;
            if (!_ready || _banner == null || !PushPolicy.ShouldRegister(user) || _screen == ScreenId.Login) return;
            if (_router.IsShowing(ScreenId.MaintenanceCheck, alert.Check)) return;
            var check = alert.Check;
            _banner.Show(alert.Title, alert.Body, () => OpenCheck(check));
        }

        // A tapped alert waits until the app has started and a technician or admin is signed in.
        private void OpenPendingCheck()
        {
            if (_pendingCheck == null || !_ready || _router == null || !PushPolicy.ShouldRegister(_services.CurrentUser)) return;
            if (_router.Current == ScreenId.Login) return;
            var check = _pendingCheck;
            _pendingCheck = null;
            OpenCheck(check);
        }

        private void OpenCheck(OpenCheck check)
        {
            if (_router == null || _services.CurrentUser == null || _router.IsShowing(ScreenId.MaintenanceCheck, check)) return;
            _router.Navigate(ScreenId.MaintenanceCheck, check);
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
                    // A new technician starts getting alerts; one who is no longer stops.
                    if (fresh.Role != before.Role || fresh.Active != before.Active) AlertsProfileChanged(fresh);
                    return;
                }
                // The account is already signed out here, so the phone's registration may stay on the
                // server; at least this phone stops keeping it up to date.
                _ = _services.Push.SigningOutAsync(before, TimeSpan.Zero);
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
            WarmDetector();
            if (_router == null || !Input.GetKeyDown(KeyCode.Escape)) return;
            if (!_router.GoBack()) AndroidApp.MoveToBackground();
        }

        /// <summary>Gets the live view's detector ready in the background after sign-in, so the first
        /// tap on Live finds it ready. False: it is loaded when the maintenance check opens, as before.</summary>
        public static bool WarmDetectorAfterSignIn = true;

        private const float WarmDelay = 2f;
        private ScreenId _screen;
        private int _warmStage;
        private float _warmAt;

        // One small step a frame: read the model file in the background, make the detector, then run
        // its first pass a few layers at a time (that pass builds the GPU programs, which froze the
        // screen for seconds when it ran in one go). Waits while the camera view or the check screen is
        // open: the camera view needs the GPU for itself, and the check screen does its own warm-up.
        private void WarmDetector()
        {
            if (!WarmDetectorAfterSignIn || _warmStage == 0 || _warmStage == 4 || _services == null) return;
            if (_services.CurrentUser == null || _screen == ScreenId.Login || _screen == ScreenId.ArFinder || _screen == ScreenId.MaintenanceCheck) return;
            if (Time.realtimeSinceStartup < _warmAt) return;
            try
            {
                if (_warmStage == 1)
                {
#if GP_INFERENCE
                    GP.Detection.InferenceToolDetector.Preload();
#endif
                    _warmStage = 2;
                    return;
                }
                if (_warmStage == 2)
                {
#if GP_INFERENCE
                    if (!GP.Detection.InferenceToolDetector.Preloaded) return;
#endif
                    // Makes the detector (ScreenServices keeps it for the check screen).
                    _warmStage = _services.ToolDetector.IsAvailable ? 3 : 4;
                    return;
                }
                var detector = _services.ToolDetector;
                if (!detector.IsAvailable || detector.IsReady)
                {
                    _warmStage = 4;
                    return;
                }
                detector.Prepare();
            }
            catch (Exception e)
            {
                Debug.LogException(e);
                _warmStage = 4;
            }
        }

        private void OnDestroy()
        {
            _beaconCoordinator?.Dispose();
            (_push as IDisposable)?.Dispose();
            _services?.ReleaseToolDetector();
            (_beacons as IDisposable)?.Dispose();
        }
    }
}
