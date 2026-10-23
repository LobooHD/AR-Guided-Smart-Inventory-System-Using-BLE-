using System;
using System.Collections.Generic;

namespace GP.Core.Domain
{
    /// <summary>
    /// Where the fixed receivers last placed a tool (ADR 0006), from toolPositions/{beaconId}.
    /// Metres in the room's own frame: standing in the doorway looking in, x runs from the left
    /// wall and z from the door wall into the room.
    /// </summary>
    public sealed class ToolPosition
    {
        public ToolPosition(string beaconId, string roomId, float x, float z, float confidence, int receivers, DateTime? at)
        {
            BeaconId = beaconId;
            RoomId = roomId;
            X = Finite(x);
            Z = Finite(z);
            Confidence = Math.Min(1f, Math.Max(0f, Finite(confidence)));
            Receivers = Math.Max(0, receivers);
            At = at;
        }

        public string BeaconId { get; }
        public string RoomId { get; }
        public float X { get; }
        public float Z { get; }

        /// <summary>0 to 1; under about 0.3 the tool is "somewhere in the room".</summary>
        public float Confidence { get; }

        /// <summary>How many receivers the estimate rests on.</summary>
        public int Receivers { get; }

        /// <summary>Server time of the write, UTC. Null while the write is still pending.</summary>
        public DateTime? At { get; }

        // A half-written document must not put a NaN into the map, like the dashboard's mapper.
        private static float Finite(float value) => float.IsNaN(value) || float.IsInfinity(value) ? 0f : value;
    }

    /// <summary>
    /// A room with receivers, from rooms/{roomId}: its box, where the boards are, and where the
    /// printed AR marker lies, so the phone can turn the receivers' metres into AR metres.
    /// </summary>
    public sealed class RoomPlan
    {
        public RoomPlan(string id, string name, float minX, float maxX, float minZ, float maxZ, IReadOnlyList<RoomReceiver> receivers,
            MarkerPlacement? marker = null)
        {
            Id = id;
            Name = string.IsNullOrWhiteSpace(name) ? id : name.Trim();
            MinX = minX;
            MaxX = maxX;
            MinZ = minZ;
            MaxZ = maxZ;
            Receivers = receivers ?? Array.Empty<RoomReceiver>();
            Marker = marker ?? MarkerPlacement.AtOrigin;
        }

        /// <summary>Where the printed marker lies in this room; the front-left corner unless the plan says otherwise.</summary>
        public MarkerPlacement Marker { get; }

        public string Id { get; }
        public string Name { get; }
        public float MinX { get; }
        public float MaxX { get; }
        public float MinZ { get; }
        public float MaxZ { get; }
        public IReadOnlyList<RoomReceiver> Receivers { get; }

        public float Width => MaxX - MinX;
        public float Depth => MaxZ - MinZ;
    }

    /// <summary>
    /// Where the printed AR marker lies on the room's floor, in the room's metres, and which way
    /// the top of the print points: 0 is into the room along the left wall (the room's +z),
    /// turning clockwise seen from above, so 90 points along the door wall to the right.
    /// </summary>
    public readonly struct MarkerPlacement
    {
        /// <summary>Flat in the front-left corner, the top of the print pointing into the room.</summary>
        public static readonly MarkerPlacement AtOrigin = new MarkerPlacement(0f, 0f, 0f);

        public MarkerPlacement(float x, float z, float headingDegrees)
        {
            X = x;
            Z = z;
            HeadingDegrees = headingDegrees;
        }

        public float X { get; }
        public float Z { get; }
        public float HeadingDegrees { get; }
    }

    public readonly struct RoomReceiver
    {
        public RoomReceiver(string id, float x, float z)
        {
            Id = id;
            X = x;
            Z = z;
        }

        public string Id { get; }
        public float X { get; }
        public float Z { get; }
    }
}
