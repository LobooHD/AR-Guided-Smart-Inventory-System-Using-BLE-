using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Services;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class SessionStartupTests
    {
        private sealed class FakeAuth : IAuthService
        {
            public UserProfile Stored;
            public bool SignedOut;
            public int SignInCalls;
            public UserProfile CurrentUser { get; private set; }
            public bool HasStoredSession => Stored != null && !SignedOut;
            public Task<UserProfile> SignInAsync(string email, string password)
            {
                SignInCalls++;
                return Task.FromResult(CurrentUser = new UserProfile("u", "User", email, "E", UserRole.Employee, true));
            }
            public bool DeadSession;
            public bool Offline;
            public Task<UserProfile> RestoreSessionAsync()
            {
                // Like FirebaseAuthService: a refused token signs out; no signal keeps the session.
                if (DeadSession) SignedOut = true;
                if (DeadSession || Offline) return Task.FromResult<UserProfile>(null);
                return Task.FromResult(CurrentUser = Stored);
            }
            public void SignOut() => SignedOut = true;
        }

        private sealed class FakePrefs : ISessionPreferences
        {
            public bool RememberMe { get; private set; }
            public string RememberedEmail { get; private set; }
            public void Remember(string email) { RememberMe = true; RememberedEmail = email; }
            public void Forget() { RememberMe = false; RememberedEmail = null; }
        }

        private static readonly UserProfile Active = new UserProfile("u", "User", "u@gp.test", "E", UserRole.Employee, true);

        [Test]
        public async Task ResumesWhenRemembered()
        {
            var prefs = new FakePrefs();
            prefs.Remember("u@gp.test");
            var startup = new SessionStartup(new FakeAuth { Stored = Active }, prefs);

            Assert.AreSame(Active, await startup.TryResumeAsync());
            Assert.AreEqual("u@gp.test", startup.PrefilledEmail);
        }

        [Test]
        public async Task DropsStoredSessionWhenNotRemembered()
        {
            var auth = new FakeAuth { Stored = Active };
            var startup = new SessionStartup(auth, new FakePrefs());

            Assert.IsNull(await startup.TryResumeAsync());
            Assert.IsTrue(auth.SignedOut);
        }

        [Test]
        public async Task SignInWithoutRememberForgetsEmail()
        {
            var prefs = new FakePrefs();
            prefs.Remember("old@gp.test");
            var startup = new SessionStartup(new FakeAuth(), prefs);

            await startup.SignInAsync(" new@gp.test ", "secret-password", rememberMe: false);

            Assert.IsFalse(prefs.RememberMe);
            Assert.AreEqual(string.Empty, startup.PrefilledEmail);
        }

        [Test]
        public async Task SignInWithRememberStoresTrimmedEmail()
        {
            var prefs = new FakePrefs();
            var startup = new SessionStartup(new FakeAuth(), prefs);

            await startup.SignInAsync(" new@gp.test ", "secret-password", rememberMe: true);

            Assert.AreEqual("new@gp.test", prefs.RememberedEmail);
        }

        [TestCase(null, "secret-password")]
        [TestCase("   ", "secret-password")]
        [TestCase("u@gp.test", "")]
        [TestCase("u@gp.test", null)]
        public void BlankFieldsFailLikeAWrongPasswordWithoutAskingTheServer(string email, string password)
        {
            var auth = new FakeAuth();
            var startup = new SessionStartup(auth, new FakePrefs());

            var error = Assert.ThrowsAsync<AuthException>(() => startup.SignInAsync(email, password, rememberMe: true));

            Assert.AreEqual(AuthFailure.InvalidCredentials, error.Reason);
            Assert.AreEqual(0, auth.SignInCalls);
        }

        [Test]
        public async Task DisabledAccountIsSignedOutOnResume()
        {
            var prefs = new FakePrefs();
            prefs.Remember("u@gp.test");
            var auth = new FakeAuth { Stored = new UserProfile("u", "User", "u@gp.test", "E", UserRole.Employee, false) };
            var startup = new SessionStartup(auth, prefs);

            Assert.IsNull(await startup.TryResumeAsync());
            Assert.IsTrue(auth.SignedOut);
        }

        [Test]
        public async Task NoStoredSessionShowsLogin()
        {
            var prefs = new FakePrefs();
            prefs.Remember("u@gp.test");
            Assert.IsNull(await new SessionStartup(new FakeAuth(), prefs).TryResumeAsync());
        }

        [Test]
        public async Task RecheckHandsBackTheFreshProfile()
        {
            var renamed = new UserProfile("u", "Renamed User", "u@gp.test", "E", UserRole.Technician, true);
            var startup = new SessionStartup(new FakeAuth { Stored = renamed }, new FakePrefs());

            Assert.AreSame(renamed, await startup.RecheckAsync(Active));
        }

        [Test]
        public async Task RecheckEndsASessionTheServerRefused()
        {
            // An admin switched the account off or deleted it while the app was in the background.
            var startup = new SessionStartup(new FakeAuth { Stored = Active, DeadSession = true }, new FakePrefs());

            Assert.IsNull(await startup.RecheckAsync(Active));
        }

        [Test]
        public async Task RecheckSignsOutAnAccountSwitchedOff()
        {
            var auth = new FakeAuth { Stored = new UserProfile("u", "User", "u@gp.test", "E", UserRole.Employee, false) };
            var startup = new SessionStartup(auth, new FakePrefs());

            Assert.IsNull(await startup.RecheckAsync(Active));
            Assert.IsTrue(auth.SignedOut);
        }

        [Test]
        public async Task RecheckKeepsTheSessionWithoutSignal()
        {
            var auth = new FakeAuth { Stored = Active, Offline = true };
            var startup = new SessionStartup(auth, new FakePrefs());

            Assert.AreSame(Active, await startup.RecheckAsync(Active));
            Assert.IsFalse(auth.SignedOut);
        }

        [Test]
        public async Task RecheckWithNobodySignedInShowsLogin()
        {
            Assert.IsNull(await new SessionStartup(new FakeAuth { Stored = Active }, new FakePrefs()).RecheckAsync(null));
            Assert.IsNull(await new SessionStartup(new FakeAuth(), new FakePrefs()).RecheckAsync(Active));
        }
}
}
