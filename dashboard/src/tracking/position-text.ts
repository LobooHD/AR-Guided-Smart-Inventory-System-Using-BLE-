// How a tool position is worded. Pure, so it is unit tested.
import { plural } from "../lib/format";
import type { ToolPosition } from "../lib/types";

/** Positions older than this are shown as stale: the receivers may be off, or the tool left the room. */
export const STALE_AFTER_MS = 2 * 60_000;

/** What a stale position is called, on the plan and in the table. */
export const STALE_WORDS = "not seen lately";

/** How far to trust the dot, from the service's confidence. Never "exact": a fix is good to a metre or three. */
export function confidenceWord(confidence: number): string {
  if (confidence >= 0.7) return "About here";
  if (confidence >= 0.3) return "Near here";
  return "Somewhere in the room";
}

/** "just now", "40 seconds ago", "3 minutes ago", "2 hours ago", or "not known" without a time. */
export function agoText(at: Date | null, now: Date): string {
  if (!at) return "not known";
  const seconds = Math.max(0, Math.round((now.getTime() - at.getTime()) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds} seconds ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${plural(minutes, "minute")} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${plural(hours, "hour")} ago`;
  return `${plural(Math.round(hours / 24), "day")} ago`;
}

export function isStale(position: ToolPosition, now: Date): boolean {
  return !position.at || now.getTime() - position.at.getTime() > STALE_AFTER_MS;
}

/** "Wrench 1, last seen 3 minutes ago": what a dot on the plan says when pointed at or read aloud. */
export function lastSeenText(name: string, position: ToolPosition, now: Date): string {
  return position.at ? `${name}, last seen ${agoText(position.at, now)}` : `${name}, not seen yet`;
}
