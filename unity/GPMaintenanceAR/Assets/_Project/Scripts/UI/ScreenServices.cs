using System;
using GP.Core.Domain;
using GP.Core.Push;
using GP.Core.Services;
using GP.UI.Components;

namespace GP.UI
{
    /// <summary>
    /// What screens are allowed to use. Built once by the app's composition root and handed
    /// to every screen, instead of screens reaching for singletons.
    /// </summary>
    public sealed class ScreenServices
    {
        public ScreenServices(SessionStartup session, IEquipmentRepository equipment, IPositionsRepository positions,
            IBeaconScanner beacons, NearbyBeacons nearby, string phoneBeaconId, IArFinder arFinder,
            IChecksRepository checks, IAssistantRepository assistant, Action<Action<bool>> requestCamera, Func<IToolDetector> toolDetector = null,
            PushSession push = null)
        {
            Push = push ?? new PushSession(null);
            // Loaded the first time the live view is opened, not at start-up: the model is a few MB on the GPU.
            _toolDetector = new Lazy<IToolDetector>(() =>
                toolDetector?.Invoke() ?? new NullToolDetector("Live view isn't available on this phone."));
            Checks = checks;
            Assistant = assistant;
            RequestCamera = requestCamera;
            Session = session;
            Equipment = equipment;
            Positions = positions;
            Beacons = beacons;
            Nearby = nearby;
            PhoneBeaconId = phoneBeaconId;
            ArFinder = arFinder;
        }

        public SessionStartup Session { get; }
        public IEquipmentRepository Equipment { get; }

        /// <summary>Maintenance checks: send a photo of a tool and follow the assistant's label.</summary>
        public IChecksRepository Checks { get; }

        /// <summary>This phone's registration for check alerts (technicians and admins). Never null.</summary>
        public PushSession Push { get; }

        /// <summary>The person's chats with the assistant on the workshop PC.</summary>
        public IAssistantRepository Assistant { get; }

        /// <summary>Asks for the camera when it is needed and answers true once it may be used.</summary>
        public Action<Action<bool>> RequestCamera { get; }

        /// <summary>Where the room's receivers place each tool (ADR 0006).</summary>
        public IPositionsRepository Positions { get; }

        /// <summary>Screens only read whether scanning works here; the app owns starting and stopping it.</summary>
        public IBeaconScanner Beacons { get; }

        /// <summary>How near each beacon is right now, for "Tools near you".</summary>
        public NearbyBeacons Nearby { get; }

        /// <summary>
        /// The beacon id this phone broadcasts (<see cref="BeaconId.ForPhone"/>), under which the
        /// receivers write its place in <c>toolPositions</c>. Fixed for the installation.
        /// </summary>
        public string PhoneBeaconId { get; }

        /// <summary>The camera view for finding a tool (ADR 0008). Never null; says itself when it can't be used.</summary>
        public IArFinder ArFinder { get; }

        private readonly Lazy<IToolDetector> _toolDetector;

        /// <summary>The drill detector for the live camera check. Never null; says itself when it can't run.</summary>
        public IToolDetector ToolDetector => _toolDetector.Value;

        /// <summary>Frees the detector's GPU memory, if it was ever loaded. For the app's shutdown.</summary>
        public void ReleaseToolDetector()
        {
            if (_toolDetector.IsValueCreated) _toolDetector.Value.Dispose();
        }

        /// <summary>Set after sign-in, cleared on sign-out.</summary>
        public UserProfile CurrentUser { get; set; }
    }

    /// <summary>Navigation argument for the camera view: the tool to find.</summary>
    public sealed class ArFinderTarget
    {
        public ArFinderTarget(string equipmentId, string beaconId, string name)
        {
            EquipmentId = equipmentId;
            BeaconId = beaconId;
            Name = name;
        }

        public string EquipmentId { get; }

        /// <summary>The tool's beacon, normalized.</summary>
        public string BeaconId { get; }
        public string Name { get; }
    }

    /// <summary>
    /// Navigation argument for the equipment page when the phone is held against a beacon that
    /// isn't linked to any tool, so the person sees why nothing opened instead of nothing happening.
    /// </summary>
    public sealed class UnknownBeacon
    {
        public static readonly UnknownBeacon Instance = new UnknownBeacon();

        private UnknownBeacon() { }
    }

    /// <summary>
    /// Navigation argument for the equipment page when the phone was held against a beacon but the
    /// tool couldn't be looked up (no signal, nothing cached yet), so the hold isn't silently ignored.
    /// </summary>
    public sealed class BeaconLookupFailed
    {
        public BeaconLookupFailed(string message) => Message = message;

        public string Message { get; }
    }

    /// <summary>
    /// Navigation argument for the login screen when the app signed the person out by itself (the
    /// account was switched off or the session ended), so the screen says why.
    /// </summary>
    public sealed class SignedOutNotice
    {
        public static readonly SignedOutNotice Instance = new SignedOutNotice();

        private SignedOutNotice() { }
    }
}
