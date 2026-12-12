using GP.Core.Assistant;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class TextDirectionTests
    {
        [Test]
        public void ArabicReadsRightToLeft()
        {
            Assert.IsTrue(TextDirection.IsRightToLeft("أين المثقاب؟"));
            Assert.IsTrue(TextDirection.IsRightToLeft("المثقاب على الرف أ"));
        }

        [Test]
        public void HebrewReadsRightToLeft()
        {
            Assert.IsTrue(TextDirection.IsRightToLeft("איפה המקדחה?"));
        }

        [Test]
        public void EnglishReadsLeftToRight()
        {
            Assert.IsFalse(TextDirection.IsRightToLeft("Where is the drill?"));
            Assert.IsFalse(TextDirection.IsRightToLeft("Bohrmaschine – wo?"));
        }

        [Test]
        public void TheFirstLetterDecides()
        {
            Assert.IsTrue(TextDirection.IsRightToLeft("المثقاب Bosch GSR 18V"));
            Assert.IsFalse(TextDirection.IsRightToLeft("Bosch GSR 18V المثقاب"));
        }

        [Test]
        public void DigitsPunctuationAndMarkdownDontCount()
        {
            Assert.IsTrue(TextDirection.IsRightToLeft("**المثقاب**"));
            Assert.IsTrue(TextDirection.IsRightToLeft("3. افتح الخزانة"));
            Assert.IsTrue(TextDirection.IsRightToLeft("١٢ مثقاب"), "Arabic-Indic digits first, then an Arabic word");
            Assert.IsFalse(TextDirection.IsRightToLeft("١٢ drills"), "Arabic-Indic digits are not letters");
            Assert.IsFalse(TextDirection.IsRightToLeft("  (42) …"));
        }

        [Test]
        public void NothingIsLeftToRight()
        {
            Assert.IsFalse(TextDirection.IsRightToLeft(null));
            Assert.IsFalse(TextDirection.IsRightToLeft(string.Empty));
            Assert.IsFalse(TextDirection.IsRightToLeft("   "));
        }
    }
}
