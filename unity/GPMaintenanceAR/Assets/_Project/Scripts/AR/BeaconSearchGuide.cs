using GP.Core.Navigation;
using GP.Core.Services;
using UnityEngine;

namespace GP.AR
{
    /// <summary>
    /// Finds a tool that isn't on its shelf by its beacon: while the user walks, it pairs the
    /// phone's position from AR world tracking (no marker needed) with the beacon's distance, and
    /// <see cref="BeaconLocator"/> turns those into a spot to point the arrow at.
    /// </summary>
    internal sealed class BeaconSearchGuide
    {
        private readonly BeaconLocator _locator = new BeaconLocator();
        private BeaconEstimate? _estimate;

        public BeaconSearch State { get; private set; } = BeaconSearch.NeedMoreWalking;

        /// <summary>Where the beacon probably is, in world space at floor height of the phone; null until found.</summary>
        public Vector3? Target { get; private set; }

        public void Reset()
        {
            _locator.Reset();
            _estimate = null;
            Target = null;
            State = BeaconSearch.NeedMoreWalking;
        }

        /// <summary>Feeds this frame's phone position and beacon reading. Returns true if the state changed.</summary>
        public bool Update(Vector3 phonePosition, BeaconReading? reading, double now)
        {
            var before = State;

            // The locator itself only keeps a reading once the phone has moved a little or a second has passed.
            if (reading.HasValue && reading.Value.Metres.HasValue
                && _locator.AddSample(phonePosition.x, phonePosition.z, reading.Value.Metres.Value, now))
            {
                // The grid search is too heavy for every frame, so it only runs when a reading was added.
                _estimate = _locator.Estimate(now);
            }

            State = _locator.State(now);
            if (State != BeaconSearch.Found) _estimate = null;
            Target = _estimate.HasValue ? new Vector3(_estimate.Value.X, phonePosition.y, _estimate.Value.Z) : (Vector3?)null;
            return State != before;
        }
    }
}
