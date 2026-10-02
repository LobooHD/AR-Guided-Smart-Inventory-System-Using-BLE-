// Read-only, live user list for admins. Accounts are created with the seed script or the Firebase
// console for now; this is where account management would go.
import { el } from "../lib/dom";
import { friendlyError } from "../lib/errors";
import { roleLabel } from "../lib/format";
import type { Unsubscribe, UserProfile } from "../lib/types";
import type { UserRow } from "./user-mapper";
import type { UsersRepo } from "./users-repo";

export function mountUsers(host: HTMLElement, ctx: { repo: UsersRepo; me: UserProfile }): Unsubscribe {
  const summary = el("p", { class: "muted" }, "Loading accounts...");
  const body = el("tbody");

  const row = (u: UserRow) =>
    el(
      "tr",
      {},
      el("th", { scope: "row" }, u.displayName, u.uid === ctx.me.uid ? el("span", { class: "muted" }, " (you)") : null),
      el("td", {}, u.email || "—"),
      el("td", {}, u.employeeId || "—"),
      el("td", {}, u.role ? roleLabel(u.role) : "Unknown"),
      el("td", {}, el("span", { class: `badge ${u.active ? "good" : "damaged"}` }, u.active ? "Active" : "Turned off")),
    );

  host.replaceChildren(
    el(
      "section",
      { class: "card", "aria-labelledby": "users-title" },
      el("h2", { id: "users-title" }, "Users"),
      summary,
      el(
        "div",
        { class: "table-wrap" },
        el(
          "table",
          {},
          el(
            "thead",
            {},
            el(
              "tr",
              {},
              el("th", { scope: "col" }, "Name"),
              el("th", { scope: "col" }, "Email"),
              el("th", { scope: "col" }, "Badge"),
              el("th", { scope: "col" }, "Role"),
              el("th", { scope: "col" }, "Account"),
            ),
          ),
          body,
        ),
      ),
    ),
  );

  return ctx.repo.watchAll(
    (rows) => {
      const off = rows.filter((u) => !u.active).length;
      summary.textContent = `${rows.length} accounts${off ? ` · ${off} turned off` : ""}`;
      body.replaceChildren(
        ...(rows.length === 0 ? [el("tr", {}, el("td", { colspan: "5", class: "muted empty" }, "No accounts yet."))] : rows.map(row)),
      );
    },
    (error) => {
      summary.textContent = "";
      body.replaceChildren(el("tr", {}, el("td", { colspan: "5", class: "error" }, `Couldn't load users. ${friendlyError(error)}`)));
    },
  );
}
