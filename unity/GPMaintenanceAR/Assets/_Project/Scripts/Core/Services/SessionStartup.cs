using System;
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

        /// <summary>
        /// Checks a running session again, for when the app comes back to the front: meanwhile an
        /// admin may have switched the account off, deleted it, or changed the person's role or name.
        /// Returns the fresh profile; <paramref name="current"/> when it can't be checked right now
        /// (no signal); null when the session is over and the login screen should show.
        /// </summary>
        public async Task<UserProfile> RecheckAsync(UserProfile current)
        {
            if (current == null || !_auth.HasStoredSession) return null;

            UserProfile fresh;
            try
            {
                fresh = await _auth.RestoreSessionAsync();
            }
            catch (Exception)
            {
                // Not knowing is no reason to throw someone out mid-task; the rules still check every write.
                return _auth.HasStoredSession ? current : null;
            }

            // The auth service signs out a session that is truly dead (token refused, profile gone).
            if (!_auth.HasStoredSession) return null;
            if (fresh == null) return current;
            if (!fresh.Active)
            {
                _auth.SignOut();
                return null;
            }
            return fresh;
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
