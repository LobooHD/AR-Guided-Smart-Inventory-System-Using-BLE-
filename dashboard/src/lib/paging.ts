// Long lists draw a page at a time, so a big inventory doesn't build thousands of nodes at once.
// Pure, so it is unit tested.

/** How many more to show after "Show more", and how many to show at first. */
export function nextLimit(current: number, step: number, total: number): number {
  return Math.min(total, current + step);
}

/** The first `limit` items, and how many are left behind "Show more". */
export function page<T>(items: readonly T[], limit: number): { shown: T[]; hidden: number } {
  const shown = items.slice(0, Math.max(0, limit));
  return { shown, hidden: items.length - shown.length };
}

/** People who have tools come first; within each group the order is kept (it is already by name). */
export function busyFirst<T>(items: readonly T[], isBusy: (item: T) => boolean): T[] {
  return [...items.filter(isBusy), ...items.filter((i) => !isBusy(i))];
}
