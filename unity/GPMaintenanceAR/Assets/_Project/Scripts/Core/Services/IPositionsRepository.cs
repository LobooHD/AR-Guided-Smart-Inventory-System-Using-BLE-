using System;
using System.Collections.Generic;
using GP.Core.Domain;

namespace GP.Core.Services
{
    /// <summary>
    /// Where the fixed receivers place each tool, and the plans of their rooms (ADR 0006). Read
    /// only: the locating service is the one writer.
    /// </summary>
    public interface IPositionsRepository
    {
        /// <summary>
        /// Calls <paramref name="onChanged"/> with the beacon's position now and on every change,
        /// null while the receivers have never placed it. The flag is true while the phone is offline
        /// and the position is what it had cached. Dispose to stop.
        /// </summary>
        IDisposable WatchPosition(string normalizedBeaconId, Action<ToolPosition, bool> onChanged, Action<Exception> onError);

        /// <summary>Every room plan, by room id, now and on every change. Dispose to stop.</summary>
        IDisposable WatchRooms(Action<IReadOnlyDictionary<string, RoomPlan>> onChanged, Action<Exception> onError);
    }
}
