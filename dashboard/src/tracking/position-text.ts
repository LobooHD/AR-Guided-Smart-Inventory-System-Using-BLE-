// How a tool position is worded. Pure, so it is unit tested.
import type { RoomPlan, ToolPosition } from "../lib/types";

/** Positions older than this are shown as stale: the receivers may be off, or the tool left the room. */
export const STALE_AFTER_MS = 2 * 60_000;

/** "Sure", "Roughly" or "Somewhere in the room", from the service's confidence (the Accuracy column). */
export function accuracyWord(confidence: number): string {
  if (confidence >= 0.7) return "Sure";
  if (confidence >= 0.3) return "Roughly";
  return "Somewhere in the room";
}

/** "just now", "40 s ago", "3 min ago", "2 h ago", or "unknown" without a time. */
export function agoText(at: Date | null, now: Date): string {
  if (!at) return "unknown";
  const seconds = Math.max(0, Math.round((now.getTime() - at.getTime()) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

export function isStale(position: ToolPosition, now: Date): boolean {
  return !position.at || now.getTime() - position.at.getTime() > STALE_AFTER_MS;
}

/** "2.5 m, 4.0 m" in the room's metres. */
export function coordinatesText(position: ToolPosition): string {
  return `${position.x.toFixed(1)} m, ${position.z.toFixed(1)} m`;
}

/** For a dot nobody has heard lately: "last seen 5 min ago", or "not heard" without a time. */
export function lastSeenText(at: Date | null, now: Date): string {
  return at ? `last seen ${agoText(at, now)}` : "not heard";
}

/** Signals over this far from a rectangle (dB) mean a sensor has probably moved off its corner. */
const ROOM_SHAPE_LIMIT_DB = 9;

/** A room the sensors measured themselves: "6.0 × 8.0 m", or a warning when the shape looks off. */
export function roomSizeText(room: Pick<RoomPlan, "bounds" | "layoutResidualDb">): string {
  if (room.layoutResidualDb !== null && room.layoutResidualDb > ROOM_SHAPE_LIMIT_DB) return "The room shape looks off. A sensor may have moved.";
  const { bounds } = room;
  return `${(bounds.maxX - bounds.minX).toFixed(1)} × ${(bounds.maxZ - bounds.minZ).toFixed(1)} m`;
}
