// Equipment Management: the status tabs (All | Active | Idle | Maintenance | Offline) with live
// counts, the tool cards for the chosen tab and search, and the selected tool's detail panel.
import type { LiveData } from "../app/live-data";
import type { Route } from "../app/router";
import { chip, emptyState, errorState, iconTile, loadingState, pageHeader, today } from "../app/ui";
import { el } from "../lib/dom";
import { icon } from "../lib/icons";
import { plural } from "../lib/format";
import type { Equipment } from "../lib/types";
import { createDetailPanel } from "./detail-panel";
import { damageReportText, primaryBadge, sessionSince, sessionTimer } from "./equipment-badges";
import type { EquipmentRepo } from "./equipment-repo";
import { STATUS_TABS, countTabs, filterEquipment, isDamaged, isInUse, type StatusTab } from "./equipment-status";

export interface EquipmentPage {
  element: HTMLElement;
  update(): void;
  route(route: Route): void;
  search(text: string): void;
  destroy(): void;
}

const TAB_HELP: Record<StatusTab, string> = {
  all: "Every tool in the inventory, whatever its state.",
  active: "Tools someone has borrowed right now, with how long they've had them.",
  idle: "Tools in storage and in working order: ready to borrow.",
  maintenance: "Tools a technician reported damaged. They can't be borrowed until marked repaired.",
  offline: "Tools whose beacon was last reported offline.",
};

const isNarrowScreen = () => window.matchMedia("(max-width: 1099px)").matches;

export function createEquipmentPage(ctx: {
  live: LiveData;
  repo: EquipmentRepo;
  initial: Route;
  navigate(route: Partial<Route>, options?: { replace?: boolean }): void;
  clearSearch(): void;
}): EquipmentPage {
  let tab: StatusTab = ctx.initial.tab;
  let selectedId: string | null = ctx.initial.tool;
  let text = "";
  // Whether the selected tool has been in the list since it was picked. If it then disappears it
  // was removed; if it never appeared (an old link), the selection is quietly dropped.
  let selectedSeen = false;

  const tabButtons = new Map<StatusTab, { button: HTMLButtonElement; count: HTMLSpanElement }>();
  const tabBar = el(
    "div",
    { class: "segmented", role: "tablist", "aria-label": "Equipment status" },
    ...STATUS_TABS.map((t) => {
      const count = el("span", { class: "segmented-count" }, "–");
      const button = el("button", { type: "button", role: "tab", id: `tab-${t.id}`, "aria-controls": "equipment-list" }, t.label, count);
      button.addEventListener("click", () => ctx.navigate({ tab: t.id }, { replace: true }));
      tabButtons.set(t.id, { button, count });
      return button;
    }),
  );
  // Arrow keys move between tabs, the usual tablist behaviour.
  tabBar.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const index = STATUS_TABS.findIndex((t) => t.id === tab);
    const next = STATUS_TABS[(index + (event.key === "ArrowRight" ? 1 : STATUS_TABS.length - 1)) % STATUS_TABS.length];
    if (!next) return;
    event.preventDefault();
    ctx.navigate({ tab: next.id }, { replace: true });
    tabButtons.get(next.id)?.button.focus();
  });

  const help = el("p", { class: "muted small tab-help" });
  const summary = el("p", { class: "muted small", role: "status" });
  const list = el("div", { class: "eq-list", id: "equipment-list", role: "tabpanel" });
  const panel = createDetailPanel({
    live: ctx.live,
    repo: ctx.repo,
    onClose: () => {
      const id = selectedId;
      ctx.navigate({ tool: null }, { replace: true });
      if (id) list.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(id)}"]`)?.focus();
    },
  });

  const element = el(
    "div",
    { class: "page-equipment" },
    pageHeader("Equipment Management", `${today()} · live inventory`),
    el("div", { class: "toolbar-row" }, tabBar, summary),
    help,
    el("div", { class: "equipment-layout" }, el("section", { class: "panel list-panel", "aria-label": "Tools" }, list), panel.element),
  );

  const placeName = (item: Equipment) => {
    const place = ctx.live.locations()?.get(item.locationId);
    return place ? [place.name, place.zone].filter(Boolean).join(" · ") : item.locationId || "No storage place set";
  };

  /** What the reporter's name adds to search, so "field tech" finds the tools they reported. */
  const reporterText = (item: Equipment) => {
    if (!isDamaged(item)) return "";
    const report = ctx.live.damageReport(item);
    return report.state === "done" && report.value ? report.value.authorName : "";
  };

  // Spans, not paragraphs: these sit inside the card's button.
  function cardLine(item: Equipment): HTMLElement[] {
    const lines: HTMLElement[] = [];
    if (isInUse(item)) {
      const start = ctx.live.sessionStart(item);
      lines.push(
        el(
          "span",
          { class: "eq-line" },
          icon("user", "icon icon-sm"),
          el("span", { class: "eq-line-text" }, item.holderName ?? "Unknown person", " ", sessionSince(start)),
          sessionTimer(start, true),
        ),
      );
    }
    if (isDamaged(item)) {
      lines.push(
        el("span", { class: "eq-line is-danger" }, icon("alert", "icon icon-sm"), el("span", { class: "eq-line-text clamp" }, damageReportText(ctx.live.damageReport(item), true))),
      );
    }
    if (!isInUse(item)) lines.push(el("span", { class: "eq-line" }, icon("pin", "icon icon-sm"), el("span", { class: "eq-line-text" }, placeName(item))));
    return lines;
  }

  function card(item: Equipment): HTMLElement {
    const selected = item.id === selectedId;
    const button = el(
      "button",
      { type: "button", class: `eq-card${selected ? " is-selected" : ""}`, "data-id": item.id, "aria-pressed": String(selected) },
      el(
        "span",
        { class: "eq-card-head" },
        iconTile("tool"),
        el("span", { class: "eq-card-title" }, el("span", { class: "eq-name", dir: "auto" }, item.name), chip(item.id)),
        primaryBadge(item),
      ),
      ...cardLine(item),
      el(
        "span",
        { class: "eq-card-foot" },
        item.category ? el("span", { class: "tag" }, item.category) : null,
        el("span", { class: "tag" }, icon("beacon", "icon icon-xs"), item.beaconId ? "Beacon linked" : "No beacon"),
        isInUse(item) && isDamaged(item) ? el("span", { class: "tag tone-red" }, "Damaged while out") : null,
      ),
    );
    button.addEventListener("click", () => select(item.id === selectedId ? null : item.id));
    return button;
  }

  function select(id: string | null): void {
    ctx.navigate({ tool: id }, { replace: true });
    if (id && isNarrowScreen()) {
      panel.element.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      panel.focusTitle();
    }
  }

  function render(): void {
    const items = ctx.live.equipment();
    const error = ctx.live.equipmentError();
    for (const [id, { button }] of tabButtons) {
      button.setAttribute("aria-selected", String(id === tab));
      button.tabIndex = id === tab ? 0 : -1;
    }
    list.setAttribute("aria-labelledby", `tab-${tab}`);
    help.textContent = TAB_HELP[tab];

    if (error && !items) {
      summary.textContent = "";
      list.replaceChildren(errorState("the equipment list", error, () => ctx.live.retry()));
      panel.show(null);
      return;
    }
    if (!items) {
      list.replaceChildren(loadingState("Loading the inventory..."));
      summary.textContent = "";
      return;
    }

    const counts = countTabs(items);
    for (const [id, { count, button }] of tabButtons) {
      const value = counts[id];
      count.textContent = value === null ? "N/A" : String(value);
      button.setAttribute("aria-label", `${STATUS_TABS.find((t) => t.id === id)?.label}: ${value === null ? "not available" : value}`);
    }

    const shown = filterEquipment(items, tab, text, reporterText);
    const searching = text.trim() !== "";
    summary.textContent = searching ? `${plural(shown.length, "match", "matches")} for “${text.trim()}”` : plural(shown.length, "tool");

    const focusedId = document.activeElement instanceof HTMLElement && list.contains(document.activeElement) ? document.activeElement.dataset.id : undefined;
    if (shown.length > 0) {
      list.replaceChildren(...shown.map(card));
    } else if (tab === "offline" && counts.offline === null) {
      list.replaceChildren(
        emptyState(
          "beacon",
          "Beacon status isn't recorded",
          "The phone app detects beacons on the spot while someone is tracking a tool, and doesn't save sightings to the database. With nothing recorded, the dashboard can't say a beacon is offline, so it doesn't guess.",
        ),
      );
    } else if (searching) {
      const clear = el("button", { type: "button" }, "Clear search");
      clear.addEventListener("click", () => ctx.clearSearch());
      list.replaceChildren(emptyState("search", "No tools match", `Nothing in ${STATUS_TABS.find((t) => t.id === tab)?.label} matches “${text.trim()}”.`, clear));
    } else {
      list.replaceChildren(
        emptyState("shelf", items.length === 0 ? "No tools in the inventory yet" : "Nothing here right now", items.length === 0 ? "Tools added to the database show up here." : TAB_HELP[tab]),
      );
    }
    if (focusedId) list.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(focusedId)}"]`)?.focus();

    // The detail panel follows the selection, even if the tool is outside the current tab or search.
    const selected = selectedId ? items.find((i) => i.id === selectedId) ?? null : null;
    if (selected) selectedSeen = true;
    if (selectedId && !selected && !selectedSeen) {
      // An old link to a tool that doesn't exist: drop it. Deferred, because this can run while the
      // page is still being built and the shell doesn't know about it yet.
      queueMicrotask(() => ctx.navigate({ tool: null }, { replace: true }));
      return;
    }
    panel.show(selected, selectedId !== null && selected === null);
    panel.refresh();
    element.classList.toggle("has-selection", selectedId !== null);
  }

  panel.show(null);
  render();

  return {
    element,
    update: render,
    route(next) {
      if (next.tool !== selectedId) selectedSeen = false;
      tab = next.tab;
      selectedId = next.tool;
      render();
    },
    search(next) {
      text = next;
      render();
    },
    destroy: () => panel.destroy(),
  };
}
