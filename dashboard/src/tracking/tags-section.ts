// "Tags and storage places": which tool carries which tracking tag and where it is kept, with a
// filter. This is what is on record, not a live reading.
import type { LiveData } from "../app/live-data";
import { emptyState, errorState, keepFocus, loadingState } from "../app/ui";
import { placeText, tagText } from "../equipment/equipment-mapper";
import { fold, searchWords } from "../equipment/equipment-status";
import { el } from "../lib/dom";
import { plural } from "../lib/format";
import { icon } from "../lib/icons";
import { LIMITS } from "../lib/schema";
import type { Equipment } from "../lib/types";

export interface TagsSection {
  element: HTMLElement;
  render(): void;
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function createTagsSection(ctx: { live: LiveData; openTool(id: string): void }): TagsSection {
  const filter = el("input", { type: "search", id: "tag-filter", placeholder: "Filter tools", autocomplete: "off", spellcheck: "false", maxlength: String(LIMITS.search) });
  const host = el("div");
  const counts = el("p", { class: "muted", role: "status" });
  const element = el(
    "section",
    { class: "panel", "aria-labelledby": "tags-title" },
    el(
      "div",
      { class: "panel-head" },
      el("div", {}, el("h2", { id: "tags-title" }, "Tags and storage places"), counts),
      el("div", { class: "search compact" }, el("label", { for: "tag-filter", class: "visually-hidden" }, "Filter tools"), icon("search", "icon icon-sm search-icon"), filter),
    ),
    host,
  );

  function row(item: Equipment): HTMLTableRowElement {
    const open = el("button", { type: "button", class: "row-select", dir: "auto", "data-focus-key": `tool-${item.id}` }, item.name);
    open.addEventListener("click", () => ctx.openTool(item.id));
    return el(
      "tr",
      {},
      el("th", { scope: "row" }, open),
      // The long code is only in the hover text, for whoever sets the tags up.
      el("td", {}, item.beaconId ? el("span", { title: item.beaconId }, tagText(item.beaconId)) : el("span", { class: "muted" }, tagText(""))),
      el("td", {}, placeText(ctx.live.locations(), item.locationId, ctx.live.placesFailed())),
    );
  }

  function render(): void {
    const items = ctx.live.equipment();
    const error = ctx.live.equipmentError();
    if (error && !items) {
      host.replaceChildren(errorState("the tool list", error, () => ctx.live.retry()));
      return;
    }
    if (!items) {
      host.replaceChildren(loadingState("Loading tools"));
      return;
    }
    const tagged = items.filter((i) => i.beaconId).length;
    counts.textContent = `${plural(tagged, "tool")} with a tag, ${items.length - tagged} without`;
    const words = searchWords(filter.value);
    const shown = items
      .filter((i) => words.every((w) => fold(`${i.name} ${i.id} ${tagText(i.beaconId)}`).includes(w) || (w.includes(":") && fold(i.beaconId).includes(w))))
      .sort((a, b) => byName.compare(a.name, b.name) || a.id.localeCompare(b.id));
    if (items.length === 0) {
      host.replaceChildren(emptyState("shelf", "No tools yet", "Tools will appear here once they have been added."));
      return;
    }
    if (shown.length === 0) {
      const clear = el("button", { type: "button" }, "Clear filter");
      clear.addEventListener("click", () => {
        filter.value = "";
        render();
        filter.focus();
      });
      host.replaceChildren(emptyState("search", `No tools match “${filter.value.trim()}”`, "Check the spelling, or clear the filter.", clear));
      return;
    }
    keepFocus(host, () => host.replaceChildren(
      el(
        "div",
        { class: "table-wrap" },
        el(
          "table",
          { class: "data-table" },
          el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Tool"), el("th", { scope: "col" }, "Tag"), el("th", { scope: "col" }, "Kept at"))),
          el("tbody", {}, ...shown.map(row)),
        ),
      ),
    ));
  }

  filter.addEventListener("input", render);
  return { element, render };
}
