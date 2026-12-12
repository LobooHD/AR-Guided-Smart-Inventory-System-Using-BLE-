// Tools: the status tabs (All | In use | Available | Repair) with live counts, the tool cards for
// the chosen tab and search, and the selected tool's detail panel. Below 1100px the detail is a
// sheet over the page, with a scrim; Escape or the scrim closes it.
import type { LiveData } from "../app/live-data";
import type { Route } from "../app/router";
import { emptyState, errorState, iconTile, loadingState, pageHeader, personName } from "../app/ui";
import { el } from "../lib/dom";
import { icon } from "../lib/icons";
import { plural } from "../lib/format";
import { nextLimit, page } from "../lib/paging";
import type { Equipment } from "../lib/types";
import { cardKey } from "./card-key";
import { createDetailPanel } from "./detail-panel";
import { damageReportText, primaryBadge, sessionTimer, withSinceTitle } from "./equipment-badges";
import type { EquipmentRepo } from "./equipment-repo";
import { STATUS_TABS, countTabs, filterEquipment, isDamaged, isInUse, type StatusTab } from "./equipment-status";

export interface EquipmentPage {
  element: HTMLElement;
  update(): void;
  route(route: Route): void;
  search(text: string): void;
  destroy(): void;
}

/** Cards drawn at first, and added by each "Show more". */
export const CARDS_PER_PAGE = 60;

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
  let limit = CARDS_PER_PAGE;
  // Whether the selected tool has been in the list since it was picked. If it then disappears it
  // was removed; if it never appeared (an old link), the selection is quietly dropped.
  let selectedSeen = false;
  // Cards kept by tool id, rebuilt only when what they show changed.
  const cards = new Map<string, { key: string; element: HTMLButtonElement }>();

  const tabButtons = new Map<StatusTab, { button: HTMLButtonElement; count: HTMLSpanElement }>();
  const tabBar = el(
    "div",
    { class: "segmented", role: "tablist", "aria-label": "Tool status" },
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

  const summary = el("p", { class: "muted small", role: "status" });
  const list = el("div", { class: "eq-list", id: "equipment-list", role: "tabpanel" });
  const more = el("button", { type: "button", class: "show-more" }, "Show more");
  more.hidden = true;
  more.addEventListener("click", () => {
    const items = ctx.live.equipment() ?? [];
    limit = nextLimit(limit, CARDS_PER_PAGE, items.length);
    render();
  });

  const closeDetail = () => {
    const id = selectedId;
    ctx.navigate({ tool: null }, { replace: true });
    if (id) list.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(id)}"]`)?.focus();
  };
  const panel = createDetailPanel({ live: ctx.live, repo: ctx.repo, onClose: closeDetail });
  // Below 1100px the detail is a sheet; the scrim behind it closes it.
  const scrim = el("div", { class: "detail-scrim", "aria-hidden": "true" });
  scrim.addEventListener("click", closeDetail);
  const onKey = (event: KeyboardEvent) => {
    // An open action form or the search box handles its own Escape first.
    if (event.key !== "Escape" || event.defaultPrevented || !selectedId || !isNarrowScreen()) return;
    event.preventDefault();
    closeDetail();
  };
  window.addEventListener("keydown", onKey);

  const element = el(
    "div",
    { class: "page-equipment" },
    pageHeader("Tools"),
    el("div", { class: "toolbar-row" }, tabBar, summary),
    el("div", { class: "equipment-layout" }, el("section", { class: "list-panel", "aria-label": "Tools" }, list, more), scrim, panel.element),
  );

  const placeName = (item: Equipment) => {
    const place = ctx.live.locations()?.get(item.locationId);
    return place ? [place.name, place.zone].filter(Boolean).join(" · ") : "No storage place";
  };

  /** What the reporter's name adds to search, so "field tech" finds the tools they reported. */
  const reporterText = (item: Equipment) => {
    if (!isDamaged(item)) return "";
    const report = ctx.live.damageReport(item);
    return report.state === "done" && report.value ? report.value.authorName : "";
  };

  // Spans, not paragraphs: these sit inside the card's button.
  function cardLines(item: Equipment): HTMLElement[] {
    const lines: HTMLElement[] = [];
    if (isInUse(item)) {
      const start = ctx.live.sessionStart(item);
      lines.push(
        el(
          "span",
          { class: "eq-line" },
          icon("user", "icon icon-sm"),
          // The timer already says how long; the start time is its tooltip and is in the detail panel.
          el("span", { class: "eq-line-text" }, "With ", personName(item.holderName ?? "Someone")),
          withSinceTitle(sessionTimer(start, true), start),
        ),
      );
    }
    if (isDamaged(item)) {
      lines.push(el("span", { class: "eq-line is-danger" }, icon("alert", "icon icon-sm"), el("span", { class: "eq-line-text" }, ...damageReportText(ctx.live.damageReport(item), true))));
    }
    if (!isInUse(item)) lines.push(el("span", { class: "eq-line" }, icon("pin", "icon icon-sm"), el("span", { class: "eq-line-text" }, placeName(item))));
    return lines;
  }

  function card(item: Equipment): HTMLButtonElement {
    const key = cardKey(item, placeName(item), ctx.live.sessionStart(item), ctx.live.damageReport(item));
    const kept = cards.get(item.id);
    const button =
      kept && kept.key === key
        ? kept.element
        : (() => {
            const fresh = el(
              "button",
              { type: "button", class: "eq-card", "data-id": item.id },
              el("span", { class: "eq-card-head" }, iconTile("tool"), el("span", { class: "eq-card-title" }, el("span", { class: "eq-name", dir: "auto" }, item.name)), primaryBadge(item)),
              ...cardLines(item),
              item.category || (isInUse(item) && isDamaged(item))
                ? el(
                    "span",
                    { class: "eq-card-foot" },
                    item.category ? el("span", { class: "tag" }, item.category) : null,
                    isInUse(item) && isDamaged(item) ? el("span", { class: "tag tone-red" }, "Needs repair") : null,
                  )
                : null,
            );
            fresh.addEventListener("click", () => select(fresh.dataset.id === selectedId ? null : (fresh.dataset.id ?? null)));
            cards.set(item.id, { key, element: fresh });
            return fresh;
          })();
    const selected = item.id === selectedId;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
    return button;
  }

  function select(id: string | null): void {
    ctx.navigate({ tool: id }, { replace: true });
    if (id && isNarrowScreen()) panel.focusTitle();
  }

  /** Puts the cards in place, moving only the ones that changed, so focus and timers survive. */
  function placeCards(shown: Equipment[]): void {
    const focused = document.activeElement instanceof HTMLElement && list.contains(document.activeElement) ? document.activeElement : null;
    const wanted = shown.map(card);
    const keep = new Set(shown.map((i) => i.id));
    for (const id of cards.keys()) if (!keep.has(id)) cards.delete(id);
    // Anything that isn't one of the wanted cards (an empty state, a loading line) goes.
    for (const child of [...list.children]) if (!wanted.includes(child as HTMLButtonElement)) child.remove();
    wanted.forEach((node, index) => {
      if (list.children[index] !== node) list.insertBefore(node, list.children[index] ?? null);
    });
    // A card that moved, or was rebuilt, takes keyboard focus back.
    const id = focused?.dataset.id;
    if (focused && document.activeElement !== focused && id) list.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  }

  function showOnly(node: HTMLElement): void {
    cards.clear();
    list.replaceChildren(node);
    more.hidden = true;
  }

  function render(): void {
    const items = ctx.live.equipment();
    const error = ctx.live.equipmentError();
    for (const [id, { button }] of tabButtons) {
      button.setAttribute("aria-selected", String(id === tab));
      button.tabIndex = id === tab ? 0 : -1;
    }
    list.setAttribute("aria-labelledby", `tab-${tab}`);
    element.classList.toggle("has-selection", selectedId !== null);

    if (error && !items) {
      summary.textContent = "";
      showOnly(errorState("the tools", error, () => ctx.live.retry()));
      panel.show(null);
      return;
    }
    if (!items) {
      showOnly(loadingState("Loading…"));
      summary.textContent = "";
      return;
    }

    const counts = countTabs(items);
    for (const [id, { count, button }] of tabButtons) {
      count.textContent = String(counts[id]);
      button.setAttribute("aria-label", `${STATUS_TABS.find((t) => t.id === id)?.label}: ${counts[id]}`);
    }

    const matching = filterEquipment(items, tab, text, reporterText);
    const searching = text.trim() !== "";
    summary.textContent = searching ? `${plural(matching.length, "match", "matches")} for “${text.trim()}”` : "";

    if (matching.length > 0) {
      const { shown, hidden } = page(matching, limit);
      placeCards(shown);
      more.hidden = hidden === 0;
    } else if (searching) {
      const clear = el("button", { type: "button" }, "Clear search");
      clear.addEventListener("click", () => ctx.clearSearch());
      showOnly(emptyState("search", "No tools match", `Nothing matches “${text.trim()}”.`, clear));
    } else {
      showOnly(emptyState("shelf", STATUS_TABS.find((t) => t.id === tab)?.empty ?? "No tools yet."));
    }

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
  }

  panel.show(null);
  render();

  return {
    element,
    update: render,
    route(next) {
      if (next.tool !== selectedId) selectedSeen = false;
      if (next.tab !== tab) limit = CARDS_PER_PAGE;
      tab = next.tab;
      selectedId = next.tool;
      render();
    },
    search(next) {
      if (next !== text) limit = CARDS_PER_PAGE;
      text = next;
      render();
    },
    destroy: () => {
      window.removeEventListener("keydown", onKey);
      panel.destroy();
    },
  };
}
