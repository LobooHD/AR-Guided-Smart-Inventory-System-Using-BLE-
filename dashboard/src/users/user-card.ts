// One person's card on the People board: who they are, how to reach them, and every tool they have
// out right now with a live timer for each.
import type { LiveData } from "../app/live-data";
import { avatar, badge, chip, roleBadge } from "../app/ui";
import { sessionTimer } from "../equipment/equipment-badges";
import { el } from "../lib/dom";
import { NO_NAME, personInSentence, plural } from "../lib/format";
import { icon } from "../lib/icons";
import type { Equipment } from "../lib/types";
import { telHref, type UserRow } from "./user-mapper";

export interface UserCardContext {
  live: LiveData;
  isMe: boolean;
  /** The tools this person has out, or null while the tool list hasn't loaded. */
  tools: Equipment[] | null;
  /** The open phone form for this person, if any. */
  phoneForm: HTMLElement | null;
  /** Admins only: opens the phone form. Absent for everyone else. */
  onEditPhone?: () => void;
  openTool(id: string): void;
}

function toolRow(ctx: UserCardContext, item: Equipment): HTMLElement {
  const open = el("button", { type: "button", class: "session-tool", dir: "auto", "data-focus-key": `tool-${item.id}` }, item.name);
  open.addEventListener("click", () => ctx.openTool(item.id));
  return el("li", { class: "session" }, icon("tool", "icon icon-sm"), el("span", { class: "session-name" }, open), sessionTimer(ctx.live.sessionStart(item)));
}

/** The tools part of a card: what they have out with the timers, or why that isn't known. */
function toolsBlock(ctx: UserCardContext): HTMLElement {
  if (ctx.tools === null) {
    return ctx.live.equipmentError() ? el("p", { class: "error" }, "We couldn't load who has which tool.") : el("p", { class: "muted" }, "Loading");
  }
  if (ctx.tools.length === 0) return el("p", { class: "muted" }, "Not using any tools");
  return el("div", { class: "sessions" }, el("p", { class: "sessions-title" }, `Has ${plural(ctx.tools.length, "tool")}`), el("ul", {}, ...ctx.tools.map((t) => toolRow(ctx, t))));
}

// Characters that would start a query or fragment in a mailto: link are escaped; the rest of an address is safe as it is.
const mailto = (email: string) => `mailto:${email.replace(/[?#&%]/g, (c) => encodeURIComponent(c))}`;

export function userCard(user: UserRow, ctx: UserCardContext): HTMLElement {
  const callHref = telHref(user.phone);
  // A tel: link: the phone's dialer on a phone, the computer's calling app on a desktop.
  const call = callHref ? el("a", { class: "button", href: callHref, "data-focus-key": `call-${user.uid}`, "aria-label": `Call ${personInSentence(user.displayName)} on ${user.phone}` }, icon("phone", "icon icon-sm"), "Call") : null;
  const edit = ctx.onEditPhone && !ctx.phoneForm
    ? el("button", { type: "button", "data-focus-key": `edit-${user.uid}`, "aria-label": `${user.phone ? "Edit" : "Add"} phone number for ${personInSentence(user.displayName)}` }, icon("pencil", "icon icon-sm"), user.phone ? "Edit phone" : "Add phone")
    : null;
  edit?.addEventListener("click", () => ctx.onEditPhone?.());

  return el(
    "article",
    { class: "user-card", "aria-label": user.displayName },
    el(
      "div",
      { class: "user-head" },
      avatar(user.displayName, user.role),
      el(
        "div",
        { class: "user-who" },
        el("p", { class: `user-name${user.displayName === NO_NAME ? " muted" : ""}`, dir: "auto" }, user.displayName, ctx.isMe ? el("span", { class: "muted" }, " (you)") : null),
        el("p", { class: "user-meta" }, roleBadge(user.role), user.employeeId ? chip(user.employeeId, "Badge number") : null),
      ),
    ),
    // Switched-off accounts keep full contrast; the words say it, not a faded card.
    user.active ? null : el("p", { class: "user-off" }, badge("Switched off", "red"), el("span", { class: "muted" }, "Can't sign in")),
    el(
      "p",
      { class: "user-line" },
      icon("mail", "icon icon-sm"),
      user.email ? el("a", { href: mailto(user.email), class: "quiet-link ellipsis", title: user.email }, user.email) : el("span", { class: "muted" }, "No email"),
    ),
    el("p", { class: "user-line" }, icon("phone", "icon icon-sm"), user.phone ? el("span", {}, user.phone) : el("span", { class: "muted" }, "No phone number")),
    call || edit ? el("div", { class: "actions" }, call, edit) : null,
    ctx.phoneForm,
    toolsBlock(ctx),
  );
}
