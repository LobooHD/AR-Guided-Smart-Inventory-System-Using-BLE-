using System;
using System.Threading.Tasks;
using Firebase;
using Firebase.Auth;
using Firebase.Firestore;
using GP.Core.Domain;
using GP.Core.Services;
// Firebase.Auth has its own UserProfile; ours is the one this service hands out.
using UserProfile = GP.Core.Domain.UserProfile;

namespace GP.Firebase
{
    /// <summary>Email and password sign-in through Firebase Auth, plus the users/{uid} profile.</summary>
    public sealed class FirebaseAuthService : IAuthService
    {
        private readonly FirebaseAuth _auth = FirebaseAuth.DefaultInstance;
        private readonly FirebaseFirestore _db = FirebaseFirestore.DefaultInstance;

        public UserProfile CurrentUser { get; private set; }

        public bool HasStoredSession => _auth.CurrentUser != null;

        public async Task<UserProfile> SignInAsync(string email, string password)
        {
            try
            {
                var result = await _auth.SignInWithEmailAndPasswordAsync(email, password);
                return await LoadProfileOrSignOut(result.User.UserId);
            }
            catch (FirestoreException e)
            {
                // Signed in, but the profile read failed. Almost always no signal.
                SignOut();
                throw new AuthException(AuthFailure.Network, e);
            }
            catch (FirebaseException e)
            {
                throw new AuthException(Translate(e), e);
            }
        }

        public async Task<UserProfile> RestoreSessionAsync()
        {
            var user = _auth.CurrentUser;
            if (user == null) return null;

            try
            {
                // Forces a token refresh, which fails if an admin disabled or deleted the account.
                await user.TokenAsync(true);
            }
            catch (FirebaseException e) when ((AuthError)e.ErrorCode == AuthError.NetworkRequestFailed)
            {
                // No signal is not a reason to log someone out. The profile below comes from
                // Firestore's offline cache, and the token is re-checked once back online.
            }
            catch (Exception)
            {
                SignOut();
                return null;
            }

            try
            {
                return await LoadProfileOrSignOut(user.UserId);
            }
            catch (AuthException)
            {
                return null;
            }
            catch (FirestoreException)
            {
                // Offline with nothing cached yet. Keep the session; the login screen will show.
                return null;
            }
        }

        public void SignOut()
        {
            _auth.SignOut();
            CurrentUser = null;
        }

        private async Task<UserProfile> LoadProfileOrSignOut(string uid)
        {
            var snapshot = await _db.Collection(FirestorePaths.Users).Document(uid).GetSnapshotAsync();
            if (!snapshot.Exists)
            {
                SignOut();
                throw new AuthException(AuthFailure.NoProfile);
            }

            var profile = FirestoreMapping.ToUser(snapshot);
            if (!profile.Active)
            {
                SignOut();
                throw new AuthException(AuthFailure.AccountDisabled);
            }

            CurrentUser = profile;
            return profile;
        }

        private static AuthFailure Translate(FirebaseException e) => (AuthError)e.ErrorCode switch
        {
            // Wrong email and wrong password look the same to the user on purpose.
            AuthError.WrongPassword => AuthFailure.InvalidCredentials,
            AuthError.UserNotFound => AuthFailure.InvalidCredentials,
            AuthError.InvalidEmail => AuthFailure.InvalidCredentials,
            AuthError.InvalidCredential => AuthFailure.InvalidCredentials,
            AuthError.UserDisabled => AuthFailure.AccountDisabled,
            AuthError.TooManyRequests => AuthFailure.TooManyAttempts,
            AuthError.NetworkRequestFailed => AuthFailure.Network,
            _ => AuthFailure.Unknown,
        };
    }
}
