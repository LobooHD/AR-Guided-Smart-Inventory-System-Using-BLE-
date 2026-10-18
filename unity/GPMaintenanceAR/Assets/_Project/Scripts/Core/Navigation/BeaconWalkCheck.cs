using System;

namespace GP.Core.Navigation
{
    /// <summary>
    /// Checks the arrow while the user walks. A turn on the spot gives a direction, but far from the
    /// beacon walls and echoes can make it point the wrong way, and the user then walked on for
    /// metres before being asked to turn again. Walking towards a beacon makes its signal stronger,
    /// so if it gets clearly weaker than the best seen since the turn, the direction was wrong and
    /// the user is asked to turn again straight away. Pure, so it is unit tested without a phone.
    /// </summary>
    public sealed class BeaconWalkCheck
    {
        private readonly float _minWalkMetres;
        private readonly float _weakerByDb;

        private bool _started;
        private float _startX, _startZ;
        private float _best;

        /// <param name="minWalkMetres">Walk at least this far before judging, so a step or two of noise doesn't count.</param>
        /// <param name="weakerByDb">This much below the best signal since the turn means the wrong way.</param>
        // Defaults from replaying the 9 October test walk: 8 dB flagged both walks that led away (10 and
        // 11 dB drops) but not the 7 dB dip a step before reaching the beacon.
        public BeaconWalkCheck(float minWalkMetres = 2f, float weakerByDb = 8f)
        {
            _minWalkMetres = minWalkMetres;
            _weakerByDb = weakerByDb;
        }

        /// <summary>
        /// How far the user can walk on a turn's direction before it is stale. Close to the beacon a
        /// step or two swings its direction a lot: on 18 October the arrow from a turn 4 m away kept
        /// pointing 30 degrees off and led past the beacon. So far away 4 m, nearby 2.5 m, close 1 m.
        /// </summary>
        public static float TurnAgainAfterMetres(int smoothedRssi)
        {
            if (smoothedRssi >= -55) return 1f;
            if (smoothedRssi >= -65) return 2.5f;
            return 4f;
        }

        /// <summary>Starts judging from here, just after a turn gave a direction.</summary>
        public void Start(float x, float z, float rssi)
        {
            _started = true;
            _startX = x;
            _startZ = z;
            _best = rssi;
        }

        public void Reset() => _started = false;

        /// <summary>Feeds the phone's position and the smoothed signal; true when the arrow is leading the wrong way.</summary>
        public bool IsWrongWay(float x, float z, float rssi)
        {
            if (!_started || float.IsNaN(rssi) || rssi >= 0) return false;
            _best = Math.Max(_best, rssi);
            var dx = x - _startX;
            var dz = z - _startZ;
            var walked = (float)Math.Sqrt(dx * dx + dz * dz);
            return walked >= _minWalkMetres && rssi <= _best - _weakerByDb;
        }
    }
}
