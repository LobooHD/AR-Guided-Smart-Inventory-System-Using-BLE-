using System;
using GP.Core.Domain;
using GP.Core.Services;

namespace GP.UI
{
    /// <summary>
    /// What screens are allowed to use. Built once by the app's composition root and handed
    /// to every screen, instead of screens reaching for singletons.
    /// </summary>
    public sealed class ScreenServices
    {
        public ScreenServices(SessionStartup session, IEquipmentRepository equipment, IPositionsRepository positions,
            IBeaconScanner beacons, NearbyBeacons nearby, string phoneBeaconId, IArFinder arFinder)
        {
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

        /// <summary>Set after sign-in, cleared on sign-out.</summary>
        public UserProfile CurrentUser { get; set; }

        /// <summary>
        /// Asks the person again for Bluetooth and location, starts listening if they say yes, and
        /// answers with what they said. Set by the app, which owns the scanner; null where nothing
        /// can ask (so the button that uses it stays hidden).
        /// </summary>
        public Action<Action<bool>> AskForBeacons { get; set; }

        /// <summary>
        /// Opens this app's page in the phone's Settings, the only way back once Android has
        /// stopped showing its permission question. Set by the app; may be null.
        /// </summary>
        public Action OpenAppSettings { get; set; }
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

    /// <summary>
    /// Navigation argument for the login screen when the app opened and couldn't check the saved
    /// sign-in (no connection, most often), so the person isn't asked to sign in again without a word.
    /// </summary>
    public sealed class ResumeFailedNotice
    {
        public static readonly ResumeFailedNotice Instance = new ResumeFailedNotice();

        private ResumeFailedNotice() { }
    }
}
