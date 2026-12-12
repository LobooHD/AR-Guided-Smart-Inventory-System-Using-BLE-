// Settings: the signed-in account, how this browser keeps the session, and signing out. On phones
// this is reached from the avatar, so signing out lives here.
import { avatar, facts, pageHeader, personName, roleBadge } from "../app/ui";
import { keepsSignedIn } from "../auth/firebase-session";
import { el } from "../lib/dom";
import { icon } from "../lib/icons";
import type { UserProfile } from "../lib/types";
import { accountHelp } from "./settings-copy";

export interface SettingsPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

export function createSettingsPage(ctx: { me: UserProfile; signOut(): void }): SettingsPage {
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
    pageHeader("Settings"),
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
          el("div", { class: "user-who" }, el("p", { class: "user-name", dir: "auto" }, personName(ctx.me.displayName)), el("p", { class: "user-meta" }, roleBadge(ctx.me.role))),
        ),
        ctx.me.email ? facts(["Email", ctx.me.email]) : null,
        accountHelp(ctx.me.role) ? el("p", { class: "muted small" }, accountHelp(ctx.me.role)) : null,
      ),
      el(
        "section",
        { class: "panel", "aria-labelledby": "session-title" },
        el("h2", { id: "session-title" }, "Sign-in"),
        facts(["Stay signed in", kept ? "Yes" : "No"], ["Auto sign-out", kept ? "Off" : "After 30 min idle"]),
        el("p", { class: "muted small" }, "You can change this next time you sign in."),
        el("div", { class: "actions" }, signOut),
      ),
    ),
  );

  return { element, update: () => undefined, destroy: () => undefined };
}
