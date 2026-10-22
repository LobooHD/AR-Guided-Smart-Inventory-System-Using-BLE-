// What a receiver sends once a second, and the checks on it. Anything on the Wi-Fi can reach the
// service, so a report is only taken from a receiver the room knows, with that receiver's key.

import type { Room } from "./room.ts";

export type Reading = {
  /** The tool's beacon as "UUID:major:minor", the same id the phone and Firestore use. */
  beacon: string;
  /** Median signal over the report's second (dBm). */
  rssi: number;
  /** How many adverts that median rests on. */
  n: number;
};

export type Report = {
  receiverId: string;
  readings: Reading[];
};

const BeaconId = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}:(0|[1-9][0-9]{0,4}):(0|[1-9][0-9]{0,4})$/;
const MaxReadings = 64;

/** Checks one report body. Returns the report, or why it was refused (never echoed to the sender in detail). */
export function parseReport(body: unknown, rooms: Room[]): { report: Report; room: Room } | { problem: string } {
  if (!body || typeof body !== "object") return { problem: "not an object" };
  const b = body as { receiver?: unknown; key?: unknown; readings?: unknown };
  if (typeof b.receiver !== "string" || typeof b.key !== "string") return { problem: "receiver and key missing" };

  let found: { room: Room; receiverId: string } | undefined;
  for (const room of rooms) {
    const r = room.receivers.find((rc) => rc.id === b.receiver);
    if (r && sameKey(r.key, b.key)) found = { room, receiverId: r.id };
  }
  if (!found) return { problem: "unknown receiver or wrong key" };

  if (!Array.isArray(b.readings) || b.readings.length > MaxReadings) return { problem: "readings missing or too many" };
  const readings: Reading[] = [];
  for (const raw of b.readings) {
    const r = raw as { beacon?: unknown; rssi?: unknown; n?: unknown };
    if (typeof r.beacon !== "string" || !BeaconId.test(r.beacon)) return { problem: "bad beacon id" };
    if (typeof r.rssi !== "number" || !Number.isInteger(r.rssi) || r.rssi < -120 || r.rssi > 0) return { problem: "bad rssi" };
    if (typeof r.n !== "number" || !Number.isInteger(r.n) || r.n < 1 || r.n > 1000) return { problem: "bad count" };
    readings.push({ beacon: r.beacon, rssi: r.rssi, n: r.n });
  }
  return { report: { receiverId: found.receiverId, readings }, room: found.room };
}

// Compares keys without leaking, through timing, how much of a wrong key was right.
function sameKey(expected: string, given: string): boolean {
  if (expected.length !== given.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
