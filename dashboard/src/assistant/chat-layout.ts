// The frame of the chat page: the chat list on the left (beside the chat on wide windows, sliding
// over it on narrower ones), and the open chat with its header, messages, question box and
// suggestions. It only arranges the pieces the page hands it.
import { Cleanup, el } from "../lib/dom";
import { icon } from "../lib/icons";

/** Below this width the chat list slides over the chat instead of sitting beside it. */
const NARROW = "(max-width: 1099px)";

export interface ChatLayout {
  element: HTMLElement;
  main: HTMLElement;
  title: HTMLElement;
  /** The header's "New chat", shown while a chat is open. */
  newChat: HTMLButtonElement;
  chips: HTMLElement;
  /** After picking a chat on a narrow window, the list gets out of the way. */
  chatPicked(): void;
  destroy(): void;
}

export function createChatLayout(
  parts: { sidebar: HTMLElement; scroller: HTMLElement; composer: HTMLElement; jump: HTMLElement },
  actions: { newChat: () => void; openSettings: (opener: HTMLElement) => void },
): ChatLayout {
  const cleanup = new Cleanup();
  const narrow = window.matchMedia(NARROW);
  let open = !narrow.matches;
  const title = el("h2", { class: "chat-title", dir: "auto" });
  const toggle = el("button", { type: "button", class: "chat-icon-button", "aria-controls": "assistant-chats" }, icon("sidebar", "icon icon-sm"));
  const newChat = el("button", { type: "button", class: "chat-icon-button", "aria-label": "New chat", "data-tip": "New chat" }, icon("plus", "icon icon-sm"));
  const settings = el("button", { type: "button", class: "chat-header-button" }, icon("sliders", "icon icon-sm"), "Your assistant");
  const chips = el("div", { class: "chat-suggestions" });
  const sidebar = el("aside", { class: "chat-sidebar", id: "assistant-chats", "aria-label": "Chats" }, parts.sidebar);
  const backdrop = el("div", { class: "chat-sidebar-backdrop" });
  const main = el("section", { class: "chat-main", "aria-label": "Chat" }, el("header", { class: "chat-header" }, toggle, newChat, title, settings), parts.scroller, parts.composer, chips);
  const element = el("div", { class: "chat-app" }, sidebar, backdrop, main);
  // Sits just above the question box, whatever its height.
  parts.composer.prepend(parts.jump);

  function setOpen(next: boolean): void {
    open = next;
    element.classList.toggle("sidebar-open", next);
    toggle.setAttribute("aria-expanded", String(next));
    toggle.setAttribute("aria-label", next ? "Hide chats" : "Show chats");
    toggle.dataset.tip = next ? "Hide chats" : "Show chats";
    // Closed, the list is out of the tab order and hidden from screen readers.
    sidebar.inert = !next;
  }

  toggle.addEventListener("click", () => setOpen(!open));
  backdrop.addEventListener("click", () => setOpen(false));
  newChat.addEventListener("click", actions.newChat);
  settings.addEventListener("click", () => actions.openSettings(settings));
  element.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && narrow.matches && open) {
      setOpen(false);
      toggle.focus();
    }
  });
  const onWidth = () => setOpen(!narrow.matches);
  narrow.addEventListener("change", onWidth);
  cleanup.add(() => narrow.removeEventListener("change", onWidth));
  setOpen(open);

  return {
    element, main, title, newChat, chips,
    chatPicked: () => {
      if (narrow.matches) setOpen(false);
    },
    destroy: () => cleanup.run(),
  };
}
