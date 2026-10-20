// Firestore stops evaluating a rule after 1000 expressions and refuses the request. A refusal for
// that reason looks like any other in the app, so these tests read the emulator's explanation:
// a write must be refused by a real check, never by running out of budget. (The equipment update
// rule used to try every transition in turn and ran out on every refused write.)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { BEACON, UID, createEnv, equipment, issueFields, modular, note, resetData, returnFields, writeChange } from "./helpers";

let env: RulesTestEnvironment;
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());
const stamp = (uid: string) => ({ updatedAt: serverTimestamp(), updatedBy: uid });

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => { await resetData(env); });
afterAll(async () => { await env.cleanup(); });

async function refusalReason(attempt: Promise<unknown>): Promise<string> {
  try {
    await attempt;
  } catch (e) {
    return String((e as Error).message);
  }
  throw new Error("The write was allowed, but this test expects a refusal.");
}

const REFUSED_WRITES: Record<string, () => Promise<unknown>> = {
  "employee renames a tool": () => updateDoc(doc(as(UID.employee), "equipment/available-good"), { name: "x", ...stamp(UID.employee) }),
  "account without a profile renames a tool": () =>
    updateDoc(doc(as(UID.noProfile), "equipment/available-good"), { name: "x", ...stamp(UID.noProfile) }),
  "employee issues a damaged tool": () =>
    writeChange(as(UID.employee), UID.employee, "available-damaged", "issue", issueFields(UID.employee)),
  "stranger returns someone's tool": () =>
    writeChange(as(UID.otherEmployee), UID.otherEmployee, "issued-to-employee", "return", returnFields()),
  "employee changes condition": () => writeChange(as(UID.employee), UID.employee, "available-good", "condition", { condition: "damaged" }),
  "admin changes custody without a log": () =>
    updateDoc(doc(as(UID.admin), "equipment/issued-to-employee"), { ...returnFields(), ...stamp(UID.admin) }),
  "technician adds a tool": () =>
    setDoc(doc(as(UID.tech), "equipment/new-tool"), equipment({ beaconId: "", lastLogId: "", ...stamp(UID.tech) })),
  "admin swaps a beacon and leaves the old link behind": () => {
    const db = as(UID.admin);
    const batch = writeBatch(db);
    batch.update(doc(db, "equipment", "available-good"), { beaconId: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:64", ...stamp(UID.admin) });
    batch.set(doc(db, "beacons", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:64"), { equipmentId: "available-good" });
    return batch.commit();
  },
  "technician writes a note that contradicts the tool": () =>
    setDoc(doc(as(UID.tech), "equipment/available-good/conditionNotes/n1"), note(UID.tech, { condition: "damaged" })),
};

describe("refused writes are refused by a real check", () => {
  it.each(Object.entries(REFUSED_WRITES))("%s", async (_name, write) => {
    const reason = await refusalReason(write());
    expect(reason).toContain("PERMISSION_DENIED");
    expect(reason).not.toContain("maximum of 1000 expressions");
  });
});

describe("the most expensive allowed writes still fit", () => {
  it("admin edits every detail field at once", async () => {
    const db = as(UID.admin);
    const batch = writeBatch(db);
    batch.update(doc(db, "equipment", "available-good"), {
      name: "Torque Wrench 1/2in", category: "Hand tool", serialNumber: "TW-12-002", beaconId: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:64", ...stamp(UID.admin),
    });
    batch.set(doc(db, "beacons", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:64"), { equipmentId: "available-good" });
    batch.delete(doc(db, "beacons", BEACON["available-good"]));
    await expect(batch.commit()).resolves.toBeUndefined();
  });

  it("technician marks a tool damaged with a note in one batch", async () => {
    await expect(
      writeChange(as(UID.tech), UID.tech, "available-good", "condition", { condition: "damaged" }, { note: note(UID.tech) }),
    ).resolves.toBeUndefined();
  });
});
