using System;

namespace GP.Core.Services
{
    /// <summary>Hardware tag scanning (NFC today, maybe signed NTAG 424 tags later).</summary>
    public interface ITagReader
    {
        bool IsSupported { get; }
        bool IsEnabled { get; }

        /// <summary>Raised on the main thread with the normalized tag id.</summary>
        event Action<string> TagScanned;

        void StartListening();
        void StopListening();
    }
}
