using GP.Core.Navigation;
using GP.Core.Services;
using UnityEngine;

namespace GP.AR
{
    /// <summary>
    /// Finds a tool that isn't on its shelf by its beacon: while the user walks, it pairs the
    /// phone's position from AR world tracking (no marker needed) with the beacon's signal, and
    /// <see cref="BeaconLocator"/> works out which way the signal gets stronger.
    /// </summary>
    internal sealed class BeaconSearchGuide
    {
        // How far ahead of the phone the arrow's target is put, along the "warmer" direction.
        private const float LookAhead = 2f;

        // AR tracking sometimes restarts and the phone "jumps" metres in one frame; positions from
        // before and after don't line up, so the search starts over.
        private const float JumpMetres = 1.5f;

        private readonly BeaconLocator _locator = new BeaconLocator();
        private Vector3? _lastPhone;

        public BeaconSearch State { get; private set; } = BeaconSearch.NeedMoreWalking;

        /// <summary>A point a little way off towards stronger signal, at the phone's height; null until found.</summary>
        public Vector3? Target { get; private set; }

        /// <summary>The latest bearing, for the log.</summary>
        public BeaconBearing? Bearing { get; private set; }

        /// <summary>True on the frame a reading was kept, so the caller can log it.</summary>
        public bool AddedSample { get; private set; }

        public int SampleCount => _locator.SampleCount;

        public void Reset()
        {
            _locator.Reset();
            _lastPhone = null;
            Bearing = null;
            Target = null;
            State = BeaconSearch.NeedMoreWalking;
        }

        /// <summary>Feeds this frame's phone position and beacon reading. Returns true if the state changed.</summary>
        public bool Update(Vector3 phonePosition, BeaconReading? reading, double now)
        {
            var before = State;
            AddedSample = false;

            if (_lastPhone.HasValue && Vector3.Distance(_lastPhone.Value, phonePosition) > JumpMetres) _locator.Reset();
            _lastPhone = phonePosition;

            // The locator itself only keeps a reading once the phone has moved a little or a second has passed.
            if (reading.HasValue && reading.Value.SmoothedRssi < 0
                && _locator.AddSample(phonePosition.x, phonePosition.z, reading.Value.SmoothedRssi, now))
            {
                AddedSample = true;
            }

            State = _locator.State(now);
            Bearing = State == BeaconSearch.Found ? _locator.Bearing(now) : null;
            Target = Bearing.HasValue
                ? phonePosition + new Vector3(Bearing.Value.DirX, 0f, Bearing.Value.DirZ) * LookAhead
                : (Vector3?)null;
            return State != before;
        }
    }
}
