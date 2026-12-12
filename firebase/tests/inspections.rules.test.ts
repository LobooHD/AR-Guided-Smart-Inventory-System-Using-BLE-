// Maintenance checks: a person's photo, the assistant's label, the technician's note. Each writes
// only its own part, in order. Also the reference photo each check is compared against.
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { Bytes, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";
import { NAME, UID, createEnv, modular, resetData } from "./helpers";

let env: RulesTestEnvironment;
const AI = "ai-assistant";
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());
const signedOut = () => modular(env.unauthenticatedContext().firestore());
const photo = (size = 2000) => Bytes.fromUint8Array(new Uint8Array(size).fill(7));

const request = (uid: string, overrides: Record<string, unknown> = {}) => ({
  equipmentId: "available-good", photo: photo(), requestedBy: uid, requestedByName: NAME[uid], state: "pending", createdAt: serverTimestamp(), ...overrides,
});
const result = (overrides: Record<string, unknown> = {}) => ({
  state: "checked", verdict: "attention", aiSaw: "Tape is wrapped around the handle.", model: "qwen3.8-27b", checkedAt: serverTimestamp(), ...overrides,
});
const review = (uid: string, overrides: Record<string, unknown> = {}) => ({
  state: "reviewed", note: "Tape removed, grip is fine.", reviewedBy: uid, reviewedByName: NAME[uid], reviewedAt: serverTimestamp(), ...overrides,
});
const reference = (uid: string, overrides: Record<string, unknown> = {}) => ({
  photo: photo(), instructions: "Check the chuck and the grip. Report cracks to a technician.", updatedBy: uid, updatedByName: NAME[uid], updatedAt: serverTimestamp(), ...overrides,
});

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => {
  await resetData(env);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = modular(ctx.firestore());
    const stored = (uid: string, more: Record<string, unknown> = {}) => ({ ...request(uid), ...more });
    await setDoc(doc(db, "aiInspections/pending"), stored(UID.employee));
    await setDoc(doc(db, "aiInspections/checked"), stored(UID.employee, result()));
    await setDoc(doc(db, "aiInspections/reviewed"), stored(UID.employee, { ...result(), ...review(UID.tech) }));
    await setDoc(doc(db, "aiReferences/available-good"), reference(UID.tech));
  });
});
afterAll(async () => { await env.cleanup(); });

describe("asking for a check", () => {
  it("lets any active person ask about a real tool with a photo", async () => {
    await assertSucceeds(setDoc(doc(as(UID.employee), "aiInspections/new"), request(UID.employee)));
    await assertSucceeds(setDoc(doc(as(UID.tech), "aiInspections/new2"), request(UID.tech)));
    await assertSucceeds(setDoc(doc(as(UID.admin), "aiInspections/new3"), request(UID.admin, { photo: photo(700 * 1024) })));
  });

  it("blocks signed-out visitors, disabled accounts, accounts without a profile and the assistant", async () => {
    await assertFails(setDoc(doc(signedOut(), "aiInspections/x"), request(UID.employee)));
    await assertFails(setDoc(doc(as(UID.disabled), "aiInspections/x"), request(UID.disabled)));
    await assertFails(setDoc(doc(as(UID.noProfile), "aiInspections/x"), request(UID.noProfile, { requestedByName: "Unknown Person" })));
    await assertFails(setDoc(doc(as(AI), "aiInspections/x"), request(AI, { requestedByName: "AI" })));
  });

  it("refuses a request in someone else's name, for a tool that does not exist, or already labelled", async () => {
    const db = as(UID.employee);
    await assertFails(setDoc(doc(db, "aiInspections/x"), request(UID.otherEmployee)));
    await assertFails(setDoc(doc(db, "aiInspections/x"), request(UID.employee, { requestedByName: "Somebody Else" })));
    await assertFails(setDoc(doc(db, "aiInspections/x"), request(UID.employee, { equipmentId: "no-such-tool" })));
    await assertFails(setDoc(doc(db, "aiInspections/x"), request(UID.employee, { equipmentId: 7 })));
    await assertFails(setDoc(doc(db, "aiInspections/x"), request(UID.employee, { state: "checked" })));
    await assertFails(setDoc(doc(db, "aiInspections/x"), { ...request(UID.employee), ...result({ state: "pending" }) }));
    await assertFails(setDoc(doc(db, "aiInspections/x"), request(UID.employee, { verdict: "good" })));
    await assertFails(setDoc(doc(db, "aiInspections/x"), request(UID.employee, { createdAt: new Date(2020, 0, 1) })));
  });

  it("refuses a missing, empty, oversized or non-binary photo", async () => {
    const db = as(UID.employee);
    await assertFails(setDoc(doc(db, "aiInspections/x"), request(UID.employee, { photo: photo(700 * 1024 + 1) })));
    await assertFails(setDoc(doc(db, "aiInspections/x"), request(UID.employee, { photo: Bytes.fromUint8Array(new Uint8Array(0)) })));
    await assertFails(setDoc(doc(db, "aiInspections/x"), request(UID.employee, { photo: "data:image/jpeg;base64,AAAA" })));
    const { photo: _dropped, ...withoutPhoto } = request(UID.employee);
    await assertFails(setDoc(doc(db, "aiInspections/x"), withoutPhoto));
  });
});

describe("reading checks", () => {
  it("lets the person who asked, technicians, admins and the assistant read one", async () => {
    await assertSucceeds(getDoc(doc(as(UID.employee), "aiInspections/checked")));
    await assertSucceeds(getDoc(doc(as(UID.tech), "aiInspections/checked")));
    await assertSucceeds(getDoc(doc(as(UID.admin), "aiInspections/checked")));
    await assertSucceeds(getDoc(doc(as(AI), "aiInspections/pending")));
  });

  it("keeps one employee's checks from another, and from outsiders", async () => {
    await assertFails(getDoc(doc(as(UID.otherEmployee), "aiInspections/checked")));
    await assertFails(getDoc(doc(as(UID.disabled), "aiInspections/checked")));
    await assertFails(getDoc(doc(signedOut(), "aiInspections/checked")));
  });

  it("supports the queries the apps use", async () => {
    await assertSucceeds(getDocs(query(collection(as(AI), "aiInspections"), where("state", "==", "pending"))));
    await assertSucceeds(getDocs(collection(as(UID.tech), "aiInspections")));
    await assertSucceeds(getDocs(query(collection(as(UID.employee), "aiInspections"), where("requestedBy", "==", UID.employee))));
    await assertFails(getDocs(collection(as(UID.employee), "aiInspections")));
  });
});

describe("the assistant's label", () => {
  it("lets the assistant label a pending check once, with each of the three labels", async () => {
    await assertSucceeds(updateDoc(doc(as(AI), "aiInspections/pending"), result()));
    await assertFails(updateDoc(doc(as(AI), "aiInspections/pending"), result({ verdict: "good" })));
    await assertFails(updateDoc(doc(as(AI), "aiInspections/checked"), result({ verdict: "good" })));
    await assertFails(updateDoc(doc(as(AI), "aiInspections/reviewed"), result({ verdict: "good" })));
  });

  it.each(["good", "attention", "unsure"])("accepts the label %s", async (verdict) => {
    await assertSucceeds(updateDoc(doc(as(AI), "aiInspections/pending"), result({ verdict, aiSaw: "" })));
  });

  it("refuses a label outside the list, including the tool conditions", async () => {
    for (const verdict of ["damaged", "bad", "", null]) {
      await assertFails(updateDoc(doc(as(AI), "aiInspections/pending"), result({ verdict })));
    }
  });

  it("refuses a label that is incomplete, back-dated, too long or changes the request", async () => {
    const ref = doc(as(AI), "aiInspections/pending");
    await assertFails(updateDoc(ref, { state: "checked", verdict: "good" }));
    await assertFails(updateDoc(ref, result({ checkedAt: new Date(2020, 0, 1) })));
    await assertFails(updateDoc(ref, result({ aiSaw: "x".repeat(501) })));
    await assertFails(updateDoc(ref, result({ model: "" })));
    await assertFails(updateDoc(ref, result({ photo: photo(10) })));
    await assertFails(updateDoc(ref, result({ equipmentId: "available-damaged" })));
    await assertFails(updateDoc(ref, result({ requestedBy: UID.admin })));
    await assertFails(updateDoc(ref, result({ note: "Looks fine." })));
    await assertFails(updateDoc(ref, result({ state: "reviewed" })));
    await assertFails(updateDoc(ref, { ...result(), ...review(AI, { reviewedByName: "AI" }) }));
  });

  it("lets nobody else write the label", async () => {
    await assertFails(updateDoc(doc(as(UID.employee), "aiInspections/pending"), result()));
    await assertFails(updateDoc(doc(as(UID.tech), "aiInspections/pending"), result()));
    await assertFails(updateDoc(doc(as(UID.admin), "aiInspections/pending"), result()));
  });

  it("does not let the assistant change the tool's condition because of a check", async () => {
    await assertFails(updateDoc(doc(as(AI), "equipment/available-good"), { condition: "damaged" }));
  });
});

describe("the technician's note", () => {
  it("lets a technician or admin write the note on a labelled check, and rewrite it", async () => {
    await assertSucceeds(updateDoc(doc(as(UID.tech), "aiInspections/checked"), review(UID.tech)));
    await assertSucceeds(updateDoc(doc(as(UID.admin), "aiInspections/checked"), review(UID.admin, { note: "Second look: also fine." })));
    await assertSucceeds(updateDoc(doc(as(UID.tech), "aiInspections/reviewed"), review(UID.tech, { note: "Edited." })));
  });

  it("refuses a note before the assistant has labelled the check", async () => {
    await assertFails(updateDoc(doc(as(UID.tech), "aiInspections/pending"), review(UID.tech)));
  });

  it("refuses a note from an employee, the assistant, or in someone else's name", async () => {
    await assertFails(updateDoc(doc(as(UID.employee), "aiInspections/checked"), review(UID.employee)));
    await assertFails(updateDoc(doc(as(AI), "aiInspections/checked"), review(AI, { reviewedByName: "AI" })));
    await assertFails(updateDoc(doc(as(UID.tech), "aiInspections/checked"), review(UID.admin)));
    await assertFails(updateDoc(doc(as(UID.tech), "aiInspections/checked"), review(UID.tech, { reviewedByName: "Administrator" })));
  });

  it("refuses an empty or too long note, a back-dated one, or one that changes the label or the photo", async () => {
    const ref = doc(as(UID.tech), "aiInspections/checked");
    await assertFails(updateDoc(ref, review(UID.tech, { note: "  " })));
    await assertFails(updateDoc(ref, review(UID.tech, { note: "x".repeat(501) })));
    await assertFails(updateDoc(ref, review(UID.tech, { reviewedAt: new Date(2020, 0, 1) })));
    await assertFails(updateDoc(ref, review(UID.tech, { verdict: "good" })));
    await assertFails(updateDoc(ref, review(UID.tech, { aiSaw: "Nothing." })));
    await assertFails(updateDoc(ref, review(UID.tech, { photo: photo(10) })));
    await assertFails(updateDoc(ref, review(UID.tech, { state: "pending" })));
    await assertFails(updateDoc(ref, { note: "No state change." }));
  });
});

describe("checks are kept", () => {
  it("lets nobody delete one", async () => {
    for (const uid of [UID.admin, UID.tech, UID.employee, AI]) {
      await assertFails(deleteDoc(doc(as(uid), "aiInspections/checked")));
    }
  });
});

describe("reference photos", () => {
  it("lets a technician or admin set a tool's reference photo and instructions", async () => {
    await assertSucceeds(setDoc(doc(as(UID.tech), "aiReferences/available-damaged"), reference(UID.tech)));
    await assertSucceeds(setDoc(doc(as(UID.admin), "aiReferences/available-good"), reference(UID.admin, { instructions: "" })));
  });

  it("lets active people and the assistant read it, and nobody else", async () => {
    await assertSucceeds(getDoc(doc(as(UID.employee), "aiReferences/available-good")));
    await assertSucceeds(getDoc(doc(as(AI), "aiReferences/available-good")));
    await assertFails(getDoc(doc(as(UID.disabled), "aiReferences/available-good")));
    await assertFails(getDoc(doc(signedOut(), "aiReferences/available-good")));
  });

  it("refuses employees, the assistant, another name, a tool that does not exist and bad content", async () => {
    await assertFails(setDoc(doc(as(UID.employee), "aiReferences/available-good"), reference(UID.employee)));
    await assertFails(setDoc(doc(as(AI), "aiReferences/available-good"), reference(AI, { updatedByName: "AI" })));
    await assertFails(setDoc(doc(as(UID.tech), "aiReferences/available-good"), reference(UID.admin)));
    await assertFails(setDoc(doc(as(UID.tech), "aiReferences/no-such-tool"), reference(UID.tech)));
    await assertFails(setDoc(doc(as(UID.tech), "aiReferences/available-good"), reference(UID.tech, { photo: photo(700 * 1024 + 1) })));
    await assertFails(setDoc(doc(as(UID.tech), "aiReferences/available-good"), reference(UID.tech, { instructions: "x".repeat(1001) })));
    await assertFails(setDoc(doc(as(UID.tech), "aiReferences/available-good"), reference(UID.tech, { updatedAt: new Date(2020, 0, 1) })));
    await assertFails(setDoc(doc(as(UID.tech), "aiReferences/available-good"), reference(UID.tech, { extra: true })));
  });

  it("lets only an admin remove one", async () => {
    await assertFails(deleteDoc(doc(as(UID.tech), "aiReferences/available-good")));
    await assertSucceeds(deleteDoc(doc(as(UID.admin), "aiReferences/available-good")));
  });
});
