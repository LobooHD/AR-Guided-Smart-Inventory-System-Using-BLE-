using System;
using System.Globalization;
using System.Threading;
using GP.Core.Ar;
using NUnit.Framework;

namespace GP.Core.Tests
{
    // The edges of the wording: odd numbers, odd pairs, other languages' number formats.
    public partial class ArFinderTextTests
    {
        [Test]
        public void EverySentenceIsPlainWordsWithNoCodeInIt()
        {
            foreach (ArFinderStatus status in Enum.GetValues(typeof(ArFinderStatus)))
                foreach (ArFinderIssue issue in Enum.GetValues(typeof(ArFinderIssue)))
                {
                    var state = new ArFinderState(status, issue, hasPin: true, distanceMetres: 3, bearingDegrees: 10);
                    var head = ArFinderText.Headline(state);
                    var detail = ArFinderText.Detail(state);
                    if (status == ArFinderStatus.Off) continue;
                    // The pairs the session can really make:
                    var real = status == ArFinderStatus.LiningUp ? Array.IndexOf(LiningUpIssues, issue) >= 0
                        : status == ArFinderStatus.NoPin ? Array.IndexOf(NoPinIssues, issue) >= 0
                        : issue == ArFinderIssue.None;
                    if (!real) continue;
                    Assert.IsNotEmpty(head, $"{status}/{issue}");
                    Assert.IsNotEmpty(detail, $"{status}/{issue}");
                    foreach (var s in new[] { head, detail })
                    {
                        Assert.That(s, Does.Not.Contain("  "), $"{status}/{issue}");
                        Assert.That(s, Does.Not.Contain("NaN"));
                        Assert.That(s, Does.Not.Contain("{"));
                        Assert.That(s, Does.Not.Contain("Issue"));
                        Assert.That(s, Does.Not.Contain("Tool"), $"{status}/{issue}: '{s}' has a code word");
                        Assert.That(s, Does.Not.Contain("_"));
                        // Plain words for the person holding the phone, not the hardware behind them.
                        Assert.That(s, Does.Not.Contain("receiver").IgnoreCase, $"{status}/{issue}: '{s}'");
                        Assert.That(s, Does.Not.Contain("beacon").IgnoreCase, $"{status}/{issue}: '{s}'");
                        if (s.Length > 0) Assert.AreEqual(s, s.Trim());
                    }
                    if (detail.Length > 0) Assert.That(detail, Does.EndWith("."), $"{status}/{issue}: '{detail}'");
                }
        }

        [Test]
        public void AStatusWithALeftoverIssueStillHasAHeadline()
        {
            // The Unity side might pass a status with an issue left over from before: it must not read as blank or wrong.
            foreach (ArFinderStatus status in new[] { ArFinderStatus.Guiding, ArFinderStatus.Close, ArFinderStatus.Found, ArFinderStatus.Starting })
                foreach (ArFinderIssue issue in Enum.GetValues(typeof(ArFinderIssue)))
                    Assert.IsNotEmpty(ArFinderText.Headline(new ArFinderState(status, issue, true, distanceMetres: 2)), $"{status}/{issue}");
        }

        [TestCase(0.0, "About 0.5 m to the circle")]
        [TestCase(0.24, "About 0.5 m to the circle")]
        [TestCase(0.26, "About 0.5 m to the circle")]
        [TestCase(0.74, "About 0.5 m to the circle")]
        [TestCase(0.75, "About 1 m to the circle")]
        [TestCase(9.9, "About 10 m to the circle")]
        [TestCase(1000.0, "About 1000 m to the circle")]
        public void TheDistanceIsSaidToTheHalfMetreAndNeverAsNothing(double metres, string expected)
        {
            Assert.AreEqual(expected, ArFinderText.Headline(new ArFinderState(ArFinderStatus.Guiding, ArFinderIssue.None, true, distanceMetres: metres)));
        }

        [Test]
        public void TheDistanceReadsTheSameOnAPhoneSetToADecimalComma()
        {
            var before = Thread.CurrentThread.CurrentCulture;
            Thread.CurrentThread.CurrentCulture = new CultureInfo("de-DE");
            try
            {
                Assert.AreEqual("About 1.5 m to the circle", ArFinderText.Headline(new ArFinderState(ArFinderStatus.Guiding, ArFinderIssue.None, true, distanceMetres: 1.5)));
            }
            finally
            {
                Thread.CurrentThread.CurrentCulture = before;
            }
        }

        [Test]
        public void ADistanceThatIsNotANumberIsNotPrinted()
        {
            foreach (var m in new[] { double.NaN, double.PositiveInfinity, -3.0, double.MaxValue })
            {
                string head = null;
                Assert.DoesNotThrow(() => head = ArFinderText.Headline(new ArFinderState(ArFinderStatus.Guiding, ArFinderIssue.None, true, distanceMetres: m)), m.ToString());
                Assert.That(head, Does.Not.Contain("NaN").And.Not.Contain("Infinity").And.Not.Contain("E+"), $"headline for {m}: '{head}'");
            }
        }

        [TestCase(25.0, null)]
        [TestCase(25.0001, "The circle is to your right")]
        [TestCase(-25.0, null)]
        [TestCase(-25.0001, "The circle is to your left")]
        [TestCase(135.0, "The circle is to your right")]
        [TestCase(135.0001, "The circle is behind you")]
        [TestCase(0.0, null)]
        public void TheSideChangesExactlyAtTheEdgeOfTheView(double bearing, string expected)
        {
            Assert.AreEqual(expected, ArFinderText.SideHint(new ArFinderState(ArFinderStatus.Guiding, ArFinderIssue.None, true, bearingDegrees: bearing)));
        }
    }
}
