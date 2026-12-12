import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown, toPlainText, type Block } from "./markdown";
import { buildMarkdown, type MarkdownBuilder } from "./markdown-view";

// A builder that writes what the page would build, with text escaped the way a text node keeps it
// inert. Anything the reply could smuggle in as markup shows up here as &lt;...&gt;.
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const html: MarkdownBuilder<string> = {
  element: (tag, attrs, children) => {
    const a = Object.entries(attrs).map(([k, v]) => ` ${k}="${escape(v)}"`).join("");
    return tag === "br" ? "<br>" : `<${tag}${a}>${children.join("")}</${tag}>`;
  },
  text: escape,
  codeBlock: (lang, code) => `<pre lang="${escape(lang)}">${escape(code)}</pre>`,
};
const render = (md: string) => buildMarkdown(parseMarkdown(md), html).join("").replace(/ dir="auto"/g, "");

describe("paragraphs and line breaks", () => {
  it("splits paragraphs on blank lines and keeps single line breaks", () => {
    expect(render("One\ntwo\n\n\nThree")).toBe("<p>One<br>two</p><p>Three</p>");
    expect(render("")).toBe("");
    expect(render("\r\nA\r\nB\r\n")).toBe("<p>A<br>B</p>");
  });
  it("marks every block dir=auto so Arabic reads right to left", () => {
    expect(buildMarkdown(parseMarkdown("مرحبا"), html).join("")).toBe('<p dir="auto">مرحبا</p>');
  });
});

describe("inline", () => {
  it("bold, italic, both, and code", () => {
    expect(render("a **b** *c* ***d*** `e`")).toBe("<p>a <strong>b</strong> <em>c</em> <strong><em>d</em></strong> <code>e</code></p>");
    expect(render("**bold with *italic* inside**")).toBe("<p><strong>bold with <em>italic</em> inside</strong></p>");
  });
  it("leaves stars that aren't emphasis as written", () => {
    expect(render("2 * 3 * 4")).toBe("<p>2 * 3 * 4</p>");
    expect(render("a*b*c and ** not bold **")).toBe("<p>a*b*c and ** not bold **</p>");
    expect(render("**unclosed")).toBe("<p>**unclosed</p>");
  });
  it("doesn't format inside code", () => {
    expect(parseInline("`**x**` **y**")).toEqual([{ t: "code", v: "**x**" }, { t: "text", v: " " }, { t: "strong", c: [{ t: "text", v: "y" }] }]);
  });
});

describe("headings", () => {
  it("# and ## become a section heading, ### and deeper a smaller one", () => {
    expect(render("# Big\n## Mid\n### Small\n#### Smaller")).toBe('<h3 class="md-h md-h1">Big</h3><h3 class="md-h md-h2">Mid</h3><h4 class="md-h md-h3">Small</h4><h4 class="md-h md-h3">Smaller</h4>');
    expect(render("### **Steps** ###")).toBe('<h4 class="md-h md-h3"><strong>Steps</strong></h4>');
    expect(render("#hashtag")).toBe("<p>#hashtag</p>");
  });
});

describe("lists", () => {
  it("bullets with -, * or +, right after a paragraph line", () => {
    expect(render("Tools:\n- Drill\n* Saw\n+ **Wrench**")).toBe("<p>Tools:</p><ul><li>Drill</li><li>Saw</li><li><strong>Wrench</strong></li></ul>");
  });
  it("numbered lists keep their first number and stay one list across blank lines", () => {
    expect(render("1. One\n\n2. Two")).toBe("<ol><li>One</li><li>Two</li></ol>");
    expect(render("3) Three\n4) Four")).toBe('<ol start="3"><li>Three</li><li>Four</li></ol>');
  });
  it("nests one level by indent, of either kind", () => {
    expect(render("- Drill\n  - battery\n  - case\n- Saw")).toBe("<ul><li>Drill<ul><li>battery</li><li>case</li></ul></li><li>Saw</li></ul>");
    expect(render("1. Check\n   - blade\n2. Log")).toBe("<ol><li>Check<ul><li>blade</li></ul></li><li>Log</li></ol>");
    expect(render("- a\n    - b\n        - c")).toBe("<ul><li>a<ul><li>b</li><li>c</li></ul></li></ul>");
  });
  it("a line under an item continues it; after a blank line only an indented one does", () => {
    expect(render("- Drill\nin bay 2")).toBe("<ul><li>Drill<br>in bay 2</li></ul>");
    expect(render("- Drill\n\n  in bay 2\n\nDone.")).toBe("<ul><li>Drill<br><br>in bay 2</li></ul><p>Done.</p>");
  });
  it("a switch between bullets and numbers starts a new list", () => {
    expect(render("- a\n1. b")).toBe("<ul><li>a</li></ul><ol><li>b</li></ol>");
  });
  it("a list split by a code block keeps counting", () => {
    expect(render("1. Open\n```\ncode\n```\n2. Close")).toBe('<ol><li>Open</li></ol><pre lang="">code</pre><ol start="2"><li>Close</li></ol>');
  });
});

describe("code blocks", () => {
  it("keep their text exactly, with the language", () => {
    expect(parseMarkdown("```ts\nconst a = 1;\n  **not bold**\n```")).toEqual([{ t: "code", lang: "ts", v: "const a = 1;\n  **not bold**" }]);
    expect(parseMarkdown("~~~\nx\n~~~")).toEqual([{ t: "code", lang: "", v: "x" }]);
  });
  it("an indented fence loses its indent, an unclosed one runs to the end, and a shorter fence doesn't close it", () => {
    expect(parseMarkdown("   ```\n   a\n     b\n   ```")).toEqual([{ t: "code", lang: "", v: "a\n  b" }]);
    expect(parseMarkdown("```\nopen")).toEqual([{ t: "code", lang: "", v: "open" }]);
    expect(parseMarkdown("````\n```\n````")).toEqual([{ t: "code", lang: "", v: "```" }]);
  });
});

describe("no HTML from a reply", () => {
  it("renders tags, handlers and links as text", () => {
    expect(render('<img src=x onerror="alert(1)">')).toBe("<p>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</p>");
    expect(render("**<script>alert(1)</script>**")).toBe("<p><strong>&lt;script&gt;alert(1)&lt;/script&gt;</strong></p>");
    expect(render("[click](javascript:alert(1))")).toBe("<p>[click](javascript:alert(1))</p>");
    expect(render("```html\n<b onclick=x>hi</b>\n```")).toBe('<pre lang="html">&lt;b onclick=x&gt;hi&lt;/b&gt;</pre>');
  });
  it("only ever builds the tags the renderer knows, with attributes from the renderer", () => {
    const tags = new Set<string>();
    const attrs = new Set<string>();
    const spy: MarkdownBuilder<string> = {
      element: (tag, a, c) => {
        tags.add(tag);
        for (const k of Object.keys(a)) attrs.add(k);
        return c.join("");
      },
      text: (v) => v,
      codeBlock: () => "",
    };
    buildMarkdown(parseMarkdown('# <h1>\n<div style="x">\n- <a href="y">\n3. `<iframe>`\n**<b>** *<i>*\n\n```\n<svg onload=1>\n```'), spy);
    expect([...tags].every((t) => ["p", "h3", "h4", "ul", "ol", "li", "strong", "em", "code", "br"].includes(t))).toBe(true);
    expect([...attrs].sort()).toEqual(["class", "dir", "start"]);
  });
  it("only uses a number of the reply as a list's start", () => {
    expect(render('1) a" onclick="x')).toBe('<ol><li>a&quot; onclick=&quot;x</li></ol>');
  });
});

describe("toPlainText", () => {
  it("drops the signs and keeps the words, list markers and code", () => {
    const blocks: Block[] = parseMarkdown("## Where\n**Drill** is in *bay 2*.\nCall me.\n\n3. One\n   - sub\n4. Two\n\n```\nx = 1\n```");
    expect(toPlainText(blocks)).toBe("Where\n\nDrill is in bay 2.\nCall me.\n\n3. One\n   - sub\n4. Two\n\nx = 1");
  });
});
