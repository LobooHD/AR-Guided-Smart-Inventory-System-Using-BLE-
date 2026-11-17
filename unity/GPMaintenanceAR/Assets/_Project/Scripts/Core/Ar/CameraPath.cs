using System;

namespace GP.Core.Ar
{
    /// <summary>
    /// Whether the camera's path is still one path. The walk alignment lays the whole path over
    /// the receivers' track, so a camera that lost its place and came back somewhere else, or
    /// re-placed its map, must start a new one: what was lined up before is void.
    /// </summary>
    internal sealed class CameraPath
    {
        private const double FastestWalkMetresPerSecond = 2.0;

        private double _lostAt, _poseAt;

        public bool Tracking { get; private set; }
        public bool EverTracked { get; private set; }

        /// <summary>When the camera last lost its place; means something only while not <see cref="Tracking"/>.</summary>
        public double LostAt => _lostAt;

        /// <summary>True while <see cref="Pose"/> is a spot on the current path.</summary>
        public bool HasPose { get; private set; }
        public FloorPoint Pose { get; private set; }
        public FloorPoint Facing { get; private set; }

        /// <summary>
        /// Takes one frame. Returns what changed, for the walk's trace (null when nothing did), and
        /// says in <paramref name="broke"/> whether the path up to here is void.
        /// <paramref name="held"/>: the phone is held against the tool. Its lens is covered then,
        /// so of course the camera sees nothing, and the phone isn't going anywhere: that loss
        /// doesn't void the path, however long it lasts.
        /// </summary>
        public string Push(double now, FloorPoint session, FloorPoint facing, bool tracking, bool relocalizing, bool held, out bool broke)
        {
            broke = false;
            string change = null;
            if (!tracking)
            {
                if (Tracking)
                {
                    Tracking = false;
                    _lostAt = now;
                    change = relocalizing ? "relocalizing" : "lost";
                }
                // The loss only starts to count once the phone is off the tool again.
                if (held) _lostAt = now;
                // A blur or a hand over the lens passes; a camera finding its place again, or gone
                // for longer, comes back on a path that is not the one it left.
                else if (HasPose && (relocalizing || now - _lostAt > ArFinderTuning.BriefLossSeconds))
                {
                    HasPose = false;
                    broke = true;
                }
                return change;
            }

            if (!Tracking)
            {
                change = "tracking";
                // A stall can swallow every frame of a loss, so its length is looked at on the way back too.
                if (HasPose && !held && now - _lostAt > ArFinderTuning.BriefLossSeconds)
                {
                    HasPose = false;
                    broke = true;
                }
            }
            Tracking = EverTracked = true;
            // Further than anyone walks in the time since the last look: the camera re-placed its
            // map. Frames come many times a second; a long gap is a stall, not time spent walking.
            var walked = FastestWalkMetresPerSecond * Math.Min(now - _poseAt, ArFinderTuning.BriefLossSeconds);
            if (HasPose && session.DistanceTo(Pose) > ArFinderTuning.JumpMetres + walked)
            {
                broke = true;
                change = "jump";
            }
            Pose = session;
            Facing = facing;
            _poseAt = now;
            HasPose = true;
            return change;
        }

        /// <summary>
        /// Metres along the floor from the camera to a spot, and how many degrees the spot is to
        /// the right (positive) or left of where the phone faces; no bearing when it faces
        /// straight up or down.
        /// </summary>
        public double DistanceTo(FloorPoint spot, out double? bearingDegrees)
        {
            var dx = spot.X - Pose.X;
            var dz = spot.Z - Pose.Z;
            bearingDegrees = FloorFacing.BearingDegrees(Facing, dx, dz);
            return Math.Sqrt(dx * dx + dz * dz);
        }

        /// <summary>The path so far is void (the map moved); the next frame starts a new one.</summary>
        public void Break() => HasPose = false;

        public void Reset()
        {
            Tracking = EverTracked = HasPose = false;
        }
    }
}
