using System;

namespace GP.Core.Navigation
{
    /// <summary>
    /// Checks the arrow while the user walks. A turn on the spot gives a direction, but far from the
    /// beacon walls and echoes can make it point the wrong way, and the user then walked on for
    /// metres before being asked to turn again. Walking towards a beacon makes its signal stronger,
    /// so if it stays clearly weaker than it was when the walk began, the direction was wrong and
    /// the user is asked to turn again straight away. Pure, so it is unit tested without a phone.
    /// </summary>
    public sealed class BeaconWalkCheck
    {
        private readonly float _minWalkMetres;
        private readonly float _weakerByDb;
        private readonly double _forSeconds;

        private bool _started;
        private float _startX, _startZ;
        private float _startRssi;
        private double? _weakSince;

        /// <param name="minWalkMetres">Walk at least this far before judging, so a step or two of noise doesn't count.</param>
        /// <param name="weakerByDb">This much below the signal at the start of the walk means the wrong way.</param>
        /// <param name="forSeconds">The signal must stay that weak this long: a dip of a second or two is the room, not the direction.</param>
        // 8 dB from replaying the 9 October walk: it flagged both walks that led away (10 and 11 dB
        // drops) but not the 7 dB dip a step before reaching the beacon. The hold time comes from
        // 21 October, when a 2 s dip on a correct walk gave a false alarm. The comparison is with
        // the signal at the start of the walk, not the best seen: the best is often a spike.
        public BeaconWalkCheck(float minWalkMetres = 2f, float weakerByDb = 8f, double forSeconds = 3.0)
        {
            _minWalkMetres = minWalkMetres;
            _weakerByDb = weakerByDb;
            _forSeconds = forSeconds;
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

        /// <summary>Starts judging from here, as the user sets off along the arrow.</summary>
        public void Start(float x, float z, float rssi)
        {
            _started = true;
            _startX = x;
            _startZ = z;
            _startRssi = rssi;
            _weakSince = null;
        }

        public void Reset() => _started = false;

        /// <summary>Feeds the phone's position, the smoothed signal and the time; true when the arrow is leading the wrong way.</summary>
        public bool IsWrongWay(float x, float z, float rssi, double nowSeconds)
        {
            if (!_started || float.IsNaN(rssi) || rssi >= 0) return false;
            var dx = x - _startX;
            var dz = z - _startZ;
            var walked = (float)Math.Sqrt(dx * dx + dz * dz);
            var weak = walked >= _minWalkMetres && rssi <= _startRssi - _weakerByDb;
            if (!weak)
            {
                _weakSince = null;
                return false;
            }
            if (!_weakSince.HasValue) _weakSince = nowSeconds;
            return nowSeconds - _weakSince.Value >= _forSeconds;
        }
    }
}
