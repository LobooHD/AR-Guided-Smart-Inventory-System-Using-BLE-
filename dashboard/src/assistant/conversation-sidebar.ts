// The list of chats beside the conversation: "New chat", the chats under day headings, the open
// one marked, and on each row Rename (in place) and Delete (asks first). Up and Down move between
// chats. Redraws keep focus and whatever is being typed in a rename.
import { keepFocus } from "../app/ui";
import { el } from "../lib/dom";
import { friendlyError } from "../lib/errors";
import { icon } from "../lib/icons";
import { ASSISTANT_LIMITS } from "./assistant-model";
import { groupByDay, titleProblem, type Conversation } from "./chat-model";

export interface SidebarActions {
  select(id: string): void;
  newChat(): void;
  rename(id: string, title: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface ChatSidebar {
  element: HTMLElement;
  render(list: readonly Conversation[], activeId: string | null, unread: ReadonlySet<string>, now: Date): void;
}

export function createSidebar(actions: SidebarActions): ChatSidebar {
  let editing: { id: string; input: HTMLInputElement } | null = null;
  let confirming: string | null = null;
  const removing = new Set<string>();
  // A redraw moves the rename box, which some browsers report as a blur; that must not save it.
  let redrawing = false;
  let last: { list: readonly Conversation[]; activeId: string | null; unread: ReadonlySet<string>; now: Date } = { list: [], activeId: null, unread: new Set(), now: new Date() };

  const newChat = el("button", { type: "button", class: "new-chat", "data-focus-key": "new" }, icon("plus", "icon icon-sm"), "New chat");
  newChat.addEventListener("click", () => actions.newChat());
  const problem = el("p", { class: "chat-nav-error", role: "alert" });
  problem.hidden = true;
  const nav = el("nav", { class: "chat-nav", "aria-label": "Your chats" });

  const showProblem = (text: string | null) => {
    problem.textContent = text ?? "";
    problem.hidden = text === null;
  };
  const again = () => render(last.list, last.activeId, last.unread, last.now);

  function startRename(c: Conversation): void {
    const input = el("input", { class: "chat-rename", value: c.title, maxlength: String(ASSISTANT_LIMITS.title), "aria-label": "Chat name", "data-focus-key": `rename-input-${c.id}`, dir: "auto" });
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      editing = null;
      const title = input.value.trim();
      if (save && title !== c.title) {
        const wrong = titleProblem(title);
        if (wrong) showProblem(wrong);
        else actions.rename(c.id, title).catch((error: unknown) => showProblem(`The chat was not renamed. ${friendlyError(error)}`));
      }
      again();
      nav.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(`open-${c.id}`)}"]`)?.focus();
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        finish(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    });
    input.addEventListener("blur", () => {
      if (!redrawing) finish(true);
    });
    editing = { id: c.id, input };
    confirming = null;
    showProblem(null);
    again();
    input.focus();
    input.select();
  }

  function row(c: Conversation, active: boolean, unread: boolean): HTMLElement {
    if (editing?.id === c.id) return el("li", { class: "chat-row is-editing" }, editing.input);
    if (confirming === c.id) {
      const yes = el("button", { type: "button", class: "chat-confirm-yes", "data-focus-key": `confirm-${c.id}` }, "Delete");
      const no = el("button", { type: "button", class: "chat-confirm-no", "data-focus-key": `cancel-${c.id}` }, "Cancel");
      yes.addEventListener("click", () => {
        confirming = null;
        removing.add(c.id);
        again();
        actions.remove(c.id).catch((error: unknown) => {
          removing.delete(c.id);
          showProblem(`The chat was not deleted. ${friendlyError(error)}`);
          again();
        });
      });
      no.addEventListener("click", () => {
        confirming = null;
        again();
        nav.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(`delete-${c.id}`)}"]`)?.focus();
      });
      const box = el("li", { class: "chat-row is-confirming", role: "group", "aria-label": `Delete ${c.title}?` }, el("span", { class: "chat-confirm-text" }, "Delete this chat?"), yes, no);
      box.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          no.click();
        }
      });
      return box;
    }
    const open = el(
      "button",
      { type: "button", class: "chat-link", "data-focus-key": `open-${c.id}`, ...(active ? { "aria-current": "page" } : {}) },
      el("span", { class: "chat-link-title", dir: "auto" }, c.title),
      unread ? el("span", { class: "chat-unread" }, el("span", { class: "visually-hidden" }, " (new reply)")) : null,
    );
    open.addEventListener("click", () => actions.select(c.id));
    const rename = el("button", { type: "button", class: "chat-row-action", "aria-label": `Rename ${c.title}`, title: "Rename", "data-focus-key": `rename-${c.id}` }, icon("pencil", "icon icon-sm"));
    rename.addEventListener("click", () => startRename(c));
    const remove = el("button", { type: "button", class: "chat-row-action", "aria-label": `Delete ${c.title}`, title: "Delete", "data-focus-key": `delete-${c.id}` }, icon("trash", "icon icon-sm"));
    remove.addEventListener("click", () => {
      confirming = c.id;
      editing = null;
      again();
      nav.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(`cancel-${c.id}`)}"]`)?.focus();
    });
    // The earlier chat has no document to hold a new name.
    return el("li", { class: `chat-row${active ? " is-active" : ""}` }, open, el("div", { class: "chat-row-actions" }, c.legacy ? null : rename, remove));
  }

  function render(list: readonly Conversation[], activeId: string | null, unread: ReadonlySet<string>, now: Date): void {
    last = { list, activeId, unread, now };
    const shown = list.filter((c) => !removing.has(c.id));
    redrawing = true;
    keepFocus(nav, () => {
      if (shown.length === 0) return void nav.replaceChildren(el("p", { class: "chat-nav-empty" }, "Your chats will appear here."));
      nav.replaceChildren(
        ...groupByDay(shown, now).map((g) =>
          el("section", { class: "chat-group" }, el("h3", { class: "chat-group-label" }, g.label), el("ul", {}, ...g.items.map((c) => row(c, c.id === activeId, unread.has(c.id))))),
        ),
      );
    });
    redrawing = false;
  }

  // Up and Down move between chats, as in a list.
  nav.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const links = [...nav.querySelectorAll<HTMLElement>(".chat-link")];
    const at = links.indexOf(document.activeElement as HTMLElement);
    if (at === -1) return;
    event.preventDefault();
    links[Math.max(0, Math.min(links.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
  });

  return { element: el("div", { class: "chat-sidebar-body" }, el("div", { class: "chat-sidebar-top" }, newChat), problem, nav), render };
}
