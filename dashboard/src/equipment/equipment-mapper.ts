// Firestore documents to dashboard types. Every field is checked, because a document written by
// hand in the console (or by an older app) must not break the whole list. No Firebase imports, so
// this is unit tested in plain Node.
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
    name: text(d.name) || "Unnamed tool",
    category: text(d.category),
    serialNumber: text(d.serialNumber),
    beaconId: text(d.beaconId),
    locationId: text(d.locationId),
    // An "issued" tool without a holder is treated as available, matching the rules' invariant.
    status: d.status === "issued" && holderUid ? "issued" : "available",
    condition: d.condition === "damaged" ? "damaged" : "good",
    holderUid,
    holderName: holderUid ? textOrNull(d.holderName) ?? "Unknown person" : null,
    lastUserName: textOrNull(d.lastUserName),
    updatedAt: toDate(d.updatedAt),
  };
}

export function toLog(id: string, d: Data): TrackingLog {
  return {
    id,
    equipmentId: text(d.equipmentId),
    userUid: text(d.userUid),
    userName: text(d.userName) || "Unknown person",
    action: isOneOf(LOG_ACTIONS, d.action) ? d.action : null,
    at: toDate(d.at),
  };
}

export function toNote(id: string, d: Data): ConditionNote {
  return {
    id,
    authorUid: text(d.authorUid),
    authorName: text(d.authorName) || "Unknown person",
    condition: isOneOf(CONDITIONS, d.condition) ? d.condition : "good",
    message: text(d.message),
    createdAt: toDate(d.createdAt),
  };
}

export function toLocation(id: string, d: Data): StorageLocation {
  return { id, name: text(d.name).trim() || id, zone: text(d.zone) };
}
