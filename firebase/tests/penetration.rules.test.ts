// Attacks a modified app or a hostile signed-in user could try against Firestore directly,
// bypassing every button the UI hides. Each test is one attack and must be refused.
// Written before the fixes in firestore.rules (see docs/security/audit-2026-10.md); the ones
// marked "was allowed" succeeded against the original rules.
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  Timestamp,
  addDoc,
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
} from "firebase/firestore";
import {
  EXISTING_LOG,
  LOCATION,
  NAME,
  BEACON,
  UID,
  createEnv,
  equipment,
  issueFields,
  modular,
  newProfile,
  note,
  resetData,
  returnFields,
  writeChange,
} from "./helpers";

let env: RulesTestEnvironment;
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());
const stamp = (uid: string) => ({ updatedAt: serverTimestamp(), updatedBy: uid });

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => { await resetData(env); });
afterAll(async () => { await env.cleanup(); });

describe("custody without history (repudiation)", () => {
  it("admin cannot take a tool back without writing a tracking log (was allowed)", async () => {
    await assertFails(updateDoc(doc(as(UID.admin), "equipment/issued-to-employee"), { ...returnFields(), ...stamp(UID.admin) }));
  });

  it("admin cannot hand a tool to someone without writing a tracking log (was allowed)", async () => {
    await assertFails(
      updateDoc(doc(as(UID.admin), "equipment/available-good"), { ...issueFields(UID.otherEmployee), ...stamp(UID.admin) }),
    );
  });

  it("admin cannot flip a tool's condition without writing a tracking log (was allowed)", async () => {
    await assertFails(updateDoc(doc(as(UID.admin), "equipment/available-good"), { condition: "damaged", ...stamp(UID.admin) }));
  });

  it("admin cannot sign a change with another user's id (was allowed)", async () => {
    await assertFails(
      writeChange(as(UID.admin), UID.admin, "issued-to-employee", "return", returnFields(), { updatedBy: UID.tech }),
    );
  });

  it("admin cannot backdate a tool's last change (was allowed)", async () => {
    await assertFails(
      updateDoc(doc(as(UID.admin), "equipment/available-good"), {
        name: "Torque Wrench (old)",
        updatedAt: Timestamp.fromDate(new Date("2020-01-01T00:00:00Z")),
        updatedBy: UID.admin,
      }),
    );
  });

  it("admin cannot retire a tool that someone still has (was allowed)", async () => {
    await assertFails(deleteDoc(doc(as(UID.admin), "equipment/issued-to-employee")));
  });

  it("technician cannot write a 'condition' log that changes nothing (was allowed)", async () => {
    await assertFails(writeChange(as(UID.tech), UID.tech, "available-good", "condition", { condition: "good" }));
  });

  it("nobody can point a change at an old log instead of a new one", async () => {
    await assertFails(
      writeChange(as(UID.employee), UID.employee, "available-good", "issue", issueFields(UID.employee), {
        skipLog: true,
        lastLogId: EXISTING_LOG,
      }),
    );
  });

  it("nobody can log one tool and change another", async () => {
    await assertFails(
      writeChange(as(UID.employee), UID.employee, "available-good", "issue", issueFields(UID.employee), {
        logFields: { equipmentId: "available-damaged" },
      }),
    );
  });

  it("one log cannot cover two tools", async () => {
    const db = as(UID.employee);
    const logRef = doc(collection(db, "trackingLogs"));
    const batch = writeBatch(db);
    batch.set(logRef, {
      equipmentId: "available-good", userUid: UID.employee, userName: NAME[UID.employee],
      action: "issue", locationId: LOCATION, at: serverTimestamp(),
    });
    for (const id of ["available-good", "available-damaged"]) {
      batch.update(doc(db, "equipment", id), { ...issueFields(UID.employee), lastLogId: logRef.id, ...stamp(UID.employee) });
    }
    await assertFails(batch.commit());
  });
});

describe("tampering with tools", () => {
  it("admin cannot store a non-text category (was allowed)", async () => {
    await assertFails(updateDoc(doc(as(UID.admin), "equipment/available-good"), { category: { evil: true }, ...stamp(UID.admin) }));
  });

  it("admin cannot store a 10,000 character serial number (was allowed)", async () => {
    await assertFails(
      updateDoc(doc(as(UID.admin), "equipment/available-good"), { serialNumber: "x".repeat(10_000), ...stamp(UID.admin) }),
    );
  });

  it("admin cannot create a tool that is already 'issued' to a made-up person (was allowed)", async () => {
    const db = as(UID.admin);
    const batch = writeBatch(db);
    batch.set(doc(db, "equipment", "new-tool"), equipment({
      beaconId: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:16", status: "issued", holderUid: "ghost", holderName: "Ghost",
      lastUserUid: "ghost", lastUserName: "Ghost", ...stamp(UID.admin),
    }));
    batch.set(doc(db, "beacons", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:16"), { equipmentId: "new-tool" });
    await assertFails(batch.commit());
  });

  it("admin cannot create a tool stored at a place that does not exist (was allowed)", async () => {
    const db = as(UID.admin);
    const batch = writeBatch(db);
    batch.set(doc(db, "equipment", "new-tool"), equipment({ beaconId: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:16", locationId: "nowhere", ...stamp(UID.admin) }));
    batch.set(doc(db, "beacons", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:16"), { equipmentId: "new-tool" });
    await assertFails(batch.commit());
  });

  it("employee cannot issue a damaged tool by marking it good in the same write", async () => {
    await assertFails(
      writeChange(as(UID.employee), UID.employee, "available-damaged", "issue", { ...issueFields(UID.employee), condition: "good" }),
    );
  });

  it("holder cannot change the condition while returning", async () => {
    await assertFails(
      writeChange(as(UID.employee), UID.employee, "issued-to-employee", "return", { ...returnFields(), condition: "damaged" }),
    );
  });

  it("a disabled account cannot return the tool it holds", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(modular(ctx.firestore()), "equipment", "issued-to-disabled"), equipment({
        beaconId: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:4", status: "issued", holderUid: UID.disabled, holderName: NAME[UID.disabled],
        lastUserUid: UID.disabled, lastUserName: NAME[UID.disabled],
      }));
    });
    await assertFails(writeChange(as(UID.disabled), UID.disabled, "issued-to-disabled", "return", returnFields(UID.disabled)));
  });

  it("a signed-in account with no profile cannot issue tools", async () => {
    await assertFails(writeChange(as(UID.noProfile), UID.noProfile, "available-good", "issue", issueFields(UID.noProfile)));
  });
});

describe("poisoning the history", () => {
  it("a log cannot carry a made-up 10 kB location (was allowed)", async () => {
    await assertFails(
      writeChange(as(UID.employee), UID.employee, "available-good", "issue", issueFields(UID.employee), {
        logFields: { locationId: "x".repeat(10_000) },
      }),
    );
  });

  it("a log cannot claim the tool was somewhere else (was allowed)", async () => {
    await assertFails(
      writeChange(as(UID.employee), UID.employee, "available-good", "issue", issueFields(UID.employee), {
        logFields: { locationId: "loc-elsewhere" },
      }),
    );
  });

  it("a log cannot be signed with someone else's name", async () => {
    await assertFails(
      writeChange(as(UID.employee), UID.employee, "available-good", "issue", issueFields(UID.employee), {
        logFields: { userName: NAME[UID.admin] },
      }),
    );
  });

  it("a log cannot use an unknown action", async () => {
    await assertFails(
      writeChange(as(UID.employee), UID.employee, "available-good", "issue", issueFields(UID.employee), {
        logFields: { action: "steal" },
      }),
    );
  });

  it("logs cannot be edited or deleted, even by an admin", async () => {
    await assertFails(updateDoc(doc(as(UID.admin), "trackingLogs", EXISTING_LOG), { userName: "Nobody" }));
    await assertFails(deleteDoc(doc(as(UID.admin), "trackingLogs", EXISTING_LOG)));
  });
});

describe("condition notes", () => {
  const notesOf = (uid: string, id: string) => collection(as(uid), `equipment/${id}/conditionNotes`);

  it("technician cannot write notes under a tool that does not exist (was allowed)", async () => {
    await assertFails(addDoc(notesOf(UID.tech, "ghost-tool"), note(UID.tech)));
  });

  it("technician cannot write a note that is only spaces (was allowed)", async () => {
    await assertFails(addDoc(notesOf(UID.tech, "available-damaged"), note(UID.tech, { message: "      " })));
  });

  it("technician cannot record 'damaged' on a good tool without changing it (was allowed)", async () => {
    await assertFails(addDoc(notesOf(UID.tech, "available-good"), note(UID.tech, { condition: "damaged" })));
  });

  it("technician cannot write a note in someone else's name", async () => {
    await assertFails(addDoc(notesOf(UID.tech, "available-damaged"), note(UID.tech, { authorUid: UID.admin })));
    await assertFails(addDoc(notesOf(UID.tech, "available-damaged"), note(UID.tech, { authorName: NAME[UID.admin] })));
  });

  it("technician cannot backdate a note", async () => {
    await assertFails(
      addDoc(notesOf(UID.tech, "available-damaged"), note(UID.tech, { createdAt: Timestamp.fromDate(new Date("2020-01-01")) })),
    );
  });

  it("notes cannot be edited or deleted, even by an admin", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(modular(ctx.firestore()), "equipment/available-damaged/conditionNotes/n1"), note(UID.tech));
    });
    await assertFails(updateDoc(doc(as(UID.admin), "equipment/available-damaged/conditionNotes/n1"), { message: "Fine." }));
    await assertFails(deleteDoc(doc(as(UID.admin), "equipment/available-damaged/conditionNotes/n1")));
  });
});

describe("accounts", () => {
  it("admin cannot switch off their own account (was allowed)", async () => {
    await assertFails(updateDoc(doc(as(UID.admin), "users", UID.admin), { active: false }));
  });

  it("admin cannot demote themselves (was allowed)", async () => {
    await assertFails(updateDoc(doc(as(UID.admin), "users", UID.admin), { role: "employee" }));
  });

  it("admin cannot store an oversized email (was allowed)", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "users/u-new"), newProfile({ email: `${"a".repeat(300)}@gp.test` })));
  });

  it("admin cannot store a blank name or badge number (was allowed)", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "users/u-new"), newProfile({ displayName: "   " })));
    await assertFails(setDoc(doc(as(UID.admin), "users/u-new"), newProfile({ employeeId: "" })));
  });

  it("admin cannot store something that is not an email address (was allowed)", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "users/u-new"), newProfile({ email: "not an email" })));
  });

  it("admin cannot rewrite when an account was created (was allowed)", async () => {
    await assertFails(
      updateDoc(doc(as(UID.admin), "users", UID.employee), { createdAt: Timestamp.fromDate(new Date("2020-01-01")) }),
    );
  });

  it("nobody can promote themselves or write their own profile", async () => {
    await assertFails(updateDoc(doc(as(UID.employee), "users", UID.employee), { role: "admin" }));
    await assertFails(updateDoc(doc(as(UID.tech), "users", UID.tech), { role: "admin" }));
    await assertFails(setDoc(doc(as(UID.noProfile), "users", UID.noProfile), newProfile({ role: "admin" })));
  });

  it("a disabled account cannot switch itself back on", async () => {
    await assertFails(updateDoc(doc(as(UID.disabled), "users", UID.disabled), { active: true }));
  });

  it("admin cannot delete their own account", async () => {
    await assertFails(deleteDoc(doc(as(UID.admin), "users", UID.admin)));
  });
});

describe("beacons and places", () => {
  it("admin cannot point a beacon at a tool that does not exist", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "beacons", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:153"), { equipmentId: "ghost-tool" }));
  });

  it("admin cannot move a beacon to a different tool on its own", async () => {
    // Holding the phone to the torque wrench would open another tool's page.
    await assertFails(setDoc(doc(as(UID.admin), "beacons", BEACON["available-good"]), { equipmentId: "available-damaged" }));
  });

  it("admin cannot register a beacon id that is not UUID:major:minor", async () => {
    // Everything else is consistent (the tool and the beacon point at each other), only the id is bad.
    const db = as(UID.admin);
    const batch = writeBatch(db);
    batch.update(doc(db, "equipment", "available-good"), { beaconId: "not-a-beacon", ...stamp(UID.admin) });
    batch.set(doc(db, "beacons", "not-a-beacon"), { equipmentId: "available-good" });
    await assertFails(batch.commit());
  });

  it("admin cannot store a place without numeric coordinates (was allowed)", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "locations", "loc-2"), { name: "Shelf B", zone: "Workshop", position: "by the door" }));
    await assertFails(
      setDoc(doc(as(UID.admin), "locations", "loc-2"), { name: "Shelf B", zone: "Workshop", position: { x: 1, y: 0 } }),
    );
  });

  it("admin cannot store a place a thousand kilometres away (was allowed)", async () => {
    await assertFails(
      setDoc(doc(as(UID.admin), "locations", "loc-2"), { name: "Shelf B", zone: "Workshop", position: { x: 1e6, y: 0, z: 0 } }),
    );
  });

  it("employees and technicians cannot write beacons or places", async () => {
    for (const uid of [UID.employee, UID.tech]) {
      await assertFails(setDoc(doc(as(uid), "beacons", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:153"), { equipmentId: "available-good" }));
      await assertFails(setDoc(doc(as(uid), "locations", "loc-2"), { name: "X", zone: "Y", position: { x: 0, y: 0, z: 0 } }));
    }
  });
});

describe("reading what you should not", () => {
  it("an employee cannot open another employee's log by id", async () => {
    await assertFails(getDoc(doc(as(UID.otherEmployee), "trackingLogs", EXISTING_LOG)));
  });

  it("an employee cannot query someone else's history", async () => {
    await assertFails(getDocs(query(collection(as(UID.otherEmployee), "trackingLogs"), where("userUid", "==", UID.employee))));
  });

  it("employees cannot list or fetch admin accounts", async () => {
    await assertFails(getDocs(collection(as(UID.employee), "users")));
    await assertFails(getDoc(doc(as(UID.employee), `users/${UID.admin}`)));
  });

  it("nobody can use a collection the rules don't know about, even an admin", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "settings", "global"), { debug: true }));
    await assertFails(getDoc(doc(as(UID.admin), "settings", "global")));
  });
});

// Second audit (October 17, 2026): the beacon links, the wider users read and the phone field.
// Each "was allowed" attack succeeded against the rules as they were before this audit.
describe("second audit: beacon links left behind", () => {
  it("admin cannot retire a tool and leave its beacon link pointing at it (was allowed)", async () => {
    // Holding the phone to that beacon would open a tool that no longer exists.
    await assertFails(deleteDoc(doc(as(UID.admin), "equipment/available-good")));
  });

  it("admin cannot swap a tool's beacon and leave the old link pointing at it (was allowed)", async () => {
    // The old beacon, stuck on something else now, would still open the torque wrench.
    const db = as(UID.admin);
    const batch = writeBatch(db);
    batch.update(doc(db, "equipment", "available-good"), { beaconId: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:32", ...stamp(UID.admin) });
    batch.set(doc(db, "beacons", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:32"), { equipmentId: "available-good" });
    await assertFails(batch.commit());
  });

  it("admin cannot clear a tool's beacon and leave the link pointing at it (was allowed)", async () => {
    await assertFails(updateDoc(doc(as(UID.admin), "equipment/available-good"), { beaconId: "", ...stamp(UID.admin) }));
  });
});

describe("second audit: history made up when a tool is added", () => {
  it("admin cannot add a tool together with a made-up tracking log (was allowed)", async () => {
    // The new tool's history would open with an "issue" that never happened.
    const db = as(UID.admin);
    const logRef = doc(collection(db, "trackingLogs"));
    const batch = writeBatch(db);
    batch.set(logRef, {
      equipmentId: "new-tool", userUid: UID.admin, userName: NAME[UID.admin],
      action: "issue", locationId: LOCATION, at: serverTimestamp(),
    });
    batch.set(doc(db, "equipment", "new-tool"), equipment({ beaconId: "", lastLogId: logRef.id, ...stamp(UID.admin) }));
    await assertFails(batch.commit());
  });

  it("admin cannot add a tool that points at someone else's old log (was allowed)", async () => {
    await assertFails(
      setDoc(doc(as(UID.admin), "equipment", "new-tool"), equipment({ beaconId: "", lastLogId: EXISTING_LOG, ...stamp(UID.admin) })),
    );
  });
});

describe("second audit: profiles", () => {
  it("admin cannot store an email with a line break or tab in it (was allowed)", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "users/u-new"), newProfile({ email: "new.hire@gp.test\n" })));
    await assertFails(setDoc(doc(as(UID.admin), "users/u-new"), newProfile({ email: "new\thire@gp.test" })));
  });

  it("an employee cannot list profiles by leaving admins out with not-in", async () => {
    // Profiles with a missing or unknown role would come back too, so the query is refused whole.
    await assertFails(getDocs(query(collection(as(UID.employee), "users"), where("role", "not-in", ["admin"]))));
  });

  it("a switched-off account cannot list anyone's profile", async () => {
    await assertFails(getDocs(query(collection(as(UID.disabled), "users"), where("role", "in", ["employee", "technician"]))));
  });

  it("an account without a profile cannot list profiles", async () => {
    await assertFails(getDocs(query(collection(as(UID.noProfile), "users"), where("role", "in", ["employee", "technician"]))));
  });

  it("admin cannot store null as a phone number", async () => {
    await assertFails(updateDoc(doc(as(UID.admin), `users/${UID.employee}`), { phone: null }));
  });
});
