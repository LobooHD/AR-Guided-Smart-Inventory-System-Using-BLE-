using System;

namespace GP.Core.Ar
{
    /// <summary>
    /// Where the room sits inside the AR session: one turn about the vertical and a shift across the
    /// floor. Every AR session starts with its own origin and heading, so a position the receivers
    /// give in the room's metres means nothing to the camera until these three numbers are known.
    /// A walk (<see cref="RigidFit2D"/>) or a recognised picture supplies them.
    ///
    /// Convention, so nobody has to re-derive the signs: room = turn(Yaw) * session + shift, where
    /// turn(a) takes (x, z) to (x cos a - z sin a, x sin a + z cos a).
    /// </summary>
    public readonly struct RoomAlignment
    {
        public RoomAlignment(double yawRadians, double shiftX, double shiftZ)
        {
            YawRadians = WrapAngle(yawRadians);
            ShiftX = shiftX;
            ShiftZ = shiftZ;
        }

        /// <summary>The turn from the session's frame to the room's, -pi to pi.</summary>
        public double YawRadians { get; }
        public double ShiftX { get; }
        public double ShiftZ { get; }

        /// <summary>A spot the camera knows, in the room's metres.</summary>
        public FloorPoint ToRoom(FloorPoint session)
        {
            var c = Math.Cos(YawRadians);
            var s = Math.Sin(YawRadians);
            return new FloorPoint(session.X * c - session.Z * s + ShiftX, session.X * s + session.Z * c + ShiftZ);
        }

        /// <summary>A spot in the room (a tool, a board), where the camera will find it.</summary>
        public FloorPoint ToSession(FloorPoint room)
        {
            var c = Math.Cos(YawRadians);
            var s = Math.Sin(YawRadians);
            var dx = room.X - ShiftX;
            var dz = room.Z - ShiftZ;
            return new FloorPoint(dx * c + dz * s, -dx * s + dz * c);
        }

        /// <summary>A direction in the room (not a spot: it is only turned), as the camera sees it.</summary>
        public FloorPoint TurnToSession(FloorPoint roomDirection)
        {
            var c = Math.Cos(YawRadians);
            var s = Math.Sin(YawRadians);
            return new FloorPoint(roomDirection.X * c + roomDirection.Z * s, -roomDirection.X * s + roomDirection.Z * c);
        }

        /// <summary>
        /// The room's own origin and heading as an object in the AR session: put a Unity transform at
        /// <see cref="RoomOriginInSession"/> turned by this many degrees about Y, and its children can
        /// be placed with the room's x and z as their local x and z. (Unity turns clockwise seen from
        /// above for a positive angle, which is this struct's turn the other way round; the room in
        /// the session is the inverse again, so the two cancel.)
        /// </summary>
        public double RoomYawInSessionDegrees => YawRadians * 180.0 / Math.PI;

        /// <summary>Where the room's (0, 0) corner is in the AR session.</summary>
        public FloorPoint RoomOriginInSession => ToSession(new FloorPoint(0, 0));

        /// <summary>The smallest turn between two angles, 0 to pi.</summary>
        public static double AngleBetween(double a, double b) => Math.Abs(WrapAngle(a - b));

        /// <summary>Brings an angle into -pi (exclusive) to pi.</summary>
        public static double WrapAngle(double radians)
        {
            if (double.IsNaN(radians) || double.IsInfinity(radians)) return 0;
            var wrapped = radians % (2 * Math.PI);
            if (wrapped > Math.PI) wrapped -= 2 * Math.PI;
            else if (wrapped <= -Math.PI) wrapped += 2 * Math.PI;
            return wrapped;
        }
    }
}
