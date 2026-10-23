using System;
using GP.Core.Domain;

namespace GP.Core.Navigation
{
    /// <summary>
    /// The receivers' position for a tool as a spot the AR arrow can point at (ADR 0006). The
    /// receivers measure in the room's metres (x from the left wall, z in from the door); the AR
    /// arrow works in the printed marker's metres (x right, z up the print), the same frame as
    /// stored shelves. The room plan says where the marker lies, so one is turned into the other.
    /// </summary>
    public static class ReceiverTarget
    {
        /// <summary>
        /// Where to point, in marker metres, when the receivers' fix is worth following: placed in
        /// this room, at least "roughly" sure, and not stale. Otherwise false, and the beacon
        /// search or the stored shelf leads instead.
        /// </summary>
        public static bool TryGet(ToolPosition position, RoomPlan room, DateTime nowUtc, out float markerX, out float markerZ)
        {
            markerX = 0f;
            markerZ = 0f;
            if (position == null || room == null || position.RoomId != room.Id) return false;
            if (position.Confidence < RoomPositionText.RoughlyFrom || RoomPositionText.IsStale(position, nowUtc)) return false;
            ToMarkerSpace(position.X, position.Z, room.Marker, out markerX, out markerZ);
            return true;
        }

        /// <summary>Room metres to marker metres: move to the marker, then turn by its heading.</summary>
        public static void ToMarkerSpace(float roomX, float roomZ, MarkerPlacement marker, out float markerX, out float markerZ)
        {
            var dx = roomX - marker.X;
            var dz = roomZ - marker.Z;
            var radians = marker.HeadingDegrees * MathF.PI / 180f;
            var cos = MathF.Cos(radians);
            var sin = MathF.Sin(radians);
            // The marker is turned clockwise by the heading, so the room is turned the other way
            // when seen from the marker (Unity's y-up, left-handed axes).
            markerX = dx * cos - dz * sin;
            markerZ = dx * sin + dz * cos;
        }
    }
}
