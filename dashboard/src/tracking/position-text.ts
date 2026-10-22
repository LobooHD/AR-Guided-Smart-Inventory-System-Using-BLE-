// How a tool position is worded. Pure, so it is unit tested.
import type { ToolPosition } from "../lib/types";

/** Positions older than this are shown as stale: the receivers may be off, or the tool left the room. */
export const STALE_AFTER_MS = 2 * 60_000;

/** "Sure", "Roughly" or "Somewhere in the room", from the service's confidence. */
export function confidenceWord(confidence: number): string {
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
