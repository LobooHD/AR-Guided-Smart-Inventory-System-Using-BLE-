import { clear, el } from "../lib/dom";
import { conditionLabel, statusLabel, summarize } from "../lib/format";
import type { Equipment } from "../lib/types";

export interface EquipmentTable {
  element: HTMLElement;
  update(items: readonly Equipment[], selectedId: string | null): void;
}

/** All tools in one table, issued and available together, like the phone's Equipment tab. */
export function createEquipmentTable(onSelect: (item: Equipment) => void): EquipmentTable {
  const summary = el("p", { class: "muted" });
  const body = el("tbody");
  const table = el(
    "table",
    {},
    el(
      "thead",
      {},
      el("tr", {}, el("th", {}, "Tool"), el("th", {}, "Status"), el("th", {}, "Condition"), el("th", {}, "With"), el("th", {}, "Last user")),
    ),
    body,
  );

  return {
    element: el("section", { class: "card" }, el("h2", {}, "Equipment"), summary, el("div", { class: "table-wrap" }, table)),
    update(items, selectedId) {
      const s = summarize(items);
      summary.textContent = `${s.total} tools · ${s.issued} in use · ${s.damaged} damaged`;
      clear(body);
      for (const item of items) {
        const row = el(
          "tr",
          { class: item.id === selectedId ? "selected" : "", tabindex: "0" },
          el("td", {}, el("strong", {}, item.name), el("div", { class: "muted" }, item.category)),
          el("td", {}, el("span", { class: `badge ${item.status}` }, statusLabel(item.status))),
          el("td", {}, el("span", { class: `badge ${item.condition}` }, conditionLabel(item.condition))),
          el("td", {}, item.holderName ?? "—"),
          el("td", {}, item.lastUserName ?? "—"),
        );
        row.addEventListener("click", () => onSelect(item));
        row.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") onSelect(item);
        });
        body.append(row);
      }
    },
  };
}
