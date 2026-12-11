// Turns a tool's measured position into one of the room's fixed place names. The assistant
// only ever says one of these names (Salem, 2026-12-11): it points the technician at an area
// and the AR does the exact finding. The names and their anchor points come from places.json.

export type Place = { room: string; name: string; x: number; z: number };

export type Position = { room: string; x: number; z: number; confidence: number; atMs: number };

/** Under this the locating service itself only means "somewhere in the room" (database schema). */
export const MinConfidence = 0.3;
/** A position older than this is reported as "last seen", not "is". */
export const FreshMs = 5 * 60_000;

export function parsePlaces(data: unknown): Place[] {
  const list = (data as { places?: unknown })?.places;
  if (!Array.isArray(list) || list.length === 0) throw new Error("places.json needs a non-empty \"places\" list");
  const seen = new Set<string>();
  return list.map((raw, i) => {
    const p = raw as Partial<Place>;
    const name = typeof p.name === "string" ? p.name.trim() : "";
    if (typeof p.room !== "string" || p.room.trim() === "") throw new Error(`places.json: place ${i + 1} has no room`);
    if (name === "" || name.length > 80) throw new Error(`places.json: place ${i + 1} needs a name of 1 to 80 characters`);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) throw new Error(`places.json: "${name}" needs numbers for x and z`);
    const key = `${p.room}\n${name.toLowerCase()}`;
    if (seen.has(key)) throw new Error(`places.json: "${name}" is listed twice for room "${p.room}"`);
    seen.add(key);
    return { room: p.room.trim(), name, x: p.x as number, z: p.z as number };
  });
}

/** The nearest named place in the position's room, or null when the room has none. Ties go to the earlier place. */
export function nearestPlace(position: { room: string; x: number; z: number }, places: readonly Place[]): Place | null {
  let best: Place | null = null;
  let bestDistance = Infinity;
  for (const place of places) {
    if (place.room !== position.room) continue;
    const distance = Math.hypot(place.x - position.x, place.z - position.z);
    if (distance < bestDistance) {
      best = place;
      bestDistance = distance;
    }
  }
  return best;
}

export type Whereabouts =
  | { kind: "place"; place: string; fresh: boolean }
  | { kind: "room-only"; room: string; fresh: boolean }
  | { kind: "unknown" };

/** What may be said about where a tool is. Code decides this; the model never sees coordinates. */
export function whereabouts(position: Position | null, places: readonly Place[], nowMs: number): Whereabouts {
  if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) return { kind: "unknown" };
  const fresh = nowMs - position.atMs <= FreshMs;
  const place = position.confidence >= MinConfidence ? nearestPlace(position, places) : null;
  return place ? { kind: "place", place: place.name, fresh } : { kind: "room-only", room: position.room, fresh };
}
