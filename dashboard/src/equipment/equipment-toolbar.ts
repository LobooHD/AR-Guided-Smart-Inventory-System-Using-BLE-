// Search box and filter chips above the table. The chips are toggle buttons (aria-pressed), so
// their state is announced; Escape in the search box clears it.
import { el } from "../lib/dom";
import { LIMITS } from "../lib/schema";
import { NO_FILTER, type EquipmentFilter } from "./equipment-filter";

export interface EquipmentToolbar {
  element: HTMLElement;
  reset(): void;
}

type ChipGroup<K extends "status" | "condition"> = { key: K; label: string; options: [EquipmentFilter[K], string][] };

const GROUPS: [ChipGroup<"status">, ChipGroup<"condition">] = [
  { key: "status", label: "Status", options: [["all", "All"], ["available", "Available"], ["issued", "In use"]] },
  { key: "condition", label: "Condition", options: [["all", "All"], ["good", "Good"], ["damaged", "Damaged"]] },
];

export function createEquipmentToolbar(onChange: (filter: EquipmentFilter) => void): EquipmentToolbar {
  let filter: EquipmentFilter = { ...NO_FILTER };
  const search = el("input", {
    id: "equipment-search",
    type: "search",
    placeholder: "Name, serial, chip or person",
    maxlength: String(LIMITS.search),
    autocomplete: "off",
    spellcheck: "false",
  });
  const chips: HTMLButtonElement[] = [];

  const sync = () => {
    search.value = filter.text;
    for (const chip of chips) chip.setAttribute("aria-pressed", String(filter[chip.dataset.group as "status" | "condition"] === chip.dataset.value));
  };
  const update = (next: Partial<EquipmentFilter>) => {
    filter = { ...filter, ...next };
    sync();
    onChange(filter);
  };

  search.addEventListener("input", () => update({ text: search.value }));
  search.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && search.value !== "") {
      event.preventDefault();
      update({ text: "" });
    }
  });

  const groups = GROUPS.map((group) =>
    el(
      "div",
      { class: "chips", role: "group", "aria-label": group.label },
      el("span", { class: "muted chips-label" }, `${group.label}:`),
      ...group.options.map(([value, label]) => {
        const chip = el("button", { type: "button", class: "chip", "data-group": group.key, "data-value": value }, label);
        chip.addEventListener("click", () =>
          update(group.key === "status" ? { status: value as EquipmentFilter["status"] } : { condition: value as EquipmentFilter["condition"] }),
        );
        chips.push(chip);
        return chip;
      }),
    ),
  );
  sync();

  return {
    element: el(
      "div",
      { class: "toolbar" },
      el("div", { class: "search" }, el("label", { for: "equipment-search", class: "visually-hidden" }, "Search tools"), search),
      ...groups,
    ),
    reset: () => update({ ...NO_FILTER }),
  };
}
