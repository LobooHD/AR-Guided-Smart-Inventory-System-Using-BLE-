using System.Threading.Tasks;
using GP.Core.Domain;

namespace GP.Core.Services
{
    public interface IAuthService
    {
        /// <summary>The signed-in user's profile, or null when nobody is signed in.</summary>
        UserProfile CurrentUser { get; }

        /// <summary>True when the device still holds a session from an earlier launch.</summary>
        bool HasStoredSession { get; }

        /// <summary>Signs in and loads the profile. Throws <see cref="AuthException"/> on failure.</summary>
        Task<UserProfile> SignInAsync(string email, string password);

        /// <summary>Loads the profile for a stored session. Returns null if the session is no longer valid.</summary>
        Task<UserProfile> RestoreSessionAsync();

        void SignOut();
    }
}
