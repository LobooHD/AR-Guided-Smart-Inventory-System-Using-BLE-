using System;

namespace GP.Core.Services
{
    public enum RepositoryFailure
    {
        /// <summary>No signal, or the server took too long.</summary>
        Network,

        /// <summary>The server refused: the account was switched off, signed out, or lost the right.</summary>
        NotAllowed,

        /// <summary>Someone else changed the same tool at the same moment.</summary>
        Conflict,

        NotFound,
        Unknown,
    }

    /// <summary>
    /// Database failures, already translated from vendor error codes (like <see cref="AuthException"/>),
    /// so screens can tell the user what happened without knowing about Firebase.
    /// </summary>
    public sealed class RepositoryException : Exception
    {
        public RepositoryException(RepositoryFailure reason, Exception inner = null)
            : base(reason.ToString(), inner)
        {
            Reason = reason;
        }

        public RepositoryFailure Reason { get; }
    }
}
