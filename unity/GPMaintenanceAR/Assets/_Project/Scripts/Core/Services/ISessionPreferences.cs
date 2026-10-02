namespace GP.Core.Services
{
    /// <summary>
    /// Device-local settings behind the "Remember me" checkbox.
    /// Only the email and the flag are stored here, never a password or token.
    /// </summary>
    public interface ISessionPreferences
    {
        bool RememberMe { get; }
        string RememberedEmail { get; }

        void Remember(string email);
        void Forget();
    }
}
