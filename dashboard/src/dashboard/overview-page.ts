// The Dashboard: four numbers worked out from the live tool list with the same rules as the Tools
// tabs, then the two short lists that need attention: tools in use (longest out first, with their
// timers) and tools waiting for repair.
import type { LiveData } from "../app/live-data";
import type { Route } from "../app/router";
import { emptyState, errorState, iconTile, keepFocus, loadingState, pageHeader, personName, today } from "../app/ui";
import { damageReportText, sessionTimer } from "../equipment/equipment-badges";
import { STATUS_TABS, countTabs, filterEquipment, type StatusTab } from "../equipment/equipment-status";
import { el } from "../lib/dom";
import { icon, type IconName } from "../lib/icons";
import type { Equipment } from "../lib/types";
import { byLongestOut, firstFew } from "./overview-model";

export interface OverviewPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

const METRICS: { label: string; icon: IconName; tab: StatusTab; tone: string }[] = [
  { label: "Tools", icon: "shelf", tab: "all", tone: "neutral" },
  { label: "In use", icon: "user", tab: "active", tone: "amber" },
  { label: "Available", icon: "box", tab: "idle", tone: "green" },
  { label: "Repair", icon: "wrench", tab: "maintenance", tone: "red" },
];

const emptyText = (tab: StatusTab) => STATUS_TABS.find((t) => t.id === tab)?.empty ?? "";

export function createOverviewPage(ctx: { live: LiveData; navigate(route: Partial<Route> & { page: Route["page"] }): void }): OverviewPage {
  const metrics = el("div", { class: "metrics" });
  const activeList = el("div");
  const repairList = el("div");
  const activeMore = el("div", { class: "panel-foot" });
  const repairMore = el("div", { class: "panel-foot" });
  const openTool = (id: string) => ctx.navigate({ page: "equipment", tab: "all", tool: id });

  const element = el(
    "div",
    { class: "page-overview" },
    pageHeader("Dashboard", today()),
    metrics,
    el(
      "div",
      { class: "overview-grid" },
      el("section", { class: "panel", "aria-labelledby": "out-title" }, el("div", { class: "panel-head" }, el("h2", { id: "out-title" }, "In use")), activeList, activeMore),
      el("section", { class: "panel", "aria-labelledby": "repair-title" }, el("div", { class: "panel-head" }, el("h2", { id: "repair-title" }, "Repair")), repairList, repairMore),
    ),
  );

  /** "View all N" under a list that shows only the first few. */
  function viewAll(host: HTMLElement, tab: StatusTab, total: number, shown: number): void {
    keepFocus(host, () => {
      if (total <= shown) return void host.replaceChildren();
      const link = el("button", { type: "button", class: "link-button", "data-focus-key": `all-${tab}` }, `View all ${total}`, icon("arrowRight", "icon icon-xs"));
      link.addEventListener("click", () => ctx.navigate({ page: "equipment", tab, tool: null }));
      host.replaceChildren(link);
    });
  }

  function rowButton(item: Equipment, ...rest: (Node | string | null)[]): HTMLElement {
    const button = el("button", { type: "button", class: "list-row", "data-focus-key": `tool-${item.id}` }, iconTile("tool", "icon-tile-sm"), el("span", { class: "list-row-main" }, el("span", { class: "eq-name", dir: "auto" }, item.name)), ...rest);
    button.addEventListener("click", () => openTool(item.id));
    return button;
  }

  function render(): void {
    const items = ctx.live.equipment();
    const error = ctx.live.equipmentError();
    if (error && !items) {
      metrics.replaceChildren(errorState("the tools", error, () => ctx.live.retry()));
      activeList.replaceChildren();
      repairList.replaceChildren();
      return;
    }
    if (!items) {
      metrics.replaceChildren(loadingState("Loading…"));
      return;
    }
    const counts = countTabs(items);
    keepFocus(metrics, () => metrics.replaceChildren(
      ...METRICS.map((m) => {
        const value = counts[m.tab];
        const card = el(
          "button",
          { type: "button", class: `metric tone-${m.tone}`, "data-focus-key": `metric-${m.tab}`, "aria-label": `${m.label}: ${value}. Open in Tools.` },
          el("span", { class: "metric-head" }, el("span", { class: "metric-icon" }, icon(m.icon)), el("span", { class: "metric-label" }, m.label)),
          el("span", { class: "metric-value" }, String(value)),
        );
        card.addEventListener("click", () => ctx.navigate({ page: "equipment", tab: m.tab, tool: null }));
        return card;
      }),
    ));

    const out = byLongestOut(filterEquipment(items, "active", ""), (item) => {
      const start = ctx.live.sessionStart(item);
      return start.state === "done" ? start.value : null;
    });
    const outShown = firstFew(out);
    keepFocus(activeList, () => activeList.replaceChildren(
      out.length === 0
        ? emptyState("box", emptyText("active"))
        : el(
            "div",
            { class: "list" },
            ...outShown.map((item) =>
              rowButton(
                item,
                el("span", { class: "list-row-meta" }, icon("user", "icon icon-xs"), personName(item.holderName ?? "Someone")),
                sessionTimer(ctx.live.sessionStart(item), true),
              ),
            ),
          ),
    ));
    viewAll(activeMore, "active", out.length, outShown.length);

    const broken = filterEquipment(items, "maintenance", "");
    const brokenShown = firstFew(broken);
    keepFocus(repairList, () => repairList.replaceChildren(
      broken.length === 0
        ? emptyState("check", emptyText("maintenance"))
        : el(
            "div",
            { class: "list" },
            ...brokenShown.map((item) => {
              const report = ctx.live.damageReport(item);
              return rowButton(
                item,
                el("span", { class: "list-row-meta" }, icon("alert", "icon icon-xs"), el("span", {}, ...damageReportText(report, false))),
                report.state === "done" && report.value ? el("span", { class: "list-row-note", dir: "auto" }, report.value.message) : null,
              );
            }),
          ),
    ));
    viewAll(repairMore, "maintenance", broken.length, brokenShown.length);
  }

  render();
  return { element, update: render, destroy: () => undefined };
}
