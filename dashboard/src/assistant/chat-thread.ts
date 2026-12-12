// The scrolling list of messages in the open chat. Messages already drawn are kept (so a reply that
// is still appearing isn't restarted by the next update), the view follows new messages only while
// the person is at the bottom, and a round "jump to latest" button shows when they have scrolled up.
import { el } from "../lib/dom";
import { icon } from "../lib/icons";
import type { LiveStep } from "./assistant-model";
import { questionFor, waitState, type Conversation } from "./chat-model";
import { replyMessage, userMessage, waitingLine, type ReplyView } from "./message-view";

/** How close to the bottom still counts as "at the bottom" for following new messages. */
const BOTTOM_SLACK = 64;

export interface ChatThread {
  scroller: HTMLElement;
  /** The "jump to latest" button; the page places it. */
  jump: HTMLButtonElement;
  /** One-off content instead of messages: loading, an error, the greeting, a note. */
  show(nodes: Node[]): void;
  showChat(
    c: Conversation,
    options: { name: string; live: LiveStep | null; nowMs: number; takeFresh: (id: string) => boolean; send: (text: string, conversationId: string) => void },
  ): void;
  /** Follow new messages from now on: after sending, or on opening a chat. */
  pin(): void;
  destroy(): void;
}

export function createChatThread(options: { onJump: () => void }): ChatThread {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const views = new Map<string, { key: string; node: HTMLElement; reply?: ReplyView }>();
  let atBottom = true;
  const column = el("div", { class: "chat-column" });
  const scroller = el("div", { class: "chat-scroll" }, column);
  const jump = el("button", { type: "button", class: "chat-jump", "aria-label": "Jump to the latest message" }, icon("arrowDown", "icon icon-sm"));
  jump.hidden = true;

  jump.addEventListener("click", () => {
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: reducedMotion.matches ? "auto" : "smooth" });
    options.onJump();
  });
  scroller.addEventListener("scroll", () => {
    atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < BOTTOM_SLACK;
    jump.hidden = atBottom;
  });

  function follow(): void {
    if (atBottom) scroller.scrollTop = scroller.scrollHeight;
  }

  function setColumn(nodes: Node[]): void {
    const same = nodes.length === column.childNodes.length && nodes.every((n, i) => column.childNodes[i] === n);
    if (!same) column.replaceChildren(...nodes);
    follow();
    jump.hidden = atBottom;
  }

  /** The node drawn for this key last time, or a new one. */
  function view(id: string, key: string, make: () => { node: HTMLElement; reply?: ReplyView }, used: Set<string>): HTMLElement {
    used.add(id);
    const cached = views.get(id);
    if (cached && cached.key === key) return cached.node;
    cached?.reply?.finish();
    const made = make();
    views.set(id, { key, ...made });
    return made.node;
  }

  function forget(keep: Set<string>): void {
    for (const [id, v] of views) {
      if (keep.has(id)) continue;
      v.reply?.finish();
      views.delete(id);
    }
  }

  return {
    scroller,
    jump,
    show(nodes) {
      forget(new Set());
      setColumn(nodes);
    },
    showChat(c, o) {
      const used = new Set<string>();
      const waiting = new Set(c.waiting.map((q) => q.id));
      const nodes = c.messages.flatMap((m) => {
        if (m.role === "user") {
          const node = view(m.id, `u|${m.text}|${m.createdAt?.getTime() ?? ""}`, () => ({ node: userMessage(m) }), used);
          if (!waiting.has(m.id)) return [node];
          const state = waitState(m, o.live, o.nowMs);
          const key = `w|${state.kind}|${state.kind === "step" ? state.text : ""}|${o.name}`;
          return [node, view(`wait-${m.id}`, key, () => ({ node: waitingLine(state, o.name, () => o.send(m.text, c.id)) }), used)];
        }
        const question = questionFor(m, c.messages);
        const make = () => {
          const reply = replyMessage(m, {
            name: o.name,
            fresh: o.takeFresh(m.id),
            reducedMotion: reducedMotion.matches,
            onRetry: question ? () => o.send(question.text, c.id) : null,
            onProgress: follow,
          });
          return { node: reply.element, reply };
        };
        return [view(m.id, `a|${m.text}|${m.createdAt?.getTime() ?? ""}|${o.name}`, make, used)];
      });
      forget(used);
      setColumn(nodes);
    },
    pin() {
      atBottom = true;
    },
    destroy: () => forget(new Set()),
  };
}
