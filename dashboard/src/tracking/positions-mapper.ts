// Firestore documents from the locating service to dashboard types. Checked field by field like
// the equipment mapper: a half-written document must not take the map down. No Firebase imports.
import { toDate } from "../equipment/equipment-mapper";
import type { RoomPlan, ToolPosition } from "../lib/types";

type Data = Record<string, unknown>;

const number = (value: unknown, fallback = 0): number => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

export function toPosition(beaconId: string, d: Data): ToolPosition {
  return {
    beaconId,
    kind: d.kind === "person" ? "person" : "tool",
    roomId: text(d.room),
    x: number(d.x),
    z: number(d.z),
    confidence: Math.min(1, Math.max(0, number(d.confidence))),
    receivers: Math.max(0, Math.trunc(number(d.receivers))),
    at: toDate(d.at),
  };
}

/** null when the document can't be drawn (no usable box). */
export function toRoomPlan(id: string, d: Data): RoomPlan | null {
  const b = (typeof d.bounds === "object" && d.bounds !== null ? d.bounds : {}) as Data;
  const bounds = { minX: number(b.minX, NaN), maxX: number(b.maxX, NaN), minZ: number(b.minZ, NaN), maxZ: number(b.maxZ, NaN) };
  if (![bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ].every(Number.isFinite) || bounds.minX >= bounds.maxX || bounds.minZ >= bounds.maxZ) return null;
  const receivers = Array.isArray(d.receivers)
    ? d.receivers
        .filter((r): r is Data => typeof r === "object" && r !== null)
        .map((r) => ({ id: text(r.id) || "?", x: number(r.x), z: number(r.z) }))
    : [];
  return {
    id,
    name: text(d.name).trim() || id,
    bounds,
    receivers,
    layout: d.layout === "auto" ? "auto" : "measured",
    layoutResidualDb: typeof d.layoutResidualDb === "number" && Number.isFinite(d.layoutResidualDb) ? d.layoutResidualDb : null,
  };
}
