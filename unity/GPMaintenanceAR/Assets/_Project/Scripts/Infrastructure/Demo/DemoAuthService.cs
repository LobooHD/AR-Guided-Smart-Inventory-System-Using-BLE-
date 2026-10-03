using System;
using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Services;

namespace GP.Infrastructure.Demo
{
    /// <summary>
    /// Offline stand-in for Firebase Auth, used only in the Editor when the Firebase SDK
    /// is not installed. The role is picked from the email so every screen can be tried:
    /// admin@..., tech@..., anything else is an employee. Any password of 6+ characters works.
    /// The composition root refuses to use this in a device build.
    /// </summary>
    public sealed class DemoAuthService : IAuthService
    {
        private bool _hasSession;

        public UserProfile CurrentUser { get; private set; }

        public bool HasStoredSession => _hasSession;

        public Task<UserProfile> SignInAsync(string email, string password)
        {
            if (string.IsNullOrWhiteSpace(email) || string.IsNullOrEmpty(password) || password.Length < 6)
                throw new AuthException(AuthFailure.InvalidCredentials);

            // Ordinal, so the result doesn't depend on the phone's language (Turkish "i", for one).
            email = email.Trim();
            var role = email.StartsWith("admin", StringComparison.OrdinalIgnoreCase) ? UserRole.Admin
                : email.StartsWith("tech", StringComparison.OrdinalIgnoreCase) ? UserRole.Technician
                : UserRole.Employee;

            CurrentUser = new UserProfile("demo-employee", NameFor(role), email, "DEMO-1", role, true);
            _hasSession = true;
            return Task.FromResult(CurrentUser);
        }

        public Task<UserProfile> RestoreSessionAsync() => Task.FromResult(CurrentUser);

        public void SignOut()
        {
            CurrentUser = null;
            _hasSession = false;
        }

        private static string NameFor(UserRole role) => role switch
        {
            UserRole.Admin => "Administrator",
            UserRole.Technician => "Field Technician",
            _ => "Employee One",
        };
    }
}
