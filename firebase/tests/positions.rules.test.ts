import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { BEACON, UID, createEnv, modular, resetData } from "./helpers";

let env: RulesTestEnvironment;
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());
const beacon = BEACON["available-good"];
const position = { room: "workshop", x: 2.5, z: 4, confidence: 0.8, receivers: 4, at: serverTimestamp() };
// A phone's document also carries its track for the AR finder, and a room its heights.
const phone = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:49335";
const phonePosition = {
  ...position,
  kind: "person",
  track: [{ x: 2.4, z: 3.9, t: 1_760_000_000_000, c: 0.7, b: { r1: [-71.5, 0] } }],
  sentAt: 1_760_000_000_500,
  sentSteady: 86_400_500,
  run: "k3f9x2ab",
  windowMs: 4000,
};
const room = { name: "Workshop", bounds: { minX: 0, maxX: 6, minZ: 0, maxZ: 8 }, receivers: [{ id: "r1", x: 0, z: 0, y: 2.3 }], toolHeight: 0.75, updatedAt: serverTimestamp() };

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => {
  await resetData(env);
  // The locating service writes with a service account, which the rules never see.
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(modular(ctx.firestore()), `toolPositions/${beacon}`), position);
    await setDoc(doc(modular(ctx.firestore()), `toolPositions/${phone}`), phonePosition);
    await setDoc(doc(modular(ctx.firestore()), "rooms/workshop"), room);
  });
});
afterAll(async () => { await env.cleanup(); });

describe("tool positions", () => {
  it("lets any active user read where a tool is", async () => {
    await assertSucceeds(getDoc(doc(as(UID.employee), `toolPositions/${beacon}`)));
    await assertSucceeds(getDoc(doc(as(UID.admin), `toolPositions/${beacon}`)));
  });

  it("blocks signed-out visitors and disabled accounts", async () => {
    await assertFails(getDoc(doc(modular(env.unauthenticatedContext().firestore()), `toolPositions/${beacon}`)));
    await assertFails(getDoc(doc(as(UID.disabled), `toolPositions/${beacon}`)));
  });

  it("lets any active user read a room's plan, and nobody write one", async () => {
    await assertSucceeds(getDoc(doc(as(UID.employee), "rooms/workshop")));
    await assertFails(getDoc(doc(as(UID.disabled), "rooms/workshop")));
    await assertFails(setDoc(doc(as(UID.admin), "rooms/yard"), room));
    await assertFails(updateDoc(doc(as(UID.admin), "rooms/workshop"), { name: "Shed" }));
  });

  it("lets nobody write a position from a phone or the dashboard, not even an admin", async () => {
    await assertFails(setDoc(doc(as(UID.admin), `toolPositions/${BEACON["available-damaged"]}`), position));
    await assertFails(updateDoc(doc(as(UID.admin), `toolPositions/${beacon}`), { x: 0 }));
    await assertFails(deleteDoc(doc(as(UID.admin), `toolPositions/${beacon}`)));
    await assertFails(setDoc(doc(as(UID.employee), `toolPositions/${beacon}`), position));
  });

  it("lets an active user read a phone's track, and nobody but the service write it", async () => {
    await assertSucceeds(getDoc(doc(as(UID.employee), `toolPositions/${phone}`)));
    await assertFails(getDoc(doc(as(UID.disabled), `toolPositions/${phone}`)));
    await assertFails(updateDoc(doc(as(UID.employee), `toolPositions/${phone}`), { track: [] }));
    await assertFails(updateDoc(doc(as(UID.admin), `toolPositions/${phone}`), { track: phonePosition.track, sentAt: 1, sentSteady: 1, run: "x", windowMs: 1 }));
    await assertFails(setDoc(doc(as(UID.tech), `toolPositions/${phone}`), phonePosition));
  });

  it("lets nobody change a room's heights", async () => {
    await assertFails(updateDoc(doc(as(UID.admin), "rooms/workshop"), { toolHeight: 2 }));
    await assertFails(updateDoc(doc(as(UID.tech), "rooms/workshop"), { receivers: [{ id: "r1", x: 0, z: 0, y: 0 }] }));
  });
});
