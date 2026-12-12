// Phone alerts: a technician's or admin's phone registers its push token; the assistant reads the
// tokens and removes dead ones; the owner removes theirs on sign-out.
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc } from "firebase/firestore";
import { UID, createEnv, modular, resetData } from "./helpers";

let env: RulesTestEnvironment;
const AI = "ai-assistant";
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());
const token = (uid: string, overrides: Record<string, unknown> = {}) => ({ uid, token: "fcm-token-abc:123", platform: "android", updatedAt: serverTimestamp(), ...overrides });

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => {
  await resetData(env);
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(modular(ctx.firestore()), `pushTokens/${UID.tech}_old1`), { ...token(UID.tech), updatedAt: new Date() });
  });
});
afterAll(async () => { await env.cleanup(); });

describe("registering a phone", () => {
  it("lets a technician and an admin register their own phone, and refresh it", async () => {
    await assertSucceeds(setDoc(doc(as(UID.tech), `pushTokens/${UID.tech}_phone-1`), token(UID.tech)));
    await assertSucceeds(setDoc(doc(as(UID.admin), `pushTokens/${UID.admin}_A1b2`), token(UID.admin)));
    await assertSucceeds(setDoc(doc(as(UID.tech), `pushTokens/${UID.tech}_old1`), token(UID.tech, { token: "new-token" })));
  });
  it("refuses employees, the assistant, someone else's id or uid, and bad fields", async () => {
    await assertFails(setDoc(doc(as(UID.employee), `pushTokens/${UID.employee}_p1`), token(UID.employee)));
    await assertFails(setDoc(doc(as(AI), `pushTokens/${AI}_p1`), token(AI)));
    await assertFails(setDoc(doc(as(UID.tech), `pushTokens/${UID.admin}_p1`), token(UID.tech)));
    await assertFails(setDoc(doc(as(UID.tech), `pushTokens/${UID.tech}_p1`), token(UID.admin)));
    await assertFails(setDoc(doc(as(UID.tech), `pushTokens/${UID.tech}_p_1`), token(UID.tech)));
    await assertFails(setDoc(doc(as(UID.tech), `pushTokens/${UID.tech}_`), token(UID.tech)));
    await assertFails(setDoc(doc(as(UID.tech), `pushTokens/${UID.tech}_p1`), token(UID.tech, { token: "" })));
    await assertFails(setDoc(doc(as(UID.tech), `pushTokens/${UID.tech}_p1`), token(UID.tech, { platform: "web" })));
    await assertFails(setDoc(doc(as(UID.tech), `pushTokens/${UID.tech}_p1`), token(UID.tech, { updatedAt: new Date(0) })));
    await assertFails(setDoc(doc(as(UID.tech), `pushTokens/${UID.tech}_p1`), token(UID.tech, { role: "admin" })));
  });
});

describe("reading and removing", () => {
  it("lets the assistant list tokens and remove one; the owner reads and removes theirs", async () => {
    await assertSucceeds(getDocs(collection(as(AI), "pushTokens")));
    await assertSucceeds(getDoc(doc(as(UID.tech), `pushTokens/${UID.tech}_old1`)));
    await assertSucceeds(deleteDoc(doc(as(AI), `pushTokens/${UID.tech}_old1`)));
  });
  it("lets the owner remove theirs", async () => {
    await assertSucceeds(deleteDoc(doc(as(UID.tech), `pushTokens/${UID.tech}_old1`)));
  });
  it("refuses everyone else", async () => {
    await assertFails(getDoc(doc(as(UID.admin), `pushTokens/${UID.tech}_old1`)));
    await assertFails(getDocs(collection(as(UID.admin), "pushTokens")));
    await assertFails(getDocs(collection(as(UID.employee), "pushTokens")));
    await assertFails(deleteDoc(doc(as(UID.admin), `pushTokens/${UID.tech}_old1`)));
  });
});
