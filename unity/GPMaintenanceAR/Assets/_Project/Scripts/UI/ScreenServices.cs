using GP.Core.Domain;
using GP.Core.Navigation;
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
            IGuidanceSession guidance, IBeaconScanner beacons, NearbyBeacons nearby)
        {
            Session = session;
            Equipment = equipment;
            Positions = positions;
            Guidance = guidance;
            Beacons = beacons;
            Nearby = nearby;
        }

        public SessionStartup Session { get; }
        public IEquipmentRepository Equipment { get; }

        /// <summary>Where the room's receivers place each tool (ADR 0006).</summary>
        public IPositionsRepository Positions { get; }
        public IGuidanceSession Guidance { get; }

        /// <summary>Screens only read whether scanning works here; the app owns starting and stopping it.</summary>
        public IBeaconScanner Beacons { get; }

        /// <summary>How near each beacon is right now, for "Tools near you".</summary>
        public NearbyBeacons Nearby { get; }

        /// <summary>Set after sign-in, cleared on sign-out.</summary>
        public UserProfile CurrentUser { get; set; }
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
