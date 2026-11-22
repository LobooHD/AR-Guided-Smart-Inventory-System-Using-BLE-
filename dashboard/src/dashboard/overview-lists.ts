// Which tools the Home page lists, and in what order. Pure, so it is unit tested.
import type { Equipment } from "../lib/types";

/** How many rows each Home list shows before "See all". */
export const HOME_LIST_SIZE = 5;

/**
 * Borrowed tools, the one that has been out longest first, because that is the one to ask about.
 * Tools whose start isn't known go last (they can't be compared), in the order they came.
 */
export function longestOutFirst(items: readonly Equipment[], startOf: (item: Equipment) => Date | null): Equipment[] {
  const time = (item: Equipment) => startOf(item)?.getTime() ?? Number.POSITIVE_INFINITY;
  return [...items].sort((a, b) => time(a) - time(b));
}

/** Damaged tools, the newest report first. Tools whose report isn't known go last. */
export function newestReportFirst(items: readonly Equipment[], reportedAt: (item: Equipment) => Date | null): Equipment[] {
  const time = (item: Equipment) => reportedAt(item)?.getTime() ?? Number.NEGATIVE_INFINITY;
  return [...items].sort((a, b) => time(b) - time(a));
}
