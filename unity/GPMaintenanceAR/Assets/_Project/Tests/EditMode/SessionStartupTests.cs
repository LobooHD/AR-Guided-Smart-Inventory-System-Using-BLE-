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
            public Task<UserProfile> RestoreSessionAsync() => Task.FromResult(CurrentUser = Stored);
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
    }
}
