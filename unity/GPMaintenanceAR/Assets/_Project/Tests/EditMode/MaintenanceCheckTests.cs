using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class MaintenanceCheckTests
    {
        private static MaintenanceCheck Check(CheckState state, CheckVerdict verdict, string aiSaw = "") =>
            new MaintenanceCheck("c1", "eq-power-drill", state, verdict, aiSaw, null, null);

        [Test]
        public void ReadsTheStoredWords()
        {
            Assert.AreEqual(CheckState.Checked, MaintenanceCheck.ParseState("checked"));
            Assert.AreEqual(CheckState.Reviewed, MaintenanceCheck.ParseState("reviewed"));
            Assert.AreEqual(CheckState.Pending, MaintenanceCheck.ParseState("pending"));
            Assert.AreEqual(CheckState.Pending, MaintenanceCheck.ParseState("something else"));
            Assert.AreEqual(CheckVerdict.Good, MaintenanceCheck.ParseVerdict("good"));
            Assert.AreEqual(CheckVerdict.Attention, MaintenanceCheck.ParseVerdict("attention"));
            Assert.AreEqual(CheckVerdict.Unsure, MaintenanceCheck.ParseVerdict("unsure"));
            Assert.AreEqual(CheckVerdict.None, MaintenanceCheck.ParseVerdict(null));
        }

        [Test]
        public void APendingCheckHasNoLabel()
        {
            var check = Check(CheckState.Pending, CheckVerdict.Good);
            Assert.AreEqual(CheckVerdict.None, check.Verdict);
            Assert.AreEqual("Checking...", CheckText.Title(check));
        }

        [Test]
        public void TitlesMatchTheDashboard()
        {
            Assert.AreEqual("Looks good", CheckText.Title(Check(CheckState.Checked, CheckVerdict.Good)));
            Assert.AreEqual("Needs a look", CheckText.Title(Check(CheckState.Checked, CheckVerdict.Attention)));
            Assert.AreEqual("Not sure", CheckText.Title(Check(CheckState.Reviewed, CheckVerdict.Unsure)));
        }

        [Test]
        public void AttentionSaysWhatTheAssistantSawAndThatATechnicianLooks()
        {
            var text = CheckText.Explanation(Check(CheckState.Checked, CheckVerdict.Attention, "tape on the handle"));
            StringAssert.Contains("tape on the handle", text);
            StringAssert.Contains("technician", text);
            StringAssert.Contains("technician", CheckText.Explanation(Check(CheckState.Checked, CheckVerdict.Unsure)));
        }

        [Test]
        public void NothingNullBreaksTheText()
        {
            Assert.AreEqual("Checking...", CheckText.Title(null));
            Assert.IsNotEmpty(CheckText.Explanation(null));
            Assert.AreEqual(string.Empty, CheckText.BadgeClass(null));
        }
    }
}
