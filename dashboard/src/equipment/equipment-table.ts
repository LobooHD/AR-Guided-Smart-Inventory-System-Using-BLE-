// All tools in one table, issued and available together, like the phone's Equipment tab.
// Each tool name is a real button, so keyboard and screen reader users can pick a row; clicking
// anywhere on the row works too. Focus stays on the same tool when live updates redraw the rows.
import { el } from "../lib/dom";
import { conditionLabel, statusLabel } from "../lib/format";
import type { Equipment } from "../lib/types";

export interface EquipmentTable {
  element: HTMLElement;
  render(items: readonly Equipment[], selectedId: string | null, emptyMessage: string): void;
  focusRow(id: string): void;
}

export function createEquipmentTable(onSelect: (id: string) => void): EquipmentTable {
  const body = el("tbody");
  const table = el(
    "table",
    { class: "equipment" },
    el("caption", { class: "visually-hidden" }, "Tools. Pick one to see its details."),
    el(
      "thead",
      {},
      el(
        "tr",
        {},
        el("th", { scope: "col" }, "Tool"),
        el("th", { scope: "col" }, "Status"),
        el("th", { scope: "col" }, "Condition"),
        el("th", { scope: "col" }, "Current user"),
        el("th", { scope: "col", class: "wide-only" }, "Last user"),
      ),
    ),
    body,
  );

  const buttonFor = (id: string) =>
    [...body.querySelectorAll<HTMLButtonElement>("button.row-select")].find((b) => b.dataset.id === id) ?? null;

  function row(item: Equipment, selected: boolean): HTMLTableRowElement {
    // The button holds only the name, so that is exactly what a screen reader announces.
    const pick = el("button", { type: "button", class: "row-select", "data-id": item.id }, item.name);
    const tr = el(
      "tr",
      { class: selected ? "selected" : "", "data-id": item.id },
      el("th", { scope: "row" }, pick, item.category ? el("span", { class: "muted block" }, item.category) : null),
      el("td", {}, el("span", { class: `badge ${item.status}` }, statusLabel(item.status))),
      el("td", {}, el("span", { class: `badge ${item.condition}` }, conditionLabel(item.condition))),
      el("td", {}, item.holderName ?? "—"),
      el("td", { class: "wide-only" }, item.lastUserName ?? "—"),
    );
    if (selected) tr.setAttribute("aria-current", "true");
    // The button handles Enter and Space itself; this makes the rest of the row clickable.
    tr.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest("button") === pick) return;
      onSelect(item.id);
    });
    pick.addEventListener("click", () => onSelect(item.id));
    return tr;
  }

  return {
    element: el("div", { class: "table-wrap" }, table),
    render(items, selectedId, emptyMessage) {
      const focused = document.activeElement;
      const focusedId = focused instanceof HTMLButtonElement && body.contains(focused) ? focused.dataset.id : undefined;
      body.replaceChildren(
        ...(items.length === 0
          ? [el("tr", {}, el("td", { colspan: "5", class: "muted empty" }, emptyMessage))]
          : items.map((item) => row(item, item.id === selectedId))),
      );
      if (focusedId) buttonFor(focusedId)?.focus();
    },
    focusRow(id) {
      buttonFor(id)?.focus();
    },
  };
}
