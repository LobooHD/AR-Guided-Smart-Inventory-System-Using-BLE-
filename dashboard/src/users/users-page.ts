// People: a board with one column per kind of account, always Workers → Technicians → Admins.
// Each card shows who the person is, how to reach them, and every tool they have out right now.
// Admins never appear for an employee: the column isn't drawn and firestore.rules don't hand over
// the profiles.
import type { LiveData } from "../app/live-data";
import { askConfirm } from "../app/confirm-dialog";
import { emptyState, errorState, keepFocus, loadingState, pageHeader, type Tone } from "../app/ui";
import { hasUnsavedText } from "../app/unsaved";
import { fold, isInUse, searchWords } from "../equipment/equipment-status";
import { el } from "../lib/dom";
import { plural } from "../lib/format";
import type { Equipment } from "../lib/types";
import { createPhoneForm, type PhoneForm } from "./phone-form";
import { userCard } from "./user-card";
import { groupByColumn, type ColumnId, type UserRow } from "./user-mapper";
import type { UsersRepo } from "./users-repo";

export interface UsersPage {
  element: HTMLElement;
  update(): void;
  search(text: string): void;
  destroy(): void;
}

const COLUMN_TONE: Record<ColumnId, Tone> = { employee: "blue", technician: "violet", admin: "amber" };

/** How long "phone number saved" stays before it clears itself. */
const SAVED_SHOWN_MS = 8000;

export function createUsersPage(ctx: {
  live: LiveData;
  repo: UsersRepo;
  openTool(id: string): void;
  clearSearch(): void;
}): UsersPage {
  const me = ctx.live.me;
  const isAdmin = me.role === "admin";
  let text = "";
  // The open phone form, kept across live redraws so typing isn't lost.
  let phoneForm: PhoneForm | null = null;
  let savedTimer: number | undefined;

  const board = el("div", { class: "board" });
  const summary = el("p", { class: "muted", role: "status" });
  const saved = el("p", { class: "notice", role: "status" });
  const element = el("div", { class: "page-users" }, pageHeader("People", "See who has which tool, and how to reach them.", summary), saved, board);

  /** Says what happened to a phone number in the line under the heading, for a while. */
  function announce(message: string): void {
    window.clearTimeout(savedTimer);
    saved.textContent = message;
    if (message) savedTimer = window.setTimeout(() => (saved.textContent = ""), SAVED_SHOWN_MS);
  }

  function closePhoneForm(uid: string, message: string | null): void {
    // A save can finish after another person's form was opened: say so, and leave that form alone.
    if (phoneForm?.uid !== uid) {
      if (message) announce(message);
      return;
    }
    phoneForm = null;
    announce(message ?? "");
    render();
    board.querySelector<HTMLElement>(`[data-focus-key="edit-${CSS.escape(uid)}"]`)?.focus();
  }

  async function openPhoneForm(user: UserRow): Promise<void> {
    // Another person's form with a changed number in it is not swapped out without asking. One that
    // is saving is left to finish; what happened to it is announced.
    if (phoneForm && !phoneForm.isSaving() && hasUnsavedText(phoneForm.element)) {
      const drop = await askConfirm({ title: "Drop this change?", text: "The phone number you were typing hasn't been saved.", confirmLabel: "Drop it", cancelLabel: "Keep editing" });
      if (!drop) return;
    }
    phoneForm = createPhoneForm(user, { save: (phone) => ctx.repo.setPhone(user.uid, phone), close: (message) => closePhoneForm(user.uid, message), failed: announce });
    render();
    phoneForm.input.focus();
  }

  /** Tools each person has out right now, from the live tool list. */
  function toolsByHolder(items: readonly Equipment[]): Map<string, Equipment[]> {
    const map = new Map<string, Equipment[]>();
    for (const item of items) {
      if (!isInUse(item) || !item.holderUid) continue;
      map.set(item.holderUid, [...(map.get(item.holderUid) ?? []), item]);
    }
    return map;
  }

  const matches = (user: UserRow, tools: Equipment[], words: string[]) =>
    words.length === 0 || words.every((w) => fold([user.displayName, user.email, user.employeeId, user.phone, ...tools.flatMap((t) => [t.name, t.id])].join(" ")).includes(w));

  function render(): void {
    const users = ctx.live.users();
    const error = ctx.live.usersError();
    if (error && !users) {
      summary.textContent = "";
      board.replaceChildren(errorState("the list of people", error, () => ctx.live.retry()));
      return;
    }
    if (!users) {
      board.replaceChildren(loadingState("Loading people"));
      return;
    }
    const items = ctx.live.equipment();
    const byHolder = items ? toolsByHolder(items) : null;
    const toolsOf = (uid: string) => (byHolder ? byHolder.get(uid) ?? [] : null);
    const words = searchWords(text);
    const using = users.filter((u) => (toolsOf(u.uid) ?? []).length > 0).length;
    summary.textContent = plural(users.length, "person", "people") + (using > 0 ? `, ${using} with tools out` : "");

    let shownTotal = 0;
    const columnEls = groupByColumn(users, me.role).map((column) => {
      const rows = column.rows.filter((u) => matches(u, toolsOf(u.uid) ?? [], words));
      shownTotal += rows.length;
      const busy = rows.filter((u) => (toolsOf(u.uid) ?? []).length > 0).length;
      return el(
        "section",
        { class: `board-column tone-${COLUMN_TONE[column.id]}`, "aria-labelledby": `col-${column.id}` },
        el(
          "header",
          { class: "board-column-head" },
          el("span", { class: "dot", "aria-hidden": "true" }),
          el("h2", { id: `col-${column.id}` }, column.title),
          el("span", { class: "count-pill" }, String(rows.length)),
          busy > 0 ? el("p", { class: "muted board-blurb" }, `${busy} ${busy === 1 ? "has" : "have"} tools out`) : null,
        ),
        el(
          "div",
          { class: "board-cards" },
          ...(rows.length > 0
            ? rows.map((u) =>
                userCard(u, {
                  live: ctx.live,
                  isMe: u.uid === me.uid,
                  tools: toolsOf(u.uid),
                  phoneForm: phoneForm?.uid === u.uid ? phoneForm.element : null,
                  onEditPhone: isAdmin ? () => void openPhoneForm(u) : undefined,
                  openTool: ctx.openTool,
                }),
              )
            : [el("p", { class: "muted board-empty" }, words.length ? "No matches here." : "Nobody here yet.")]),
        ),
      );
    });

    if (words.length > 0 && shownTotal === 0) {
      const clear = el("button", { type: "button" }, "Clear search");
      clear.addEventListener("click", () => ctx.clearSearch());
      board.replaceChildren(emptyState("search", `No people match “${text.trim()}”`, "Check the spelling, or clear the search.", clear));
      return;
    }
    // Live updates redraw the board: keep focus where it was, and the caret in the phone field.
    const field = phoneForm?.input;
    const typing = field !== undefined && document.activeElement === field;
    const caret = typing ? { start: field.selectionStart ?? field.value.length, end: field.selectionEnd ?? field.value.length } : null;
    keepFocus(board, () => board.replaceChildren(...columnEls));
    if (field && caret) {
      field.focus({ preventScroll: true });
      field.setSelectionRange(caret.start, caret.end);
    }
  }

  render();

  return {
    element,
    update: render,
    search(next) {
      text = next;
      render();
    },
    destroy: () => window.clearTimeout(savedTimer),
  };
}
