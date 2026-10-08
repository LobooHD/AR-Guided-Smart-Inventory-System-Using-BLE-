using System;
using GP.Core.Navigation;
using GP.Core.Services;

namespace GP.Infrastructure.Demo
{
    /// <summary>Stand-in for the NFC reader in the Editor, where there is no radio to talk to.</summary>
    public sealed class NullTagReader : ITagReader
    {
        public bool IsSupported => false;
        public bool IsEnabled => false;
        public event Action<string> TagScanned { add { } remove { } }
        public void StartListening() { }
        public void StopListening() { }
    }

    /// <summary>Stand-in for the beacon scanner in the Editor. Guidance runs on AR alone.</summary>
    public sealed class NullBeaconScanner : IBeaconScanner
    {
        public bool IsSupported => false;
        public bool IsEnabled => false;
        public event Action<string, BeaconProximity> ProximityChanged { add { } remove { } }
        public void RequestPermissions(Action<bool> onDone) => onDone?.Invoke(false);
        public void Start(string beaconId) { }
        public void Stop() { }
    }
}
