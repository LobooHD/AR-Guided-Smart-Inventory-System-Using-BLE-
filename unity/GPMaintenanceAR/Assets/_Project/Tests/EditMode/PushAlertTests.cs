using System.Collections.Generic;
using GP.Core.Domain;
using GP.Core.Push;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class PushAlertTests
    {
        private static UserProfile User(UserRole role, bool active = true, string uid = "u1") =>
            new UserProfile(uid, "Tech One", "t@x", "T1", role, active);

        private static Dictionary<string, string> Data(string kind = "check", string inspection = "abc123", string equipment = "eq-power-drill")
        {
            var d = new Dictionary<string, string>();
            if (kind != null) d["kind"] = kind;
            if (inspection != null) d["inspectionId"] = inspection;
            if (equipment != null) d["equipmentId"] = equipment;
            return d;
        }

        // ---------- device id ----------

        [Test]
        public void DeviceIdKeepsLettersDigitsAndDashes()
        {
            Assert.AreEqual("ab-12CD", PushDevice.Clean("ab-12_C.D"));
            Assert.AreEqual("0f8fad5bd9cb469fa16570867728950e", PushDevice.Clean("0f8fad5bd9cb469fa16570867728950e"));
            Assert.AreEqual("abc", PushDevice.Clean(" a b c\n"));
        }

        [Test]
        public void DeviceIdIsCutTo64()
        {
            var cleaned = PushDevice.Clean(new string('a', 70) + "zz");
            Assert.AreEqual(64, cleaned.Length);
            Assert.IsTrue(PushDevice.IsValidDevice(cleaned));
        }

        [Test]
        public void DeviceIdWithNothingUsableIsNull()
        {
            Assert.IsNull(PushDevice.Clean(null));
            Assert.IsNull(PushDevice.Clean(""));
            Assert.IsNull(PushDevice.Clean("__ ..éü"));
        }

        [Test]
        public void DeviceIdMatchesThePattern()
        {
            Assert.IsTrue(PushDevice.IsValidDevice("a"));
            Assert.IsTrue(PushDevice.IsValidDevice(new string('9', 64)));
            Assert.IsFalse(PushDevice.IsValidDevice(new string('9', 65)));
            Assert.IsFalse(PushDevice.IsValidDevice(""));
            Assert.IsFalse(PushDevice.IsValidDevice(null));
            Assert.IsFalse(PushDevice.IsValidDevice("a_b"));
            Assert.IsFalse(PushDevice.IsValidDevice("a/b"));
        }

        [Test]
        public void DocumentIdIsUidUnderscoreDevice()
        {
            Assert.AreEqual("uid42_dev-1", PushDevice.DocumentId("uid42", "dev-1"));
            Assert.IsNull(PushDevice.DocumentId("", "dev-1"));
            Assert.IsNull(PushDevice.DocumentId(null, "dev-1"));
            Assert.IsNull(PushDevice.DocumentId("a/b", "dev-1"));
            Assert.IsNull(PushDevice.DocumentId("uid42", "dev_1"));
        }

        [Test]
        public void TokenLengthIsChecked()
        {
            Assert.IsTrue(PushDevice.IsValidToken("tok"));
            Assert.IsTrue(PushDevice.IsValidToken(new string('t', 4096)));
            Assert.IsFalse(PushDevice.IsValidToken(new string('t', 4097)));
            Assert.IsFalse(PushDevice.IsValidToken(" "));
            Assert.IsFalse(PushDevice.IsValidToken(null));
        }

        // ---------- who registers ----------

        [Test]
        public void TechniciansAndAdminsRegister()
        {
            Assert.IsTrue(PushPolicy.ShouldRegister(User(UserRole.Technician)));
            Assert.IsTrue(PushPolicy.ShouldRegister(User(UserRole.Admin)));
        }

        [Test]
        public void EmployeesInactiveAccountsAndNobodyDoNot()
        {
            Assert.IsFalse(PushPolicy.ShouldRegister(User(UserRole.Employee)));
            Assert.IsFalse(PushPolicy.ShouldRegister(User(UserRole.Technician, active: false)));
            Assert.IsFalse(PushPolicy.ShouldRegister(User(UserRole.Admin, uid: "")));
            Assert.IsFalse(PushPolicy.ShouldRegister(null));
        }

        [Test]
        public void PlatformNames()
        {
            Assert.AreEqual("android", PushPolicy.Platform(true, false));
            Assert.AreEqual("ios", PushPolicy.Platform(false, true));
            Assert.IsNull(PushPolicy.Platform(false, false));
        }

        [Test]
        public void PermissionIsAskedOnceOnAndroid13AndUp()
        {
            var tech = User(UserRole.Technician);
            Assert.IsTrue(PushPolicy.ShouldAskForPermission(tech, 33, alreadyGranted: false, askedBefore: false));
            Assert.IsTrue(PushPolicy.ShouldAskForPermission(tech, 36, false, false));
            Assert.IsFalse(PushPolicy.ShouldAskForPermission(tech, 32, false, false), "Android 12L and below don't ask");
            Assert.IsFalse(PushPolicy.ShouldAskForPermission(tech, 34, true, false), "already allowed");
            Assert.IsFalse(PushPolicy.ShouldAskForPermission(tech, 34, false, true), "a no is not asked again");
            Assert.IsFalse(PushPolicy.ShouldAskForPermission(User(UserRole.Employee), 34, false, false));
        }

        // ---------- messages ----------

        [Test]
        public void ReadsACheckAlert()
        {
            var alert = CheckAlert.FromMessage(Data(), "Cordless drill", "Needs a look: the bit is missing.", tapped: true);
            Assert.IsNotNull(alert);
            Assert.AreEqual(new OpenCheck("abc123", "eq-power-drill"), alert.Check);
            Assert.AreEqual("Cordless drill", alert.Title);
            Assert.AreEqual("Needs a look: the bit is missing.", alert.Body);
            Assert.IsTrue(alert.Tapped);
        }

        [Test]
        public void OtherMessagesAreNotCheckAlerts()
        {
            Assert.IsNull(CheckAlert.FromMessage(null, "t", "b", false));
            Assert.IsNull(CheckAlert.FromMessage(Data(kind: "chat"), "t", "b", false));
            Assert.IsNull(CheckAlert.FromMessage(Data(kind: null), "t", "b", false));
            Assert.IsNull(CheckAlert.FromMessage(Data(kind: "Check"), "t", "b", false));
            Assert.IsNull(CheckAlert.FromMessage(Data(inspection: null), "t", "b", false));
            Assert.IsNull(CheckAlert.FromMessage(Data(inspection: ""), "t", "b", false));
            Assert.IsNull(CheckAlert.FromMessage(Data(inspection: "aiInspections/abc"), "t", "b", false));
            Assert.IsNull(CheckAlert.FromMessage(Data(inspection: "a b"), "t", "b", false));
            Assert.IsNull(CheckAlert.FromMessage(Data(inspection: ".."), "t", "b", false));
            Assert.IsNull(CheckAlert.FromMessage(Data(inspection: new string('x', 129)), "t", "b", false));
        }

        [Test]
        public void AMissingOrOddToolIdStillOpensTheCheck()
        {
            Assert.AreEqual("", CheckAlert.FromMessage(Data(equipment: null), "t", "b", false).Check.EquipmentId);
            Assert.AreEqual("", CheckAlert.FromMessage(Data(equipment: "x/y"), "t", "b", false).Check.EquipmentId);
        }

        [Test]
        public void EmptyWordsGetPlainFallbacks()
        {
            var alert = CheckAlert.FromMessage(Data(), null, "  \n ", false);
            Assert.AreEqual(CheckAlert.FallbackTitle, alert.Title);
            Assert.AreEqual(CheckAlert.FallbackBody, alert.Body);
            Assert.IsFalse(alert.Tapped);
        }

        [Test]
        public void BannerLinesAreOneLineAndShort()
        {
            Assert.AreEqual("Needs a look: bit missing", CheckAlert.Line("  Needs a look:\n\n bit\tmissing ", 60));
            var cut = CheckAlert.Line(new string('a', 100), 60);
            Assert.AreEqual(60, cut.Length);
            Assert.IsTrue(cut.EndsWith("…"));
            Assert.AreEqual("abc", CheckAlert.Line("abc", 3));
            Assert.AreEqual("ab…", CheckAlert.Line("abcd", 3));
            Assert.AreEqual("ab…", CheckAlert.Line("ab cd", 4), "no space before the dots");
            Assert.AreEqual("", CheckAlert.Line(null, 10));
            Assert.AreEqual("", CheckAlert.Line("abc", 0));
        }

        [Test]
        public void ALongBodyIsCut()
        {
            var alert = CheckAlert.FromMessage(Data(), new string('T', 200), new string('B', 300), false);
            Assert.AreEqual(CheckAlert.TitleMax, alert.Title.Length);
            Assert.AreEqual(CheckAlert.BodyMax, alert.Body.Length);
        }

        [Test]
        public void TheCutNeverSplitsAnEmoji()
        {
            // "ab" then a tool emoji (two UTF-16 units) then more: a cut at 3 would land inside the emoji.
            var text = "ab\U0001F6E0cdef";
            var cut = CheckAlert.Line(text, 4);
            Assert.AreEqual("ab…", cut);
        }

        [Test]
        public void OpenCheckEqualityIsByIds()
        {
            Assert.AreEqual(new OpenCheck("a", "e"), new OpenCheck("a", "e"));
            Assert.AreEqual(new OpenCheck("a", "e").GetHashCode(), new OpenCheck("a", "e").GetHashCode());
            Assert.AreNotEqual(new OpenCheck("a", "e"), new OpenCheck("b", "e"));
            Assert.AreNotEqual(new OpenCheck("a", "e"), new OpenCheck("a", ""));
            Assert.IsFalse(new OpenCheck("a", "e").Equals("a"));
        }

        [Test]
        public void ACheckReadBackCarriesItsPhoto()
        {
            var jpeg = new byte[] { 0xFF, 0xD8 };
            Assert.AreSame(jpeg, new MaintenanceCheck("c", "e", CheckState.Checked, CheckVerdict.Attention, "", "", "", jpeg).Photo);
            Assert.IsNull(new MaintenanceCheck("c", "e", CheckState.Checked, CheckVerdict.Attention, "", "", "").Photo);
        }
    }
}
