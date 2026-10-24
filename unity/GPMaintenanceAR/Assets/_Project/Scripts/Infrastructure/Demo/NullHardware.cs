using System;
using GP.Core.Navigation;
using GP.Core.Services;

namespace GP.Infrastructure.Demo
{
    /// <summary>
    /// Stand-in for the beacon scanner in the Editor, where there is no Bluetooth radio to talk to.
    /// The app runs without "Tools near you" or opening a tool by holding the phone to it.
    /// </summary>
    public sealed class NullBeaconScanner : IBeaconScanner
    {
        public bool IsSupported => false;
        public bool IsEnabled => false;
        public bool HasPermission => false;
        public bool IsLocationOn => false;
        public event Action<string, BeaconProximity, int> BeaconUpdated { add { } remove { } }
        public void RequestPermissions(Action<bool> onDone) => onDone?.Invoke(false);
        public void Start(string projectUuid) { }
        public void Stop() { }
        public bool CanAdvertise => false;
        public void StartAdvertising(string projectUuid, int major, int minor) { }
        public void StopAdvertising() { }
    }
}
