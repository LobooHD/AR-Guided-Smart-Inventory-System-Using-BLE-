// What the Dashboard lists show, and in which order. Pure, so it is unit tested.
import type { Equipment } from "../lib/types";

/** How many tools each Dashboard list shows before "View all N". */
export const OVERVIEW_LIST_SIZE = 5;

export const firstFew = <T,>(list: readonly T[], size = OVERVIEW_LIST_SIZE): T[] => list.slice(0, size);

/**
 * Tools in use, the one out longest first. A tool whose start isn't known yet goes last, so the
 * list doesn't jump around while those load; ties keep the order they came in (by name).
 */
export function byLongestOut(items: readonly Equipment[], startOf: (item: Equipment) => Date | null): Equipment[] {
  const time = (item: Equipment) => startOf(item)?.getTime() ?? Infinity;
  return items
    .map((item, index) => ({ item, index, at: time(item) }))
    .sort((a, b) => (a.at === b.at ? a.index - b.index : a.at < b.at ? -1 : 1))
    .map((x) => x.item);
}
