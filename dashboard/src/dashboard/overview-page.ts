// Home: four numbers worked out from the live tool list with the same rules as the Tools tabs,
// then the two short lists that need attention: what has been out longest, and what was reported
// damaged most recently.
import type { LiveData } from "../app/live-data";
import type { Route } from "../app/router";
import { emptyState, errorState, iconTile, keepFocus, loadingState, pageHeader, today } from "../app/ui";
import { damageReportText, sessionTimer } from "../equipment/equipment-badges";
import { countTabs, filterEquipment, tabLabel, type StatusTab } from "../equipment/equipment-status";
import { el } from "../lib/dom";
import { SOMEONE, plural } from "../lib/format";
import { icon, type IconName } from "../lib/icons";
import type { Equipment } from "../lib/types";
import { HOME_LIST_SIZE, longestOutFirst, newestReportFirst } from "./overview-lists";

export interface OverviewPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

const METRICS: { tab: StatusTab; label: string; icon: IconName; tone: string; hint: string }[] = [
  { tab: "all", label: "All tools", icon: "shelf", tone: "neutral", hint: "Everything on the list" },
  { tab: "active", label: tabLabel("active"), icon: "user", tone: "amber", hint: "Out with someone now" },
  { tab: "idle", label: tabLabel("idle"), icon: "check", tone: "green", hint: "In storage and ready" },
  { tab: "maintenance", label: tabLabel("maintenance"), icon: "alert", tone: "red", hint: "Waiting to be fixed" },
];

export function createOverviewPage(ctx: { live: LiveData; navigate(route: Partial<Route> & { page: Route["page"] }): void }): OverviewPage {
  const metrics = el("div", { class: "metrics" });
  const outList = el("div");
  const repairList = el("div");
  const openTool = (id: string) => ctx.navigate({ page: "equipment", tab: "all", tool: id });
  const openTab = (tab: StatusTab) => ctx.navigate({ page: "equipment", tab, tool: null });

  const element = el(
    "div",
    { class: "page-overview" },
    pageHeader("Home", today()),
    metrics,
    el(
      "div",
      { class: "overview-grid" },
      el("section", { class: "panel", "aria-labelledby": "out-title" }, el("h2", { id: "out-title" }, "Out the longest"), outList),
      el("section", { class: "panel", "aria-labelledby": "repair-title" }, el("h2", { id: "repair-title" }, "Needs repair"), repairList),
    ),
  );

  function row(item: Equipment, ...rest: (Node | null)[]): HTMLElement {
    const button = el("button", { type: "button", class: "list-row", "data-focus-key": `tool-${item.id}` }, iconTile("tool", "icon-tile-sm"), el("span", { class: "eq-name", dir: "auto" }, item.name), ...rest);
    button.addEventListener("click", () => openTool(item.id));
    return button;
  }

  /** The first few rows, then one wide button to the full list when there are more. */
  function shortList(all: Equipment[], draw: (item: Equipment) => HTMLElement, tab: StatusTab, seeAll: string): HTMLElement {
    const more = el("button", { type: "button", class: "see-all", "data-focus-key": `all-${tab}` }, seeAll, icon("arrowRight", "icon icon-sm"));
    more.addEventListener("click", () => openTab(tab));
    return el("div", { class: "list" }, ...all.slice(0, HOME_LIST_SIZE).map(draw), all.length > HOME_LIST_SIZE ? more : null);
  }

  function render(): void {
    const items = ctx.live.equipment();
    const error = ctx.live.equipmentError();
    if (error && !items) {
      metrics.replaceChildren(errorState("the tool list", error, () => ctx.live.retry()));
      outList.replaceChildren();
      repairList.replaceChildren();
      return;
    }
    if (!items) {
      metrics.replaceChildren(loadingState("Loading tools"));
      return;
    }
    const counts = countTabs(items);
    keepFocus(metrics, () => metrics.replaceChildren(
      ...METRICS.map((m) => {
        const value = counts[m.tab] ?? 0;
        const card = el(
          "button",
          { type: "button", class: `metric tone-${m.tone}`, "data-focus-key": `metric-${m.tab}`, "aria-label": `${m.label}: ${value}. Press to see the list.` },
          el("span", { class: "metric-head" }, el("span", { class: "metric-icon" }, icon(m.icon)), el("span", { class: "metric-label" }, m.label)),
          el("span", { class: "metric-value" }, String(value)),
          el("span", { class: "metric-hint" }, m.hint),
        );
        card.addEventListener("click", () => openTab(m.tab));
        return card;
      }),
    ));

    const startOf = (item: Equipment) => {
      const start = ctx.live.sessionStart(item);
      return start.state === "done" ? start.value : null;
    };
    const out = longestOutFirst(filterEquipment(items, "active", ""), startOf);
    keepFocus(outList, () => outList.replaceChildren(
      out.length === 0
        ? emptyState("check", "Nothing is out", "Every tool is in storage.")
        : shortList(
            out,
            (item) => row(item, sessionTimer(ctx.live.sessionStart(item), true), el("span", { class: "list-row-meta" }, icon("user", "icon icon-sm"), el("span", { dir: "auto" }, item.holderName ?? SOMEONE))),
            "active",
            `See all ${plural(out.length, "tool")} out`,
          ),
    ));

    const reportedAt = (item: Equipment) => {
      const report = ctx.live.damageReport(item);
      return report.state === "done" ? report.value?.createdAt ?? null : null;
    };
    const broken = newestReportFirst(filterEquipment(items, "maintenance", ""), reportedAt);
    keepFocus(repairList, () => repairList.replaceChildren(
      broken.length === 0
        ? emptyState("check", "Nothing needs repair", "No tool has been reported damaged.")
        : shortList(
            broken,
            (item) => {
              const report = ctx.live.damageReport(item);
              const hasMessage = report.state === "done" && report.value !== null && report.value.message.trim() !== "";
              return row(
                item,
                el("span", { class: "list-row-meta clamp", dir: "auto" }, damageReportText(report, "message")),
                hasMessage ? el("span", { class: "list-row-meta" }, damageReportText(report, "who")) : null,
              );
            },
            "maintenance",
            `See all ${plural(broken.length, "tool")} that need repair`,
          ),
    ));
  }

  render();
  return { element, update: render, destroy: () => undefined };
}
