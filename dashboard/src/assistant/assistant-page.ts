// The assistant page, laid out like a desktop chat app: your chats on the left, the open chat in a
// centred column, the question box at the bottom, and "Your assistant" (how it talks to you and what
// it remembers, ADR 0011) in a panel that slides in. It states tool facts only from the inventory;
// the AR view on the phone does the exact finding. All decisions live in chat-model.ts.
import { errorState, loadingState } from "../app/ui";
import { Cleanup, el } from "../lib/dom";
import { friendlyError } from "../lib/errors";
import { icon } from "../lib/icons";
import type { UserProfile } from "../lib/types";
import {
  DEFAULT_PROFILE, availability, questionProblem, type AssistantProfile, type AssistantStatus, type ChatMessage, type LiveStep,
} from "./assistant-model";
import type { AssistantRepo } from "./assistant-repo";
import { NEW_CHAT_TITLE, conversations, greetingFor, makeTitle, placeholderFor, suggestionsFor, type ConversationDoc } from "./chat-model";
import { createChatLayout } from "./chat-layout";
import { createChatThread } from "./chat-thread";
import { createComposer } from "./composer";
import { createSidebar } from "./conversation-sidebar";
import { parseMarkdown, toPlainText } from "./markdown";
import { createMemoryPanel } from "./memory-panel";
import { createSideDrawer } from "./side-drawer";

export interface AssistantPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

const ACTIVE_KEY = "assistant.activeChat";

function remembered(): string | null {
  try {
    return sessionStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function createAssistantPage(ctx: { me: UserProfile; repo: AssistantRepo; now?: () => number }): AssistantPage {
  const cleanup = new Cleanup();
  const now = ctx.now ?? Date.now;
  const uid = ctx.me.uid;
  let status: AssistantStatus | null = null;
  let statusLoaded = false;
  let messages: ChatMessage[] | null = null;
  let docs: ConversationDoc[] = [];
  let chatError: unknown = null;
  let live: LiveStep | null = null;
  let profile: AssistantProfile = DEFAULT_PROFILE;
  let activeId: string | null = remembered();
  let sending = false;
  /** Chats started on this page whose first write may not be back yet. */
  const starting = new Set<string>();
  /** Message ids already on the page; null until the first load, which shows everything at once. */
  let known: Set<string> | null = null;
  /** Replies that arrived while their chat was open and the page visible: these are revealed. */
  const fresh = new Set<string>();
  const unread = new Set<string>();
  const drafts = new Map<string, string>();

  // ---------- pieces ----------
  const sidebar = createSidebar({
    select: (id) => open(id),
    newChat: () => open(null),
    rename: (id, title) => ctx.repo.renameConversation(uid, id, title),
    remove: (id) => {
      if (id === activeId) open(null);
      return ctx.repo.deleteConversation(uid, id);
    },
  });
  const composer = createComposer({ onSend: (text) => send(text, activeId) });
  const thread = createChatThread({ onJump: () => composer.focus() });
  cleanup.add(() => thread.destroy());
  const memory = createMemoryPanel({
    me: ctx.me,
    repo: ctx.repo,
    onProfile: (next) => {
      const changed = next.assistantName !== profile.assistantName || next.callMe !== profile.callMe;
      profile = next;
      if (changed) render();
    },
  });
  cleanup.add(() => memory.destroy());
  const drawer = createSideDrawer("Your assistant", memory.element);
  cleanup.add(() => drawer.destroy());

  const layout = createChatLayout(
    { sidebar: sidebar.element, scroller: thread.scroller, composer: composer.element, jump: thread.jump },
    { newChat: () => open(null), openSettings: (opener) => drawer.open(opener) },
  );
  cleanup.add(() => layout.destroy());
  const announcer = el("div", { class: "visually-hidden", "aria-live": "polite" });

  // ---------- actions ----------
  function open(id: string | null): void {
    if (id === activeId) return layout.chatPicked();
    drafts.set(activeId ?? "", composer.text());
    activeId = id;
    try {
      if (id) sessionStorage.setItem(ACTIVE_KEY, id);
      else sessionStorage.removeItem(ACTIVE_KEY);
    } catch {
      // Without storage the page just opens a new chat next time.
    }
    if (id) unread.delete(id);
    thread.pin();
    composer.setText(drafts.get(id ?? "") ?? "");
    composer.showError(null);
    layout.chatPicked();
    render();
    composer.focus();
  }

  function send(text: string, conversationId: string | null): void {
    if (sending || text.trim() === "") return;
    const wrong = questionProblem(text);
    composer.showError(wrong);
    if (wrong) return;
    sending = true;
    composer.setSending(true);
    // Typed in the box (not a suggestion or Retry): cleared at once, like a chat app, and put back if it doesn't go.
    const typed = composer.text().trim() === text;
    if (typed) composer.setText("");
    let id = conversationId;
    let write: Promise<void>;
    if (id === null) {
      id = ctx.repo.newConversationId(uid);
      starting.add(id);
      write = ctx.repo.startConversation(uid, id, makeTitle(text), text);
      open(id);
      drafts.delete("");
    } else {
      write = ctx.repo.ask(uid, id, text);
    }
    const sentFrom = id;
    drafts.delete(sentFrom);
    thread.pin();
    write
      .catch((error: unknown) => {
        // A new chat that failed is gone again, so its question goes back to the new chat's box.
        if (activeId !== sentFrom && !starting.has(sentFrom)) return;
        if (typed && composer.text() === "") composer.setText(text);
        composer.showError(`Not sent. ${friendlyError(error)}`);
      })
      .finally(() => {
        sending = false;
        starting.delete(sentFrom);
        composer.setSending(false);
        render();
      });
    render();
  }

  // ---------- drawing ----------
  function welcome(): HTMLElement {
    return el(
      "div",
      { class: "chat-welcome" },
      el("span", { class: "welcome-mark", "aria-hidden": "true" }, icon("sparkle", "icon")),
      el("p", { class: "welcome-title", dir: "auto" }, greetingFor(profile.callMe, ctx.me.displayName, new Date(now()))),
    );
  }

  function render(): void {
    const list = conversations(docs, messages ?? []);
    const active = activeId === null ? null : (list.find((c) => c.id === activeId) ?? null);
    // A chat that is gone (deleted elsewhere, or remembered from before) opens a new chat instead.
    if (activeId !== null && !active && messages !== null && !starting.has(activeId)) activeId = null;
    sidebar.render(list, activeId, unread, new Date(now()));
    layout.title.textContent = active?.title ?? (activeId === null ? NEW_CHAT_TITLE : "");
    const isNew = activeId === null && !chatError && messages !== null;
    layout.main.classList.toggle("is-new", isNew);
    composer.setPlaceholder(placeholderFor(activeId === null, profile.assistantName, navigator.onLine));
    layout.newChat.hidden = activeId === null;
    layout.chips.hidden = !isNew;

    if (chatError) return thread.show([errorState("your chats", chatError)]);
    if (messages === null) return thread.show([loadingState("Loading your chats…")]);
    if (isNew) {
      thread.show([welcome()]);
      if (layout.chips.childElementCount === 0) {
        layout.chips.replaceChildren(
          ...suggestionsFor(ctx.me.role).map((q) => {
            const chip = el("button", { type: "button", class: "chat-chip" }, q);
            chip.addEventListener("click", () => send(q, null));
            return chip;
          }),
        );
      }
      return;
    }
    if (active && active.messages.length === 0) {
      return thread.show([el("p", { class: "chat-note" }, "Older messages in this chat can't be shown.")]);
    }
    if (!active) return thread.show([]);
    thread.showChat(active, { name: profile.assistantName, live, nowMs: now(), takeFresh: (id) => fresh.delete(id), send });
  }

  function renderStatus(): void {
    // The model's name is never shown: it means nothing to the people asking.
    composer.setStatus(statusLoaded ? availability(status, now()) : null);
  }

  function onMessages(next: ChatMessage[]): void {
    if (known) {
      for (const m of next) {
        if (m.role !== "assistant" || known.has(m.id)) continue;
        if (m.conversationId !== activeId) {
          unread.add(m.conversationId);
          continue;
        }
        // In a tab in the background it is simply there when the person comes back.
        if (document.visibilityState === "visible") fresh.add(m.id);
        announcer.textContent = `${profile.assistantName}: ${toPlainText(parseMarkdown(m.text))}`;
      }
    }
    known = new Set(next.map((m) => m.id));
    messages = next;
    chatError = null;
    render();
  }

  // ---------- data ----------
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
    ctx.repo.watchChat(uid, onMessages, (error) => {
      chatError = error;
      render();
    }),
  );
  // Without the chat documents the list still works from the messages, with titles made from them.
  cleanup.add(
    ctx.repo.watchConversations(
      uid,
      (next) => {
        docs = next;
        render();
      },
      () => undefined,
    ),
  );
  cleanup.add(
    ctx.repo.watchLive(
      uid,
      (next) => {
        live = next;
        render();
      },
      () => undefined,
    ),
  );
  // A heartbeat, a step or a waiting question goes stale without any new data, so look again now and then.
  const timer = setInterval(() => {
    renderStatus();
    render();
  }, 15_000);
  cleanup.add(() => clearInterval(timer));

  // Offline, a question waits in the box's queue and goes when the connection is back: the hint says so.
  const onConnection = () => render();
  window.addEventListener("online", onConnection);
  window.addEventListener("offline", onConnection);
  cleanup.add(() => {
    window.removeEventListener("online", onConnection);
    window.removeEventListener("offline", onConnection);
  });

  renderStatus();
  render();

  const element = el("div", { class: "page-assistant" }, el("h1", { class: "visually-hidden", tabindex: "-1" }, "Assistant"), layout.element, announcer, drawer.element);
  return { element, update: () => undefined, destroy: () => cleanup.run() };
}
