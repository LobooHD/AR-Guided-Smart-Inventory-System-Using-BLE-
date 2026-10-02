import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { addDoc, collection, deleteDoc, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import { createEnv, modular, NAME, resetData, UID } from "./helpers";

let env: RulesTestEnvironment;
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());
const notesOf = (uid: string, id: string) => collection(as(uid), `equipment/${id}/conditionNotes`);

const note = (uid: string, message = "Handle is cracked.") => ({
  authorUid: uid,
  authorName: NAME[uid],
  condition: "damaged",
  message,
  createdAt: serverTimestamp(),
});

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => { await resetData(env); });
afterAll(async () => { await env.cleanup(); });

describe("condition notes", () => {
  it("lets a technician add a note", async () => {
    await assertSucceeds(addDoc(notesOf(UID.tech, "available-good"), note(UID.tech)));
  });

  it("does not let an employee write notes", async () => {
    await assertFails(addDoc(notesOf(UID.employee, "available-good"), note(UID.employee)));
  });

  it("rejects notes over 500 characters", async () => {
    await assertFails(addDoc(notesOf(UID.tech, "available-good"), note(UID.tech, "x".repeat(501))));
  });

  it("lets an employee read the latest two notes", async () => {
    await assertSucceeds(getDocs(query(notesOf(UID.employee, "available-good"), orderBy("createdAt", "desc"), limit(2))));
  });

  it("keeps notes permanent", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(modular(ctx.firestore()), "equipment/available-good/conditionNotes/n1"), note(UID.tech));
    });
    await assertFails(deleteDoc(doc(as(UID.tech), "equipment/available-good/conditionNotes/n1")));
  });
});

describe("tracking logs", () => {
  it("refuses a log that is not part of an equipment change", async () => {
    await assertFails(
      addDoc(collection(as(UID.employee), "trackingLogs"), {
        equipmentId: "available-good", userUid: UID.employee, userName: NAME[UID.employee],
        action: "issue", locationId: "loc-1", at: serverTimestamp(),
      }),
    );
  });

  it("lets an employee query only their own history", async () => {
    const logs = collection(as(UID.employee), "trackingLogs");
    await assertSucceeds(getDocs(query(logs, where("userUid", "==", UID.employee))));
    await assertFails(getDocs(logs));
  });
});
