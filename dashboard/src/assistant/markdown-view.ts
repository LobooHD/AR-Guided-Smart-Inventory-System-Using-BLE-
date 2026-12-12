// Turns parsed Markdown into nodes through a small builder: the page passes one that makes real
// elements with el() (text only ever as text nodes), the tests pass one that writes escaped text.
// The tags come from this file, never from the reply, so a reply can't create any other element.
import type { Block, Inline, List } from "./markdown";

export type MarkdownTag = "p" | "h3" | "h4" | "ul" | "ol" | "li" | "strong" | "em" | "code" | "br";

export interface MarkdownBuilder<N> {
  element(tag: MarkdownTag, attrs: Record<string, string>, children: N[]): N;
  text(value: string): N;
  /** A fenced code block, with its own copy button. */
  codeBlock(lang: string, code: string): N;
}

/** dir="auto" on every block, so an Arabic paragraph reads right to left inside an English reply. */
const BLOCK = { dir: "auto" };

export function buildMarkdown<N>(blocks: readonly Block[], b: MarkdownBuilder<N>): N[] {
  return blocks.map((block) => {
    switch (block.t) {
      case "p":
        return b.element("p", BLOCK, inline(block.c, b));
      case "h":
        return b.element(block.level === 3 ? "h4" : "h3", { ...BLOCK, class: `md-h md-h${block.level}` }, inline(block.c, b));
      case "code":
        return b.codeBlock(block.lang, block.v);
      case "list":
        return list(block, b);
    }
  });
}

function list<N>(l: List, b: MarkdownBuilder<N>): N {
  const attrs: Record<string, string> = l.ordered && l.start !== 1 ? { ...BLOCK, start: String(l.start) } : { ...BLOCK };
  return b.element(
    l.ordered ? "ol" : "ul",
    attrs,
    l.items.map((it) => b.element("li", {}, [...inline(it.c, b), ...(it.sub ? [list(it.sub, b)] : [])])),
  );
}

function inline<N>(nodes: readonly Inline[], b: MarkdownBuilder<N>): N[] {
  return nodes.map((n) => {
    switch (n.t) {
      case "text":
        return b.text(n.v);
      case "code":
        return b.element("code", {}, [b.text(n.v)]);
      case "br":
        return b.element("br", {}, []);
      case "strong":
      case "em":
        return b.element(n.t, {}, inline(n.c, b));
    }
  });
}
