// Shared setup for the rules tests: one emulator environment, a known starting dataset,
// and helpers that write equipment changes the same way the app and dashboard do.
import { readFileSync } from "node:fs";
import {
  initializeTestEnvironment,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  Timestamp,
  collection,
  doc,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";

// The test SDK hands out the compat Firestore type; the modular functions accept it at runtime.
export type TestDb = ReturnType<RulesTestContext["firestore"]>;
export const modular = (db: TestDb): Firestore => db as unknown as Firestore;

export const UID = {
  admin: "u-admin",
  admin2: "u-admin-2",
  tech: "u-tech",
  employee: "u-employee",
  otherEmployee: "u-employee-2",
  disabled: "u-disabled",
  // Signed in to Firebase Auth, but no users/{uid} profile was ever created.
  noProfile: "u-no-profile",
} as const;

export const NAME: Record<string, string> = {
  [UID.admin]: "Administrator",
  [UID.admin2]: "Second Admin",
  [UID.tech]: "Field Technician",
  [UID.employee]: "Employee One",
  [UID.otherEmployee]: "Employee Two",
  [UID.disabled]: "Old Account",
};

/** Display name for a uid; accounts without a profile get a placeholder so writes reach the rules. */
export const nameOf = (uid: string): string => NAME[uid] ?? "Unknown Person";

// Each fixture tool has its own chip, and tags/{chip} points back at it, like the seed data.
export const TAG = {
  "available-good": "04AABBCCDDEE01",
  "available-damaged": "04AABBCCDDEE02",
  "issued-to-employee": "04AABBCCDDEE03",
} as const;

// The fixture tools share one beacon id; nothing in the rules makes beacons unique.
export const BEACON = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1";

export const LOCATION = "loc-1";
export const EXISTING_LOG = "log-existing";

export async function createEnv(): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: "demo-gp-rules",
    firestore: { rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8") },
  });
}

export function user(uid: string, role: string, active = true) {
  return {
    displayName: NAME[uid],
    email: `${uid}@gp.test`,
    employeeId: uid.toUpperCase(),
    role,
    active,
    createdAt: Timestamp.now(),
  };
}

export function equipment(overrides: Record<string, unknown> = {}) {
  return {
    name: "Torque Wrench",
    category: "Hand tool",
    serialNumber: "TW-1",
    nfcTagId: TAG["available-good"],
    beaconId: BEACON,
    locationId: LOCATION,
    status: "available",
    condition: "good",
    holderUid: null,
    holderName: null,
    lastUserUid: null,
    lastUserName: null,
    lastLogId: "seed",
    updatedAt: Timestamp.now(),
    updatedBy: UID.admin,
    ...overrides,
  };
}

export const location = (overrides: Record<string, unknown> = {}) => ({
  name: "Shelf A, row 1",
  zone: "Workshop",
  position: { x: 1.5, y: 0, z: 3 },
  ...overrides,
});

// Puts the world into a known state, bypassing the rules (like the seed script does).
export async function resetData(env: RulesTestEnvironment): Promise<void> {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = modular(ctx.firestore());
    await setDoc(doc(db, "users", UID.admin), user(UID.admin, "admin"));
    await setDoc(doc(db, "users", UID.admin2), user(UID.admin2, "admin"));
    await setDoc(doc(db, "users", UID.tech), user(UID.tech, "technician"));
    await setDoc(doc(db, "users", UID.employee), user(UID.employee, "employee"));
    await setDoc(doc(db, "users", UID.otherEmployee), user(UID.otherEmployee, "employee"));
    await setDoc(doc(db, "users", UID.disabled), user(UID.disabled, "employee", false));

    await setDoc(doc(db, "locations", LOCATION), location());

    await setDoc(doc(db, "equipment", "available-good"), equipment());
    await setDoc(
      doc(db, "equipment", "available-damaged"),
      equipment({ condition: "damaged", nfcTagId: TAG["available-damaged"] }),
    );
    await setDoc(
      doc(db, "equipment", "issued-to-employee"),
      equipment({
        nfcTagId: TAG["issued-to-employee"],
        status: "issued",
        holderUid: UID.employee,
        holderName: NAME[UID.employee],
        lastUserUid: UID.otherEmployee,
        lastUserName: NAME[UID.otherEmployee],
      }),
    );
    for (const [equipmentId, tagId] of Object.entries(TAG)) {
      await setDoc(doc(db, "tags", tagId), { kind: "nfc", equipmentId });
    }

    // An old log of the employee's, used for "read my own history" and replay attempts.
    await setDoc(doc(db, "trackingLogs", EXISTING_LOG), {
      equipmentId: "issued-to-employee",
      userUid: UID.employee,
      userName: NAME[UID.employee],
      action: "issue",
      locationId: LOCATION,
      at: Timestamp.now(),
    });
  });
}

export type Action = "issue" | "return" | "condition";

export interface ChangeOptions {
  /** Leave the tracking log out of the batch. */
  skipLog?: boolean;
  /** Sign the log as someone else. */
  logUid?: string;
  /** Overwrite or add log fields (for tampering tests). */
  logFields?: Record<string, unknown>;
  /** Point lastLogId somewhere other than the new log. */
  lastLogId?: string;
  /** Stamp the change as someone else. */
  updatedBy?: string;
  /** Add a condition note to the same batch (the dashboard and app do this for condition changes). */
  note?: Record<string, unknown>;
}

// Mirrors the client: one batch with a new tracking log and the equipment update pointing at it.
export function writeChange(
  db: Firestore,
  uid: string,
  equipmentId: string,
  action: Action,
  changes: Record<string, unknown>,
  options: ChangeOptions = {},
) {
  const logRef = doc(collection(db, "trackingLogs"));
  const batch = writeBatch(db);
  if (!options.skipLog) {
    batch.set(logRef, {
      equipmentId,
      userUid: options.logUid ?? uid,
      userName: nameOf(options.logUid ?? uid),
      action,
      locationId: LOCATION,
      at: serverTimestamp(),
      ...options.logFields,
    });
  }
  if (options.note) {
    batch.set(doc(collection(db, "equipment", equipmentId, "conditionNotes")), options.note);
  }
  batch.update(doc(db, "equipment", equipmentId), {
    ...changes,
    lastLogId: options.lastLogId ?? logRef.id,
    updatedAt: serverTimestamp(),
    updatedBy: options.updatedBy ?? uid,
  });
  return batch.commit();
}

export function issueFields(uid: string) {
  return {
    status: "issued",
    holderUid: uid,
    holderName: nameOf(uid),
  };
}

/** Handing back a tool: whoever had it (the employee, in the seeded "issued-to-employee") becomes the last user. */
export function returnFields(holderUid: string = UID.employee) {
  return { status: "available", holderUid: null, holderName: null, lastUserUid: holderUid, lastUserName: nameOf(holderUid) };
}

export const note = (uid: string, overrides: Record<string, unknown> = {}) => ({
  authorUid: uid,
  authorName: nameOf(uid),
  condition: "damaged",
  message: "Handle is cracked.",
  createdAt: serverTimestamp(),
  ...overrides,
});

/** A complete, valid profile an admin could write for a new account. */
export const newProfile = (overrides: Record<string, unknown> = {}) => ({
  displayName: "New Hire",
  email: "new.hire@gp.test",
  employeeId: "E-0999",
  role: "employee",
  active: true,
  createdAt: serverTimestamp(),
  ...overrides,
});
