namespace GP.Core.Domain
{
    /// <summary>The signed-in person, read from users/{uid}.</summary>
    public sealed class UserProfile
    {
        public UserProfile(string uid, string displayName, string email, string employeeId, UserRole role, bool active)
        {
            Uid = uid;
            DisplayName = displayName;
            Email = email;
            EmployeeId = employeeId;
            Role = role;
            Active = active;
        }

        public string Uid { get; }
        public string DisplayName { get; }
        public string Email { get; }
        public string EmployeeId { get; }
        public UserRole Role { get; }
        public bool Active { get; }
    }
}
