import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { Timestamp, doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { createEnv, modular, resetData, UID } from "./helpers";

let env: RulesTestEnvironment;
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => { await resetData(env); });
afterAll(async () => { await env.cleanup(); });

describe("user profiles", () => {
  it("lets a user read their own profile but not someone else's", async () => {
    await assertSucceeds(getDoc(doc(as(UID.employee), `users/${UID.employee}`)));
    await assertFails(getDoc(doc(as(UID.employee), `users/${UID.otherEmployee}`)));
  });

  it("never lets a user promote themselves", async () => {
    await assertFails(updateDoc(doc(as(UID.employee), `users/${UID.employee}`), { role: "admin" }));
  });

  it("does not let a fresh sign-up create its own profile", async () => {
    await assertFails(
      setDoc(doc(as("u-stranger"), "users/u-stranger"), {
        displayName: "Stranger", email: "s@gp.test", employeeId: "X", role: "admin", active: true, createdAt: Timestamp.now(),
      }),
    );
  });

  it("lets an admin create a valid user and rejects an unknown role", async () => {
    const valid = { displayName: "New Hire", email: "n@gp.test", employeeId: "E-9", role: "employee", active: true, createdAt: Timestamp.now() };
    await assertSucceeds(setDoc(doc(as(UID.admin), "users/u-new"), valid));
    await assertFails(setDoc(doc(as(UID.admin), "users/u-new2"), { ...valid, role: "superuser" }));
  });
});
