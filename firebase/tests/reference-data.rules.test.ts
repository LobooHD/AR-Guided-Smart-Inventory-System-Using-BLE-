import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, writeBatch } from "firebase/firestore";
import { LOCATION, BEACON, UID, createEnv, location, modular, resetData } from "./helpers";

let env: RulesTestEnvironment;
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => { await resetData(env); });
afterAll(async () => { await env.cleanup(); });

describe("beacon links (beacons)", () => {
  it("lets any active user look a beacon up, which is what holding the phone to a tool does", async () => {
    await assertSucceeds(getDoc(doc(as(UID.employee), "beacons", BEACON["available-good"])));
  });

  it("moves a beacon to another tool only when both sides change together", async () => {
    const db = as(UID.admin);
    const batch = writeBatch(db);
    batch.update(doc(db, "equipment", "available-good"), { beaconId: "", updatedAt: serverTimestamp(), updatedBy: UID.admin });
    batch.update(doc(db, "equipment", "available-damaged"), {
      beaconId: BEACON["available-good"], updatedAt: serverTimestamp(), updatedBy: UID.admin,
    });
    batch.set(doc(db, "beacons", BEACON["available-good"]), { equipmentId: "available-damaged" });
    batch.delete(doc(db, "beacons", BEACON["available-damaged"]));
    await assertSucceeds(batch.commit());
  });

  it("does not delete a beacon link while its tool still uses it", async () => {
    await assertFails(deleteDoc(doc(as(UID.admin), "beacons", BEACON["available-good"])));
  });

  it("only accepts the one known field", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "beacons", BEACON["available-good"]), { kind: "nfc", equipmentId: "available-good" }));
    await assertFails(
      setDoc(doc(as(UID.admin), "beacons", BEACON["available-good"]), { equipmentId: "available-good", note: "x" }),
    );
  });
});

describe("places (locations)", () => {
  it("lets an admin add a place with a name, zone and position in metres", async () => {
    await assertSucceeds(setDoc(doc(as(UID.admin), "locations", "loc-2"), location({ name: "Cabinet B", position: { x: -2, y: 0, z: 5 } })));
  });

  it("accepts whole-number coordinates", async () => {
    await assertSucceeds(setDoc(doc(as(UID.admin), "locations", "loc-2"), location({ position: { x: 2, y: 0, z: 5 } })));
  });

  it("refuses places with missing names or extra fields", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "locations", "loc-2"), location({ name: " " })));
    await assertFails(setDoc(doc(as(UID.admin), "locations", "loc-2"), location({ floor: 2 })));
  });

  it("lets every active user read places, which the AR arrows need", async () => {
    await assertSucceeds(getDoc(doc(as(UID.employee), "locations", LOCATION)));
  });
});
