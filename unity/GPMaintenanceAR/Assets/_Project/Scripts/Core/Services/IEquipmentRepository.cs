using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using GP.Core.Domain;

namespace GP.Core.Services
{
    /// <summary>
    /// Everything the app reads or changes about tools. The Firebase version lives in
    /// GP.Firebase; an in-memory version in GP.Infrastructure lets the UI run without a backend.
    /// </summary>
    public interface IEquipmentRepository
    {
        /// <summary>Calls <paramref name="onChanged"/> now and on every change. Dispose to stop.</summary>
        IDisposable WatchAll(Action<IReadOnlyList<Equipment>> onChanged, Action<Exception> onError);

        Task<Equipment> GetAsync(string equipmentId);

        /// <summary>Returns null when no tool carries this beacon.</summary>
        Task<Equipment> FindByBeaconAsync(string normalizedBeaconId);

        Task<IReadOnlyList<ConditionNote>> GetLatestNotesAsync(string equipmentId, int count);

        Task<StorageLocation> GetLocationAsync(string locationId);

        /// <summary>Issues the tool to <paramref name="user"/>. Fails if someone else got it first.</summary>
        Task IssueAsync(string equipmentId, UserProfile user);

        Task ReturnAsync(string equipmentId, UserProfile user);

        Task AddConditionNoteAsync(string equipmentId, UserProfile author, EquipmentCondition condition, string message);
    }
}
