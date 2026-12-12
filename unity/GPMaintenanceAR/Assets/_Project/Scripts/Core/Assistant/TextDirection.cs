namespace GP.Core.Assistant
{
    /// <summary>
    /// Which way a piece of text reads. Arabic (and Hebrew) text goes right to left: the screen sets
    /// the label's language direction and aligns it to the right. The rule is HTML's dir="auto": the
    /// first letter decides, so "المثقاب Bosch" is right to left and "Bosch المثقاب" left to right.
    /// Digits, spaces, punctuation and Markdown marks don't count.
    /// </summary>
    public static class TextDirection
    {
        /// <summary>True when the first letter of <paramref name="text"/> is from a right-to-left script.</summary>
        public static bool IsRightToLeft(string text)
        {
            if (string.IsNullOrEmpty(text)) return false;
            foreach (var c in text)
            {
                if (char.IsLetter(c)) return IsRightToLeftLetter(c);
            }
            return false;
        }

        // Hebrew, Arabic, Syriac, Thaana, NKo, Samaritan, Mandaic and Arabic Extended; Hebrew and
        // Arabic presentation forms. Only letters get here, so Arabic-Indic digits and marks don't count.
        private static bool IsRightToLeftLetter(char c) =>
            (c >= '֐' && c <= 'ࣿ')
            || (c >= 'יִ' && c <= '﷿')
            || (c >= 'ﹰ' && c <= '﻿');
    }
}
