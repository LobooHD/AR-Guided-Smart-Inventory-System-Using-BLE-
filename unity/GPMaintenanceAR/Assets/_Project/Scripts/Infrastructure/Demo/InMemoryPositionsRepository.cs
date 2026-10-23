using System;
using System.Collections.Generic;
using GP.Core.Domain;
using GP.Core.Services;

namespace GP.Infrastructure.Demo
{
    /// <summary>
    /// The workshop as measured on 23 October (3.9 m by 6.5 m, four boards) and two placed tools,
    /// so the finder's room map can be seen in the Editor without the receivers. Positions never move.
    /// </summary>
    public sealed class InMemoryPositionsRepository : IPositionsRepository
    {
        private const string Uuid = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C";

        private readonly Dictionary<string, RoomPlan> _rooms = new Dictionary<string, RoomPlan>
        {
            ["workshop"] = new RoomPlan("workshop", "Workshop", 0f, 3.9f, 0f, 6.5f, new[]
            {
                new RoomReceiver("r1", 0f, 0f),
                new RoomReceiver("r2", 3.9f, 0f),
                new RoomReceiver("r3", 3.9f, 6.5f),
                new RoomReceiver("r4", 0.3f, 6.25f),
            }),
        };

        private readonly Dictionary<string, (float x, float z, float confidence)> _placed = new Dictionary<string, (float, float, float)>
        {
            [$"{Uuid}:1:1"] = (1.2f, 1.6f, 0.75f),
            [$"{Uuid}:1:2"] = (3.0f, 4.0f, 0.45f),
        };

        public IDisposable WatchPosition(string normalizedBeaconId, Action<ToolPosition, bool> onChanged, Action<Exception> onError)
        {
            onChanged(normalizedBeaconId != null && _placed.TryGetValue(normalizedBeaconId, out var p)
                ? new ToolPosition(normalizedBeaconId, "workshop", p.x, p.z, p.confidence, 4, DateTime.UtcNow)
                : null, false);
            return Nothing.Instance;
        }

        public IDisposable WatchRooms(Action<IReadOnlyDictionary<string, RoomPlan>> onChanged, Action<Exception> onError)
        {
            onChanged(_rooms);
            return Nothing.Instance;
        }

        private sealed class Nothing : IDisposable
        {
            public static readonly Nothing Instance = new Nothing();
            public void Dispose() { }
        }
    }
}
