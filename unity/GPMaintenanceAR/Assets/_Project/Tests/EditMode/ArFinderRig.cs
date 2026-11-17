using System;
using System.Collections.Generic;
using System.IO;
using GP.Core.Ar;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Services;

namespace GP.Core.Tests
{
    internal sealed class FakeClock : IClock
    {
        public double Seconds { get; set; }
    }

    /// <summary>Positions as the tests hand them out; remembers who is watching what.</summary>
    internal sealed class FakePositions : IPositionsRepository
    {
        private readonly Dictionary<string, (Action<ToolPosition, bool> Changed, Action<Exception> Failed)> _watches =
            new Dictionary<string, (Action<ToolPosition, bool>, Action<Exception>)>();
        private Action<IReadOnlyDictionary<string, RoomPlan>> _rooms;

        public int Watching => _watches.Count + (_rooms != null ? 1 : 0);

        public IDisposable WatchPosition(string normalizedBeaconId, Action<ToolPosition, bool> onChanged, Action<Exception> onError)
        {
            _watches[normalizedBeaconId] = (onChanged, onError);
            return new Stop(() => _watches.Remove(normalizedBeaconId));
        }

        public IDisposable WatchRooms(Action<IReadOnlyDictionary<string, RoomPlan>> onChanged, Action<Exception> onError)
        {
            _rooms = onChanged;
            return new Stop(() => _rooms = null);
        }

        public void Send(ToolPosition position, bool fromCache = false) => Send(position, position.BeaconId, fromCache);

        /// <summary>With a null position: the receivers have never placed this beacon.</summary>
        public void Send(ToolPosition position, string beaconId, bool fromCache = false)
        {
            if (_watches.TryGetValue(beaconId, out var watch)) watch.Changed(position, fromCache);
        }

        public void Fail(string beaconId)
        {
            if (_watches.TryGetValue(beaconId, out var watch)) watch.Failed(new InvalidOperationException("offline"));
        }

        public void Rooms(params RoomPlan[] rooms)
        {
            var byId = new Dictionary<string, RoomPlan>();
            foreach (var room in rooms) byId[room.Id] = room;
            _rooms?.Invoke(byId);
        }

        private sealed class Stop : IDisposable
        {
            private readonly Action _stop;
            public Stop(Action stop) => _stop = stop;
            public void Dispose() => _stop();
        }
    }

    /// <summary>
    /// One search with the camera view, with everything around it faked: the clock, the positions,
    /// the phone's own beacon readings, and a simulated walk for the camera's path and the track.
    /// </summary>
    internal sealed class ArFinderRig
    {
        public const string Tool = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:7";
        public const string Phone = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:49335";
        public const string Room = "workshop";
        public static readonly DateTime Now = new DateTime(2026, 11, 17, 9, 0, 0, DateTimeKind.Utc);

        public readonly FakeClock Clock = new FakeClock { Seconds = 5_000 };
        public readonly FakePositions Positions = new FakePositions();
        public readonly NearbyBeacons Nearby = new NearbyBeacons();
        public readonly ArFinderSession Session;
        public readonly StringWriter Trace = new StringWriter();
        private FloorPoint _at;

        public ArFinderRig(bool phoneCanBroadcast = true, bool cameraRunning = true)
        {
            Session = new ArFinderSession(Clock, Positions, Nearby, Phone, () => Now) { Trace = new WalkTraceWriter(Trace) };
            Session.Begin(Tool, phoneCanBroadcast);
            if (cameraRunning) Session.Camera(ArCamera.Running);
        }

        public ArFinderState State => Session.State;

        public static readonly FloorPoint ToolSpot = new FloorPoint(2.6, 4.8);

        public static WalkSimulation AroundTheRoom(ulong seed = 1) =>
            new WalkSimulation(seed) { Truth = new RoomAlignment(0.9, 4.0, -2.5) }
                .From(0.8, 0.8).WalkTo(0.8, 5.6).WalkTo(3.1, 5.6).WalkTo(3.1, 0.8).WalkTo(0.8, 0.8).WalkTo(0.8, 5.6);

        /// <summary>A search that has walked around the room until a pin stands.</summary>
        public static ArFinderRig WithAPin(out WalkSimulation sim)
        {
            sim = AroundTheRoom();
            var rig = new ArFinderRig();
            rig.PlaceTool(ToolSpot.X, ToolSpot.Z);
            rig.Walk(sim, 30);
            if (!rig.State.HasPin) throw new InvalidOperationException("A walk around the room should put a pin up.");
            return rig;
        }

        /// <summary>How many lines of the walk's trace start like this (and hold that).</summary>
        public int TraceLines(string start, string containing = null)
        {
            var count = 0;
            foreach (var line in Trace.ToString().Split('\n'))
                if (line.StartsWith(start, StringComparison.Ordinal) && (containing == null || line.Contains(containing))) count++;
            return count;
        }

        /// <summary>The receivers place the tool here, a moment ago.</summary>
        public void PlaceTool(double x, double z, float confidence = 0.8f, string room = Room, double ageSeconds = 1) =>
            Positions.Send(new ToolPosition(Tool, room, (float)x, (float)z, confidence, 4, Now.AddSeconds(-ageSeconds)));

        /// <summary>Walks the simulation on: every pose goes in as a camera frame, every document through the phone's watch.</summary>
        public void Walk(WalkSimulation sim, double seconds) => sim.Feed(seconds,
            (at, session, facing) =>
            {
                Clock.Seconds = at;
                Session.PushPose(session, facing, tracking: true);
            },
            (at, track) =>
            {
                Clock.Seconds = Math.Max(Clock.Seconds, at);
                Positions.Send(new ToolPosition(Phone, Room, (float)track.Fits[track.Fits.Count - 1].X, (float)track.Fits[track.Fits.Count - 1].Z, 0.6f, 4, Now, track));
            });

        /// <summary>One camera frame, this long after the last (long enough that the state is worked out afresh).</summary>
        public void Frame(double x, double z, double afterSeconds = 0.2, bool tracking = true, bool relocalizing = false, double facingX = 0, double facingZ = 1)
        {
            Clock.Seconds += afterSeconds;
            _at = new FloorPoint(x, z);
            Session.PushPose(new FloorPoint(x, z), new FloorPoint(facingX, facingZ), tracking, relocalizing);
        }

        public void Hear(BeaconProximity proximity, int rssi = -60) => Nearby.Update(Tool, proximity, rssi);

        /// <summary>The phone is held to the tool here, for long enough that its spot becomes the pin.</summary>
        public void Touch(double x, double z, int rssi = -40)
        {
            Hear(BeaconProximity.Immediate, rssi);
            for (var held = 0.0; held <= ArFinderTuning.AgainstSeconds + 0.2; held += 0.2) Frame(x, z);
        }

        /// <summary>Frames in a straight line from the last one, at a walking pace.</summary>
        public void WalkTo(double x, double z, double facingX = 0, double facingZ = 1)
        {
            var from = _at;
            var steps = Math.Max(1, (int)Math.Ceiling(from.DistanceTo(new FloorPoint(x, z)) / 0.25));
            for (var i = 1; i <= steps; i++)
                Frame(from.X + (x - from.X) * i / steps, from.Z + (z - from.Z) * i / steps, facingX: facingX, facingZ: facingZ);
        }
    }
}
