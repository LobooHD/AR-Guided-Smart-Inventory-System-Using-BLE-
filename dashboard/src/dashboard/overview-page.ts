// The Dashboard overview: inventory numbers worked out from the live equipment list with the same
// rules as the Equipment tabs, then the two lists that need attention: tools out right now (with
// their session timers) and tools in maintenance.
import type { LiveData } from "../app/live-data";
import type { Route } from "../app/router";
import { chip, emptyState, errorState, iconTile, keepFocus, loadingState, pageHeader, today } from "../app/ui";
import { damageReportText, sessionSince, sessionTimer } from "../equipment/equipment-badges";
import { countTabs, filterEquipment, type StatusTab } from "../equipment/equipment-status";
import { el } from "../lib/dom";
import { icon, type IconName } from "../lib/icons";
import type { Equipment } from "../lib/types";

export interface OverviewPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

interface Metric {
  label: string;
  icon: IconName;
  tab: StatusTab;
  tone: string;
  value(counts: ReturnType<typeof countTabs>): number | null;
  hint: string;
}

const METRICS: Metric[] = [
  { label: "Total equipment", icon: "shelf", tab: "all", tone: "neutral", value: (c) => c.all, hint: "Every tool, whatever its state" },
  { label: "Active equipment", icon: "user", tab: "active", tone: "amber", value: (c) => c.active, hint: "Borrowed right now" },
  { label: "Idle equipment", icon: "box", tab: "idle", tone: "green", value: (c) => c.idle, hint: "In storage, ready to borrow" },
  { label: "Maintenance", icon: "wrench", tab: "maintenance", tone: "red", value: (c) => c.maintenance, hint: "Reported damaged" },
  { label: "Offline", icon: "beacon", tab: "offline", tone: "neutral", value: (c) => c.offline, hint: "Not available: beacon status isn't recorded" },
  // One open session per borrowed tool: a tool can't be issued again until it's returned.
  { label: "Active borrowing sessions", icon: "clock", tab: "active", tone: "amber", value: (c) => c.active, hint: "Open sessions, one per borrowed tool" },
];

export function createOverviewPage(ctx: { live: LiveData; navigate(route: Partial<Route> & { page: Route["page"] }): void }): OverviewPage {
  const metrics = el("div", { class: "metrics" });
  const activeList = el("div");
  const maintenanceList = el("div");
  const openTool = (id: string) => ctx.navigate({ page: "equipment", tab: "all", tool: id });

  const viewAll = (tab: StatusTab) => {
    const link = el("button", { type: "button", class: "link-button" }, "View all", icon("arrowRight", "icon icon-xs"));
    link.addEventListener("click", () => ctx.navigate({ page: "equipment", tab, tool: null }));
    return link;
  };

  const element = el(
    "div",
    { class: "page-overview" },
    pageHeader("Dashboard", `${today()} · inventory overview`),
    metrics,
    el(
      "div",
      { class: "overview-grid" },
      el("section", { class: "panel", "aria-labelledby": "out-title" }, el("div", { class: "panel-head" }, el("h2", { id: "out-title" }, "Equipment in use"), viewAll("active")), activeList),
      el("section", { class: "panel", "aria-labelledby": "maint-title" }, el("div", { class: "panel-head" }, el("h2", { id: "maint-title" }, "In maintenance"), viewAll("maintenance")), maintenanceList),
    ),
  );

  function rowButton(item: Equipment, ...rest: (Node | null)[]): HTMLElement {
    const button = el("button", { type: "button", class: "list-row", "data-focus-key": `tool-${item.id}` }, iconTile("tool", "icon-tile-sm"), el("span", { class: "list-row-main" }, el("span", { class: "eq-name", dir: "auto" }, item.name), chip(item.id)), ...rest);
    button.addEventListener("click", () => openTool(item.id));
    return button;
  }

  function render(): void {
    const items = ctx.live.equipment();
    const error = ctx.live.equipmentError();
    if (error && !items) {
      metrics.replaceChildren(errorState("the inventory", error, () => ctx.live.retry()));
      activeList.replaceChildren();
      maintenanceList.replaceChildren();
      return;
    }
    if (!items) {
      metrics.replaceChildren(loadingState("Loading the inventory..."));
      return;
    }
    const counts = countTabs(items);
    keepFocus(metrics, () => metrics.replaceChildren(
      ...METRICS.map((m) => {
        const value = m.value(counts);
        const card = el(
          "button",
          { type: "button", class: `metric tone-${m.tone}`, "data-focus-key": `metric-${m.label}`, "aria-label": `${m.label}: ${value ?? "not available"}. Open in Equipment Management.` },
          el("span", { class: "metric-head" }, el("span", { class: "metric-icon" }, icon(m.icon)), el("span", { class: "metric-label" }, m.label)),
          el("span", { class: `metric-value${value === null ? " is-na" : ""}` }, value === null ? "N/A" : String(value)),
          el("span", { class: "metric-hint" }, m.hint),
        );
        card.addEventListener("click", () => ctx.navigate({ page: "equipment", tab: m.tab, tool: null }));
        return card;
      }),
    ));

    const out = filterEquipment(items, "active", "");
    keepFocus(activeList, () => activeList.replaceChildren(
      out.length === 0
        ? emptyState("box", "Nothing is out", "Every tool is in storage.")
        : el(
            "div",
            { class: "list" },
            ...out.map((item) => {
              const start = ctx.live.sessionStart(item);
              return rowButton(
                item,
                el("span", { class: "list-row-meta" }, icon("user", "icon icon-xs"), item.holderName ?? "Unknown person", sessionSince(start)),
                sessionTimer(start, true),
              );
            }),
          ),
    ));

    const broken = filterEquipment(items, "maintenance", "");
    keepFocus(maintenanceList, () => maintenanceList.replaceChildren(
      broken.length === 0
        ? emptyState("check", "Nothing in maintenance", "No tool is marked damaged.")
        : el(
            "div",
            { class: "list" },
            ...broken.map((item) => {
              const report = ctx.live.damageReport(item);
              return rowButton(
                item,
                el("span", { class: "list-row-meta" }, icon("alert", "icon icon-xs"), damageReportText(report, false)),
                report.state === "done" && report.value ? el("span", { class: "list-row-note clamp", dir: "auto" }, report.value.message) : null,
              );
            }),
          ),
    ));
  }

  render();
  return { element, update: render, destroy: () => undefined };
}
