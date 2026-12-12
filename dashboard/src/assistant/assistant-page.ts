// The assistant page: whether the AI on the PC is running, a private chat with it, and "Your
// assistant": how it talks to you and what it remembers (ADR 0011). It states tool facts only from
// the inventory (the place assigned to a tool, who has it, its checks); the AR view on the phone
// does the exact finding.
import { badge, emptyState, errorState, loadingState, pageHeader } from "../app/ui";
import { Cleanup, el } from "../lib/dom";
import { friendlyError } from "../lib/errors";
import { formatWhen } from "../lib/format";
import type { UserProfile } from "../lib/types";
import {
  ASSISTANT_LIMITS, DEFAULT_PROFILE, availability, availabilityLabel, liveStepFor, questionProblem, thread, unanswered,
  type AssistantStatus, type Availability, type ChatMessage, type LiveStep,
} from "./assistant-model";
import type { AssistantRepo } from "./assistant-repo";
import { createMemoryPanel } from "./memory-panel";

export interface AssistantPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

const TONE: Record<Availability, "green" | "amber" | "red" | "gray"> = { ready: "green", busy: "amber", degraded: "red", offline: "gray" };

export function createAssistantPage(ctx: { me: UserProfile; repo: AssistantRepo; now?: () => number }): AssistantPage {
  const cleanup = new Cleanup();
  const now = ctx.now ?? Date.now;
  let status: AssistantStatus | null = null;
  let statusLoaded = false;
  let messages: ChatMessage[] | null = null;
  let chatError: unknown = null;
  let sending = false;
  let live: LiveStep | null = null;
  let assistantName: string = DEFAULT_PROFILE.assistantName;

  const statusSlot = el("div", { class: "assistant-status", role: "status" });
  const list = el("div", { class: "chat-list", role: "log", "aria-live": "polite", "aria-label": "Conversation" });
  const input = el("textarea", { id: "assistant-question", rows: "2", maxlength: String(ASSISTANT_LIMITS.question), placeholder: "Where's the drill, and when was it last checked?" });
  const send = el("button", { type: "submit", class: "primary" }, "Ask");
  const problem = el("p", { class: "error small", role: "alert" });
  problem.hidden = true;
  const form = el(
    "form",
    { class: "chat-form", novalidate: "" },
    el("label", { for: "assistant-question", class: "visually-hidden" }, "Your question"),
    input,
    send,
  );

  function showProblem(text: string | null): void {
    problem.textContent = text ?? "";
    problem.hidden = text === null;
  }

  function renderStatus(): void {
    const state = statusLoaded ? availability(status, now()) : null;
    statusSlot.replaceChildren(
      state === null ? badge("Checking", "gray") : badge(availabilityLabel(state), TONE[state]),
      el(
        "span",
        { class: "muted small" },
        state === null
          ? ""
          : state === "offline"
            ? "The assistant runs on the workshop PC. Questions you ask now are answered if it starts within 10 minutes."
            : state === "degraded"
              ? "The assistant is running, but the model on the workshop PC is not answering. Questions get a “try again” reply until it is back."
              : `Running on the workshop PC${status?.model ? ` (${status.model})` : ""}.`,
      ),
    );
  }

  function renderChat(): void {
    if (chatError) {
      list.replaceChildren(errorState("your conversation", chatError));
      return;
    }
    if (messages === null) {
      list.replaceChildren(loadingState("Loading your conversation..."));
      return;
    }
    if (messages.length === 0) {
      list.replaceChildren(emptyState("search", "Ask anything about the tools", "Where a tool is kept, who has it, how its last checks went, or how to look after it. It remembers what you tell it. Use the AR view on the phone for the exact spot."));
      return;
    }
    const waiting = new Set(unanswered(messages).map((m) => m.id));
    // Follow new messages only when the person is already at the bottom, not while they read back.
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.replaceChildren(
      ...thread(messages).flatMap((m) => {
        const bubble = el(
          "div",
          { class: `chat-message chat-${m.role}` },
          el("p", { class: "chat-who" }, m.role === "user" ? "You" : assistantName, el("span", { class: "muted small" }, ` · ${formatWhen(m.createdAt)}`)),
          el("p", { class: "chat-text", dir: "auto" }, m.text),
        );
        if (!waiting.has(m.id)) return [bubble];
        const step = liveStepFor(m.id, live, now());
        return [bubble, el("p", { class: "chat-waiting muted small" }, step ? `${assistantName}: ${step}...` : `Waiting for ${assistantName}...`)];
      }),
    );
    if (atBottom || !rendered) list.scrollTop = list.scrollHeight;
    rendered = true;
  }
  let rendered = false;

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (sending) return;
    const text = input.value.trim();
    const wrong = questionProblem(text);
    showProblem(wrong);
    if (wrong) return;
    sending = true;
    send.disabled = true;
    ctx.repo
      .ask(ctx.me.uid, text)
      .then(() => {
        input.value = "";
      })
      .catch((error: unknown) => showProblem(`The question was not sent. ${friendlyError(error)}`))
      .finally(() => {
        sending = false;
        send.disabled = false;
        input.focus();
      });
  });
  // Enter sends; Shift+Enter makes a new line.
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  cleanup.add(
    ctx.repo.watchStatus(
      (next) => {
        status = next;
        statusLoaded = true;
        renderStatus();
      },
      () => {
        status = null;
        statusLoaded = true;
        renderStatus();
      },
    ),
  );
  cleanup.add(
    ctx.repo.watchChat(
      ctx.me.uid,
      (next) => {
        messages = next;
        chatError = null;
        renderChat();
      },
      (error) => {
        chatError = error;
        renderChat();
      },
    ),
  );
  cleanup.add(
    ctx.repo.watchLive(
      ctx.me.uid,
      (next) => {
        live = next;
        renderChat();
      },
      () => undefined,
    ),
  );
  const memory = createMemoryPanel({
    me: ctx.me,
    repo: ctx.repo,
    onName: (next) => {
      if (next === assistantName) return;
      assistantName = next;
      renderChat();
    },
  });
  cleanup.add(() => memory.destroy());

  // A heartbeat goes stale without any new data arriving, so look again now and then.
  const timer = setInterval(renderStatus, 15_000);
  cleanup.add(() => clearInterval(timer));

  renderStatus();
  renderChat();

  const element = el(
    "div",
    { class: "page-assistant" },
    pageHeader("Assistant", "Ask anything about the tools. It remembers you.", statusSlot),
    el(
      "div",
      { class: "assistant-layout" },
      el("section", { class: "panel chat-panel", "aria-label": "Chat with the assistant" }, list, form, problem, el("p", { class: "muted small" }, "Only you and the assistant can read this conversation.")),
      memory.element,
    ),
  );

  return { element, update: () => undefined, destroy: () => cleanup.run() };
}
