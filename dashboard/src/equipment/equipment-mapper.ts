// Firestore documents to dashboard types. Every field is checked, because a document written by
// hand in the console (or by an older app) must not break the whole list. No Firebase imports, so
// this is unit tested in plain Node.
import { NO_TOOL_NAME, SOMEONE } from "../lib/format";
import { CONDITIONS, LOG_ACTIONS, isOneOf } from "../lib/schema";
import type { ConditionNote, Equipment, StorageLocation, TrackingLog } from "../lib/types";

type Data = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const textOrNull = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

/** Firestore Timestamps (anything with toDate()) become Dates; anything else, or a pending server time, is null. */
export function toDate(value: unknown): Date | null {
  if (typeof value !== "object" || value === null) return null;
  const toDateFn = (value as { toDate?: unknown }).toDate;
  if (typeof toDateFn !== "function") return null;
  const date = toDateFn.call(value) as unknown;
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
}

export function toEquipment(id: string, d: Data): Equipment {
  const holderUid = textOrNull(d.holderUid);
  return {
    id,
    name: text(d.name) || NO_TOOL_NAME,
    category: text(d.category),
    serialNumber: text(d.serialNumber),
    beaconId: text(d.beaconId),
    locationId: text(d.locationId),
    // An "issued" tool without a holder is treated as available, matching the rules' invariant.
    status: d.status === "issued" && holderUid ? "issued" : "available",
    condition: d.condition === "damaged" ? "damaged" : "good",
    holderUid,
    holderName: holderUid ? textOrNull(d.holderName) ?? SOMEONE : null,
    lastUserName: textOrNull(d.lastUserName),
    updatedAt: toDate(d.updatedAt),
  };
}

export function toLog(id: string, d: Data): TrackingLog {
  return {
    id,
    equipmentId: text(d.equipmentId),
    userUid: text(d.userUid),
    userName: text(d.userName) || SOMEONE,
    action: isOneOf(LOG_ACTIONS, d.action) ? d.action : null,
    at: toDate(d.at),
  };
}

export function toNote(id: string, d: Data): ConditionNote {
  return {
    id,
    authorUid: text(d.authorUid),
    authorName: text(d.authorName) || SOMEONE,
    condition: isOneOf(CONDITIONS, d.condition) ? d.condition : "good",
    message: text(d.message),
    createdAt: toDate(d.createdAt),
  };
}

export function toLocation(id: string, d: Data): StorageLocation {
  // Never the document id as a name: "loc-3" on a card reads like something broke.
  return { id, name: text(d.name).trim() || "Place without a name", zone: text(d.zone) };
}

/**
 * Where a tool is kept, in words: the place and its zone, or plainly that it isn't known.
 * `failed` means the places couldn't be loaded, which is not the same as the place not existing.
 */
export function placeText(places: ReadonlyMap<string, StorageLocation> | null, locationId: string, failed = false): string {
  if (locationId === "") return "No storage place set";
  const place = places?.get(locationId);
  if (!place && failed) return "Place not shown right now";
  if (!place) return places ? "Storage place not found" : "Finding the storage place";
  return [place.name, place.zone].filter(Boolean).join(", ");
}

/**
 * A tool's tracking tag in a few characters. The stored id is a 36-character code every tag shares
 * plus two numbers; the last number is the one that tells tags apart, so that is what is shown.
 */
export function tagText(beaconId: string): string {
  if (beaconId.trim() === "") return "No tag";
  const parts = beaconId.split(":");
  const [major, minor] = [parts[1] ?? "", parts[2] ?? ""];
  if (parts.length !== 3 || major === "" || minor === "") return "Has a tag";
  // Tools are all group 1; anything else keeps its group so two tags can't look the same.
  return major === "1" ? `Tag ${minor}` : `Tag ${major}:${minor}`;
}
