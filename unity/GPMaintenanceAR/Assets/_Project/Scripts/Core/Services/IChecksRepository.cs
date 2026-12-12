using System;
using System.Threading.Tasks;
using GP.Core.Domain;

namespace GP.Core.Services
{
    /// <summary>
    /// Maintenance checks from the phone: send a photo of a tool, then follow the assistant's label.
    /// The Firebase version lives in GP.Firebase; an in-memory version lets the UI run without a backend.
    /// </summary>
    public interface IChecksRepository
    {
        /// <summary>Sends a JPEG of the tool (at most <see cref="MaintenanceCheck.MaxPhotoBytes"/>). Returns the check's id.</summary>
        Task<string> SubmitAsync(string equipmentId, UserProfile user, byte[] jpeg);

        /// <summary>
        /// Calls <paramref name="onChanged"/> now and on every change of one check, with the photo that was
        /// sent (<see cref="MaintenanceCheck.Photo"/>, when the backend keeps it). A check the server says is
        /// gone ends in <paramref name="onError"/> with <see cref="RepositoryFailure.NotFound"/>. Dispose to stop.
        /// </summary>
        IDisposable Watch(string checkId, Action<MaintenanceCheck> onChanged, Action<Exception> onError);

        /// <summary>The tool's maintenance instructions set by a technician, or "" when there are none.</summary>
        Task<string> GetInstructionsAsync(string equipmentId);
    }
}
