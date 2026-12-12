// How one message looks: the person's question in a soft bubble, the assistant's reply as prose with
// no bubble and Copy and Retry under it, a time line where the chat paused, and the typing dots
// under a question still waiting. The exact time of each message is its tooltip. A reply the person hasn't
// seen yet appears word by word (reveal.ts decides how fast, or not at all).
import { el } from "../lib/dom";
import { icon, type IconName } from "../lib/icons";
import type { ChatMessage } from "./assistant-model";
import { exactTime, textDirection, timeLineLabel, type WaitState } from "./chat-model";
import { parseMarkdown, toPlainText } from "./markdown";
import { buildMarkdown, type MarkdownBuilder } from "./markdown-view";
import { revealPlan, splitWords, wordsShown } from "./reveal";

/** A small icon button whose label shows as a tooltip; "Copy" ones say "Copied" for a moment. */
function actionButton(iconName: IconName, label: string, onClick: (button: HTMLButtonElement) => void): HTMLButtonElement {
  const button = el("button", { type: "button", class: "msg-action", "aria-label": label, "data-tip": label }, icon(iconName, "icon icon-sm"));
  button.addEventListener("click", () => onClick(button));
  return button;
}

export function copyButton(text: () => string, label = "Copy"): HTMLButtonElement {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return actionButton("copy", label, (button) => {
    const done = (word: string, iconName: IconName) => {
      button.replaceChildren(icon(iconName, "icon icon-sm"), el("span", { class: "msg-action-text" }, word));
      button.setAttribute("aria-label", word);
      clearTimeout(timer);
      timer = setTimeout(() => {
        button.replaceChildren(icon("copy", "icon icon-sm"));
        button.setAttribute("aria-label", label);
      }, 1500);
    };
    // Clipboard access needs a secure page; say so rather than pretend.
    if (!navigator.clipboard) return done("Couldn't copy", "close");
    navigator.clipboard.writeText(text()).then(() => done("Copied", "check"), () => done("Couldn't copy", "close"));
  });
}

const markdownToDom: MarkdownBuilder<Node> = {
  element: (tag, attrs, children) => el(tag, attrs, ...children),
  text: (value) => document.createTextNode(value),
  codeBlock: (lang, code) =>
    el(
      "div",
      { class: "md-code" },
      el("div", { class: "md-code-head", "data-reveal-skip": "" }, el("span", {}, lang || "code"), copyButton(() => code, "Copy code")),
      // Code reads left to right even inside an Arabic reply.
      el("pre", { dir: "ltr", tabindex: "0" }, el("code", {}, code)),
    ),
};

/** The centred line with the time, above a message after a pause or on a new day. */
export function timeLine(at: Date | null, now: Date): HTMLElement {
  return el("div", { class: "chat-sep" }, el("time", { datetime: (at ?? now).toISOString() }, timeLineLabel(at, now)));
}

export function userMessage(m: ChatMessage): HTMLElement {
  return el(
    "div",
    { class: "msg msg-user", title: exactTime(m.createdAt) },
    el("span", { class: "visually-hidden" }, "You said:"),
    el("div", { class: "msg-bubble", dir: "auto" }, m.text),
    el("div", { class: "msg-actions" }, copyButton(() => m.text)),
  );
}

export interface ReplyView {
  element: HTMLElement;
  /** Stops a reveal still running and shows the whole reply. */
  finish(): void;
}

export function replyMessage(
  m: ChatMessage,
  options: { name: string; fresh: boolean; reducedMotion: boolean; onRetry: (() => void) | null; onProgress: () => void },
): ReplyView {
  const blocks = parseMarkdown(m.text);
  const prose = el("div", { class: "msg-prose" }, ...buildMarkdown(blocks, markdownToDom));
  const actions = el(
    "div",
    { class: "msg-actions", dir: textDirection(m.text) },
    copyButton(() => toPlainText(blocks)),
    options.onRetry ? actionButton("retry", "Retry", options.onRetry) : null,
  );
  const element = el(
    "article",
    { class: "msg msg-assistant", "aria-label": `${options.name} replied`, title: exactTime(m.createdAt) },
    prose,
    actions,
  );
  const finish = reveal(prose, options, () => {
    element.classList.remove("is-revealing");
    element.removeAttribute("aria-busy");
  });
  if (finish) {
    element.classList.add("is-revealing");
    element.setAttribute("aria-busy", "true");
  }
  return { element, finish: () => finish?.() };
}

const BLOCKS = new Set(["P", "LI", "UL", "OL", "H3", "H4", "PRE"]);

/**
 * Shows the prose word by word: every text node starts empty and grows, and each block stays hidden
 * until its first word, so bullets and code boxes don't appear before their text. Returns null when
 * the reply shows at once, else a function that ends the reveal early.
 */
function reveal(root: HTMLElement, options: { fresh: boolean; reducedMotion: boolean; onProgress: () => void }, done: () => void): (() => void) | null {
  const parts: { node: Text; words: string[]; start: number; blocks: HTMLElement[] }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest("[data-reveal-skip]") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let total = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const node = n as Text;
    const blocks: HTMLElement[] = [];
    for (let p = node.parentElement; p && p !== root; p = p.parentElement) if (BLOCKS.has(p.tagName) || p.classList.contains("md-code")) blocks.push(p);
    const words = splitWords(node.data);
    parts.push({ node, words, start: total, blocks });
    total += words.length;
  }
  const plan = revealPlan(total, options);
  if (!plan) return null;
  for (const part of parts) {
    part.node.data = "";
    for (const b of part.blocks) b.hidden = true;
  }
  const show = (count: number) => {
    for (const part of parts) {
      const n = Math.max(0, Math.min(part.words.length, count - part.start));
      if (n === 0) continue;
      part.node.data = part.words.slice(0, n).join("");
      for (const b of part.blocks) {
        if (!b.hidden) continue;
        b.hidden = false;
        b.classList.add("md-in");
      }
    }
  };
  const started = performance.now();
  let frame = 0;
  let over = false;
  const end = () => {
    if (over) return;
    over = true;
    cancelAnimationFrame(frame);
    show(total);
    done();
    options.onProgress();
  };
  const tick = (at: number) => {
    const count = wordsShown(at - started, plan, total);
    if (count >= total) return end();
    show(count);
    options.onProgress();
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return end;
}

/** Under a question with no reply yet: three dots, and the assistant's step in plain words when it says one. */
export function waitingLine(state: WaitState, name: string, onRetry: () => void): HTMLElement {
  if (state.kind === "expired") {
    const retry = el("button", { type: "button", class: "msg-retry" }, icon("retry", "icon icon-sm"), "Ask again");
    retry.addEventListener("click", onRetry);
    return el("div", { class: "msg-waiting is-expired", title: `${name} didn't answer within 10 minutes.` }, el("p", {}, "No reply yet."), retry);
  }
  const dots = el("span", { class: "typing-dots", "aria-hidden": "true" }, el("span", {}), el("span", {}), el("span", {}));
  const words = state.kind === "step" ? el("span", { class: "shimmer", dir: "auto" }, state.text.replace(/(\.{3}|…)?\s*$/, "…")) : el("span", { class: "visually-hidden" }, `${name} is writing…`);
  return el("div", { class: "msg-waiting", role: "status" }, dots, words);
}
