import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { NAME, TAG, UID, createEnv, equipment, issueFields, location, modular, note, resetData, returnFields, writeChange } from "./helpers";

let env: RulesTestEnvironment;
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());
const stamp = (uid: string) => ({ updatedAt: serverTimestamp(), updatedBy: uid });

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => { await resetData(env); });
afterAll(async () => { await env.cleanup(); });

describe("reading equipment", () => {
  it("lets an active user read the list", async () => {
    await assertSucceeds(getDoc(doc(as(UID.employee), "equipment/available-good")));
  });

  it("blocks signed-out visitors and disabled accounts", async () => {
    await assertFails(getDoc(doc(modular(env.unauthenticatedContext().firestore()), "equipment/available-good")));
    await assertFails(getDoc(doc(as(UID.disabled), "equipment/available-good")));
  });
});

describe("issuing", () => {
  it("lets an employee issue a good, available tool to themselves", async () => {
    await assertSucceeds(writeChange(as(UID.employee), UID.employee, "available-good", "issue", issueFields(UID.employee)));
  });

  it("lets an admin issue a tool to themselves the same way", async () => {
    await assertSucceeds(writeChange(as(UID.admin), UID.admin, "available-good", "issue", issueFields(UID.admin)));
  });

  it("refuses to issue a damaged tool", async () => {
    await assertFails(writeChange(as(UID.employee), UID.employee, "available-damaged", "issue", issueFields(UID.employee)));
  });

  it("refuses to issue a tool someone already has", async () => {
    await assertFails(writeChange(as(UID.otherEmployee), UID.otherEmployee, "issued-to-employee", "issue", issueFields(UID.otherEmployee)));
  });

  it("refuses to issue a tool in someone else's name", async () => {
    await assertFails(writeChange(as(UID.employee), UID.employee, "available-good", "issue", issueFields(UID.otherEmployee)));
  });

  it("leaves the last user alone: it names whoever had the tool before", async () => {
    await assertFails(
      writeChange(as(UID.employee), UID.employee, "available-good", "issue", {
        ...issueFields(UID.employee), lastUserUid: UID.employee, lastUserName: NAME[UID.employee],
      }),
    );
  });

  it("refuses a status change with no tracking log", async () => {
    await assertFails(writeChange(as(UID.employee), UID.employee, "available-good", "issue", issueFields(UID.employee), { skipLog: true }));
  });

  it("refuses a log signed with another user's id", async () => {
    await assertFails(
      writeChange(as(UID.employee), UID.employee, "available-good", "issue", issueFields(UID.employee), { logUid: UID.otherEmployee }),
    );
  });
});

describe("returning", () => {
  it("lets the holder return the tool", async () => {
    await assertSucceeds(writeChange(as(UID.employee), UID.employee, "issued-to-employee", "return", returnFields()));
  });

  it("stops anyone else returning it", async () => {
    await assertFails(writeChange(as(UID.otherEmployee), UID.otherEmployee, "issued-to-employee", "return", returnFields()));
    await assertFails(writeChange(as(UID.tech), UID.tech, "issued-to-employee", "return", returnFields()));
  });

  it("lets an admin return it on someone's behalf, with a log", async () => {
    await assertSucceeds(writeChange(as(UID.admin), UID.admin, "issued-to-employee", "return", returnFields()));
  });

  it("makes the holder the last user, even when an admin takes it back", async () => {
    await assertFails(writeChange(as(UID.employee), UID.employee, "issued-to-employee", "return", returnFields(UID.otherEmployee)));
    await assertFails(writeChange(as(UID.admin), UID.admin, "issued-to-employee", "return", returnFields(UID.admin)));
    await assertFails(
      writeChange(as(UID.employee), UID.employee, "issued-to-employee", "return", { status: "available", holderUid: null, holderName: null }),
    );
  });

  it("refuses to 'return' a tool that is already in storage", async () => {
    await assertFails(writeChange(as(UID.admin), UID.admin, "available-good", "return", returnFields()));
  });
});

describe("condition", () => {
  it("lets a technician mark a tool damaged", async () => {
    await assertSucceeds(writeChange(as(UID.tech), UID.tech, "available-good", "condition", { condition: "damaged" }));
  });

  it("lets an admin mark a tool good again", async () => {
    await assertSucceeds(writeChange(as(UID.admin), UID.admin, "available-damaged", "condition", { condition: "good" }));
  });

  it("lets a technician change the condition of a tool that is out", async () => {
    await assertSucceeds(writeChange(as(UID.tech), UID.tech, "issued-to-employee", "condition", { condition: "damaged" }));
  });

  it("writes the explaining note in the same batch as the change", async () => {
    await assertSucceeds(
      writeChange(as(UID.tech), UID.tech, "available-good", "condition", { condition: "damaged" }, {
        note: note(UID.tech, { condition: "damaged", message: "Ratchet slips under load." }),
      }),
    );
  });

  it("does not let an employee change condition", async () => {
    await assertFails(writeChange(as(UID.employee), UID.employee, "available-good", "condition", { condition: "damaged" }));
  });

  it("does not accept a condition outside good and damaged", async () => {
    await assertFails(writeChange(as(UID.tech), UID.tech, "available-good", "condition", { condition: "lost" }));
  });
});

describe("tool details (admin)", () => {
  it("lets an admin rename a tool and fix its serial number", async () => {
    await assertSucceeds(
      updateDoc(doc(as(UID.admin), "equipment/available-good"), { name: "Torque Wrench 1/2in", serialNumber: "TW-12-002", ...stamp(UID.admin) }),
    );
  });

  it("accepts a name of exactly 80 characters and refuses 81", async () => {
    await assertSucceeds(updateDoc(doc(as(UID.admin), "equipment/available-good"), { name: "n".repeat(80), ...stamp(UID.admin) }));
    await assertFails(updateDoc(doc(as(UID.admin), "equipment/available-good"), { name: "n".repeat(81), ...stamp(UID.admin) }));
  });

  it("refuses an empty name", async () => {
    await assertFails(updateDoc(doc(as(UID.admin), "equipment/available-good"), { name: "  ", ...stamp(UID.admin) }));
  });

  it("lets an admin move a tool to another place that exists, but not to one that doesn't", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(modular(ctx.firestore()), "locations/loc-2"), location({ name: "Shelf B" }));
    });
    await assertSucceeds(updateDoc(doc(as(UID.admin), "equipment/available-good"), { locationId: "loc-2", ...stamp(UID.admin) }));
    await assertFails(updateDoc(doc(as(UID.admin), "equipment/available-good"), { locationId: "nowhere", ...stamp(UID.admin) }));
  });

  it("lets an admin swap a tool's chip when the chip link is written in the same batch", async () => {
    const db = as(UID.admin);
    const batch = writeBatch(db);
    batch.update(doc(db, "equipment", "available-good"), { nfcTagId: "04AABBCCDDEE20", ...stamp(UID.admin) });
    batch.set(doc(db, "tags", "04AABBCCDDEE20"), { kind: "nfc", equipmentId: "available-good" });
    await assertSucceeds(batch.commit());
  });

  it("refuses a chip swap that leaves the chip link out", async () => {
    await assertFails(updateDoc(doc(as(UID.admin), "equipment/available-good"), { nfcTagId: "04AABBCCDDEE20", ...stamp(UID.admin) }));
  });

  it("lets an admin clear a chip that fell off", async () => {
    await assertSucceeds(updateDoc(doc(as(UID.admin), "equipment/available-good"), { nfcTagId: "", ...stamp(UID.admin) }));
  });

  it("lets an admin set, change and clear a tool's beacon", async () => {
    const db = as(UID.admin);
    await assertSucceeds(updateDoc(doc(db, "equipment/available-good"), { beaconId: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:5", ...stamp(UID.admin) }));
    await assertSucceeds(updateDoc(doc(db, "equipment/available-good"), { beaconId: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:0:65535", ...stamp(UID.admin) }));
    await assertSucceeds(updateDoc(doc(db, "equipment/available-good"), { beaconId: "", ...stamp(UID.admin) }));
  });

  it("refuses beacon ids the app can't read", async () => {
    const db = as(UID.admin);
    for (const beaconId of [
      "9dd3c467-8a71-4f61-9cce-b5f011aca86c:1:1", // lowercase
      "9DD3C4678A714F619CCEB5F011ACA86C:1:1", // no dashes
      "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1", // no minor
      "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:65536", // too big
      "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:01:1", // leading zero
      "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:-1",
      "06:05:04:03:02:01", // a Bluetooth address, not an iBeacon id
      42,
    ]) {
      await assertFails(updateDoc(doc(db, "equipment/available-good"), { beaconId, ...stamp(UID.admin) }));
    }
  });

  it("does not let a technician or employee change a tool's beacon", async () => {
    const beaconId = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:5";
    await assertFails(updateDoc(doc(as(UID.tech), "equipment/available-good"), { beaconId, ...stamp(UID.tech) }));
    await assertFails(updateDoc(doc(as(UID.employee), "equipment/available-good"), { beaconId, ...stamp(UID.employee) }));
  });

  it("does not let an employee or technician edit tool details", async () => {
    await assertFails(updateDoc(doc(as(UID.employee), "equipment/available-good"), { name: "Mine now" }));
    await assertFails(updateDoc(doc(as(UID.tech), "equipment/available-good"), { name: "Mine now", ...stamp(UID.tech) }));
  });
});

describe("adding and retiring tools (admin)", () => {
  const newTool = (overrides: Record<string, unknown> = {}) =>
    equipment({ name: "Multimeter", nfcTagId: "04AABBCCDDEE30", lastLogId: "", ...stamp(UID.admin), ...overrides });

  it("adds a tool together with its chip link", async () => {
    const db = as(UID.admin);
    const batch = writeBatch(db);
    batch.set(doc(db, "equipment", "eq-multimeter"), newTool());
    batch.set(doc(db, "tags", "04AABBCCDDEE30"), { kind: "nfc", equipmentId: "eq-multimeter" });
    await assertSucceeds(batch.commit());
  });

  it("adds a tool whose chip is not stuck on yet", async () => {
    await assertSucceeds(setDoc(doc(as(UID.admin), "equipment", "eq-multimeter"), newTool({ nfcTagId: "" })));
  });

  it("refuses a new tool whose chip link is missing", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "equipment", "eq-multimeter"), newTool()));
  });

  it("adds a tool with no beacon yet, and refuses one with the beacon field missing", async () => {
    await assertSucceeds(setDoc(doc(as(UID.admin), "equipment", "eq-multimeter"), newTool({ nfcTagId: "", beaconId: "" })));
    const { beaconId: _dropped, ...withoutBeacon } = newTool({ nfcTagId: "" });
    await assertFails(setDoc(doc(as(UID.admin), "equipment", "eq-other"), withoutBeacon));
  });

  it("refuses a new tool with fields the schema doesn't have", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "equipment", "eq-multimeter"), newTool({ nfcTagId: "", price: 10 })));
  });

  it("retires a tool that is in storage, together with its chip link", async () => {
    const db = as(UID.admin);
    const batch = writeBatch(db);
    batch.delete(doc(db, "equipment", "available-good"));
    batch.delete(doc(db, "tags", TAG["available-good"]));
    await assertSucceeds(batch.commit());
  });

  it("does not let a technician add or retire tools", async () => {
    const db = as(UID.tech);
    await assertFails(setDoc(doc(db, "equipment", "eq-multimeter"), newTool({ nfcTagId: "", updatedBy: UID.tech })));
    await assertFails(writeBatch(db).delete(doc(db, "equipment", "available-good")).commit());
  });
});
