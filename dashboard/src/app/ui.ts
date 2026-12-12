// Small building blocks every page shares, so they look and behave the same everywhere.
import { el } from "../lib/dom";
import { friendlyLoadError, isAccessRevoked } from "../lib/errors";
import { icon, type IconName } from "../lib/icons";
import { roleLabel } from "../lib/format";
import type { Role } from "../lib/types";
import { NO_NAME, initials } from "../users/user-mapper";

export type Tone = "green" | "amber" | "red" | "blue" | "violet" | "gray";

export const badge = (text: string, tone: Tone, iconName?: IconName): HTMLSpanElement =>
  el("span", { class: `badge tone-${tone}` }, iconName ? icon(iconName, "icon icon-xs") : null, text);

/** The page title, at most one line under it (only the Dashboard uses one), and controls on the right. */
export function pageHeader(title: string, subtitle = "", ...aside: (Node | null)[]): HTMLElement {
  return el(
    "header",
    { class: "page-header" },
    el("div", {}, el("h1", { tabindex: "-1" }, title), subtitle ? el("p", { class: "muted" }, subtitle) : null),
    aside.length ? el("div", { class: "page-header-aside" }, ...aside) : null,
  );
}

/** "Saturday 12 December". */
export function today(date = new Date()): string {
  return date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
}

/** An empty list: an icon, a title, and a line under it only when the title alone isn't enough. */
export function emptyState(iconName: IconName, title: string, text = "", ...actions: Node[]): HTMLElement {
  return el(
    "div",
    { class: "empty-state" },
    el("span", { class: "empty-icon" }, icon(iconName)),
    el("p", { class: "empty-title" }, title),
    text ? el("p", { class: "muted" }, text) : null,
    actions.length ? el("div", { class: "actions" }, ...actions) : null,
  );
}

export function loadingState(text: string): HTMLElement {
  return el("div", { class: "loading-state", role: "status" }, el("span", { class: "spinner", "aria-hidden": "true" }), el("span", { class: "muted" }, text));
}

/** A load that failed. Permission errors get their own wording: they won't fix themselves with a retry. */
export function errorState(what: string, error: unknown, retry?: () => void): HTMLElement {
  const denied = isAccessRevoked(error);
  const button = retry ? el("button", { type: "button" }, "Try again") : null;
  button?.addEventListener("click", retry ?? (() => undefined));
  return el(
    "div",
    { class: "empty-state is-error", role: "alert" },
    el("span", { class: "empty-icon" }, icon(denied ? "info" : "alert")),
    el("p", { class: "empty-title" }, denied ? "No access" : `Couldn't load ${what}`),
    el("p", { class: "muted" }, denied ? "You don't have access. If your role just changed, sign in again." : friendlyLoadError(error)),
    button ? el("div", { class: "actions" }, button) : null,
  );
}

const ROLE_TONE: Record<Role, Tone> = { employee: "blue", technician: "violet", admin: "amber" };

/** Initials in a circle; the person icon when there is no name to take them from. */
export function avatar(name: string, role: Role | null, size: "sm" | "md" = "md"): HTMLElement {
  const letters = initials(name);
  return el("span", { class: `avatar avatar-${size} tone-${role ? ROLE_TONE[role] : "gray"}`, "aria-hidden": "true" }, letters || icon("user", "icon icon-sm"));
}

/** A person's name; "No name" is shown muted, so it doesn't read as someone called that. */
export function personName(name: string): HTMLElement {
  return name === NO_NAME ? el("span", { class: "muted" }, name) : el("bdi", {}, name);
}

export const roleBadge = (role: Role | null): HTMLSpanElement => badge(role ? roleLabel(role) : "Unknown role", role ? ROLE_TONE[role] : "gray");

/** A square tile with an icon, used where a photo would go (no tool photos are stored). */
export const iconTile = (name: IconName, extraClass = ""): HTMLElement => el("span", { class: `icon-tile ${extraClass}`.trim() }, icon(name));

/**
 * Redraws a part of the page without losing keyboard focus: the focused control is found again by
 * its data-focus-key after the redraw. Live updates redraw often, so every focusable control in a
 * redrawn area gets a stable key.
 */
export function keepFocus(container: HTMLElement, redraw: () => void): void {
  const active = document.activeElement;
  const key = active instanceof HTMLElement && container.contains(active) ? active.dataset.focusKey : undefined;
  redraw();
  if (key) container.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

/** A label/value list. */
export function facts(...rows: [string, Node | string][]): HTMLDListElement {
  return el("dl", { class: "facts" }, ...rows.flatMap(([label, value]) => [el("dt", {}, label), el("dd", {}, value)]));
}
