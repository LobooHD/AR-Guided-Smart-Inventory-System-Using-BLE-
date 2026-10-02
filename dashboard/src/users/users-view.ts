import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { db } from "../firebase";
import { el } from "../lib/dom";

/** Read-only user list for admins. Accounts are created with the seed script or the Firebase console. */
export async function renderUsers(host: HTMLElement): Promise<void> {
  const body = el("tbody");
  host.replaceChildren(
    el(
      "section",
      { class: "card" },
      el("h2", {}, "Users"),
      el("div", { class: "table-wrap" },
        el("table", {},
          el("thead", {}, el("tr", {}, el("th", {}, "Name"), el("th", {}, "Email"), el("th", {}, "Badge"), el("th", {}, "Role"), el("th", {}, "Active"))),
          body,
        ),
      ),
    ),
  );

  try {
    const snap = await getDocs(query(collection(db, "users"), orderBy("displayName")));
    for (const s of snap.docs) {
      const d = s.data();
      body.append(
        el("tr", {},
          el("td", {}, String(d.displayName ?? "")),
          el("td", {}, String(d.email ?? "")),
          el("td", {}, String(d.employeeId ?? "")),
          el("td", {}, String(d.role ?? "")),
          el("td", {}, d.active ? "Yes" : "No"),
        ),
      );
    }
  } catch {
    body.append(el("tr", {}, el("td", { colspan: "5", class: "error" }, "Couldn't load users.")));
  }
}
