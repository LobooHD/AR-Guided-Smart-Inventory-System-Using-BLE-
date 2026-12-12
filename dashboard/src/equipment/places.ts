// The fixed places a tool can be kept in (Salem, 2026-12-11). An admin assigns each tool one of
// them; the AI assistant repeats that name when asked where the tool is. Nothing here is measured:
// it is where the tool belongs, not where the receivers last saw it. Pure, so it is unit tested.
import type { StorageLocation } from "../lib/types";

export const STANDARD_PLACE_NAMES = [
  "middle of the room",
  "on the wall between receiver 1 and receiver 2",
  "on the wall between receiver 2 and receiver 3",
  "on the wall between receiver 3 and receiver 4",
  "on the wall between receiver 4 and receiver 1",
  "in the corner by receiver 1",
  "in the corner by receiver 2",
  "in the corner by receiver 3",
  "in the corner by receiver 4",
] as const;

export interface PlaceChoice {
  id: string;
  name: string;
}

/** The document id a standard place gets the first time it is used: "place-middle-of-the-room". */
export const standardPlaceId = (name: string): string => `place-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

/**
 * What the picker offers: the nine standard places first, in their fixed order (reusing a place
 * that already exists under the same name), then any other place already in the database, by name.
 */
export function placeChoices(existing: ReadonlyMap<string, StorageLocation>): PlaceChoice[] {
  const byName = new Map<string, string>();
  for (const place of existing.values()) if (!byName.has(place.name.trim().toLowerCase())) byName.set(place.name.trim().toLowerCase(), place.id);
  const standard = STANDARD_PLACE_NAMES.map((name) => ({ id: byName.get(name) ?? standardPlaceId(name), name }));
  const taken = new Set(standard.map((p) => p.id));
  const others = [...existing.values()]
    .filter((p) => !taken.has(p.id))
    .map((p) => ({ id: p.id, name: p.name || p.id }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return [...standard, ...others];
}
