using System;
using GP.Core.Domain;

namespace GP.Core.Navigation
{
    /// <summary>
    /// The AR side of tracking, seen from the UI. The UI never touches AR Foundation directly,
    /// so screens stay testable and the AR code can change without breaking them.
    /// </summary>
    public interface IGuidanceSession
    {
        /// <summary>True once the storage-area marker has been seen and positions line up.</summary>
        bool HasOrigin { get; }

        /// <summary>Raised whenever the shown cue changes. Distance is in metres, or null if unknown.</summary>
        event Action<GuidanceCue, float?> CueChanged;

        event Action<bool> OriginChanged;

        /// <param name="target">Where the tool is stored.</param>
        /// <param name="nfcTagId">The tool's RFID chip, so a tap can confirm the user found it.</param>
        /// <param name="beaconId">The tool's Bluetooth beacon for "tool close", or empty if it has none.</param>
        void Begin(StorageLocation target, string nfcTagId, string beaconId);

        /// <summary>
        /// Called when any chip is tapped. Returns true if it was the tool being tracked, in which
        /// case guidance switches to "reached" and the scan is used up here.
        /// </summary>
        bool TryConfirmTag(string normalizedTagId);

        void End();
    }
}
