// The seed skips the rules (Admin SDK), so these tests check two things: the data file is valid
// before anything is written, and what the seed writes works under the rules for every role.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { doc, getDoc, serverTimestamp, updateDoc } from "firebase/firestore";
import { seedDatabase } from "../seed/seed-database";
import type { SeedData } from "../seed/types";
import { validateSeed } from "../seed/validate";
import { createEnv, modular, writeChange } from "./helpers";

const dummy: SeedData = JSON.parse(readFileSync(new URL("../seed/dummy-data.json", import.meta.url), "utf8"));
const copy = (): SeedData => structuredClone(dummy);

describe("validating dummy-data.json", () => {
  it("accepts the data we ship", () => {
    expect(validateSeed(dummy)).toEqual([]);
  });

  it("catches a typo in who has a tool (it used to seed the tool as available)", () => {
    const data = copy();
    data.equipment[0]!.issuedTo = "employe1";
    expect(validateSeed(data).join()).toContain("issuedTo 'employe1' is not a user key");
  });

  it("refuses a damaged tool that is issued", () => {
    const data = copy();
    const pipeWrench = data.equipment.find((e) => e.id === "eq-pipe-wrench")!;
    pipeWrench.condition = "damaged";
    expect(validateSeed(data).join()).toContain("a damaged tool cannot be issued");
  });

  it("refuses a tool issued to a disabled account", () => {
    const data = copy();
    data.equipment[0]!.issuedTo = "former";
    expect(validateSeed(data).join()).toContain("disabled account");
  });

  it("refuses one chip on two tools, unknown places and bad chip ids", () => {
    const data = copy();
    data.equipment[1]!.nfcTagId = data.equipment[0]!.nfcTagId;
    data.equipment[2]!.locationId = "loc-nowhere";
    data.equipment[3]!.nfcTagId = "04:A1:B2";
    const problems = validateSeed(data).join("\n");
    expect(problems).toContain("is on two tools");
    expect(problems).toContain("'loc-nowhere' is not in locations");
    expect(problems).toContain("nfcTagId must be uppercase hex");
  });

  it("refuses notes by employees, blank notes and notes about unknown tools", () => {
    const data = copy();
    data.conditionNotes.push(
      { equipmentId: "eq-torque-wrench", author: "employee1", condition: "good", message: "Looks fine" },
      { equipmentId: "eq-torque-wrench", author: "tech", condition: "good", message: "   " },
      { equipmentId: "eq-ghost", author: "tech", condition: "good", message: "Where is it?" },
    );
    const problems = validateSeed(data).join("\n");
    expect(problems).toContain("only technicians and admins write notes");
    expect(problems).toContain("message must be 1 to 500 characters");
    expect(problems).toContain("'eq-ghost' is not in equipment");
  });

  it("refuses a newest note that contradicts the tool's condition", () => {
    const data = copy();
    data.conditionNotes.push({ equipmentId: "eq-gas-detector", author: "tech", condition: "good", message: "Recalibrated." });
    expect(validateSeed(data).join()).toContain("is 'damaged' but its newest note says 'good'");
  });

  it("refuses users with bad emails, blank names, duplicate emails or no admin", () => {
    const data = copy();
    data.users[1]!.email = "tech at gp";
    data.users[2]!.displayName = " ";
    data.users[3]!.email = data.users[2]!.email.toUpperCase();
    data.users[0]!.role = "technician";
    const problems = validateSeed(data).join("\n");
    expect(problems).toContain("email is not an email address");
    expect(problems).toContain("displayName must be 1 to 80 characters");
    expect(problems).toContain("is used twice");
    expect(problems).toContain("needs an active user with key 'admin'");
  });

  it("refuses places without usable coordinates", () => {
    const data = copy();
    data.locations[0]!.position = { x: Number.NaN, y: 0, z: 1 };
    expect(validateSeed(data).join()).toContain("position needs numeric x, y and z");
  });
});

// Needs the Auth emulator as well as Firestore: `npm test` starts both.
describe.runIf(process.env.FIREBASE_AUTH_EMULATOR_HOST)("seeding the emulator", () => {
  const PROJECT = "demo-gp-rules";
  let app: App;
  let env: RulesTestEnvironment;
  let uid: Map<string, string>;
  const as = (key: string) => modular(env.authenticatedContext(uid.get(key)!).firestore());
  const db = () => getFirestore(app);

  beforeAll(async () => {
    env = await createEnv();
    await env.clearFirestore();
    app = initializeApp({ projectId: PROJECT }, "seed-test");
    const options = { password: "test-only-password", resetPasswords: true };
    await seedDatabase(getAuth(app), db(), dummy, options);
    // A second run must leave the same data, not duplicates.
    uid = await seedDatabase(getAuth(app), db(), dummy, options);
  });

  afterAll(async () => {
    await env.cleanup();
    await deleteApp(app);
  });

  it("writes each note and log once, even when run twice", async () => {
    const notes = await db().collectionGroup("conditionNotes").get();
    const logs = await db().collection("trackingLogs").get();
    expect(notes.size).toBe(dummy.conditionNotes.length);
    // One "issue" entry per tool that someone has; tools in storage start with no history.
    expect(logs.size).toBe(dummy.equipment.filter((e) => e.issuedTo !== null).length);
    expect(logs.docs.every((l) => l.get("action") === "issue")).toBe(true);
  });

  it("gives notes distinct times in file order, so the newest shows first", async () => {
    const notes = await db().collection("equipment/eq-gas-detector/conditionNotes").orderBy("createdAt", "desc").get();
    expect(notes.docs.map((n) => n.get("message"))).toEqual([
      "Calibration kit ordered. Housing also cracked near the clip.",
      "Sensor fails bump test. Do not use until recalibrated.",
    ]);
  });

  it("links every chip to its tool", async () => {
    for (const item of dummy.equipment) {
      const tag = await db().doc(`tags/${item.nfcTagId}`).get();
      expect(tag.get("equipmentId")).toBe(item.id);
    }
  });

  it("lets the holder return a seeded tool and someone else issue a free one", async () => {
    await assertSucceeds(writeChangeAs("employee1", "eq-pipe-wrench", "return", { status: "available", holderUid: null, holderName: null }));
    await assertSucceeds(
      writeChangeAs("employee2", "eq-torque-wrench", "issue", {
        status: "issued", holderUid: uid.get("employee2"), holderName: "Employee Two",
        lastUserUid: uid.get("employee2"), lastUserName: "Employee Two",
      }),
    );
  });

  it("lets the technician mark a seeded tool damaged", async () => {
    await assertSucceeds(writeChangeAs("tech", "eq-pressure-gauge", "condition", { condition: "damaged" }));
  });

  it("passes the full shape check for every seeded tool (admin rename)", async () => {
    for (const item of dummy.equipment) {
      await assertSucceeds(
        updateDoc(doc(as("admin"), "equipment", item.id), { name: `${item.name} `, updatedAt: serverTimestamp(), updatedBy: uid.get("admin") }),
      );
    }
  });

  it("locks the disabled account out", async () => {
    await assertFails(getDoc(doc(as("former"), "equipment", "eq-torque-wrench")));
  });

  // writeChange signs logs with the test fixtures' names; seeded users have their own.
  function writeChangeAs(key: string, equipmentId: string, action: "issue" | "return" | "condition", changes: Record<string, unknown>) {
    const user = dummy.users.find((u) => u.key === key)!;
    const location = dummy.equipment.find((e) => e.id === equipmentId)!.locationId;
    return writeChange(as(key), uid.get(key)!, equipmentId, action, changes, {
      logFields: { userName: user.displayName, locationId: location },
    });
  }
});
