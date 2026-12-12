// What a tool card shows, as one string. A card whose key hasn't changed is kept as it is on a live
// update (its timer keeps ticking, focus and hover stay put); one whose key changed is rebuilt.
// Pure, so it is unit tested.
import type { Lookup } from "../app/live-data";
import type { ConditionNote, Equipment } from "../lib/types";

const lookupKey = <T,>(lookup: Lookup<T>, value: (v: T) => unknown): unknown =>
  lookup.state === "done" ? ["done", value(lookup.value)] : lookup.state;

export function cardKey(
  item: Equipment,
  place: string,
  start: Lookup<Date | null>,
  report: Lookup<ConditionNote | null>,
): string {
  return JSON.stringify([
    item.name, item.status, item.condition, item.holderName, item.category, place,
    lookupKey(start, (d) => d?.getTime() ?? null),
    lookupKey(report, (r) => (r ? [r.id, r.authorName, r.message, r.createdAt?.getTime() ?? null] : null)),
  ]);
}
