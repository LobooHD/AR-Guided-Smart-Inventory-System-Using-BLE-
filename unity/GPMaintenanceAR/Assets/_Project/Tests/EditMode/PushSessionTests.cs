using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Push;
using GP.Core.Services;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class PushSessionTests
    {
        private sealed class FakePush : IPushService
        {
            public readonly List<string> Calls = new List<string>();
            public Func<Task> OnRegister = () => Task.CompletedTask;
            public Func<Task> OnUnregister = () => Task.CompletedTask;

            public Task RegisterAsync(UserProfile user)
            {
                Calls.Add("register " + user.Uid);
                return OnRegister();
            }

            public Task UnregisterAsync(string uid)
            {
                Calls.Add("unregister " + uid);
                return OnUnregister();
            }

            public event Action<CheckAlert> AlertReceived;
            public void Raise(CheckAlert a) => AlertReceived?.Invoke(a);
        }

        private static UserProfile User(string uid, UserRole role, bool active = true) =>
            new UserProfile(uid, "Someone", "s@x", "S1", role, active);

        [Test]
        public async Task ATechnicianIsRegisteredOncePerSignIn()
        {
            var push = new FakePush();
            var session = new PushSession(push);
            Assert.IsTrue(await session.SignedInAsync(User("t1", UserRole.Technician)));
            Assert.IsFalse(await session.SignedInAsync(User("t1", UserRole.Technician)), "Home opening again is no new registration");
            CollectionAssert.AreEqual(new[] { "register t1" }, push.Calls);
            Assert.AreEqual("t1", session.RegisteredUid);
        }

        [Test]
        public async Task AnEmployeeIsNeverRegistered()
        {
            var push = new FakePush();
            var session = new PushSession(push);
            Assert.IsFalse(await session.SignedInAsync(User("e1", UserRole.Employee)));
            await session.SigningOutAsync(User("e1", UserRole.Employee), TimeSpan.FromSeconds(1));
            Assert.IsEmpty(push.Calls);
        }

        [Test]
        public async Task SignOutRemovesTheRegistration()
        {
            var push = new FakePush();
            var session = new PushSession(push);
            await session.SignedInAsync(User("a1", UserRole.Admin));
            await session.SigningOutAsync(User("a1", UserRole.Admin), TimeSpan.FromSeconds(1));
            CollectionAssert.AreEqual(new[] { "register a1", "unregister a1" }, push.Calls);
            Assert.IsNull(session.RegisteredUid);
            Assert.IsTrue(await session.SignedInAsync(User("a1", UserRole.Admin)), "signing in again registers again");
        }

        [Test]
        public async Task SignOutWaitsOnlyAShortWhile()
        {
            var push = new FakePush { OnUnregister = () => new TaskCompletionSource<bool>().Task };
            var session = new PushSession(push);
            await session.SignedInAsync(User("t1", UserRole.Technician));
            var started = DateTime.UtcNow;
            await session.SigningOutAsync(User("t1", UserRole.Technician), TimeSpan.FromMilliseconds(100));
            Assert.Less((DateTime.UtcNow - started).TotalSeconds, 2);
        }

        [Test]
        public async Task ASignOutThatFailsStillLetsTheSignOutGoOn()
        {
            var push = new FakePush { OnUnregister = () => Task.FromException(new InvalidOperationException("offline")) };
            var session = new PushSession(push);
            await session.SignedInAsync(User("t1", UserRole.Technician));
            Assert.DoesNotThrowAsync(() => session.SigningOutAsync(User("t1", UserRole.Technician), TimeSpan.FromSeconds(1)));

            var throwing = new FakePush { OnUnregister = () => throw new InvalidOperationException("sync throw") };
            var other = new PushSession(throwing);
            await other.SignedInAsync(User("t1", UserRole.Technician));
            Assert.DoesNotThrowAsync(() => other.SigningOutAsync(User("t1", UserRole.Technician), TimeSpan.FromSeconds(1)));
        }

        [Test]
        public async Task AFailedRegistrationIsTriedAgainNextTime()
        {
            var push = new FakePush { OnRegister = () => Task.FromException(new InvalidOperationException("no signal")) };
            var session = new PushSession(push);
            Assert.ThrowsAsync<InvalidOperationException>(() => session.SignedInAsync(User("t1", UserRole.Technician)));
            Assert.IsNull(session.RegisteredUid);
            push.OnRegister = () => Task.CompletedTask;
            Assert.IsTrue(await session.SignedInAsync(User("t1", UserRole.Technician)));
        }

        [Test]
        public async Task TwoRegistrationsAtOnceWriteOnce()
        {
            var gate = new TaskCompletionSource<bool>();
            var push = new FakePush { OnRegister = () => gate.Task };
            var session = new PushSession(push);
            var first = session.SignedInAsync(User("t1", UserRole.Technician));
            var second = await session.SignedInAsync(User("t1", UserRole.Technician));
            gate.SetResult(true);
            Assert.IsTrue(await first);
            Assert.IsFalse(second);
            CollectionAssert.AreEqual(new[] { "register t1" }, push.Calls);
        }

        [Test]
        public async Task SigningOutWhileRegisteringLeavesNothingRegistered()
        {
            var gate = new TaskCompletionSource<bool>();
            var push = new FakePush { OnRegister = () => gate.Task };
            var session = new PushSession(push);
            var registering = session.SignedInAsync(User("t1", UserRole.Technician));
            await session.SigningOutAsync(User("t1", UserRole.Technician), TimeSpan.Zero);
            gate.SetResult(true);
            Assert.IsFalse(await registering);
            Assert.IsNull(session.RegisteredUid);
        }

        [Test]
        public async Task ANewPersonReplacesTheLastRegistration()
        {
            var push = new FakePush();
            var session = new PushSession(push);
            await session.SignedInAsync(User("t1", UserRole.Technician));
            await session.SignedInAsync(User("t2", UserRole.Admin));
            CollectionAssert.AreEqual(new[] { "register t1", "unregister t1", "register t2" }, push.Calls);
            Assert.AreEqual("t2", session.RegisteredUid);
        }

        [Test]
        public async Task ARoleChangeRegistersOrRemoves()
        {
            var push = new FakePush();
            var session = new PushSession(push);
            await session.ProfileChangedAsync(User("u1", UserRole.Employee));
            Assert.IsEmpty(push.Calls);
            await session.ProfileChangedAsync(User("u1", UserRole.Technician));
            await session.ProfileChangedAsync(User("u1", UserRole.Technician));
            await session.ProfileChangedAsync(User("u1", UserRole.Employee));
            await session.ProfileChangedAsync(User("u1", UserRole.Employee));
            CollectionAssert.AreEqual(new[] { "register u1", "unregister u1" }, push.Calls);
            await session.ProfileChangedAsync(null);
        }

        [Test]
        public async Task AnEmployeeWhoWasATechnicianEarlierIsStillRemovedAtSignOut()
        {
            var push = new FakePush();
            var session = new PushSession(push);
            await session.SignedInAsync(User("u1", UserRole.Technician));
            await session.SigningOutAsync(User("u1", UserRole.Employee), TimeSpan.FromSeconds(1));
            CollectionAssert.AreEqual(new[] { "register u1", "unregister u1" }, push.Calls);
        }

        [Test]
        public async Task NoServiceMeansNothingHappens()
        {
            var session = new PushSession(null);
            Assert.IsFalse(await session.SignedInAsync(User("t1", UserRole.Technician)));
            await session.SigningOutAsync(User("t1", UserRole.Technician), TimeSpan.FromSeconds(1));
            await session.SigningOutAsync(null, TimeSpan.FromSeconds(1));
        }
    }
}
