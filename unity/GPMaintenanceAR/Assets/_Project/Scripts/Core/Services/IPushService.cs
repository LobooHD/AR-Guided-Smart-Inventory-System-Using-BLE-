using System;
using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Push;

namespace GP.Core.Services
{
    /// <summary>
    /// Check alerts on this phone (FCM). The Firebase version lives in GP.Firebase; a version that does
    /// nothing runs in the Editor demo and where the messaging package is not installed.
    /// </summary>
    public interface IPushService
    {
        /// <summary>
        /// Writes this phone's token for <paramref name="user"/> (<c>pushTokens/{uid}_{device}</c>) and keeps
        /// it up to date when FCM hands out a new one, until <see cref="UnregisterAsync"/>.
        /// </summary>
        Task RegisterAsync(UserProfile user);

        /// <summary>Deletes this phone's token document for <paramref name="uid"/> and stops rewriting it.</summary>
        Task UnregisterAsync(string uid);

        /// <summary>
        /// A check alert arrived while the app was open, or the person tapped one (also the tap that
        /// started the app). May be raised on a background thread.
        /// </summary>
        event Action<CheckAlert> AlertReceived;
    }
}
