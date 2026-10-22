import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { BEACON, UID, createEnv, modular, resetData } from "./helpers";

let env: RulesTestEnvironment;
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());
const beacon = BEACON["available-good"];
const position = { room: "workshop", x: 2.5, z: 4, confidence: 0.8, receivers: 4, at: serverTimestamp() };

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => {
  await resetData(env);
  // The locating service writes with a service account, which the rules never see.
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(modular(ctx.firestore()), `toolPositions/${beacon}`), position);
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

  it("lets nobody write a position from a phone or the dashboard, not even an admin", async () => {
    await assertFails(setDoc(doc(as(UID.admin), `toolPositions/${BEACON["available-damaged"]}`), position));
    await assertFails(updateDoc(doc(as(UID.admin), `toolPositions/${beacon}`), { x: 0 }));
    await assertFails(deleteDoc(doc(as(UID.admin), `toolPositions/${beacon}`)));
    await assertFails(setDoc(doc(as(UID.employee), `toolPositions/${beacon}`), position));
  });
});
