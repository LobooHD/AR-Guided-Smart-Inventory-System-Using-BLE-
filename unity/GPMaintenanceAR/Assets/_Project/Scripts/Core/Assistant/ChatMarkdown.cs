using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace GP.Core.Assistant
{
    public enum ChatBlockKind
    {
        Paragraph,
        Heading,
        ListItem,
        Code,
    }

    /// <summary>One block of a reply, ready for a UI Toolkit label.</summary>
    public sealed class ChatBlock
    {
        public ChatBlock(ChatBlockKind kind, string richText, string plainText, int depth = 0, string marker = null, int group = 0)
        {
            Kind = kind;
            RichText = richText ?? string.Empty;
            PlainText = plainText ?? string.Empty;
            Depth = depth;
            Marker = marker ?? string.Empty;
            Group = group;
        }

        public ChatBlockKind Kind { get; }

        /// <summary>The block as UI Toolkit rich text: only &lt;b&gt;, &lt;i&gt;, &lt;color&gt; (code) and &lt;noparse&gt; tags; the message's own '&lt;' and '&gt;' are escaped.</summary>
        public string RichText { get; }

        /// <summary>The text without any tags, for a label with rich text switched off (code blocks).</summary>
        public string PlainText { get; }

        /// <summary>List items: 0, or 1 for an item nested under another.</summary>
        public int Depth { get; }

        /// <summary>List items: "•", "–" (nested) or "3.".</summary>
        public string Marker { get; }

        /// <summary>
        /// Which part of the reply the block is in, counting from 0: a paragraph, heading or code block is a
        /// part of its own, and every item of one list (nested items too) shares its list's number. Blocks
        /// in the same part sit close together; a new part gets a paragraph's gap above it.
        /// </summary>
        public int Group { get; }

        /// <summary>True when this block starts a new part of the reply after <paramref name="previous"/>.</summary>
        public bool StartsGroupAfter(ChatBlock previous) => previous == null || previous.Group != Group;
    }

    /// <summary>
    /// The small part of Markdown the assistant writes, turned into UI Toolkit rich text: paragraphs,
    /// line breaks, **bold**, *italic*, `code`, fenced code blocks, bullet and numbered lists (one
    /// nested level) and # headings (a bold line). Same reading as the dashboard's markdown.ts.
    /// Every '&lt;' and '&gt;' of the message is escaped before anything else, so a reply can never
    /// add rich-text tags of its own ("&lt;color=red&gt;" shows as written). Anything else stays as written.
    /// </summary>
    public static class ChatMarkdown
    {
        public const string Bullet = "•";
        public const string NestedBullet = "–";

        /// <summary>
        /// The colour of `code` (the theme's lime). UI Toolkit has no monospace font here, so a colour marks
        /// it. Not &lt;mark&gt;: the Advanced Text Generator (needed for Arabic) doesn't draw it.
        /// </summary>
        public const string CodeColor = "#D6F36A";

        private const string CodeOpen = "<color=" + CodeColor + ">";
        private const string CodeClose = "</color>";

        private static readonly Regex Fence = new Regex(@"^(\s*)(`{3,}|~{3,})\s*([\w+#.-]*)\s*$");
        private static readonly Regex Heading = new Regex(@"^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$");
        private static readonly Regex Item = new Regex(@"^([ \t]*)([-*+•]|\d{1,9}[.)])\s+(.*)$");
        private static readonly Regex CodeSpan = new Regex(@"`([^`\n]+)`");
        private static readonly Regex LeadingSpace = new Regex(@"^\s*");

        // Bold-italic, bold, italic. Openers can't be followed by a space and closers can't follow one,
        // so "2 * 3 * 4" stays as written; italic stars can't touch a letter, so "a*b*c" does too.
        private static readonly Regex[] Emphasis =
        {
            new Regex(@"\*\*\*(?!\s)(.+?)(?<!\s)\*\*\*"),
            new Regex(@"\*\*(?!\s)(.+?)(?<!\s)\*\*"),
            new Regex(@"(?<![*\p{L}\p{N}])\*(?![\s*])(.+?)(?<![\s*])\*(?![*\p{L}\p{N}])"),
        };

        private static readonly string[] EmphasisOpen = { "<b><i>", "<b>", "<i>" };
        private static readonly string[] EmphasisClose = { "</i></b>", "</b>", "</i>" };

        /// <summary>
        /// Text with every '&lt;' and '&gt;' made literal for UI Toolkit rich text: each is wrapped in
        /// &lt;noparse&gt;, so no tag can start or end inside the message's own words.
        /// </summary>
        public static string Escape(string text)
        {
            if (string.IsNullOrEmpty(text)) return string.Empty;
            if (text.IndexOf('<') < 0 && text.IndexOf('>') < 0) return text;
            var sb = new StringBuilder(text.Length + 32);
            foreach (var c in text)
            {
                if (c == '<' || c == '>') sb.Append("<noparse>").Append(c).Append("</noparse>");
                else sb.Append(c);
            }
            return sb.ToString();
        }

        /// <summary>The whole reply as one rich-text string: parts apart by a blank line, the items of one list one per line.</summary>
        public static string ToRichText(string markdown)
        {
            var sb = new StringBuilder();
            ChatBlock previous = null;
            foreach (var block in Parse(markdown))
            {
                if (previous != null)
                    sb.Append(block.StartsGroupAfter(previous) ? "\n\n" : "\n");
                if (block.Kind == ChatBlockKind.ListItem)
                    sb.Append(new string(' ', 3 * block.Depth)).Append(block.Marker).Append(' ');
                sb.Append(block.RichText);
                previous = block;
            }
            return sb.ToString();
        }

        /// <summary>The reply as blocks, for one label each (a list item: its marker and its text side by side).</summary>
        public static IReadOnlyList<ChatBlock> Parse(string markdown)
        {
            var lines = (markdown ?? string.Empty).Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
            var raw = new List<RawBlock>();
            RawBlock para = null;
            RawList list = null;
            RawItem lastItem = null, lastSub = null;
            var blank = false;

            void EndList()
            {
                list = null;
                lastItem = null;
                lastSub = null;
            }

            for (var i = 0; i < lines.Length; i++)
            {
                var line = lines[i];
                var fence = Fence.Match(line);
                if (fence.Success)
                {
                    para = null;
                    EndList();
                    var indent = fence.Groups[1].Value.Length;
                    var mark = fence.Groups[2].Value;
                    var close = new Regex($@"^\s*{Regex.Escape(mark[0].ToString())}{{{mark.Length},}}\s*$");
                    var body = new List<string>();
                    for (i++; i < lines.Length; i++)
                    {
                        var next = lines[i];
                        if (close.IsMatch(next)) break;
                        // A fence indented under a list item: its lines lose the same indent.
                        body.Add(next.Substring(Math.Min(indent, LeadingSpace.Match(next).Length)));
                    }
                    // An unclosed fence runs to the end of the reply.
                    raw.Add(new RawBlock { Kind = ChatBlockKind.Code, Lines = body });
                    blank = false;
                    continue;
                }
                if (line.Trim().Length == 0)
                {
                    para = null;
                    blank = true;
                    continue;
                }
                var heading = Heading.Match(line);
                if (heading.Success)
                {
                    para = null;
                    EndList();
                    raw.Add(new RawBlock { Kind = ChatBlockKind.Heading, Lines = new List<string> { heading.Groups[2].Value } });
                    blank = false;
                    continue;
                }
                var item = Item.Match(line);
                if (item.Success)
                {
                    para = null;
                    var marker = item.Groups[2].Value;
                    var ordered = char.IsDigit(marker[0]);
                    var start = ordered ? ParseStart(marker) : 1;
                    var entry = new RawItem { Lines = new List<string> { item.Groups[3].Value } };
                    if (list != null && lastItem != null && IndentOf(item.Groups[1].Value) >= 2)
                    {
                        // One nested level: deeper items join the same sub-list.
                        if (lastItem.Sub == null || lastItem.Sub.Ordered != ordered)
                            lastItem.Sub = new RawList { Ordered = ordered, Start = start };
                        lastItem.Sub.Items.Add(entry);
                        lastSub = entry;
                    }
                    else
                    {
                        if (list == null || list.Ordered != ordered)
                        {
                            list = new RawList { Ordered = ordered, Start = start };
                            raw.Add(new RawBlock { Kind = ChatBlockKind.ListItem, List = list });
                        }
                        list.Items.Add(entry);
                        lastItem = entry;
                        lastSub = null;
                    }
                    blank = false;
                    continue;
                }
                // A plain line right under a list item, or indented under it after a blank line, continues that item.
                if (lastItem != null && (!blank || IndentOf(LeadingSpace.Match(line).Value) >= 2))
                {
                    var target = lastSub ?? lastItem;
                    if (blank) target.Lines.Add(string.Empty);
                    target.Lines.Add(line.Trim());
                    blank = false;
                    continue;
                }
                EndList();
                if (para == null)
                {
                    para = new RawBlock { Kind = ChatBlockKind.Paragraph, Lines = new List<string>() };
                    raw.Add(para);
                }
                para.Lines.Add(line.Trim());
                blank = false;
            }

            var blocks = new List<ChatBlock>();
            for (var group = 0; group < raw.Count; group++)
            {
                var b = raw[group];
                switch (b.Kind)
                {
                    case ChatBlockKind.Paragraph:
                        blocks.Add(new ChatBlock(ChatBlockKind.Paragraph, InlineLines(b.Lines), PlainLines(b.Lines), group: group));
                        break;
                    case ChatBlockKind.Heading:
                        // A heading is a bold line; its own ** would only double the bold.
                        blocks.Add(new ChatBlock(ChatBlockKind.Heading, "<b>" + Inline(b.Lines[0]) + "</b>", b.Lines[0], group: group));
                        break;
                    case ChatBlockKind.Code:
                        var code = string.Join("\n", b.Lines);
                        blocks.Add(new ChatBlock(ChatBlockKind.Code, Escape(code), code, group: group));
                        break;
                    default:
                        AddList(blocks, b.List, 0, group);
                        break;
                }
            }
            return blocks;
        }

        private static void AddList(List<ChatBlock> blocks, RawList list, int depth, int group)
        {
            for (var n = 0; n < list.Items.Count; n++)
            {
                var item = list.Items[n];
                var marker = list.Ordered ? $"{list.Start + n}." : depth == 0 ? Bullet : NestedBullet;
                blocks.Add(new ChatBlock(ChatBlockKind.ListItem, InlineLines(item.Lines), PlainLines(item.Lines), depth, marker, group));
                if (item.Sub != null) AddList(blocks, item.Sub, depth + 1, group);
            }
        }

        private static int ParseStart(string marker)
        {
            var digits = new string(marker.TakeWhile(char.IsDigit).ToArray());
            return int.TryParse(digits, out var value) ? value : 1;
        }

        private static int IndentOf(string whitespace) => whitespace.Replace("\t", "    ").Length;

        // Lines joined with line breaks; an empty line (a blank inside a list item) becomes a second break.
        private static string InlineLines(IEnumerable<string> lines) => string.Join("\n", lines.Select(Inline));

        private static string PlainLines(IEnumerable<string> lines) => string.Join("\n", lines);

        /// <summary>One line of Markdown as rich text: `code`, then ***, ** and * emphasis; the rest escaped.</summary>
        public static string Inline(string text)
        {
            if (string.IsNullOrEmpty(text)) return string.Empty;
            var sb = new StringBuilder();
            var at = 0;
            foreach (Match m in CodeSpan.Matches(text))
            {
                sb.Append(Emphasize(text.Substring(at, m.Index - at)));
                sb.Append(CodeOpen).Append(Escape(m.Groups[1].Value)).Append(CodeClose);
                at = m.Index + m.Length;
            }
            sb.Append(Emphasize(text.Substring(at)));
            return sb.ToString();
        }

        private static string Emphasize(string text)
        {
            if (string.IsNullOrEmpty(text)) return string.Empty;
            Match best = null;
            var kind = -1;
            for (var k = 0; k < Emphasis.Length; k++)
            {
                var m = Emphasis[k].Match(text);
                // The earliest match wins; on a tie the longer marker (listed first) does.
                if (m.Success && (best == null || m.Index < best.Index))
                {
                    best = m;
                    kind = k;
                }
            }
            if (best == null) return Escape(text);
            return Escape(text.Substring(0, best.Index))
                + EmphasisOpen[kind] + Emphasize(best.Groups[1].Value) + EmphasisClose[kind]
                + Emphasize(text.Substring(best.Index + best.Length));
        }

        private sealed class RawBlock
        {
            public ChatBlockKind Kind;
            public List<string> Lines;
            public RawList List;
        }

        private sealed class RawList
        {
            public bool Ordered;
            public int Start;
            public readonly List<RawItem> Items = new List<RawItem>();
        }

        private sealed class RawItem
        {
            public List<string> Lines;
            public RawList Sub;
        }
    }
}
