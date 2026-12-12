// The one place that decides which status tab a tool belongs to, so the Tools tabs and the
// Dashboard cards can never disagree. Pure, so every rule is unit tested.
//
// Three things are kept apart, because each comes from a different field and none overrides another:
//   usage        — in use when someone has borrowed it (status "issued", which always has a holder)
//   condition    — "good" or "damaged"; only a technician or admin can change it (firestore.rules)
//   availability — can be borrowed now: in storage AND good. A damaged tool on the shelf is not
// So a borrowed tool reported damaged is both In use and Repair, and every tool is in All.
// The tab ids stay as they were, so saved links (#/equipment?tab=idle) keep working.
import type { Equipment } from "../lib/types";

export type StatusTab = "all" | "active" | "idle" | "maintenance";

export const STATUS_TABS: readonly { id: StatusTab; label: string; empty: string }[] = [
  { id: "all", label: "All", empty: "No tools yet." },
  { id: "active", label: "In use", empty: "Nothing is in use." },
  { id: "idle", label: "Available", empty: "Nothing available right now." },
  { id: "maintenance", label: "Repair", empty: "Nothing needs repair." },
];

export const isStatusTab = (value: unknown): value is StatusTab => STATUS_TABS.some((t) => t.id === value);

export const isInUse = (item: Equipment): boolean => item.status === "issued";
export const isDamaged = (item: Equipment): boolean => item.condition === "damaged";
/** In storage and in working order, so the borrowing rules would let someone take it. */
export const isAvailable = (item: Equipment): boolean => !isInUse(item) && !isDamaged(item);

export function inTab(item: Equipment, tab: StatusTab): boolean {
  switch (tab) {
    case "all":
      return true;
    case "active":
      return isInUse(item);
    case "idle":
      return isAvailable(item);
    case "maintenance":
      return isDamaged(item);
  }
}

export type TabCounts = Record<StatusTab, number>;

export function countTabs(items: readonly Equipment[]): TabCounts {
  const count = (tab: StatusTab) => items.filter((i) => inTab(i, tab)).length;
  return { all: items.length, active: count("active"), idle: count("idle"), maintenance: count("maintenance") };
}

// Case- and accent-insensitive, so "torque" finds "Torque" and "Ali" finds "Alí".
export const fold = (s: string): string => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export const searchWords = (text: string): string[] => fold(text).split(/\s+/).filter(Boolean);

/**
 * Name, ID, serial, type, who has it now, plus any extra text the caller knows (who reported
 * damage). A word with ":" in it is also looked for in the beacon ID ("1:3", or the whole
 * UUID:major:minor). Every tool shares one beacon UUID, so plain words skip the beacon, or "4f"
 * would match every tool.
 */
export function matchesSearch(item: Equipment, words: readonly string[], extra = ""): boolean {
  if (words.length === 0) return true;
  const haystack = fold([item.name, item.id, item.serialNumber, item.category, item.holderName ?? "", extra].join(" "));
  const beacon = fold(item.beaconId);
  return words.every((w) => haystack.includes(w) || (w.includes(":") && beacon.includes(w)));
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** The tools in a tab that match every search word, sorted the way people read names ("Wrench 2" before "Wrench 10"). */
export function filterEquipment(
  items: readonly Equipment[],
  tab: StatusTab,
  text: string,
  extraText: (item: Equipment) => string = () => "",
): Equipment[] {
  const words = searchWords(text);
  return items
    .filter((i) => inTab(i, tab) && matchesSearch(i, words, extraText(i)))
    .sort((a, b) => byName.compare(a.name, b.name) || a.id.localeCompare(b.id));
}
