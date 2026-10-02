import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { createEnv, issueFields, modular, resetData, returnFields, UID, writeChange } from "./helpers";

let env: RulesTestEnvironment;
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());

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

  it("refuses to issue a damaged tool", async () => {
    await assertFails(writeChange(as(UID.employee), UID.employee, "available-damaged", "issue", issueFields(UID.employee)));
  });

  it("refuses to issue a tool someone already has", async () => {
    await assertFails(writeChange(as(UID.otherEmployee), UID.otherEmployee, "issued-to-employee", "issue", issueFields(UID.otherEmployee)));
  });

  it("refuses to issue a tool in someone else's name", async () => {
    await assertFails(writeChange(as(UID.employee), UID.employee, "available-good", "issue", issueFields(UID.otherEmployee)));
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
    await assertSucceeds(writeChange(as(UID.employee), UID.employee, "issued-to-employee", "return", returnFields));
  });

  it("stops anyone else returning it", async () => {
    await assertFails(writeChange(as(UID.otherEmployee), UID.otherEmployee, "issued-to-employee", "return", returnFields));
  });

  it("lets an admin return it on someone's behalf", async () => {
    await assertSucceeds(writeChange(as(UID.admin), UID.admin, "issued-to-employee", "return", returnFields));
  });
});

describe("condition", () => {
  it("lets a technician mark a tool damaged", async () => {
    await assertSucceeds(writeChange(as(UID.tech), UID.tech, "available-good", "condition", { condition: "damaged" }));
  });

  it("does not let an employee change condition", async () => {
    await assertFails(writeChange(as(UID.employee), UID.employee, "available-good", "condition", { condition: "damaged" }));
  });
});

describe("direct edits", () => {
  it("does not let an employee edit tool details", async () => {
    await assertFails(updateDoc(doc(as(UID.employee), "equipment/available-good"), { name: "Mine now" }));
  });
});
