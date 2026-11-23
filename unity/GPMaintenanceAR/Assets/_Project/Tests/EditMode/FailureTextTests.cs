using System;
using GP.Core.Services;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class FailureTextTests
    {
        [TestCase(RepositoryFailure.Network, FailureText.NoConnection)]
        [TestCase(RepositoryFailure.NotAllowed, FailureText.NotAllowed)]
        [TestCase(RepositoryFailure.Conflict, FailureText.Conflict)]
        [TestCase(RepositoryFailure.NotFound, FailureText.Gone)]
        [TestCase(RepositoryFailure.Unknown, FailureText.ActionFailed)]
        public void DatabaseFailuresGetASentenceTheUserCanActOn(RepositoryFailure reason, string expected)
        {
            Assert.AreEqual(expected, FailureText.ForAction(new RepositoryException(reason)));
        }

        [Test]
        public void SentencesWrittenForPeopleAreShownAsTheyAre()
        {
            Assert.AreEqual("This tool is damaged, so it can't be borrowed.", FailureText.ForAction(new InvalidOperationException("This tool is damaged, so it can't be borrowed.")));
            Assert.AreEqual("Write a short note first.", FailureText.ForAction(new ArgumentException("Write a short note first.")));
        }

        [Test]
        public void FrameworkTextNeverReachesTheScreen()
        {
            // These are subclasses of the two "written for people" types, with framework wording.
            Assert.AreEqual(FailureText.ActionFailed, FailureText.ForAction(new ArgumentNullException("equipmentId")));
            Assert.AreEqual(FailureText.ActionFailed, FailureText.ForAction(new ObjectDisposedException("transaction")));
            Assert.AreEqual(FailureText.ActionFailed, FailureText.ForAction(new NullReferenceException()));
            Assert.AreEqual(FailureText.ActionFailed, FailureText.ForAction(null));
        }

        [Test]
        public void FailuresWrappedByTasksAreUnwrapped()
        {
            var wrapped = new AggregateException(new AggregateException(new RepositoryException(RepositoryFailure.NotAllowed)));
            Assert.AreEqual(FailureText.NotAllowed, FailureText.ForAction(wrapped));
            Assert.AreEqual(FailureText.NotAllowed, FailureText.ForLoad(wrapped, "Couldn't load."));
        }

        [Test]
        public void TimeoutsAreTreatedAsNoSignal()
        {
            Assert.AreEqual(FailureText.NoConnection, FailureText.ForAction(new TimeoutException()));
            Assert.AreEqual(FailureText.NoConnection, FailureText.ForLoad(new TimeoutException(), "Couldn't load."));
        }

        [Test]
        public void LoadsKeepTheScreensOwnLineForAnythingElse()
        {
            Assert.AreEqual("Couldn't load.", FailureText.ForLoad(new InvalidCastException("Unable to cast"), "Couldn't load."));
            Assert.AreEqual("Couldn't load.", FailureText.ForLoad(new InvalidOperationException("Sequence contains no elements"), "Couldn't load."));
            Assert.AreEqual("Couldn't load.", FailureText.ForLoad(new RepositoryException(RepositoryFailure.Unknown), "Couldn't load."));
        }
    }
}
