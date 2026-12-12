using System;
using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Push;
using GP.Core.Services;

namespace GP.Infrastructure.Demo
{
    /// <summary>
    /// Check alerts where there are none: the Editor demo, and a build without the Firebase messaging
    /// package. Registers nothing and never raises an alert.
    /// </summary>
    public sealed class NullPushService : IPushService
    {
        public Task RegisterAsync(UserProfile user) => Task.CompletedTask;

        public Task UnregisterAsync(string uid) => Task.CompletedTask;

        public event Action<CheckAlert> AlertReceived
        {
            add { }
            remove { }
        }
    }
}
