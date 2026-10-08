// Checks dummy-data.json against the same limits firestore.rules enforces, before anything is
// written. The seed uses the Admin SDK, which skips the rules, so without this a typo would land
// in the database and only show up as a broken demo.
import { CONDITIONS, ROLES, type SeedData } from "./types.ts";

// Real chip UIDs (uppercase hex, 4 to 10 bytes), or the TODO-NFC-n placeholders used until the
// stickers are scanned.
const CHIP_ID = /^(?:(?:[0-9A-F]{2}){4,10}|TODO-NFC-\d+)$/;
const EMAIL = /^[^@ ]+@[^@ ]+$/;
// iBeacon "UUID:major:minor", the same shape firestore.rules (isBeaconId) accepts.
const BEACON_ID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}(?::(?:0|[1-9]\d{0,3}|[1-5]\d{4}|6[0-4]\d{3}|65[0-4]\d{2}|655[0-2]\d|6553[0-5])){2}$/;

const filled = (value: unknown, max: number): boolean =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;
const short = (value: unknown, max: number): boolean => typeof value === "string" && value.length <= max;
const coordinate = (value: unknown): boolean => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1000;

function duplicates(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((v) => (seen.has(v) ? true : (seen.add(v), false)));
}

export function validateSeed(data: SeedData): string[] {
  const problems: string[] = [];
  const problem = (where: string, what: string) => problems.push(`${where}: ${what}`);

  const users = new Map(data.users.map((u) => [u.key, u]));
  for (const key of duplicates(data.users.map((u) => u.key))) problem(`users.${key}`, "key is used twice");
  for (const email of duplicates(data.users.map((u) => u.email.toLowerCase()))) problem("users", `email ${email} is used twice`);
  for (const u of data.users) {
    const where = `users.${u.key}`;
    if (!filled(u.displayName, 80)) problem(where, "displayName must be 1 to 80 characters");
    if (!short(u.email, 254) || !EMAIL.test(u.email)) problem(where, "email is not an email address");
    if (!filled(u.employeeId, 32)) problem(where, "employeeId must be 1 to 32 characters");
    if (!ROLES.includes(u.role)) problem(where, `role must be one of ${ROLES.join(", ")}`);
  }
  const admin = users.get("admin");
  if (!admin || admin.role !== "admin" || admin.active === false) problem("users", "needs an active user with key 'admin' and role 'admin'");

  const locations = new Set(data.locations.map((l) => l.id));
  for (const id of duplicates(data.locations.map((l) => l.id))) problem(`locations.${id}`, "id is used twice");
  for (const l of data.locations) {
    const where = `locations.${l.id}`;
    if (!filled(l.name, 80)) problem(where, "name must be 1 to 80 characters");
    if (!short(l.zone, 80)) problem(where, "zone must be at most 80 characters");
    if (!coordinate(l.position?.x) || !coordinate(l.position?.y) || !coordinate(l.position?.z)) {
      problem(where, "position needs numeric x, y and z within 1000 m of the marker");
    }
  }

  const equipment = new Map(data.equipment.map((e) => [e.id, e]));
  for (const id of duplicates(data.equipment.map((e) => e.id))) problem(`equipment.${id}`, "id is used twice");
  for (const tag of duplicates(data.equipment.map((e) => e.nfcTagId))) problem("equipment", `chip ${tag} is on two tools`);
  for (const beacon of duplicates(data.equipment.map((e) => e.beaconId).filter((b) => b !== ""))) {
    problem("equipment", `beacon ${beacon} is on two tools`);
  }
  for (const e of data.equipment) {
    const where = `equipment.${e.id}`;
    if (!filled(e.name, 80)) problem(where, "name must be 1 to 80 characters");
    if (!short(e.category, 60)) problem(where, "category must be at most 60 characters");
    if (!short(e.serialNumber, 60)) problem(where, "serialNumber must be at most 60 characters");
    if (!CHIP_ID.test(e.nfcTagId)) problem(where, "nfcTagId must be uppercase hex (4 to 10 bytes) or TODO-NFC-<n>");
    if (e.beaconId !== "" && !BEACON_ID.test(e.beaconId)) problem(where, "beaconId must be UUID:major:minor (UUID uppercase with dashes) or empty");
    if (!locations.has(e.locationId)) problem(where, `locationId '${e.locationId}' is not in locations`);
    if (!CONDITIONS.includes(e.condition)) problem(where, `condition must be one of ${CONDITIONS.join(", ")}`);
    if (e.issuedTo !== null) {
      const holder = users.get(e.issuedTo);
      if (!holder) problem(where, `issuedTo '${e.issuedTo}' is not a user key`);
      else if (holder.active === false) problem(where, `issuedTo '${e.issuedTo}' is a disabled account`);
      if (e.condition === "damaged") problem(where, "a damaged tool cannot be issued");
    }
    if (e.lastUser != null && !users.has(e.lastUser)) problem(where, `lastUser '${e.lastUser}' is not a user key`);
  }

  const lastNote = new Map<string, string>();
  data.conditionNotes.forEach((n, i) => {
    const where = `conditionNotes[${i}]`;
    const author = users.get(n.author);
    if (!equipment.has(n.equipmentId)) problem(where, `equipmentId '${n.equipmentId}' is not in equipment`);
    if (!author) problem(where, `author '${n.author}' is not a user key`);
    else if (author.role === "employee") problem(where, "only technicians and admins write notes");
    if (!CONDITIONS.includes(n.condition)) problem(where, `condition must be one of ${CONDITIONS.join(", ")}`);
    if (!filled(n.message, 500)) problem(where, "message must be 1 to 500 characters");
    lastNote.set(n.equipmentId, n.condition);
  });
  for (const [equipmentId, condition] of lastNote) {
    const tool = equipment.get(equipmentId);
    if (tool && tool.condition !== condition) {
      problem(`equipment.${equipmentId}`, `is '${tool.condition}' but its newest note says '${condition}'`);
    }
  }

  return problems;
}
