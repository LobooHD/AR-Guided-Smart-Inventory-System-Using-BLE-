using System;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class ConditionNoteTests
    {
        [Test]
        public void TrimsTheMessage()
        {
            Assert.AreEqual("Cracked handle.", ConditionNote.NormalizeMessage("  Cracked handle. \n"));
        }

        [TestCase(null)]
        [TestCase("")]
        [TestCase("   \t\n ")]
        public void RefusesEmptyNotes(string message)
        {
            var error = Assert.Throws<ArgumentException>(() => ConditionNote.NormalizeMessage(message));
            Assert.IsTrue(error.Message.StartsWith("Write a short note first."));
        }

        [Test]
        public void AllowsExactlyTheLimitLikeTheRules()
        {
            Assert.AreEqual(ConditionNote.MaxMessageLength, ConditionNote.NormalizeMessage(new string('x', 500)).Length);
            Assert.Throws<ArgumentException>(() => ConditionNote.NormalizeMessage(new string('x', 501)));
        }
    }
}
