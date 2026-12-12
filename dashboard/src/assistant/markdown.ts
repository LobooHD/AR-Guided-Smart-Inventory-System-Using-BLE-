// The small part of Markdown the assistant writes: paragraphs, line breaks, **bold**, *italic*,
// `code`, fenced code blocks, bullet and numbered lists (one nested level) and # headings. It
// returns a tree of plain data, never HTML: markdown-view.ts turns it into elements whose text
// always goes in as text, so a reply can't inject markup. Anything else stays as written.

export type Inline =
  | { t: "text"; v: string }
  | { t: "strong"; c: Inline[] }
  | { t: "em"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "br" };

export interface ListItem {
  c: Inline[];
  sub: List | null;
}

export interface List {
  t: "list";
  ordered: boolean;
  /** The number of the first item, so a list split by a code block keeps counting. */
  start: number;
  items: ListItem[];
}

export type Block = { t: "p"; c: Inline[] } | { t: "h"; level: 1 | 2 | 3; c: Inline[] } | { t: "code"; lang: string; v: string } | List;

const FENCE = /^(\s*)(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const ITEM = /^([ \t]*)([-*+•]|\d{1,9}[.)])\s+(.*)$/;

const indentOf = (s: string) => s.replace(/\t/g, "    ").length;

// While parsing, items keep their raw lines; inline parsing happens once at the end.
interface RawItem { lines: string[]; sub: RawList | null }
interface RawList { ordered: boolean; start: number; items: RawItem[] }
type RawBlock = { t: "p"; lines: string[] } | { t: "h"; level: 1 | 2 | 3; text: string } | { t: "code"; lang: string; v: string } | { t: "list"; list: RawList };

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const raw: RawBlock[] = [];
  let para: string[] | null = null;
  let list: RawList | null = null;
  let lastItem: RawItem | null = null;
  let lastSub: RawItem | null = null;
  let blank = false;
  const endList = () => {
    list = null;
    lastItem = null;
    lastSub = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const fence = FENCE.exec(line);
    if (fence) {
      para = null;
      endList();
      const indent = fence[1]?.length ?? 0;
      const mark = fence[2] ?? "```";
      const close = new RegExp(`^\\s*\\${mark[0]}{${mark.length},}\\s*$`);
      const body: string[] = [];
      for (i++; i < lines.length; i++) {
        const next = lines[i] ?? "";
        if (close.test(next)) break;
        // A fence indented under a list item: its lines lose the same indent.
        body.push(next.slice(Math.min(indent, /^\s*/.exec(next)?.[0].length ?? 0)));
      }
      // An unclosed fence runs to the end of the reply.
      raw.push({ t: "code", lang: fence[3] ?? "", v: body.join("\n") });
      blank = false;
      continue;
    }
    if (line.trim() === "") {
      para = null;
      blank = true;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      para = null;
      endList();
      const hashes = heading[1]?.length ?? 1;
      raw.push({ t: "h", level: hashes === 1 ? 1 : hashes === 2 ? 2 : 3, text: heading[2] ?? "" });
      blank = false;
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      para = null;
      const marker = item[2] ?? "-";
      const ordered = /\d/.test(marker);
      const start = ordered ? Number.parseInt(marker, 10) : 1;
      const entry: RawItem = { lines: [item[3] ?? ""], sub: null };
      if (list && lastItem && indentOf(item[1] ?? "") >= 2) {
        // One nested level: deeper items join the same sub-list.
        const parent: RawItem = lastItem;
        if (!parent.sub || parent.sub.ordered !== ordered) parent.sub = { ordered, start, items: [] };
        parent.sub.items.push(entry);
        lastSub = entry;
      } else {
        const current: RawList | null = list;
        if (!current || current.ordered !== ordered) {
          const fresh: RawList = { ordered, start, items: [] };
          raw.push({ t: "list", list: fresh });
          list = fresh;
        }
        (list as RawList).items.push(entry);
        lastItem = entry;
        lastSub = null;
      }
      blank = false;
      continue;
    }
    // A plain line right under a list item, or indented under it after a blank line, continues that item.
    if (lastItem && (!blank || indentOf(/^\s*/.exec(line)?.[0] ?? "") >= 2)) {
      const target: RawItem = lastSub ?? lastItem;
      if (blank) target.lines.push("");
      target.lines.push(line.trim());
      blank = false;
      continue;
    }
    endList();
    if (!para) {
      para = [];
      raw.push({ t: "p", lines: para });
    }
    para.push(line.trim());
    blank = false;
  }
  return raw.map(finish);
}

function finish(b: RawBlock): Block {
  switch (b.t) {
    case "p":
      return { t: "p", c: inlineLines(b.lines) };
    case "h":
      return { t: "h", level: b.level, c: parseInline(b.text) };
    case "code":
      return b;
    case "list":
      return finishList(b.list);
  }
}

function finishList(l: RawList): List {
  return { t: "list", ordered: l.ordered, start: l.start, items: l.items.map((it) => ({ c: inlineLines(it.lines), sub: it.sub ? finishList(it.sub) : null })) };
}

/** Lines joined with line breaks; an empty line (a blank inside a list item) becomes a second break. */
function inlineLines(lines: readonly string[]): Inline[] {
  return lines.flatMap((line, i) => [...(i > 0 ? [{ t: "br" } as const] : []), ...parseInline(line)]);
}

const CODE_SPAN = /`([^`\n]+)`/g;
// Bold-italic, bold, italic. Openers can't be followed by a space and closers can't follow one,
// so "2 * 3 * 4" stays as written; italic stars can't touch a letter, so "a*b*c" does too.
const EMPHASIS: { re: RegExp; wrap: (c: Inline[]) => Inline }[] = [
  { re: /\*\*\*(?!\s)(.+?)(?<!\s)\*\*\*/, wrap: (c) => ({ t: "strong", c: [{ t: "em", c }] }) },
  { re: /\*\*(?!\s)(.+?)(?<!\s)\*\*/, wrap: (c) => ({ t: "strong", c }) },
  { re: /(?<![*\p{L}\p{N}])\*(?![\s*])(.+?)(?<![\s*])\*(?![*\p{L}\p{N}])/u, wrap: (c) => ({ t: "em", c }) },
];

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const m of text.matchAll(CODE_SPAN)) {
    out.push(...emphasis(text.slice(at, m.index)));
    out.push({ t: "code", v: m[1] ?? "" });
    at = m.index + m[0].length;
  }
  out.push(...emphasis(text.slice(at)));
  return out;
}

function emphasis(text: string): Inline[] {
  if (text === "") return [];
  let best: { index: number; length: number; inner: string; wrap: (c: Inline[]) => Inline } | null = null;
  for (const { re, wrap } of EMPHASIS) {
    const m = re.exec(text);
    // The earliest match wins; on a tie the longer marker (listed first) does.
    if (m && (!best || m.index < best.index)) best = { index: m.index, length: m[0].length, inner: m[1] ?? "", wrap };
  }
  if (!best) return [{ t: "text", v: text }];
  return [
    ...(best.index > 0 ? [{ t: "text", v: text.slice(0, best.index) } as const] : []),
    best.wrap(emphasis(best.inner)),
    ...emphasis(text.slice(best.index + best.length)),
  ];
}

/** The reply as plain text, for "Copy": the words and list markers, without the Markdown signs. */
export function toPlainText(blocks: readonly Block[]): string {
  return blocks.map((b) => (b.t === "code" ? b.v : b.t === "list" ? listText(b, "") : inlineText(b.c))).join("\n\n");
}

function listText(l: List, indent: string): string {
  return l.items
    .map((it, i) => {
      const head = `${indent}${l.ordered ? `${l.start + i}.` : "-"} ${inlineText(it.c).replace(/\n/g, `\n${indent}   `)}`;
      return it.sub ? `${head}\n${listText(it.sub, `${indent}   `)}` : head;
    })
    .join("\n");
}

function inlineText(c: readonly Inline[]): string {
  return c.map((n) => (n.t === "text" || n.t === "code" ? n.v : n.t === "br" ? "\n" : inlineText(n.c))).join("");
}
