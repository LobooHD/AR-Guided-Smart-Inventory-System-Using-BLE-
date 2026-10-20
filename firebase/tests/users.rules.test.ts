import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { Timestamp, collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { UID, createEnv, modular, newProfile, resetData } from "./helpers";

let env: RulesTestEnvironment;
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => { await resetData(env); });
afterAll(async () => { await env.cleanup(); });

describe("user profiles", () => {
  it("lets a user read their own profile", async () => {
    await assertSucceeds(getDoc(doc(as(UID.employee), `users/${UID.employee}`)));
  });

  it("lets employees see employees and technicians but never an admin", async () => {
    const employee = as(UID.employee);
    await assertSucceeds(getDoc(doc(employee, `users/${UID.otherEmployee}`)));
    await assertSucceeds(getDoc(doc(employee, `users/${UID.tech}`)));
    await assertFails(getDoc(doc(employee, `users/${UID.admin}`)));
    // A list must ask for the allowed roles only; asking for everyone (admins included) is refused whole.
    await assertSucceeds(getDocs(query(collection(employee, "users"), where("role", "in", ["employee", "technician"]))));
    await assertFails(getDocs(collection(employee, "users")));
    await assertFails(getDocs(query(collection(employee, "users"), where("role", "==", "admin"))));
  });

  it("lets technicians and admins see every account, admins included", async () => {
    await assertSucceeds(getDocs(collection(as(UID.tech), "users")));
    await assertSucceeds(getDoc(doc(as(UID.tech), `users/${UID.admin}`)));
    await assertSucceeds(getDocs(collection(as(UID.admin), "users")));
  });

  it("lets a switched-off account read only itself", async () => {
    await assertFails(getDoc(doc(as(UID.disabled), `users/${UID.otherEmployee}`)));
  });

  it("lets an admin set, change or clear a phone number, and refuses anything that isn't one", async () => {
    const admin = as(UID.admin);
    await assertSucceeds(updateDoc(doc(admin, `users/${UID.employee}`), { phone: "+966 50 123-4567" }));
    await assertSucceeds(updateDoc(doc(admin, `users/${UID.employee}`), { phone: "(011) 555.0199" }));
    await assertSucceeds(updateDoc(doc(admin, `users/${UID.employee}`), { phone: "" }));
    await assertFails(updateDoc(doc(admin, `users/${UID.employee}`), { phone: "call me" }));
    await assertFails(updateDoc(doc(admin, `users/${UID.employee}`), { phone: "+1+2+3456" }));
    await assertFails(updateDoc(doc(admin, `users/${UID.employee}`), { phone: "---" }));
    await assertFails(updateDoc(doc(admin, `users/${UID.employee}`), { phone: "( )  12" }));
    await assertFails(updateDoc(doc(admin, `users/${UID.employee}`), { phone: "1".repeat(33) }));
    await assertFails(updateDoc(doc(admin, `users/${UID.employee}`), { phone: 5551234 }));
    await assertSucceeds(setDoc(doc(admin, "users/u-with-phone"), newProfile({ phone: "+44 20 7946 0000" })));
  });

  it("doesn't let anyone but an admin change a phone number, not even their own", async () => {
    await assertFails(updateDoc(doc(as(UID.employee), `users/${UID.employee}`), { phone: "+966 50 000 0000" }));
    await assertFails(updateDoc(doc(as(UID.tech), `users/${UID.employee}`), { phone: "+966 50 000 0000" }));
  });

  it("still refuses fields profiles don't have", async () => {
    await assertFails(updateDoc(doc(as(UID.admin), `users/${UID.employee}`), { photoUrl: "https://example.com/a.png" }));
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
