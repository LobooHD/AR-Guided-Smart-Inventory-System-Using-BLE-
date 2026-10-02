// Search, filters and sort order for the equipment table. Pure, so it is unit tested.
import type { Condition, Equipment, Status } from "../lib/types";

export interface EquipmentFilter {
  text: string;
  status: Status | "all";
  condition: Condition | "all";
}

export const NO_FILTER: EquipmentFilter = { text: "", status: "all", condition: "all" };

export const isFiltering = (f: EquipmentFilter): boolean => f.text.trim() !== "" || f.status !== "all" || f.condition !== "all";

// Case- and accent-insensitive, so "torque" finds "Torque" and "Ali" finds "Alí".
const fold = (s: string): string => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

function matchesText(item: Equipment, words: string[]): boolean {
  const haystack = fold(
    [item.name, item.category, item.serialNumber, item.nfcTagId, item.holderName ?? "", item.lastUserName ?? ""].join(" "),
  );
  return words.every((w) => haystack.includes(w));
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Every word must match somewhere; results are sorted the way people read names ("Wrench 2" before "Wrench 10"). */
export function applyFilter(items: readonly Equipment[], filter: EquipmentFilter): Equipment[] {
  const words = fold(filter.text).split(/\s+/).filter(Boolean);
  return items
    .filter((i) => filter.status === "all" || i.status === filter.status)
    .filter((i) => filter.condition === "all" || i.condition === filter.condition)
    .filter((i) => words.length === 0 || matchesText(i, words))
    .sort((a, b) => byName.compare(a.name, b.name) || a.id.localeCompare(b.id));
}
