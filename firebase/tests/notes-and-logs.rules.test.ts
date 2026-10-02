import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { addDoc, collection, deleteDoc, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import { EXISTING_LOG, LOCATION, NAME, UID, createEnv, issueFields, modular, note, resetData, writeChange } from "./helpers";

let env: RulesTestEnvironment;
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());
const notesOf = (uid: string, id: string) => collection(as(uid), `equipment/${id}/conditionNotes`);

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => { await resetData(env); });
afterAll(async () => { await env.cleanup(); });

describe("condition notes", () => {
  it("lets a technician add a note that matches the tool's condition", async () => {
    await assertSucceeds(addDoc(notesOf(UID.tech, "available-damaged"), note(UID.tech)));
    await assertSucceeds(addDoc(notesOf(UID.tech, "available-good"), note(UID.tech, { condition: "good", message: "Checked, fine." })));
  });

  it("lets an admin add a note too", async () => {
    await assertSucceeds(addDoc(notesOf(UID.admin, "available-damaged"), note(UID.admin)));
  });

  it("does not let an employee write notes", async () => {
    await assertFails(addDoc(notesOf(UID.employee, "available-damaged"), note(UID.employee)));
  });

  it("accepts 500 characters and rejects 501", async () => {
    await assertSucceeds(addDoc(notesOf(UID.tech, "available-damaged"), note(UID.tech, { message: "x".repeat(500) })));
    await assertFails(addDoc(notesOf(UID.tech, "available-damaged"), note(UID.tech, { message: "x".repeat(501) })));
  });

  it("rejects notes with missing or extra fields", async () => {
    const { message: _message, ...withoutMessage } = note(UID.tech);
    await assertFails(addDoc(notesOf(UID.tech, "available-damaged"), withoutMessage));
    await assertFails(addDoc(notesOf(UID.tech, "available-damaged"), note(UID.tech, { photoUrl: "http://x" })));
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
        action: "issue", locationId: LOCATION, at: serverTimestamp(),
      }),
    );
  });

  it("accepts the log the app writes with an issue", async () => {
    await assertSucceeds(writeChange(as(UID.employee), UID.employee, "available-good", "issue", issueFields(UID.employee)));
  });

  it("lets an employee query only their own history", async () => {
    const logs = collection(as(UID.employee), "trackingLogs");
    await assertSucceeds(getDocs(query(logs, where("userUid", "==", UID.employee))));
    await assertFails(getDocs(logs));
  });

  it("lets technicians read a tool's history the way the dashboard asks for it", async () => {
    const logs = collection(as(UID.tech), "trackingLogs");
    await assertSucceeds(getDocs(query(logs, where("equipmentId", "==", "issued-to-employee"), orderBy("at", "desc"), limit(20))));
  });

  it("keeps logs permanent", async () => {
    await assertFails(deleteDoc(doc(as(UID.tech), "trackingLogs", EXISTING_LOG)));
  });
});
