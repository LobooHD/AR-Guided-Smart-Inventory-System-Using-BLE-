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

        /// <summary>While finding a tool by its beacon alone: whether the user needs to walk more first.</summary>
        event Action<BeaconSearch> BeaconSearchChanged;

        /// <param name="target">Where the tool is stored.</param>
        /// <param name="beaconId">The tool's Bluetooth beacon, for "tool close" and "reached", or empty if it has none.</param>
        void Begin(StorageLocation target, string beaconId);

        /// <summary>
        /// Guides to a tool that isn't on its shelf (someone has it), by its beacon alone: the arrow
        /// points where the beacon readings say it is, worked out while the user walks. No marker needed.
        /// </summary>
        void BeginBeaconOnly(string beaconId);

        /// <summary>
        /// True while guiding the user to the tool with this beacon. Holding the phone against it
        /// then means "reached" here, instead of opening the tool's page.
        /// </summary>
        bool IsTracking(string normalizedBeaconId);

        void End();
    }
}
