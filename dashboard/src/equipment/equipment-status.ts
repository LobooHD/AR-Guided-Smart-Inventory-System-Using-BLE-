// The one place that decides which status tab a tool belongs to, so the Equipment tabs, the
// top-bar counts and the Dashboard cards can never disagree. Pure, so every rule is unit tested.
//
// Four things are kept apart, because each comes from a different field and none overrides another:
//   usage        — in use when someone has borrowed it (status "issued", which always has a holder)
//   condition    — "good" or "damaged"; only a technician or admin can change it (firestore.rules)
//   availability — can be borrowed now: in storage AND good. A damaged tool on the shelf is not
//   beacon       — online / offline / unknown. Nothing records beacon sightings yet (the phone app
//                  scans locally and never writes them), so every tool is "unknown" today
// So a borrowed tool reported damaged is both In use and Needs repair, and every tool is in All.
import type { Equipment } from "../lib/types";

export type StatusTab = "all" | "active" | "idle" | "maintenance" | "offline";
export type BeaconState = "online" | "offline" | "unknown";

// The ids are what links carry (#/equipment?tab=idle), so they stay; the labels are the words the
// badges, the Home numbers and the tabs all share.
export const STATUS_TABS: readonly { id: StatusTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "In use" },
  { id: "idle", label: "Available" },
  { id: "maintenance", label: "Needs repair" },
  { id: "offline", label: "Offline" },
];

/**
 * The tabs people see. Offline is left out until something records whether a tag is switched on:
 * a tab that can only ever say "not available" is a dead end.
 */
export const SHOWN_TABS = STATUS_TABS.filter((t) => t.id !== "offline");

export const tabLabel = (id: StatusTab): string => STATUS_TABS.find((t) => t.id === id)?.label ?? "";

export const isStatusTab = (value: unknown): value is StatusTab => STATUS_TABS.some((t) => t.id === value);

export const isInUse = (item: Equipment): boolean => item.status === "issued";
export const isDamaged = (item: Equipment): boolean => item.condition === "damaged";
/** In storage and in working order, so the borrowing rules would let someone take it. */
export const isAvailable = (item: Equipment): boolean => !isInUse(item) && !isDamaged(item);

/**
 * The beacon's last known state. No collection stores beacon sightings, so this is "unknown" for
 * every tool: the dashboard reports that honestly instead of guessing "offline".
 */
export const beaconState = (item: Equipment): BeaconState => {
  void item;
  return "unknown";
};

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
    case "offline":
      return beaconState(item) === "offline";
  }
}

/** Tab counts. Offline is null while no tool has a known beacon state: "not available", not zero. */
export type TabCounts = Record<StatusTab, number | null>;

export function countTabs(items: readonly Equipment[]): TabCounts {
  const count = (tab: StatusTab) => items.filter((i) => inTab(i, tab)).length;
  const beaconKnown = items.some((i) => beaconState(i) !== "unknown");
  return {
    all: items.length,
    active: count("active"),
    idle: count("idle"),
    maintenance: count("maintenance"),
    offline: beaconKnown ? count("offline") : null,
  };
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
