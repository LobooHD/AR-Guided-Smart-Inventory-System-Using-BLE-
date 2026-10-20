// User Management: a board with one column per kind of account, always Users (employees) →
// Technicians → Admins. Each card shows who the person is, how to reach them, and every tool they
// have out right now with a live timer for each borrowing session. Admins never appear for an
// employee: the column isn't drawn and firestore.rules don't hand over the profiles.
import type { LiveData } from "../app/live-data";
import { avatar, badge, chip, emptyState, errorState, keepFocus, loadingState, pageHeader, roleBadge, today, type Tone } from "../app/ui";
import { sessionSince, sessionTimer } from "../equipment/equipment-badges";
import { fold, isInUse, searchWords } from "../equipment/equipment-status";
import { el } from "../lib/dom";
import { friendlyError } from "../lib/errors";
import { icon } from "../lib/icons";
import { plural } from "../lib/format";
import type { Equipment } from "../lib/types";
import { PHONE_MAX, groupByColumn, normalizePhone, telHref, type ColumnId, type UserRow } from "./user-mapper";
import type { UsersRepo } from "./users-repo";

export interface UsersPage {
  element: HTMLElement;
  update(): void;
  search(text: string): void;
  destroy(): void;
}

const COLUMN_INFO: Record<ColumnId, { tone: Tone; blurb: string }> = {
  employee: { tone: "blue", blurb: "Employees and the equipment they're using" },
  technician: { tone: "violet", blurb: "Technicians and the equipment they have out" },
  admin: { tone: "amber", blurb: "Administrators" },
};

export function createUsersPage(ctx: {
  live: LiveData;
  repo: UsersRepo;
  openTool(id: string): void;
  clearSearch(): void;
}): UsersPage {
  const me = ctx.live.me;
  const isAdmin = me.role === "admin";
  let text = "";
  // The card whose phone form is open, kept across live redraws so typing isn't lost.
  let editing: { uid: string; draft: string; error: string; busy: boolean } | null = null;

  const board = el("div", { class: "board" });
  const summary = el("p", { class: "muted small", role: "status" });
  const element = el(
    "div",
    { class: "page-users" },
    pageHeader("User Management", `${today()} · who is using which equipment`, summary),
    board,
  );

  /** Tools each person has out right now, from the live equipment list. */
  function toolsByHolder(items: readonly Equipment[]): Map<string, Equipment[]> {
    const map = new Map<string, Equipment[]>();
    for (const item of items) {
      if (!isInUse(item) || !item.holderUid) continue;
      map.set(item.holderUid, [...(map.get(item.holderUid) ?? []), item]);
    }
    return map;
  }

  function sessionRow(item: Equipment): HTMLElement {
    const start = ctx.live.sessionStart(item);
    const open = el("button", { type: "button", class: "session-tool", dir: "auto", title: "Open in Equipment Management", "data-focus-key": `tool-${item.id}` }, item.name);
    open.addEventListener("click", () => ctx.openTool(item.id));
    return el(
      "li",
      { class: "session" },
      icon("tool", "icon icon-sm"),
      el("span", { class: "session-name" }, open, chip(item.id, "Equipment ID"), sessionSince(start)),
      sessionTimer(start),
    );
  }

  function callControl(user: UserRow): HTMLElement {
    const href = telHref(user.phone);
    if (href) {
      // A tel: link: the phone's dialer on a phone, the computer's calling app (Phone Link, Teams...) on a desktop.
      return el("a", { class: "icon-button call", href, "data-focus-key": `call-${user.uid}`, title: `Call ${user.displayName} on ${user.phone}`, "aria-label": `Call ${user.displayName} on ${user.phone}` }, icon("phone"));
    }
    const off = el("button", { type: "button", class: "icon-button call", disabled: "", "data-focus-key": `call-${user.uid}`, title: "No phone number on file", "aria-label": `Can't call ${user.displayName}: no phone number on file` }, icon("phone"));
    return off;
  }

  // The open phone form, built once per edit and moved (not rebuilt) on live redraws, so typing,
  // the caret and IME composition survive.
  let openForm: { uid: string; form: HTMLElement; input: HTMLInputElement; sync(): void } | null = null;

  function closePhoneForm(uid: string): void {
    editing = null;
    openForm = null;
    render();
    board.querySelector<HTMLElement>(`[data-focus-key="edit-${CSS.escape(uid)}"]`)?.focus();
  }

  function phoneForm(user: UserRow): HTMLElement {
    if (openForm?.uid === user.uid) {
      openForm.sync();
      return openForm.form;
    }
    const fieldId = `phone-${user.uid}`;
    const input = el("input", { id: fieldId, type: "tel", inputmode: "tel", autocomplete: "off", maxlength: String(PHONE_MAX), placeholder: "+966 5x xxx xxxx" });
    input.value = editing?.draft ?? user.phone;
    const save = el("button", { type: "submit", class: "primary" }, "Save");
    const cancel = el("button", { type: "button" }, "Cancel");
    const message = el("p", { class: "error small", role: "alert" });
    const sync = () => {
      const state = editing;
      for (const control of [input, save, cancel]) control.disabled = state?.busy ?? false;
      save.textContent = state?.busy ? "Saving..." : "Save";
      message.textContent = state?.error ?? "";
    };
    input.addEventListener("input", () => {
      if (editing) editing.draft = input.value;
    });
    cancel.addEventListener("click", () => closePhoneForm(user.uid));
    const form = el(
      "form",
      { class: "phone-form", "aria-label": `Phone number for ${user.displayName}` },
      el("label", { for: fieldId }, "Phone number (leave empty to remove)"),
      el("div", { class: "with-button" }, input, save, cancel),
      message,
    );
    form.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closePhoneForm(user.uid);
      }
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!editing || editing.busy) return;
      if (normalizePhone(input.value) === null) {
        editing.error = "That doesn't look like a phone number. Use 3 to 20 digits, with spaces, dashes and an optional + at the start.";
        sync();
        input.focus();
        return;
      }
      editing.busy = true;
      editing.error = "";
      sync();
      const target = editing;
      ctx.repo.setPhone(user.uid, input.value).then(
        () => {
          if (editing === target) closePhoneForm(user.uid);
        },
        (e: unknown) => {
          target.busy = false;
          target.error = friendlyError(e);
          sync();
          input.focus();
        },
      );
    });
    sync();
    openForm = { uid: user.uid, form, input, sync };
    return form;
  }

  /** The equipment part of a card: the tools out with their timers, or why that isn't known. */
  function sessionsBlock(tools: Equipment[] | null): HTMLElement {
    if (tools === null) {
      const error = ctx.live.equipmentError();
      return el("p", { class: `sessions-none small ${error ? "error" : "muted"}` }, icon("clock", "icon icon-xs"), error ? "Couldn't load who has which tool." : "Loading equipment...");
    }
    return tools.length > 0
      ? el("div", { class: "sessions" }, el("p", { class: "sessions-title" }, `Using ${plural(tools.length, "tool")}`), el("ul", {}, ...tools.map(sessionRow)))
      : el("p", { class: "sessions-none muted small" }, icon("clock", "icon icon-xs"), "No active equipment session");
  }

  function card(user: UserRow, tools: Equipment[] | null): HTMLElement {
    const isMe = user.uid === me.uid;
    const editButton = isAdmin ? el("button", { type: "button", class: "icon-button", "data-focus-key": `edit-${user.uid}`, title: user.phone ? "Change phone number" : "Add phone number", "aria-label": `${user.phone ? "Change" : "Add"} phone number for ${user.displayName}` }, icon("note")) : null;
    editButton?.addEventListener("click", () => {
      editing = { uid: user.uid, draft: user.phone, error: "", busy: false };
      openForm = null;
      render();
      board.querySelector<HTMLInputElement>(`#phone-${CSS.escape(user.uid)}`)?.focus();
    });
    return el(
      "article",
      { class: `user-card${user.active ? "" : " is-off"}`, "aria-label": user.displayName },
      el(
        "div",
        { class: "user-head" },
        avatar(user.displayName, user.role),
        el(
          "div",
          { class: "user-who" },
          el("p", { class: "user-name", dir: "auto" }, user.displayName, isMe ? el("span", { class: "muted small" }, " (you)") : null),
          el("p", { class: "user-meta" }, user.employeeId ? chip(user.employeeId, "User ID") : chip("No ID"), roleBadge(user.role), user.active ? null : badge("Turned off", "red")),
        ),
        el("div", { class: "user-actions" }, editButton, callControl(user)),
      ),
      el(
        "p",
        { class: "user-line" },
        icon("mail", "icon icon-sm"),
        user.email ? el("a", { href: `mailto:${user.email.replace(/[?#&%]/g, (c) => encodeURIComponent(c))}`, class: "quiet-link" }, user.email) : el("span", { class: "muted" }, "No email on file"),
      ),
      el("p", { class: "user-line" }, icon("phone", "icon icon-sm"), user.phone ? el("span", {}, user.phone) : el("span", { class: "muted" }, "No phone number on file")),
      editing?.uid === user.uid ? phoneForm(user) : null,
      sessionsBlock(tools),
    );
  }

  const matches = (user: UserRow, tools: Equipment[], words: string[]) =>
    words.length === 0 || words.every((w) => fold([user.displayName, user.email, user.employeeId, user.phone, ...tools.flatMap((t) => [t.name, t.id])].join(" ")).includes(w));

  function render(): void {
    const users = ctx.live.users();
    const error = ctx.live.usersError();
    if (error && !users) {
      summary.textContent = "";
      board.replaceChildren(errorState("the accounts", error, () => ctx.live.retry()));
      return;
    }
    if (!users) {
      board.replaceChildren(loadingState("Loading accounts..."));
      return;
    }
    const items = ctx.live.equipment();
    const byHolder = items ? toolsByHolder(items) : null;
    const toolsOf = (uid: string) => (byHolder ? byHolder.get(uid) ?? [] : null);
    const words = searchWords(text);
    const columns = groupByColumn(users, me.role);
    const using = users.filter((u) => (toolsOf(u.uid) ?? []).length > 0).length;
    summary.textContent = byHolder ? `${plural(users.length, "account")} · ${using} using equipment now` : plural(users.length, "account");

    let shownTotal = 0;
    const columnEls = columns.map((column) => {
      const rows = column.rows.filter((u) => matches(u, toolsOf(u.uid) ?? [], words));
      shownTotal += rows.length;
      const info = COLUMN_INFO[column.id];
      const busy = rows.filter((u) => (toolsOf(u.uid) ?? []).length > 0).length;
      return el(
        "section",
        { class: `board-column tone-${info.tone}`, "aria-labelledby": `col-${column.id}` },
        el(
          "header",
          { class: "board-column-head" },
          el("span", { class: "dot", "aria-hidden": "true" }),
          el("h2", { id: `col-${column.id}` }, column.title),
          el("span", { class: "count-pill" }, String(rows.length)),
          el("p", { class: "muted small board-blurb" }, column.id === "admin" || !byHolder ? info.blurb : `${info.blurb} · ${busy} active`),
        ),
        el(
          "div",
          { class: "board-cards" },
          ...(rows.length > 0
            ? rows.map((u) => card(u, toolsOf(u.uid)))
            : [el("p", { class: "muted small board-empty" }, words.length ? "No matches." : "No accounts here.")]),
        ),
      );
    });

    if (words.length > 0 && shownTotal === 0) {
      const clear = el("button", { type: "button" }, "Clear search");
      clear.addEventListener("click", () => ctx.clearSearch());
      board.replaceChildren(emptyState("search", "No accounts match", `Nothing matches “${text.trim()}”.`, clear));
      return;
    }
    // Live updates redraw the board: keep focus where it was, and the caret in the phone field.
    const field = openForm?.input;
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
    destroy: () => undefined,
  };
}
