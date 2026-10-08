using System;
using GP.Core.Navigation;

namespace GP.Core.Services
{
    /// <summary>
    /// Listens for the Bluetooth beacon on the tool being tracked. Listen-only: nothing is ever
    /// written to a beacon. Scanning should only run while the Tracking screen guides someone.
    /// </summary>
    public interface IBeaconScanner
    {
        bool IsSupported { get; }
        bool IsEnabled { get; }

        /// <summary>
        /// Raised on the main thread with the normalized beacon id (see <see cref="Domain.BeaconId"/>)
        /// and how near it is. <see cref="BeaconProximity.Unknown"/> means it went quiet.
        /// </summary>
        event Action<string, BeaconProximity> ProximityChanged;

        /// <summary>Asks for the Bluetooth and location permissions scanning needs. Answers on the main thread.</summary>
        void RequestPermissions(Action<bool> onDone);

        /// <summary>Listens for this one beacon only, replacing any earlier one. Invalid ids are ignored.</summary>
        void Start(string beaconId);

        void Stop();
    }
}
