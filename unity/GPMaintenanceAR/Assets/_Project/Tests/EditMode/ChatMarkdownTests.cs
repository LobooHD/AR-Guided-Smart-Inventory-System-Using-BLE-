using System.Collections.Generic;
using System.Linq;
using System.Text;
using GP.Core.Assistant;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class ChatMarkdownTests
    {
        // What a UI Toolkit label with rich text on would draw: tags are taken out (inside <noparse>
        // only </noparse> is a tag), the rest is shown. Returns the shown text and the tag names used.
        private static (string Shown, List<string> Tags) Render(string rich)
        {
            var shown = new StringBuilder();
            var tags = new List<string>();
            var noparse = false;
            var i = 0;
            while (i < rich.Length)
            {
                if (rich[i] == '<')
                {
                    var end = rich.IndexOf('>', i + 1);
                    if (end > i + 1)
                    {
                        var body = rich.Substring(i + 1, end - i - 1);
                        var name = body.TrimStart('/').Split('=')[0];
                        var isTag = noparse ? body == "/noparse" : name.Length > 0 && name.All(c => char.IsLetter(c) || c == '-');
                        if (isTag)
                        {
                            if (name == "noparse") noparse = !body.StartsWith("/");
                            tags.Add(name);
                            i = end + 1;
                            continue;
                        }
                    }
                }
                shown.Append(rich[i]);
                i++;
            }
            return (shown.ToString(), tags);
        }

        private static int CountOf(string text, string part)
        {
            var count = 0;
            for (var at = text.IndexOf(part); at >= 0; at = text.IndexOf(part, at + part.Length)) count++;
            return count;
        }

        [Test]
        public void TagsInAMessageShowAsWritten()
        {
            var rich = ChatMarkdown.ToRichText("<color=red>x</color>");
            var (shown, tags) = Render(rich);
            Assert.AreEqual("<color=red>x</color>", shown);
            CollectionAssert.DoesNotContain(tags, "color");
            Assert.IsTrue(tags.All(t => t == "noparse"));
        }

        [Test]
        public void TagsCantSneakInThroughBoldCodeListsOrHeadings()
        {
            foreach (var source in new[]
            {
                "**<size=200>big</size>**",
                "`<b>`",
                "- <link=x>tap</link>",
                "# <sprite=0>",
                "```\n<color=red>\n```",
                "a </noparse><color=red>b",
                "<<b>>",
            })
            {
                var rich = ChatMarkdown.ToRichText(source);
                var (_, tags) = Render(rich);
                Assert.IsTrue(tags.All(t => t == "noparse" || t == "b" || t == "i" || t == "color"), source + " -> " + string.Join(",", tags));
                // The only colour is the one the reply's own `code` gets.
                Assert.AreEqual(tags.Count(t => t == "color"), 2 * CountOf(rich, "<color=" + ChatMarkdown.CodeColor + ">"), source);
                CollectionAssert.DoesNotContain(tags, "size", source);
                CollectionAssert.DoesNotContain(tags, "link", source);
                CollectionAssert.DoesNotContain(tags, "sprite", source);
            }
        }

        [Test]
        public void EscapeLeavesPlainTextAlone()
        {
            Assert.AreEqual("Shelf A, row 2", ChatMarkdown.Escape("Shelf A, row 2"));
            Assert.AreEqual(string.Empty, ChatMarkdown.Escape(null));
            Assert.AreEqual("1 <noparse><</noparse> 2", ChatMarkdown.Escape("1 < 2"));
        }

        [Test]
        public void BoldItalicAndCode()
        {
            Assert.AreEqual("The <b>drill</b> is <i>on</i> shelf <color=#D6F36A>A-2</color>.",
                ChatMarkdown.ToRichText("The **drill** is *on* shelf `A-2`."));
            Assert.AreEqual("<b><i>both</i></b>", ChatMarkdown.ToRichText("***both***"));
            Assert.AreEqual("<b>a</b> and <i>b</i>", ChatMarkdown.ToRichText("**a** and *b*"));
        }

        [Test]
        public void StarsThatAreNotEmphasisStayAsWritten()
        {
            Assert.AreEqual("2 * 3 * 4", ChatMarkdown.ToRichText("2 * 3 * 4"));
            Assert.AreEqual("a*b*c", ChatMarkdown.ToRichText("a*b*c"));
            Assert.AreEqual("** not bold **", ChatMarkdown.ToRichText("** not bold **"));
        }

        [Test]
        public void CodeIsNotEmphasized()
        {
            Assert.AreEqual("<color=#D6F36A>**x**</color>", ChatMarkdown.ToRichText("`**x**`"));
        }

        [Test]
        public void BulletListsBecomeBulletLines()
        {
            var blocks = ChatMarkdown.Parse("Tools:\n- Drill\n* Wrench\n+ Saw");
            Assert.AreEqual(4, blocks.Count);
            Assert.AreEqual(ChatBlockKind.Paragraph, blocks[0].Kind);
            Assert.IsTrue(blocks.Skip(1).All(b => b.Kind == ChatBlockKind.ListItem && b.Marker == "•" && b.Depth == 0));
            Assert.AreEqual("Tools:\n\n• Drill\n• Wrench\n• Saw", ChatMarkdown.ToRichText("Tools:\n- Drill\n* Wrench\n+ Saw"));
        }

        [Test]
        public void NumberedListsCountOnFromTheirFirstNumber()
        {
            var blocks = ChatMarkdown.Parse("3. Open\n1. Check\n7) Close");
            CollectionAssert.AreEqual(new[] { "3.", "4.", "5." }, blocks.Select(b => b.Marker).ToArray());
            Assert.AreEqual("Check", blocks[1].RichText);
        }

        [Test]
        public void NestedItemsAreIndentedOneLevel()
        {
            var blocks = ChatMarkdown.Parse("- Shelf A\n  - Drill\n  - Saw\n- Shelf B");
            CollectionAssert.AreEqual(new[] { 0, 1, 1, 0 }, blocks.Select(b => b.Depth).ToArray());
            Assert.AreEqual("–", blocks[1].Marker);
            Assert.AreEqual("• Shelf A\n   – Drill\n   – Saw\n• Shelf B", ChatMarkdown.ToRichText("- Shelf A\n  - Drill\n  - Saw\n- Shelf B"));
        }

        [Test]
        public void EachListAndParagraphIsAPartOfItsOwn()
        {
            // The reply from the screenshot: a bullet list, a numbered list, then "You asked:".
            var blocks = ChatMarkdown.Parse("Intro\n- Drill\n- Saw\n1. Open\n2. Take\n\nYou asked:\n# Where\n```\ncode\n```");
            CollectionAssert.AreEqual(new[] { 0, 1, 1, 2, 2, 3, 4, 5 }, blocks.Select(b => b.Group).ToArray());
            CollectionAssert.AreEqual(
                new[] { true, true, false, true, false, true, true, true },
                blocks.Select((b, i) => b.StartsGroupAfter(i == 0 ? null : blocks[i - 1])).ToArray());
            Assert.AreEqual("• a\n\n1. b\n\nYou asked:", ChatMarkdown.ToRichText("- a\n1. b\n\nYou asked:"));
        }

        [Test]
        public void NestedItemsAndBlankLinesStayInTheirList()
        {
            var blocks = ChatMarkdown.Parse("- Shelf A\n  - Drill\n\n- Shelf B\n\n1. One\n\n2. Two");
            CollectionAssert.AreEqual(new[] { 0, 0, 0, 1, 1 }, blocks.Select(b => b.Group).ToArray());
        }

        [Test]
        public void ALineUnderAnItemContinuesIt()
        {
            var blocks = ChatMarkdown.Parse("- Drill\n  on shelf A\n\nDone.");
            Assert.AreEqual(2, blocks.Count);
            Assert.AreEqual("Drill\non shelf A", blocks[0].RichText);
            Assert.AreEqual(ChatBlockKind.Paragraph, blocks[1].Kind);
        }

        [Test]
        public void HeadingsAreBoldLines()
        {
            var blocks = ChatMarkdown.Parse("## Where it is ##\nShelf A");
            Assert.AreEqual(ChatBlockKind.Heading, blocks[0].Kind);
            Assert.AreEqual("<b>Where it is</b>", blocks[0].RichText);
            Assert.AreEqual("Shelf A", blocks[1].RichText);
            Assert.AreEqual("#hashtag", ChatMarkdown.ToRichText("#hashtag"), "no space: not a heading");
        }

        [Test]
        public void ParagraphsKeepTheirLineBreaks()
        {
            Assert.AreEqual("One\ntwo\n\nThree", ChatMarkdown.ToRichText("One\r\ntwo\n\n\nThree"));
        }

        [Test]
        public void CodeBlocksKeepTheirTextAsWritten()
        {
            var blocks = ChatMarkdown.Parse("Run:\n```sh\n  ls **x**\n<tag>\n```\nok");
            Assert.AreEqual(3, blocks.Count);
            Assert.AreEqual(ChatBlockKind.Code, blocks[1].Kind);
            Assert.AreEqual("  ls **x**\n<tag>", blocks[1].PlainText);
            Assert.AreEqual("<tag>", Render(blocks[1].RichText).Shown.Split('\n')[1]);
        }

        [Test]
        public void AnUnclosedFenceRunsToTheEnd()
        {
            var blocks = ChatMarkdown.Parse("```\nline 1\nline 2");
            Assert.AreEqual(1, blocks.Count);
            Assert.AreEqual("line 1\nline 2", blocks[0].PlainText);
        }

        [Test]
        public void NothingBreaksOnEmptyOrOddInput()
        {
            Assert.AreEqual(string.Empty, ChatMarkdown.ToRichText(null));
            Assert.AreEqual(string.Empty, ChatMarkdown.ToRichText("\n\n"));
            Assert.AreEqual(0, ChatMarkdown.Parse("   ").Count);
            Assert.AreEqual("•", ChatMarkdown.ToRichText("•"));
            Assert.AreEqual("<b>**</b>", ChatMarkdown.ToRichText("# **"));
        }

        [Test]
        public void ArabicTextPassesThroughUnchanged()
        {
            Assert.AreEqual("المثقاب على <b>الرف أ</b>", ChatMarkdown.ToRichText("المثقاب على **الرف أ**"));
        }

        [Test]
        public void AVeryLongReplyIsHandled()
        {
            var reply = string.Join("\n", Enumerable.Range(1, 400).Select(n => $"- item **{n}**"));
            var blocks = ChatMarkdown.Parse(reply);
            Assert.AreEqual(400, blocks.Count);
            Assert.AreEqual("<b>400</b>", blocks[399].RichText.Substring(5));
        }
    }
}
