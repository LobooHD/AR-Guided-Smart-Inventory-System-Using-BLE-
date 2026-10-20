// Every collection x every kind of caller x every operation, in one table, so a rule change that
// opens or closes something by accident shows up as one red cell. The writes here are all valid
// documents, so a refusal can only come from who is asking.
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { EXISTING_LOG, LOCATION, BEACON, UID, createEnv, equipment, location, modular, newProfile, note, resetData } from "./helpers";

type Actor = "anonymous" | "noProfile" | "disabled" | "employee" | "technician" | "admin";
const ACTORS: Actor[] = ["anonymous", "noProfile", "disabled", "employee", "technician", "admin"];
const UID_OF: Record<Exclude<Actor, "anonymous">, string> = {
  noProfile: UID.noProfile,
  disabled: UID.disabled,
  employee: UID.employee,
  technician: UID.tech,
  admin: UID.admin,
};

let env: RulesTestEnvironment;
const dbFor = (actor: Actor): Firestore =>
  modular(actor === "anonymous" ? env.unauthenticatedContext().firestore() : env.authenticatedContext(UID_OF[actor]).firestore());
const uidOf = (actor: Actor) => (actor === "anonymous" ? "nobody" : UID_OF[actor]);

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => {
  await resetData(env);
  // A beacon link whose tool is gone, so deleting it is a valid clean-up.
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(modular(ctx.firestore()), "beacons", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:255"), { equipmentId: "retired-tool" });
  });
});
afterAll(async () => { await env.cleanup(); });

interface Operation {
  name: string;
  run: (db: Firestore, actor: Actor) => Promise<unknown>;
  allowed: Actor[];
}

const ACTIVE: Actor[] = ["employee", "technician", "admin"];
const STAFF: Actor[] = ["technician", "admin"];

const OPERATIONS: Operation[] = [
  // users
  { name: "read own profile", run: (db, a) => getDoc(doc(db, "users", uidOf(a))), allowed: ["noProfile", "disabled", ...ACTIVE] },
  { name: "read another employee's profile", run: (db) => getDoc(doc(db, "users", UID.otherEmployee)), allowed: ACTIVE },
  { name: "read a technician's profile", run: (db) => getDoc(doc(db, "users", UID.tech)), allowed: ACTIVE },
  { name: "read an admin's profile", run: (db) => getDoc(doc(db, "users", UID.admin2)), allowed: STAFF },
  { name: "list every profile", run: (db) => getDocs(collection(db, "users")), allowed: STAFF },
  {
    name: "list employee and technician profiles",
    run: (db) => getDocs(query(collection(db, "users"), where("role", "in", ["employee", "technician"]))),
    allowed: ACTIVE,
  },
  { name: "create a profile", run: (db) => setDoc(doc(db, "users", "u-new"), newProfile()), allowed: ["admin"] },
  { name: "edit another profile", run: (db) => updateDoc(doc(db, "users", UID.otherEmployee), { employeeId: "E-7777" }), allowed: ["admin"] },
  { name: "delete another profile", run: (db) => deleteDoc(doc(db, "users", UID.otherEmployee)), allowed: ["admin"] },

  // equipment
  { name: "read a tool", run: (db) => getDoc(doc(db, "equipment", "available-good")), allowed: ACTIVE },
  { name: "list tools", run: (db) => getDocs(collection(db, "equipment")), allowed: ACTIVE },
  {
    name: "register a new tool with its beacon",
    run: (db, a) => {
      const batch = writeBatch(db);
      batch.set(doc(db, "equipment", "new-tool"), equipment({
        beaconId: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:16", lastLogId: "", updatedAt: serverTimestamp(), updatedBy: uidOf(a),
      }));
      batch.set(doc(db, "beacons", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:16"), { equipmentId: "new-tool" });
      return batch.commit();
    },
    allowed: ["admin"],
  },
  {
    name: "rename a tool",
    run: (db, a) => updateDoc(doc(db, "equipment", "available-good"), { name: "Torque Wrench 2", updatedAt: serverTimestamp(), updatedBy: uidOf(a) }),
    allowed: ["admin"],
  },
  {
    name: "retire a tool in storage with its beacon link",
    run: (db) => {
      const batch = writeBatch(db);
      batch.delete(doc(db, "equipment", "available-good"));
      batch.delete(doc(db, "beacons", BEACON["available-good"]));
      return batch.commit();
    },
    allowed: ["admin"],
  },

  // condition notes
  { name: "read notes", run: (db) => getDocs(collection(db, "equipment/available-good/conditionNotes")), allowed: ACTIVE },
  {
    name: "add a note",
    run: (db, a) => setDoc(doc(db, "equipment/available-damaged/conditionNotes/n-new"), note(uidOf(a))),
    allowed: STAFF,
  },

  // tracking logs
  { name: "list every log", run: (db) => getDocs(collection(db, "trackingLogs")), allowed: STAFF },
  { name: "read the employee's own log", run: (db) => getDoc(doc(db, "trackingLogs", EXISTING_LOG)), allowed: ["employee", ...STAFF] },
  {
    name: "write a log on its own",
    run: (db, a) => setDoc(doc(db, "trackingLogs", "fake"), {
      equipmentId: "available-good", userUid: uidOf(a), userName: "x", action: "issue", locationId: LOCATION, at: serverTimestamp(),
    }),
    allowed: [],
  },
  { name: "delete a log", run: (db) => deleteDoc(doc(db, "trackingLogs", EXISTING_LOG)), allowed: [] },

  // beacons
  { name: "look up a beacon", run: (db) => getDoc(doc(db, "beacons", BEACON["available-good"])), allowed: ACTIVE },
  {
    name: "re-save a beacon link",
    run: (db) => setDoc(doc(db, "beacons", BEACON["available-good"]), { equipmentId: "available-good" }),
    allowed: ["admin"],
  },
  { name: "remove a beacon whose tool is gone", run: (db) => deleteDoc(doc(db, "beacons", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:255")), allowed: ["admin"] },

  // locations
  { name: "read a place", run: (db) => getDoc(doc(db, "locations", LOCATION)), allowed: ACTIVE },
  { name: "add a place", run: (db) => setDoc(doc(db, "locations", "loc-2"), location({ name: "Shelf B" })), allowed: ["admin"] },
  { name: "remove a place", run: (db) => deleteDoc(doc(db, "locations", LOCATION)), allowed: ["admin"] },

  // anything else
  { name: "read an unknown collection", run: (db) => getDoc(doc(db, "settings", "global")), allowed: [] },
  { name: "write an unknown collection", run: (db) => setDoc(doc(db, "settings", "global"), { debug: true }), allowed: [] },
];

describe.each(OPERATIONS)("$name", (operation) => {
  it.each(ACTORS)("%s", async (actor) => {
    const attempt = operation.run(dbFor(actor), actor);
    if (operation.allowed.includes(actor)) await assertSucceeds(attempt);
    else await assertFails(attempt);
  });
});
