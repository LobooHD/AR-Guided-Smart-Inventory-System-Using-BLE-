// Tools: the tabs (All, In use, Available, Needs repair) with live counts, a card for each tool in
// the chosen tab and search, and the selected tool's panel.
import type { LiveData } from "../app/live-data";
import type { Route } from "../app/router";
import { emptyState, errorState, iconTile, loadingState, pageHeader } from "../app/ui";
import { el } from "../lib/dom";
import { icon } from "../lib/icons";
import { SOMEONE, plural } from "../lib/format";
import type { Equipment } from "../lib/types";
import { createDetailPanel } from "./detail-panel";
import { damageReportText, primaryBadge, sessionTimer } from "./equipment-badges";
import { placeText } from "./equipment-mapper";
import type { EquipmentRepo } from "./equipment-repo";
import { SHOWN_TABS, countTabs, filterEquipment, isDamaged, isInUse, tabLabel, type StatusTab } from "./equipment-status";

export interface EquipmentPage {
  element: HTMLElement;
  update(): void;
  route(route: Route): void;
  search(text: string): void;
  destroy(): void;
}

/** What an empty tab says, so "nothing here" also explains what would be here. */
const TAB_EMPTY: Record<Exclude<StatusTab, "offline">, [string, string]> = {
  all: ["No tools yet", "Tools will appear here once they have been added."],
  active: ["Nothing is out", "Every tool is in storage."],
  idle: ["Nothing is available right now", "Every tool is either out or needs repair."],
  maintenance: ["Nothing needs repair", "No tool has been reported damaged."],
};

const isNarrowScreen = () => window.matchMedia("(max-width: 1099px)").matches;

export function createEquipmentPage(ctx: {
  live: LiveData;
  repo: EquipmentRepo;
  initial: Route;
  /** Resolves false when the person stayed to keep a note they were writing. */
  navigate(route: Partial<Route>, options?: { replace?: boolean }): Promise<boolean>;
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
    { class: "segmented", role: "tablist", "aria-label": "Show tools by state" },
    ...SHOWN_TABS.map((t) => {
      const count = el("span", { class: "segmented-count" }, "–");
      const button = el("button", { type: "button", role: "tab", id: `tab-${t.id}`, "aria-controls": "equipment-list" }, t.label, count);
      button.addEventListener("click", () => void ctx.navigate({ tab: t.id }, { replace: true }));
      tabButtons.set(t.id, { button, count });
      return button;
    }),
  );
  // Arrow keys move between tabs, the usual tablist behaviour.
  tabBar.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const index = SHOWN_TABS.findIndex((t) => t.id === tab);
    const next = SHOWN_TABS[(index + (event.key === "ArrowRight" ? 1 : SHOWN_TABS.length - 1)) % SHOWN_TABS.length];
    if (!next) return;
    event.preventDefault();
    void ctx.navigate({ tab: next.id }, { replace: true });
    tabButtons.get(next.id)?.button.focus();
  });

  const summary = el("p", { class: "muted", role: "status" });
  const list = el("div", { class: "eq-list", id: "equipment-list", role: "tabpanel" });
  const panel = createDetailPanel({
    live: ctx.live,
    repo: ctx.repo,
    onClose: async () => {
      const id = selectedId;
      if (!(await ctx.navigate({ tool: null }, { replace: true }))) return;
      if (id) list.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(id)}"]`)?.focus();
    },
  });

  const element = el(
    "div",
    { class: "page-equipment" },
    pageHeader("Tools", "Choose a tool to see who has it, report damage or add a note."),
    el("div", { class: "toolbar-row" }, tabBar, summary),
    el("div", { class: "equipment-layout" }, el("section", { class: "panel list-panel", "aria-label": "Tools" }, list), panel.element),
  );

  /** What the reporter's name adds to search, so "field tech" finds the tools they reported. */
  const reporterText = (item: Equipment) => {
    if (!isDamaged(item)) return "";
    const report = ctx.live.damageReport(item);
    return report.state === "done" && report.value ? report.value.authorName : "";
  };

  // One line of context under the name: who has it and for how long, what is wrong with it, or
  // where it is kept. Spans, not paragraphs: these sit inside the card's button.
  function cardLine(item: Equipment): HTMLElement {
    if (isInUse(item)) {
      return el("span", { class: "eq-line" }, icon("user", "icon icon-sm"), el("span", { class: "eq-line-text", dir: "auto" }, item.holderName ?? SOMEONE), sessionTimer(ctx.live.sessionStart(item), true));
    }
    if (isDamaged(item)) {
      return el("span", { class: "eq-line" }, icon("alert", "icon icon-sm"), el("span", { class: "eq-line-text clamp", dir: "auto" }, damageReportText(ctx.live.damageReport(item), "message")));
    }
    return el("span", { class: "eq-line" }, icon("pin", "icon icon-sm"), el("span", { class: "eq-line-text" }, placeText(ctx.live.locations(), item.locationId, ctx.live.placesFailed())));
  }

  function card(item: Equipment): HTMLElement {
    const selected = item.id === selectedId;
    const button = el(
      "button",
      { type: "button", class: `eq-card${selected ? " is-selected" : ""}`, "data-id": item.id, "aria-pressed": String(selected) },
      el("span", { class: "eq-card-head" }, iconTile("tool"), el("span", { class: "eq-name", dir: "auto" }, item.name), primaryBadge(item)),
      cardLine(item),
      // Out and damaged at once: the badge says "In use", so the damage gets its own line.
      isInUse(item) && isDamaged(item) ? el("span", { class: "eq-line is-danger" }, icon("alert", "icon icon-sm"), el("span", { class: "eq-line-text" }, tabLabel("maintenance"))) : null,
    );
    button.addEventListener("click", () => void select(item.id === selectedId ? null : item.id));
    return button;
  }

  async function select(id: string | null): Promise<void> {
    const moved = await ctx.navigate({ tool: id }, { replace: true });
    // On a narrow screen the panel covers the page, so focus goes into it.
    if (moved && id && isNarrowScreen()) panel.focusTitle();
  }

  // On a narrow screen the panel is a sheet over the page; the page behind must not scroll with it
  // (the sheet-open class only does anything at that width).
  function showPanel(open: boolean): void {
    element.classList.toggle("has-selection", open);
    document.documentElement.classList.toggle("sheet-open", open);
  }

  function render(): void {
    const items = ctx.live.equipment();
    const error = ctx.live.equipmentError();
    for (const [id, { button }] of tabButtons) {
      button.setAttribute("aria-selected", String(id === tab));
      button.tabIndex = id === tab ? 0 : -1;
    }
    list.setAttribute("aria-labelledby", `tab-${tab}`);

    if (error && !items) {
      summary.textContent = "";
      list.replaceChildren(errorState("the tool list", error, () => ctx.live.retry()));
      panel.show(null);
      showPanel(false);
      return;
    }
    if (!items) {
      list.replaceChildren(loadingState("Loading tools"));
      summary.textContent = "";
      showPanel(false);
      return;
    }

    const counts = countTabs(items);
    for (const [id, { count, button }] of tabButtons) {
      const value = counts[id];
      count.textContent = String(value ?? 0);
      button.setAttribute("aria-label", `${tabLabel(id)}: ${value ?? 0}`);
    }

    const shown = filterEquipment(items, tab, text, reporterText);
    const searching = text.trim() !== "";
    summary.textContent = searching ? `${plural(shown.length, "tool")} found for “${text.trim()}”` : plural(shown.length, "tool");

    const focusedId = document.activeElement instanceof HTMLElement && list.contains(document.activeElement) ? document.activeElement.dataset.id : undefined;
    if (shown.length > 0) {
      list.replaceChildren(...shown.map(card));
    } else if (searching) {
      const clear = el("button", { type: "button" }, "Clear search");
      clear.addEventListener("click", () => ctx.clearSearch());
      list.replaceChildren(emptyState("search", `No tools match “${text.trim()}”`, tab === "all" ? "Check the spelling, or clear the search." : `Check the spelling, clear the search, or look under ${tabLabel("all")}.`, clear));
    } else {
      const [title, hint] = TAB_EMPTY[items.length === 0 || tab === "offline" ? "all" : tab];
      list.replaceChildren(emptyState("shelf", title, hint));
    }
    if (focusedId) list.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(focusedId)}"]`)?.focus();

    // The detail panel follows the selection, even if the tool is outside the current tab or search.
    const selected = selectedId ? items.find((i) => i.id === selectedId) ?? null : null;
    if (selected) selectedSeen = true;
    if (selectedId && !selected && !selectedSeen) {
      // An old link to a tool that doesn't exist: drop it. Deferred, because this can run while the
      // page is still being built and the shell doesn't know about it yet.
      queueMicrotask(() => void ctx.navigate({ tool: null }, { replace: true }));
      showPanel(false);
      return;
    }
    panel.show(selected, selectedId !== null && selected === null);
    panel.refresh();
    showPanel(selectedId !== null);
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
    destroy() {
      document.documentElement.classList.remove("sheet-open");
      panel.destroy();
    },
  };
}
