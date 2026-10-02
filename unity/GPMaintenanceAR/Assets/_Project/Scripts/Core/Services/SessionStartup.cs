using System.Threading.Tasks;
using GP.Core.Domain;

namespace GP.Core.Services
{
    /// <summary>
    /// Decides what happens at launch and after sign-in, based on the "Remember me" box.
    ///
    /// Firebase keeps a session on the device by itself. So "remember me" off does not mean
    /// "don't save"; it means "throw the saved session away next launch".
    /// </summary>
    public sealed class SessionStartup
    {
        private readonly IAuthService _auth;
        private readonly ISessionPreferences _preferences;

        public SessionStartup(IAuthService auth, ISessionPreferences preferences)
        {
            _auth = auth;
            _preferences = preferences;
        }

        /// <summary>Email to pre-fill on the login screen, or empty.</summary>
        public string PrefilledEmail => _preferences.RememberMe ? _preferences.RememberedEmail ?? string.Empty : string.Empty;

        /// <summary>Returns the user to skip login for, or null to show the login screen.</summary>
        public async Task<UserProfile> TryResumeAsync()
        {
            if (!_auth.HasStoredSession) return null;

            if (!_preferences.RememberMe)
            {
                _auth.SignOut();
                return null;
            }

            // A null here means "couldn't confirm right now" (for example offline with nothing
            // cached). The auth service already signs out sessions that are truly dead.
            var user = await _auth.RestoreSessionAsync();
            if (user == null) return null;

            if (!user.Active)
            {
                _auth.SignOut();
                return null;
            }

            return user;
        }

        public async Task<UserProfile> SignInAsync(string email, string password, bool rememberMe)
        {
            // Same answer as a wrong password, so a blank form tells nobody anything.
            var trimmed = email?.Trim() ?? string.Empty;
            if (trimmed.Length == 0 || string.IsNullOrEmpty(password))
                throw new AuthException(AuthFailure.InvalidCredentials);

            var user = await _auth.SignInAsync(trimmed, password);

            if (rememberMe) _preferences.Remember(trimmed);
            else _preferences.Forget();

            return user;
        }

        public void SignOut()
        {
            _auth.SignOut();
            // Keep the remembered email so the next login is quicker; the session itself is gone.
        }
    }
}
