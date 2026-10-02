using System;

namespace GP.Core.Services
{
    public enum AuthFailure
    {
        InvalidCredentials,
        AccountDisabled,
        NoProfile,
        Network,
        TooManyAttempts,
        Unknown,
    }

    /// <summary>
    /// Sign-in failures, already translated from vendor error codes. The UI shows
    /// one generic message for <see cref="AuthFailure.InvalidCredentials"/> so the screen
    /// never reveals whether an email address exists.
    /// </summary>
    public sealed class AuthException : Exception
    {
        public AuthException(AuthFailure reason, Exception inner = null)
            : base(reason.ToString(), inner)
        {
            Reason = reason;
        }

        public AuthFailure Reason { get; }
    }
}
