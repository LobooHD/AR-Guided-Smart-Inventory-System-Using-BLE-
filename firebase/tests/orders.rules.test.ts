// Part orders: the assistant drafts one per check that needs a look; a technician decides, once.
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { Bytes, deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { NAME, UID, createEnv, modular, resetData } from "./helpers";

let env: RulesTestEnvironment;
const AI = "ai-assistant";
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());
const photo = () => Bytes.fromUint8Array(new Uint8Array(100).fill(7));
const check = (verdict: string) => ({
  equipmentId: "available-good", photo: photo(), requestedBy: UID.employee, requestedByName: NAME[UID.employee], state: "checked", createdAt: serverTimestamp(),
  verdict, aiSaw: "The bit is missing.", model: "m", checkedAt: serverTimestamp(),
});
const draft = (inspectionId = "k1", overrides: Record<string, unknown> = {}) => ({
  inspectionId, equipmentId: "available-good", equipmentName: "Drill", reason: "The bit is missing.",
  items: [{ name: "Drill bit set", qty: 1, note: "" }], state: "draft", draftedAt: serverTimestamp(), ...overrides,
});
const decide = (uid: string, overrides: Record<string, unknown> = {}) => ({
  state: "approved", decidedBy: uid, decidedByName: NAME[uid], decidedAt: serverTimestamp(), ...overrides,
});

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => {
  await resetData(env);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = modular(ctx.firestore());
    await setDoc(doc(db, "aiInspections/k1"), check("attention"));
    await setDoc(doc(db, "aiInspections/k2"), check("good"));
    await setDoc(doc(db, "aiInspections/k3"), check("attention"));
    await setDoc(doc(db, "partOrders/order-k3"), { ...draft("k3"), draftedAt: new Date() });
  });
});
afterAll(async () => { await env.cleanup(); });

describe("drafting", () => {
  it("lets the assistant draft one order for a check that needs a look", async () => {
    await assertSucceeds(setDoc(doc(as(AI), "partOrders/order-k1"), draft()));
    await assertFails(setDoc(doc(as(AI), "partOrders/order-k3"), draft("k3")));
  });
  it("refuses a draft for a good check, under another id, with a wrong tool, empty or too long", async () => {
    await assertFails(setDoc(doc(as(AI), "partOrders/order-k2"), draft("k2")));
    await assertFails(setDoc(doc(as(AI), "partOrders/other"), draft()));
    await assertFails(setDoc(doc(as(AI), "partOrders/order-k1"), draft("k1", { equipmentId: "issued-good" })));
    await assertFails(setDoc(doc(as(AI), "partOrders/order-k1"), draft("k1", { items: [] })));
    await assertFails(setDoc(doc(as(AI), "partOrders/order-k1"), draft("k1", { items: Array.from({ length: 7 }, () => ({ name: "x", qty: 1, note: "" })) })));
    await assertFails(setDoc(doc(as(AI), "partOrders/order-k1"), draft("k1", { items: [{ name: "x", qty: 0, note: "" }] })));
    await assertFails(setDoc(doc(as(AI), "partOrders/order-k1"), draft("k1", { state: "approved" })));
  });
  it("lets nobody but the assistant draft", async () => {
    await assertFails(setDoc(doc(as(UID.tech), "partOrders/order-k1"), draft()));
    await assertFails(setDoc(doc(as(UID.admin), "partOrders/order-k1"), draft()));
  });
});

describe("deciding", () => {
  it("lets a technician or an admin approve, with edited items, or reject, once", async () => {
    await assertSucceeds(updateDoc(doc(as(UID.tech), "partOrders/order-k3"), decide(UID.tech, { items: [{ name: "Drill bit set", qty: 2, note: "10 mm" }], note: "Ordered from the store room." })));
    await assertFails(updateDoc(doc(as(UID.admin), "partOrders/order-k3"), decide(UID.admin, { state: "rejected" })));
  });
  it("lets an admin reject", async () => {
    await assertSucceeds(updateDoc(doc(as(UID.admin), "partOrders/order-k3"), decide(UID.admin, { state: "rejected" })));
  });
  it("refuses employees, the assistant, someone else's name, and other changes", async () => {
    await assertFails(updateDoc(doc(as(UID.employee), "partOrders/order-k3"), decide(UID.employee)));
    await assertFails(updateDoc(doc(as(AI), "partOrders/order-k3"), decide(AI, { decidedByName: "AI" })));
    await assertFails(updateDoc(doc(as(UID.tech), "partOrders/order-k3"), decide(UID.admin)));
    await assertFails(updateDoc(doc(as(UID.tech), "partOrders/order-k3"), decide(UID.tech, { reason: "changed" })));
    await assertFails(updateDoc(doc(as(UID.tech), "partOrders/order-k3"), decide(UID.tech, { state: "ordered" })));
    await assertFails(updateDoc(doc(as(UID.tech), "partOrders/order-k3"), decide(UID.tech, { items: [] })));
  });
  it("lets technicians read orders, not employees; nobody deletes one", async () => {
    await assertSucceeds(getDoc(doc(as(UID.tech), "partOrders/order-k3")));
    await assertSucceeds(getDoc(doc(as(AI), "partOrders/order-k3")));
    await assertFails(getDoc(doc(as(UID.employee), "partOrders/order-k3")));
    await assertFails(deleteDoc(doc(as(UID.admin), "partOrders/order-k3")));
  });
});
