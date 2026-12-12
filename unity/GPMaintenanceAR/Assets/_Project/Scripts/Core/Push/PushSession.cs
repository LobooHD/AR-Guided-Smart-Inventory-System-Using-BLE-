using System;
using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Services;

namespace GP.Core.Push
{
    /// <summary>
    /// When this phone is registered for check alerts. Technicians and admins are registered once per
    /// sign-in (the service itself writes the token again when FCM changes it); on sign-out the
    /// registration is removed before the account is signed out, waiting a short while at most, so a
    /// phone handed to someone else stops getting the last person's alerts.
    /// </summary>
    public sealed class PushSession
    {
        /// <summary>How long sign-out waits for the registration to be removed (it waits for the server).</summary>
        public static readonly TimeSpan SignOutWait = TimeSpan.FromSeconds(3);

        private readonly IPushService _service;
        private string _registering;

        public PushSession(IPushService service) => _service = service;

        /// <summary>The uid this phone is registered for in this run, or null.</summary>
        public string RegisteredUid { get; private set; }

        /// <summary>
        /// Registers the phone for <paramref name="user"/> if they should get alerts and it isn't done yet
        /// in this run. True when a registration was written. Failures are thrown, and the next call tries again.
        /// </summary>
        public async Task<bool> SignedInAsync(UserProfile user)
        {
            if (_service == null || !PushPolicy.ShouldRegister(user) || RegisteredUid == user.Uid || _registering == user.Uid) return false;
            // Someone else was registered in this run and never signed out through the app: theirs goes first.
            if (RegisteredUid != null) await SigningOutAsync(RegisteredUid, TimeSpan.Zero);
            _registering = user.Uid;
            try
            {
                await _service.RegisterAsync(user);
                // Signed out meanwhile: SigningOutAsync already took the registration back.
                if (_registering != user.Uid) return false;
                RegisteredUid = user.Uid;
                return true;
            }
            finally
            {
                if (_registering == user.Uid) _registering = null;
            }
        }

        /// <summary>
        /// The person's role or account changed while signed in: register a new technician, remove a
        /// registration that should no longer get alerts.
        /// </summary>
        public Task ProfileChangedAsync(UserProfile fresh)
        {
            if (fresh == null) return Task.CompletedTask;
            if (PushPolicy.ShouldRegister(fresh)) return SignedInAsync(fresh);
            return RegisteredUid == fresh.Uid ? SigningOutAsync(fresh.Uid, TimeSpan.Zero) : Task.CompletedTask;
        }

        /// <summary>
        /// Removes the registration of <paramref name="user"/>, if any, waiting at most
        /// <paramref name="wait"/>. Never throws: signing out must not depend on the network.
        /// </summary>
        public Task SigningOutAsync(UserProfile user, TimeSpan wait)
        {
            if (user == null || string.IsNullOrEmpty(user.Uid)) return Task.CompletedTask;
            // An employee was never registered, unless they were a technician earlier in this run.
            if (!PushPolicy.ShouldRegister(user) && RegisteredUid != user.Uid) return Task.CompletedTask;
            return SigningOutAsync(user.Uid, wait);
        }

        private async Task SigningOutAsync(string uid, TimeSpan wait)
        {
            if (RegisteredUid == uid) RegisteredUid = null;
            if (_registering == uid) _registering = null;
            if (_service == null) return;
            Task removal;
            try
            {
                removal = _service.UnregisterAsync(uid);
            }
            catch (Exception)
            {
                return;
            }
            if (removal == null) return;
            // Observed either way, so a late failure is not an unobserved task exception.
            _ = removal.ContinueWith(t => _ = t.Exception, TaskContinuationOptions.OnlyOnFaulted);
            if (wait <= TimeSpan.Zero) return;
            try
            {
                await Task.WhenAny(removal, Task.Delay(wait)).ConfigureAwait(false);
            }
            catch (Exception)
            {
                // Best effort.
            }
        }
    }
}
