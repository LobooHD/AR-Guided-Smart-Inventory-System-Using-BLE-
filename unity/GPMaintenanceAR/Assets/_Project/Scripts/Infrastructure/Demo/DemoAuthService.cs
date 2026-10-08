using System;
using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Services;

namespace GP.Infrastructure.Demo
{
    /// <summary>
    /// Offline stand-in for Firebase Auth, used only in the Editor when the Firebase SDK
    /// is not installed. The account is picked from the email so every screen can be tried:
    /// admin@..., tech@..., employee2@... (Employee Two, who has the pipe wrench), and anything
    /// else is Employee One. Each has its own id, matching the seed accounts, so "with you" only
    /// counts that person's tools. Any password of 6+ characters works.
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
            var (uid, name, badge, role) = AccountFor(email);

            CurrentUser = new UserProfile(uid, name, email, badge, role, true);
            _hasSession = true;
            return Task.FromResult(CurrentUser);
        }

        public Task<UserProfile> RestoreSessionAsync() => Task.FromResult(CurrentUser);

        public void SignOut()
        {
            CurrentUser = null;
            _hasSession = false;
        }

        private static (string uid, string name, string badge, UserRole role) AccountFor(string email)
        {
            bool Starts(string prefix) => email.StartsWith(prefix, StringComparison.OrdinalIgnoreCase);
            if (Starts("admin")) return (InMemoryEquipmentRepository.AdminUid, "Administrator", "A-0001", UserRole.Admin);
            if (Starts("tech")) return (InMemoryEquipmentRepository.TechUid, "Field Technician", "T-0101", UserRole.Technician);
            if (Starts("employee2")) return (InMemoryEquipmentRepository.EmployeeTwoUid, "Employee Two", "E-0202", UserRole.Employee);
            return (InMemoryEquipmentRepository.EmployeeOneUid, "Employee One", "E-0201", UserRole.Employee);
        }
    }
}
