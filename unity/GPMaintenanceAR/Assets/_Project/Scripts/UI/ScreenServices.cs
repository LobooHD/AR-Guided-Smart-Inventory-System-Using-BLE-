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
        public ScreenServices(SessionStartup session, IEquipmentRepository equipment, IGuidanceSession guidance,
            IBeaconScanner beacons, NearbyBeacons nearby)
        {
            Session = session;
            Equipment = equipment;
            Guidance = guidance;
            Beacons = beacons;
            Nearby = nearby;
        }

        public SessionStartup Session { get; }
        public IEquipmentRepository Equipment { get; }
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
}
