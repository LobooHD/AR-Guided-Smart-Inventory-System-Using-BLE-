import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { Timestamp, deleteDoc, doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { UID, createEnv, modular, newProfile, resetData } from "./helpers";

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

  it("lets a disabled user read their own profile, so the app can say why they are locked out", async () => {
    await assertSucceeds(getDoc(doc(as(UID.disabled), `users/${UID.disabled}`)));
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
    await assertSucceeds(setDoc(doc(as(UID.admin), "users/u-new"), newProfile()));
    await assertFails(setDoc(doc(as(UID.admin), "users/u-new2"), newProfile({ role: "superuser" })));
  });

  it("stamps new accounts with the server time", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "users/u-new"), newProfile({ createdAt: Timestamp.fromDate(new Date("2020-01-01")) })));
  });

  it("lets an admin switch off or demote another admin", async () => {
    await assertSucceeds(updateDoc(doc(as(UID.admin), `users/${UID.admin2}`), { active: false }));
    await assertSucceeds(updateDoc(doc(as(UID.admin), `users/${UID.admin2}`), { role: "technician" }));
  });

  it("lets an admin fix their own name and badge number", async () => {
    await assertSucceeds(updateDoc(doc(as(UID.admin), `users/${UID.admin}`), { displayName: "Administrator (Ops)", employeeId: "A-0002" }));
  });

  it("lets an admin delete someone else's profile but not their own", async () => {
    await assertSucceeds(deleteDoc(doc(as(UID.admin), `users/${UID.otherEmployee}`)));
    await assertFails(deleteDoc(doc(as(UID.admin), `users/${UID.admin}`)));
  });

  it("does not let a disabled admin do admin things", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(modular(ctx.firestore()), `users/${UID.admin2}`), { active: false });
    });
    await assertFails(updateDoc(doc(as(UID.admin2), `users/${UID.employee}`), { role: "admin" }));
  });
});
