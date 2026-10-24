using System;
using GP.Core.Navigation;

namespace GP.Core.Services
{
    /// <summary>
    /// Listens for the Bluetooth beacons on the tools (every beacon with the project UUID).
    /// Listen-only: nothing is ever written to a beacon. The app runs it while it is on screen and
    /// someone is signed in, the way the RFID reader used to run.
    /// </summary>
    public interface IBeaconScanner
    {
        bool IsSupported { get; }
        bool IsEnabled { get; }

        /// <summary>True once the user has allowed Bluetooth scanning and location.</summary>
        bool HasPermission { get; }

        /// <summary>
        /// True while the phone's Location setting is on. Android only hands scan results to the app
        /// while it is (the app doesn't declare "never for location"), so with it off nothing is heard
        /// even though Bluetooth is on and allowed.
        /// </summary>
        bool IsLocationOn { get; }

        /// <summary>
        /// Raised on the main thread with the normalized beacon id (see <see cref="Domain.BeaconId"/>),
        /// how near it is and its smoothed signal strength (dBm), whenever either changes.
        /// <see cref="BeaconProximity.Unknown"/> means it went quiet.
        /// </summary>
        event Action<string, BeaconProximity, int> BeaconUpdated;

        /// <summary>Asks for the Bluetooth and location permissions scanning needs. Answers on the main thread.</summary>
        void RequestPermissions(Action<bool> onDone);

        /// <summary>Starts listening for beacons with <paramref name="projectUuid"/>. Does nothing without permission.</summary>
        void Start(string projectUuid);

        void Stop();

        /// <summary>
        /// True if this phone can broadcast as a beacon itself. False on phones whose chipset can't,
        /// and while Bluetooth is off (Android can't tell until it is on).
        /// </summary>
        bool CanAdvertise { get; }

        /// <summary>
        /// Makes the phone broadcast as an iBeacon (<paramref name="projectUuid"/>,
        /// <see cref="Domain.BeaconId.PersonMajor"/>, the phone's own minor), so the room's fixed
        /// receivers place the person on the room map like a tool. Runs exactly while scanning does:
        /// the app starts it with <see cref="Start"/> and stops it with <see cref="Stop"/>. A phone
        /// that can't advertise just doesn't; scanning is unaffected.
        /// </summary>
        void StartAdvertising(string projectUuid, int major, int minor);

        void StopAdvertising();
    }
}
