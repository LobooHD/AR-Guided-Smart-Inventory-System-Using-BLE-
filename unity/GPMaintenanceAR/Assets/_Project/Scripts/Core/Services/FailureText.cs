using System;

namespace GP.Core.Services
{
    /// <summary>
    /// What a screen says when loading or changing a tool fails. Every failure gets a sentence the
    /// user can act on, and raw exception text (stack details, "Parameter name: id") never reaches
    /// the screen. Pure, so it is unit tested.
    /// </summary>
    public static class FailureText
    {
        public const string NoConnection = "No internet right now. Check the phone's Wi-Fi or mobile data, then try again.";
        public const string NotAllowed = "Your account can't do this right now. Sign out and in again, or ask your admin.";
        public const string Conflict = "Someone else just changed this tool. Take another look, then try again.";
        public const string Gone = "This tool has been removed.";
        public const string ActionFailed = "That didn't work. Check your internet and try again.";

        /// <summary>
        /// For a button that changes something (issue, return, save note). The repositories and
        /// <c>ConditionNote.NormalizeMessage</c> throw <see cref="InvalidOperationException"/> and
        /// <see cref="ArgumentException"/> with sentences written for people, so those are shown as
        /// they are; only those exact types, because their subclasses (ObjectDisposedException,
        /// ArgumentNullException) carry framework text.
        /// </summary>
        public static string ForAction(Exception error)
        {
            var e = Unwrap(error);
            if (e is RepositoryException repo) return For(repo.Reason, ActionFailed);
            if (e is TimeoutException) return NoConnection;
            var type = e?.GetType();
            if ((type == typeof(InvalidOperationException) || type == typeof(ArgumentException)) && !string.IsNullOrWhiteSpace(e.Message))
                return e.Message;
            return ActionFailed;
        }

        /// <summary>For a read (a page, a list). <paramref name="fallback"/> is the screen's own "couldn't load" line.</summary>
        public static string ForLoad(Exception error, string fallback)
        {
            var e = Unwrap(error);
            if (e is RepositoryException repo) return For(repo.Reason, fallback);
            if (e is TimeoutException) return NoConnection;
            return fallback;
        }

        private static string For(RepositoryFailure reason, string fallback) => reason switch
        {
            RepositoryFailure.Network => NoConnection,
            RepositoryFailure.NotAllowed => NotAllowed,
            RepositoryFailure.Conflict => Conflict,
            RepositoryFailure.NotFound => Gone,
            _ => fallback,
        };

        // Tasks can hand back their failure wrapped in an AggregateException (once or nested).
        private static Exception Unwrap(Exception error)
        {
            var e = error;
            while (e is AggregateException aggregate && aggregate.InnerExceptions.Count == 1) e = aggregate.InnerExceptions[0];
            return e;
        }
    }
}
