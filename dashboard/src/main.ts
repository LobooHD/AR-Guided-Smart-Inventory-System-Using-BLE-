import { renderLogin } from "./auth/login-view";
import { signOutUser, watchSession } from "./auth/session";
import { renderDetail } from "./equipment/detail-view";
import { watchEquipment } from "./equipment/equipment-repo";
import { createEquipmentTable } from "./equipment/equipment-view";
import { el } from "./lib/dom";
import type { Equipment, UserProfile } from "./lib/types";
import { renderUsers } from "./users/users-view";

const root = document.getElementById("app");
if (!root) throw new Error("index.html is missing #app");

let teardown: Array<() => void> = [];

function stopAll(): void {
  teardown.forEach((stop) => stop());
  teardown = [];
}

function renderDashboard(host: HTMLElement, me: UserProfile): void {
  const signOutButton = el("button", { type: "button" }, "Sign out");
  signOutButton.addEventListener("click", () => void signOutUser());

  const detailHost = el("div", {}, el("p", { class: "muted card" }, "Pick a tool to see its history."));
  const usersHost = el("div");
  const error = el("p", { class: "error", role: "alert" });

  let items: Equipment[] = [];
  let selectedId: string | null = null;
  let stopDetail: (() => void) | null = null;

  const table = createEquipmentTable((item) => {
    selectedId = item.id;
    table.update(items, selectedId);
    stopDetail?.();
    stopDetail = renderDetail(detailHost, item, me);
  });

  host.replaceChildren(
    el("div", { class: "topbar" },
      el("h1", {}, "GP Inventory"),
      el("span", { class: "muted" }, `${me.displayName} · ${me.role}`),
      signOutButton,
    ),
    error,
    el("div", { class: "stack" }, table.element, detailHost, usersHost),
  );

  teardown.push(
    watchEquipment(
      (next) => {
        items = next;
        table.update(items, selectedId);
        // Re-draw the open panel so its buttons match the tool's latest state.
        const selected = items.find((i) => i.id === selectedId);
        if (selected) {
          stopDetail?.();
          stopDetail = renderDetail(detailHost, selected, me);
        }
      },
      () => (error.textContent = "Lost connection to the database. Retrying..."),
    ),
    () => stopDetail?.(),
  );

  if (me.role === "admin") void renderUsers(usersHost);
}

watchSession((profile) => {
  stopAll();
  if (profile) renderDashboard(root, profile);
  else renderLogin(root);
});
