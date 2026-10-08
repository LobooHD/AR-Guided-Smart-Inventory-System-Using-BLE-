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
        /// Raised on the main thread with the normalized beacon id (see <see cref="Domain.BeaconId"/>)
        /// and how near it is, only when that changes. <see cref="BeaconProximity.Unknown"/> means it went quiet.
        /// </summary>
        event Action<string, BeaconProximity> ProximityChanged;

        /// <summary>Asks for the Bluetooth and location permissions scanning needs. Answers on the main thread.</summary>
        void RequestPermissions(Action<bool> onDone);

        /// <summary>Starts listening for beacons with <paramref name="projectUuid"/>. Does nothing without permission.</summary>
        void Start(string projectUuid);

        void Stop();
    }
}
