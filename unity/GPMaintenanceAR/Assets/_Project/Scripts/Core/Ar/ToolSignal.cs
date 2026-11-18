using GP.Core.Navigation;
using GP.Core.Services;

namespace GP.Core.Ar
{
    /// <summary>
    /// The tool's beacon as this phone hears it during a search, and whether the phone is held
    /// against the tool. It is the one thing in the camera view that needs no camera, so it is
    /// read first and shown in every state.
    /// </summary>
    internal sealed class ToolSignal
    {
        private double _againstAt = double.NegativeInfinity;
        private double _againstSince = double.PositiveInfinity;
        private double _closeAt = double.NegativeInfinity;
        private bool _loud;

        public bool Heard { get; private set; }

        /// <summary>0 to 1.</summary>
        public double Strength { get; private set; }
        public int Rssi { get; private set; }
        public BeaconProximity Proximity { get; private set; }

        /// <summary>The reading has said "immediate" for a moment: the phone's spot is the tool's.</summary>
        public bool Against { get; private set; }

        /// <summary>Loud enough to be within a step or so, now or a moment ago, so the headline doesn't flip with each reading.</summary>
        public bool CloseBy { get; private set; }

        /// <summary>
        /// Against the tool now or a moment ago. The reading flickers in and out of "immediate"
        /// while the phone is held there; without the moment, "You've reached it" and its button
        /// would come and go under the user's thumb.
        /// </summary>
        public bool Held { get; private set; }

        public void Read(NearbyBeacons nearby, string beaconId, double now)
        {
            var reading = nearby.ReadingOf(beaconId);
            Heard = reading.HasValue;
            Rssi = Heard ? reading.Value.SmoothedRssi : 0;
            Strength = Heard ? BeaconDistance.Strength(Rssi) : 0.0;
            Proximity = Heard ? reading.Value.Proximity : BeaconProximity.Unknown;
            if (Proximity == BeaconProximity.Immediate)
            {
                _againstAt = now;
                if (double.IsPositiveInfinity(_againstSince)) _againstSince = now;
            }
            else _againstSince = double.PositiveInfinity;
            Against = now - _againstSince >= ArFinderTuning.AgainstSeconds;
            Held = now - _againstAt <= ArFinderTuning.HeldSeconds;
            // Louder than the first level to begin with, no quieter than the second to go on: a
            // reading that hovers at one level would otherwise flip the headline every few seconds.
            // Zero and above is the radio saying it has no reading, not a loud one.
            _loud = Heard && Rssi < 0 && Rssi >= (_loud ? ArFinderTuning.CloseBySignalUntilDbm : ArFinderTuning.CloseBySignalDbm);
            if (Proximity == BeaconProximity.Immediate || _loud) _closeAt = now;
            CloseBy = now - _closeAt <= ArFinderTuning.CloseHeldSeconds;
        }

        public void Reset()
        {
            _againstAt = _closeAt = double.NegativeInfinity;
            _againstSince = double.PositiveInfinity;
            Heard = Against = Held = CloseBy = _loud = false;
            Strength = 0;
            Rssi = 0;
            Proximity = BeaconProximity.Unknown;
        }
    }
}
