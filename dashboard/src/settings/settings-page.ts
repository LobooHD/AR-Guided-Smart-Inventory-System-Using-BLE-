// Settings: the signed-in account, how this browser keeps the person signed in, and signing out.
import { avatar, chip, facts, pageHeader, roleBadge } from "../app/ui";
import { keepsSignedIn } from "../auth/firebase-session";
import { el } from "../lib/dom";
import { NO_NAME } from "../lib/format";
import { icon } from "../lib/icons";
import type { UserProfile } from "../lib/types";

export interface SettingsPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

export function createSettingsPage(ctx: {
  me: UserProfile;
  /** Signs out, asking first if something typed would be lost. Resolves false when the person stayed. */
  signOut(): Promise<boolean>;
}): SettingsPage {
  const signOutLabel = el("span", {}, "Sign out");
  const signOut = el("button", { type: "button" }, icon("logout", "icon icon-sm"), signOutLabel);
  signOut.addEventListener("click", async () => {
    signOut.disabled = true;
    signOutLabel.textContent = "Signing out";
    if (await ctx.signOut()) return;
    signOut.disabled = false;
    signOutLabel.textContent = "Sign out";
  });
  const kept = keepsSignedIn();
  const name = ctx.me.displayName === NO_NAME ? el("p", { class: "user-name muted" }, NO_NAME) : el("p", { class: "user-name", dir: "auto" }, ctx.me.displayName);

  const element = el(
    "div",
    { class: "page-settings" },
    pageHeader("Settings"),
    el(
      "div",
      { class: "settings-grid" },
      el(
        "section",
        { class: "panel", "aria-labelledby": "account-title" },
        el("h2", { id: "account-title" }, "Your account"),
        el("div", { class: "user-head" }, avatar(ctx.me.displayName, ctx.me.role), el("div", { class: "user-who" }, name, el("p", { class: "user-meta" }, roleBadge(ctx.me.role), ctx.me.employeeId ? chip(ctx.me.employeeId, "Badge number") : null))),
        facts(["Email", ctx.me.email || "Not set"], ["Badge number", ctx.me.employeeId || "Not set"]),
        el("p", { class: "muted" }, ctx.me.role === "admin" ? "You can change phone numbers on the People page." : "To change your name, role or phone number, ask an admin."),
      ),
      el(
        "section",
        { class: "panel", "aria-labelledby": "session-title" },
        el("h2", { id: "session-title" }, "Signing in"),
        el(
          "p",
          {},
          kept
            ? "This computer keeps you signed in until you sign out."
            : "You'll be signed out when you close the browser, or after 30 minutes without using this page.",
        ),
        el("p", { class: "muted" }, "To change this, sign out and sign in again."),
        el("div", { class: "actions" }, signOut),
      ),
    ),
  );

  return { element, update: () => undefined, destroy: () => undefined };
}
