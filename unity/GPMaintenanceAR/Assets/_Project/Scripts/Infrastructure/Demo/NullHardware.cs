using System;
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
}
