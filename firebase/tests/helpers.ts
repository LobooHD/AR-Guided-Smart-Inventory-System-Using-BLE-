// Shared setup for the rules tests: one emulator environment, a known starting dataset,
// and a helper that writes an equipment change the same way the app does.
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
  tech: "u-tech",
  employee: "u-employee",
  otherEmployee: "u-employee-2",
  disabled: "u-disabled",
} as const;

export const NAME: Record<string, string> = {
  [UID.admin]: "GP Admin",
  [UID.tech]: "Field Technician",
  [UID.employee]: "Employee One",
  [UID.otherEmployee]: "Employee Two",
  [UID.disabled]: "Old Account",
};

export async function createEnv(): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: "demo-gp-rules",
    firestore: { rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8") },
  });
}

function user(uid: string, role: string, active = true) {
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
    nfcTagId: "04AABBCCDDEE01",
    locationId: "loc-1",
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

// Puts the world into a known state, bypassing the rules (like the seed script does).
export async function resetData(env: RulesTestEnvironment): Promise<void> {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = modular(ctx.firestore());
    await setDoc(doc(db, "users", UID.admin), user(UID.admin, "admin"));
    await setDoc(doc(db, "users", UID.tech), user(UID.tech, "technician"));
    await setDoc(doc(db, "users", UID.employee), user(UID.employee, "employee"));
    await setDoc(doc(db, "users", UID.otherEmployee), user(UID.otherEmployee, "employee"));
    await setDoc(doc(db, "users", UID.disabled), user(UID.disabled, "employee", false));

    await setDoc(doc(db, "equipment", "available-good"), equipment());
    await setDoc(doc(db, "equipment", "available-damaged"), equipment({ condition: "damaged" }));
    await setDoc(
      doc(db, "equipment", "issued-to-employee"),
      equipment({
        status: "issued",
        holderUid: UID.employee,
        holderName: NAME[UID.employee],
        lastUserUid: UID.employee,
        lastUserName: NAME[UID.employee],
      }),
    );
  });
}

type Action = "issue" | "return" | "condition";

// Mirrors the client: one batch with a new tracking log and the equipment update pointing at it.
export function writeChange(
  db: Firestore,
  uid: string,
  equipmentId: string,
  action: Action,
  changes: Record<string, unknown>,
  options: { skipLog?: boolean; logUid?: string } = {},
) {
  const logRef = doc(collection(db, "trackingLogs"));
  const batch = writeBatch(db);
  if (!options.skipLog) {
    batch.set(logRef, {
      equipmentId,
      userUid: options.logUid ?? uid,
      userName: NAME[options.logUid ?? uid],
      action,
      locationId: "loc-1",
      at: serverTimestamp(),
    });
  }
  batch.update(doc(db, "equipment", equipmentId), {
    ...changes,
    lastLogId: logRef.id,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  });
  return batch.commit();
}

export function issueFields(uid: string) {
  return {
    status: "issued",
    holderUid: uid,
    holderName: NAME[uid],
    lastUserUid: uid,
    lastUserName: NAME[uid],
  };
}

export const returnFields = { status: "available", holderUid: null, holderName: null };
