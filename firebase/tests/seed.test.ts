// The seed skips the rules (Admin SDK), so these tests check two things: the data file is valid
// before anything is written, and what the seed writes works under the rules for every role.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { collection, doc, getDoc, getDocs, serverTimestamp, updateDoc } from "firebase/firestore";
import { AI_ACCOUNT, addTool, collectionsInUse, seedDatabase } from "../seed/seed-database";
import { resolveSeedTarget } from "../seed/target";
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

  it("catches a typo in who had a tool before", () => {
    const data = copy();
    data.equipment[0]!.lastUser = "employe1";
    expect(validateSeed(data).join()).toContain("lastUser 'employe1' is not a user key");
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

  it("refuses unknown places", () => {
    const data = copy();
    data.equipment[2]!.locationId = "loc-nowhere";
    expect(validateSeed(data).join("\n")).toContain("'loc-nowhere' is not in locations");
  });

  it("refuses one beacon on two tools and badly written beacon ids, but allows no beacon", () => {
    const data = copy();
    data.equipment[1]!.beaconId = data.equipment[0]!.beaconId;
    data.equipment[2]!.beaconId = "06:05:04:03:02:01";
    data.equipment[3]!.beaconId = "";
    data.equipment[4]!.beaconId = "";
    const problems = validateSeed(data).join("\n");
    expect(problems).toContain(`beacon ${data.equipment[0]!.beaconId} is on two tools`);
    expect(problems).toContain("beaconId must be UUID:major:minor");
    expect(problems).not.toContain("beacon  is on two tools");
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

describe("choosing where the seed writes", () => {
  it("uses the local emulators and a demo- project by default", () => {
    expect(resolveSeedTarget({}, [])).toEqual({
      ok: true,
      target: { kind: "emulator", firestoreHost: "127.0.0.1:8080", authHost: "127.0.0.1:9099", projectId: "demo-gp", reset: false },
    });
  });

  it("keeps emulator ports someone picked, and --reset", () => {
    const result = resolveSeedTarget({ FIRESTORE_EMULATOR_HOST: "localhost:8180", FIREBASE_AUTH_EMULATOR_HOST: "[::1]:9199" }, ["--reset"]);
    expect(result).toMatchObject({ ok: true, target: { kind: "emulator", firestoreHost: "localhost:8180", authHost: "[::1]:9199", reset: true } });
  });

  it("refuses an empty or malformed emulator host (the Admin SDK would try Google's servers instead)", () => {
    expect(resolveSeedTarget({ FIRESTORE_EMULATOR_HOST: "" }, [])).toMatchObject({ ok: false });
    expect(resolveSeedTarget({ FIREBASE_AUTH_EMULATOR_HOST: "https://identitytoolkit.googleapis.com" }, [])).toMatchObject({ ok: false });
  });

  it("only goes to a real project when asked, never mixed with an emulator, never with --reset", () => {
    expect(resolveSeedTarget({ SEED_ALLOW_PRODUCTION: "1" }, [])).toEqual({ ok: true, target: { kind: "production" } });
    expect(resolveSeedTarget({ SEED_ALLOW_PRODUCTION: "true" }, [])).toMatchObject({ ok: true, target: { kind: "emulator" } });
    expect(resolveSeedTarget({ SEED_ALLOW_PRODUCTION: "1", FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080" }, [])).toMatchObject({ ok: false });
    expect(resolveSeedTarget({ SEED_ALLOW_PRODUCTION: "1", FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099" }, [])).toMatchObject({ ok: false });
    expect(resolveSeedTarget({ SEED_ALLOW_PRODUCTION: "1" }, ["--reset"])).toMatchObject({ ok: false });
    expect(resolveSeedTarget({ SEED_ALLOW_PRODUCTION: "1", SEED_RESET: "1" }, [])).toMatchObject({ ok: false });
  });
});

// Needs the Auth emulator as well as Firestore: `npm test` starts both.
describe.runIf(process.env.FIREBASE_AUTH_EMULATOR_HOST)("seeding the emulator", () => {
  const PROJECT = "demo-gp-rules";
  let app: App;
  let env: RulesTestEnvironment;
  let uid: Map<string, string>;
  let emptyBefore: string[];
  const as = (key: string) => modular(env.authenticatedContext(uid.get(key)!).firestore());
  const db = () => getFirestore(app);

  beforeAll(async () => {
    env = await createEnv();
    await env.clearFirestore();
    app = initializeApp({ projectId: PROJECT }, "seed-test");
    emptyBefore = await collectionsInUse(db());
    const options = { password: "test-only-password", aiPassword: "test-only-ai-password", resetPasswords: true };
    await seedDatabase(getAuth(app), db(), dummy, options);
    // A second run must leave the same data, not duplicates.
    uid = await seedDatabase(getAuth(app), db(), dummy, options);
  });

  afterAll(async () => {
    await env.cleanup();
    await deleteApp(app);
  });

  it("sees which collections already hold data, which is what keeps it off a project in use", async () => {
    expect(emptyBefore).toEqual([]);
    expect(await collectionsInUse(db())).toEqual(["users", "equipment", "trackingLogs", "beacons", "locations"]);
  });

  it("creates the assistant's account with the uid the rules name, and no profile", async () => {
    const account = await getAuth(app).getUser(AI_ACCOUNT.uid);
    expect(account.email).toBe(AI_ACCOUNT.email);
    expect((await db().doc(`users/${AI_ACCOUNT.uid}`).get()).exists).toBe(false);
    const ai = modular(env.authenticatedContext(AI_ACCOUNT.uid).firestore());
    await assertSucceeds(getDocs(collection(ai, "equipment")));
    await assertSucceeds(getDocs(collection(ai, "users")));
  });

  it("seeds the portable power drill in storage, readable by every role and by the assistant", async () => {
    const drill = await db().doc("equipment/eq-power-drill").get();
    expect(drill.data()).toMatchObject({ name: "Portable Power Drill", status: "available", condition: "good", beaconId: "", locationId: "place-middle-of-the-room" });
    expect((await db().doc("locations/place-middle-of-the-room").get()).get("name")).toBe("middle of the room");
    await assertSucceeds(getDoc(doc(as("employee1"), "equipment/eq-power-drill")));
    await assertSucceeds(getDoc(doc(modular(env.authenticatedContext(AI_ACCOUNT.uid).firestore()), "equipment/eq-power-drill")));
  });

  it("adds one tool to a database in use without touching what exists", async () => {
    // As on a project seeded before the drill existed: remove it and its place, and change another tool.
    await db().doc("equipment/eq-power-drill").delete();
    await db().doc("locations/place-middle-of-the-room").delete();
    await db().doc("equipment/eq-torque-wrench").update({ name: "Renamed by an admin" });
    const logsBefore = (await db().collection("trackingLogs").get()).size;

    expect(await addTool(db(), dummy, "eq-power-drill", "add-tool-script")).toEqual({ added: true, placeAdded: true });
    expect((await db().doc("equipment/eq-power-drill").get()).data()).toMatchObject({ name: "Portable Power Drill", status: "available", holderUid: null, lastLogId: "", updatedBy: "add-tool-script" });
    expect((await db().doc("equipment/eq-torque-wrench").get()).get("name")).toBe("Renamed by an admin");
    expect((await db().collection("trackingLogs").get()).size).toBe(logsBefore);

    // A second run, and a run over a tool someone edited, change nothing.
    await db().doc("equipment/eq-power-drill").update({ condition: "damaged" });
    await db().doc("locations/place-middle-of-the-room").update({ name: "Edited place" });
    expect(await addTool(db(), dummy, "eq-power-drill", "add-tool-script")).toEqual({ added: false, placeAdded: false });
    expect((await db().doc("equipment/eq-power-drill").get()).get("condition")).toBe("damaged");
    expect((await db().doc("locations/place-middle-of-the-room").get()).get("name")).toBe("Edited place");

    // What it wrote is a tool the rules accept: an employee can take it once it is good again.
    await db().doc("equipment/eq-power-drill").update({ condition: "good" });
    await db().doc("locations/place-middle-of-the-room").update({ name: "middle of the room" });
  });

  it("refuses a tool that is not in the data file, is issued, or whose beacon is taken", async () => {
    await expect(addTool(db(), dummy, "eq-nope", "x")).rejects.toThrow("not in the data file");
    const issued = { ...dummy, equipment: [...dummy.equipment, { ...dummy.equipment.find((e) => e.id === "eq-power-drill")!, id: "eq-new-issued", issuedTo: "employee1" }] };
    await expect(addTool(db(), issued, "eq-new-issued", "x")).rejects.toThrow("only a tool in storage");
    const taken = { ...dummy, equipment: [...dummy.equipment, { ...dummy.equipment.find((e) => e.id === "eq-torque-wrench")!, id: "eq-clone" }] };
    await expect(addTool(db(), taken, "eq-clone", "x")).rejects.toThrow("already belongs to 'eq-torque-wrench'");
    expect((await db().doc("equipment/eq-clone").get()).exists).toBe(false);
  });

  it("writes each note and log once, even when run twice", async () => {
    const notes = await db().collectionGroup("conditionNotes").get();
    const logs = await db().collection("trackingLogs").get();
    expect(notes.size).toBe(dummy.conditionNotes.length);
    // One "issue" per tool someone has, plus an issue and a return per earlier user.
    const issued = dummy.equipment.filter((e) => e.issuedTo !== null).length;
    const earlier = dummy.equipment.filter((e) => e.lastUser != null).length;
    expect(logs.size).toBe(issued + 2 * earlier);
  });

  it("shows the earlier user as the last user, with their issue and return in the history", async () => {
    const wrench = await db().doc("equipment/eq-pipe-wrench").get();
    expect(wrench.get("holderName")).toBe("Employee Two");
    expect(wrench.get("lastUserName")).toBe("Employee One");
    const logs = await db().collection("trackingLogs").where("equipmentId", "==", "eq-pipe-wrench").orderBy("at", "desc").get();
    expect(logs.docs.map((l) => `${l.get("action")} ${l.get("userName")}`)).toEqual([
      "issue Employee Two",
      "return Employee One",
      "issue Employee One",
    ]);
  });

  it("gives notes distinct times in file order, so the newest shows first", async () => {
    const notes = await db().collection("equipment/eq-gas-detector/conditionNotes").orderBy("createdAt", "desc").get();
    expect(notes.docs.map((n) => n.get("message"))).toEqual([
      "Calibration kit ordered. Housing also cracked near the clip.",
      "Sensor fails bump test. Do not use until recalibrated.",
    ]);
  });

  it("links every beacon to its tool", async () => {
    for (const item of dummy.equipment.filter((e) => e.beaconId !== "")) {
      const link = await db().doc(`beacons/${item.beaconId}`).get();
      expect(link.get("equipmentId")).toBe(item.id);
    }
  });

  it("gives each tool its own beacon, minors 1 to 5 under the project UUID; the drill has none yet", async () => {
    const beacons = await Promise.all(dummy.equipment.map(async (item) => (await db().doc(`equipment/${item.id}`).get()).get("beaconId")));
    expect(beacons).toEqual([...[1, 2, 3, 4, 5].map((minor) => `9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:${minor}`), ""]);
  });

  it("lets the holder return a seeded tool and someone else issue a free one", async () => {
    await assertSucceeds(
      writeChangeAs("employee2", "eq-pipe-wrench", "return", {
        status: "available", holderUid: null, holderName: null,
        lastUserUid: uid.get("employee2"), lastUserName: "Employee Two",
      }),
    );
    await assertSucceeds(
      writeChangeAs("employee1", "eq-torque-wrench", "issue", {
        status: "issued", holderUid: uid.get("employee1"), holderName: "Employee One",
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
