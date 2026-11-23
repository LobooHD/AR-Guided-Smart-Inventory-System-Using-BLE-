// Small building blocks every page shares, so they look and behave the same everywhere.
import { el } from "../lib/dom";
import { friendlyLoadError, isAccessRevoked } from "../lib/errors";
import { icon, type IconName } from "../lib/icons";
import { NO_NAME, roleLabel } from "../lib/format";
import type { Role } from "../lib/types";
import { initials } from "../users/user-mapper";

export type Tone = "green" | "amber" | "red" | "blue" | "violet" | "gray";

export const badge = (text: string, tone: Tone, iconName?: IconName): HTMLSpanElement =>
  el("span", { class: `badge tone-${tone}` }, iconName ? icon(iconName, "icon icon-xs") : null, text);

/** The Shelfinder mark, for screens outside the signed-in layout (sign-in, starting up). */
export const brandMark = (): HTMLSpanElement => el("span", { class: "brand-mark", "aria-hidden": "true" });

/** A small grey label for a badge number. */
export const chip = (text: string, title?: string): HTMLSpanElement => el("span", { class: "chip-id", title }, text);

export function pageHeader(title: string, subtitle = "", ...aside: (Node | null)[]): HTMLElement {
  return el(
    "header",
    { class: "page-header" },
    el("div", {}, el("h1", { tabindex: "-1" }, title), subtitle ? el("p", { class: "muted" }, subtitle) : null),
    aside.length ? el("div", { class: "page-header-aside" }, ...aside) : null,
  );
}

export function today(): string {
  return new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

export function emptyState(iconName: IconName, title: string, text: string, ...actions: Node[]): HTMLElement {
  return el(
    "div",
    { class: "empty-state" },
    el("span", { class: "empty-icon" }, icon(iconName)),
    el("p", { class: "empty-title" }, title),
    text ? el("p", { class: "muted" }, text) : null,
    actions.length ? el("div", { class: "actions" }, ...actions) : null,
  );
}

/**
 * A spinner with a word. If it is still there after ten seconds a second line appears (the delay
 * is a CSS animation, so there is no timer to clean up), so nobody stares at a spinner for ever.
 */
export function loadingState(text = "Loading"): HTMLElement {
  return el(
    "div",
    { class: "loading-state", role: "status" },
    el("div", { class: "loading-row" }, el("span", { class: "spinner", "aria-hidden": "true" }), el("span", { class: "muted" }, text)),
    el("p", { class: "muted slow-hint" }, "This is taking longer than usual. Check your connection."),
  );
}

/** A load that failed. A refused read gets its own wording: it won't fix itself with a retry. */
export function errorState(what: string, error: unknown, retry?: () => void): HTMLElement {
  const denied = isAccessRevoked(error);
  const button = retry ? el("button", { type: "button" }, "Try again") : null;
  button?.addEventListener("click", retry ?? (() => undefined));
  return el(
    "div",
    { class: "empty-state is-error", role: "alert" },
    el("span", { class: "empty-icon" }, icon(denied ? "info" : "alert")),
    el("p", { class: "empty-title" }, denied ? "You can't open this" : `We couldn't load ${what}`),
    el(
      "p",
      { class: "muted" },
      denied
        ? "Your account doesn't have access to this. If an admin just changed your access, sign out and sign in again."
        : friendlyLoadError(error),
    ),
    button ? el("div", { class: "actions" }, button) : null,
  );
}

const ROLE_TONE: Record<Role, Tone> = { employee: "blue", technician: "violet", admin: "amber" };

/** Initials in a circle; a person outline when there is no name to take them from. */
export function avatar(name: string, role: Role | null, size: "sm" | "md" = "md"): HTMLElement {
  const letters = name === NO_NAME ? "" : initials(name);
  return el("span", { class: `avatar avatar-${size} tone-${role ? ROLE_TONE[role] : "gray"}`, "aria-hidden": "true" }, letters || icon("user", "icon icon-sm"));
}

export const roleBadge = (role: Role | null): HTMLSpanElement => badge(role ? roleLabel(role) : "Role not set", role ? ROLE_TONE[role] : "gray");

/** A square tile with an icon, used where a photo would go (no tool photos are stored). */
export const iconTile = (name: IconName, extraClass = ""): HTMLElement => el("span", { class: `icon-tile ${extraClass}`.trim() }, icon(name));

/**
 * Redraws a part of the page without losing keyboard focus: the focused control is found again by
 * its data-focus-key after the redraw. Live updates redraw often, so every focusable control in a
 * redrawn area gets a stable key.
 */
export function keepFocus(container: HTMLElement, redraw: () => void): void {
  const active = document.activeElement;
  // SVG too: the dots on a room plan are focusable and redrawn every few seconds.
  const key = (active instanceof HTMLElement || active instanceof SVGElement) && container.contains(active) ? active.dataset.focusKey : undefined;
  redraw();
  if (key) container.querySelector<HTMLElement | SVGElement>(`[data-focus-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

/** A label/value list. */
export function facts(...rows: [string, Node | string][]): HTMLDListElement {
  return el("dl", { class: "facts" }, ...rows.flatMap(([label, value]) => [el("dt", {}, label), el("dd", {}, value)]));
}
