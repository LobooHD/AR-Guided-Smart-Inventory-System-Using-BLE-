// The signed-in dashboard: top bar, banners, the equipment table with its detail panel, and the
// user list for admins. Owns the live equipment listener and the selected tool, which is kept in
// the address (#tool=...) so a reload or a shared link opens the same tool.
import { createDetailPanel } from "../equipment/detail-panel";
import { NO_FILTER, applyFilter, isFiltering, type EquipmentFilter } from "../equipment/equipment-filter";
import type { EquipmentRepo } from "../equipment/equipment-repo";
import { createEquipmentTable } from "../equipment/equipment-table";
import { createEquipmentToolbar } from "../equipment/equipment-toolbar";
import { Cleanup, el, setHidden } from "../lib/dom";
import { friendlyError, isAccessRevoked } from "../lib/errors";
import { plural, roleLabel, summarize, summaryLine } from "../lib/format";
import type { Equipment, Unsubscribe, UserProfile } from "../lib/types";
import type { UsersRepo } from "../users/users-repo";
import { mountUsers } from "../users/users-view";
import { createErrorBanner, createOfflineBanner } from "./banners";

export interface AppContext {
  me: UserProfile;
  equipment: EquipmentRepo;
  users: UsersRepo;
  signOut(): Promise<void>;
}

const HASH_PREFIX = "#tool=";

function selectedFromHash(): string | null {
  if (!location.hash.startsWith(HASH_PREFIX)) return null;
  try {
    return decodeURIComponent(location.hash.slice(HASH_PREFIX.length)) || null;
  } catch {
    return null;
  }
}

function writeHash(id: string | null): void {
  const base = `${location.pathname}${location.search}`;
  history.replaceState(history.state, "", id ? `${base}${HASH_PREFIX}${encodeURIComponent(id)}` : base);
}

const isNarrowScreen = () => window.matchMedia("(max-width: 959px)").matches;

export function mountApp(root: HTMLElement, ctx: AppContext): Unsubscribe {
  const cleanup = new Cleanup();
  let items: Equipment[] | null = null; // null until the first answer from the database
  let filter: EquipmentFilter = { ...NO_FILTER };
  let selectedId = selectedFromHash();
  // Whether the selected tool has been in the list since it was picked. If it then disappears it
  // was removed; if it never appeared (an old link), the selection is quietly dropped.
  let selectedSeen = false;

  const signOutButton = el("button", { type: "button" }, "Sign out");
  signOutButton.addEventListener("click", () => {
    signOutButton.disabled = true;
    signOutButton.textContent = "Signing out...";
    void ctx.signOut();
  });

  const errorBanner = createErrorBanner();
  const summary = el("p", { class: "muted", role: "status" }, "Loading tools...");
  const clearFilters = el("button", { type: "button", class: "quiet" }, "Clear search and filters");
  const toolbar = createEquipmentToolbar((next) => {
    filter = next;
    render();
  });
  clearFilters.addEventListener("click", () => toolbar.reset());
  setHidden(clearFilters, true);

  const table = createEquipmentTable((id) => select(id, true));
  const panel = createDetailPanel({
    me: ctx.me,
    repo: ctx.equipment,
    onClose: () => {
      const id = selectedId;
      select(null, false);
      if (id) table.focusRow(id);
    },
  });
  cleanup.add(() => panel.destroy());
  const usersHost = el("div");

  root.replaceChildren(
    el(
      "header",
      { class: "topbar" },
      el("h1", {}, "GP Inventory"),
      el("p", { class: "muted who" }, `${ctx.me.displayName} · ${roleLabel(ctx.me.role)}`),
      signOutButton,
    ),
    createOfflineBanner(cleanup),
    errorBanner.element,
    el(
      "div",
      { class: "layout" },
      el(
        "section",
        { class: "card", "aria-labelledby": "equipment-title" },
        el("h2", { id: "equipment-title" }, "Equipment"),
        toolbar.element,
        el("div", { class: "summary-row" }, summary, clearFilters),
        table.element,
      ),
      panel.element,
    ),
    usersHost,
  );

  function render(): void {
    if (!items) return;
    const shown = applyFilter(items, filter);
    const filtering = isFiltering(filter);
    summary.textContent = filtering ? `Showing ${shown.length} of ${plural(items.length, "tool")}` : summaryLine(summarize(items));
    setHidden(clearFilters, !filtering);
    table.render(shown, selectedId, items.length === 0 ? "No tools in the inventory yet." : "No tools match. Try another search or clear the filters.");

    const selected = selectedId ? items.find((i) => i.id === selectedId) ?? null : null;
    if (selected) selectedSeen = true;
    if (selectedId && !selected && !selectedSeen) {
      select(null, false);
      return;
    }
    panel.show(selected, selectedId !== null && selected === null);
  }

  function select(id: string | null, pickedByUser: boolean): void {
    selectedId = id;
    selectedSeen = false;
    writeHash(id);
    render();
    if (!items) panel.show(null);
    // On a phone-sized screen the panel sits under the table, so bring it into view.
    if (id && pickedByUser && isNarrowScreen()) {
      panel.element.scrollIntoView({ block: "start" });
      panel.focusTitle();
    }
  }

  let stopItems: Unsubscribe | null = null;
  function subscribe(): void {
    stopItems?.();
    errorBanner.hide();
    stopItems = ctx.equipment.watchAll(
      (next) => {
        items = next;
        errorBanner.hide();
        render();
      },
      (error) => {
        // A listener that failed never restarts by itself, so offer to start it again.
        errorBanner.show(
          isAccessRevoked(error)
            ? "The equipment list stopped: this account may no longer have access. If your role changed, sign out and in again."
            : `The equipment list stopped updating. ${friendlyError(error)}`,
          subscribe,
        );
      },
    );
  }

  panel.show(null);
  subscribe();
  cleanup.add(() => stopItems?.());
  cleanup.listen(window, "hashchange", () => {
    const fromHash = selectedFromHash();
    if (fromHash !== selectedId) select(fromHash, false);
  });
  if (ctx.me.role === "admin") cleanup.add(mountUsers(usersHost, { repo: ctx.users, me: ctx.me }));

  return () => cleanup.run();
}
