// Settings: the signed-in account, how this browser keeps the session, which database the
// dashboard talks to, and signing out. These are the settings the dashboard already had (they used
// to live on the login form and the top bar); nothing here is a placeholder.
import { avatar, chip, facts, pageHeader, roleBadge } from "../app/ui";
import { keepsSignedIn } from "../auth/firebase-session";
import { el } from "../lib/dom";
import { icon } from "../lib/icons";
import type { UserProfile } from "../lib/types";

export interface SettingsPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

export function createSettingsPage(ctx: { me: UserProfile; database: string; signOut(): void }): SettingsPage {
  const signOutLabel = el("span", {}, "Sign out");
  const signOut = el("button", { type: "button", class: "danger" }, icon("logout", "icon icon-sm"), signOutLabel);
  signOut.addEventListener("click", () => {
    signOut.disabled = true;
    signOutLabel.textContent = "Signing out...";
    ctx.signOut();
  });
  const kept = keepsSignedIn();

  const element = el(
    "div",
    { class: "page-settings" },
    pageHeader("Settings", "Your account and this browser"),
    el(
      "div",
      { class: "settings-grid" },
      el(
        "section",
        { class: "panel", "aria-labelledby": "account-title" },
        el("h2", { id: "account-title" }, "Account"),
        el(
          "div",
          { class: "user-head" },
          avatar(ctx.me.displayName, ctx.me.role),
          el("div", { class: "user-who" }, el("p", { class: "user-name", dir: "auto" }, ctx.me.displayName), el("p", { class: "user-meta" }, chip(ctx.me.employeeId || "No ID", "User ID"), roleBadge(ctx.me.role))),
        ),
        facts(["Email", ctx.me.email || "Not set"], ["User ID", ctx.me.employeeId || "Not set"]),
        el("p", { class: "muted small" }, "Names, roles and phone numbers are managed by an admin. Ask one to change yours."),
      ),
      el(
        "section",
        { class: "panel", "aria-labelledby": "session-title" },
        el("h2", { id: "session-title" }, "Sign-in on this browser"),
        facts(
          ["Stay signed in", kept ? "Yes, until you sign out" : "No"],
          ["Automatic sign-out", kept ? "Off" : "After 30 minutes without activity, or when the browser closes"],
        ),
        el("p", { class: "muted small" }, "To change this, sign out and tick (or untick) “Keep me signed in on this computer” when you sign in again. Leave it off on shared computers."),
        el("div", { class: "actions" }, signOut),
      ),
      el(
        "section",
        { class: "panel", "aria-labelledby": "data-title" },
        el("h2", { id: "data-title" }, "Data"),
        facts(["Database", ctx.database], ["Updates", "Live: changes from the phone app and other dashboards appear without refreshing"]),
        el("p", { class: "muted small" }, "The phone app and this dashboard share one Firestore database, so borrowing, returns and notes stay in step."),
      ),
    ),
  );

  return { element, update: () => undefined, destroy: () => undefined };
}
