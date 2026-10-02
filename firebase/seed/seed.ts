// Loads the dummy users, locations, tools and notes into Firestore.
//
// By default this talks to the local emulator (start it with `npm run emulators` first).
// Pointing it at a real Firebase project needs SEED_ALLOW_PRODUCTION=1, a service account in
// GOOGLE_APPLICATION_CREDENTIALS, and a SEED_PASSWORD you pick yourself. We never ship a
// default password to a real project.
import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import type { SeedData } from "./types.ts";

const toProduction = process.env.SEED_ALLOW_PRODUCTION === "1";

if (!toProduction) {
  // Setting these before initializeApp() makes the Admin SDK talk to the emulator only.
  process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
  process.env.FIREBASE_AUTH_EMULATOR_HOST ??= "127.0.0.1:9099";
}

const password = process.env.SEED_PASSWORD ?? (toProduction ? undefined : "Admin1234567");
if (!password || password.length < 12) {
  console.error("SEED_PASSWORD must be set and at least 12 characters long.");
  process.exit(1);
}

const data: SeedData = JSON.parse(readFileSync(new URL("./dummy-data.json", import.meta.url), "utf8"));

initializeApp(toProduction ? undefined : { projectId: "demo-gp" });
const auth = getAuth();
const db = getFirestore();

async function upsertAuthUser(email: string, displayName: string): Promise<string> {
  try {
    const existing = await auth.getUserByEmail(email);
    return existing.uid;
  } catch {
    const created = await auth.createUser({ email, displayName, password });
    return created.uid;
  }
}

async function seed(): Promise<void> {
  const uidByKey = new Map<string, { uid: string; name: string }>();

  for (const user of data.users) {
    const uid = await upsertAuthUser(user.email, user.displayName);
    uidByKey.set(user.key, { uid, name: user.displayName });
    await db.doc(`users/${uid}`).set({
      displayName: user.displayName,
      email: user.email,
      employeeId: user.employeeId,
      role: user.role,
      active: true,
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  const adminUid = uidByKey.get("admin")?.uid;
  if (!adminUid) throw new Error("dummy-data.json needs a user with key 'admin'");

  const batch = db.batch();

  for (const loc of data.locations) {
    batch.set(db.doc(`locations/${loc.id}`), { name: loc.name, zone: loc.zone, position: loc.position });
  }

  for (const item of data.equipment) {
    const holder = item.issuedTo ? uidByKey.get(item.issuedTo) : undefined;
    const logRef = db.collection("trackingLogs").doc();

    batch.set(db.doc(`equipment/${item.id}`), {
      name: item.name,
      category: item.category,
      serialNumber: item.serialNumber,
      nfcTagId: item.nfcTagId,
      locationId: item.locationId,
      status: holder ? "issued" : "available",
      condition: item.condition,
      holderUid: holder?.uid ?? null,
      holderName: holder?.name ?? null,
      lastUserUid: holder?.uid ?? null,
      lastUserName: holder?.name ?? null,
      lastLogId: logRef.id,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: adminUid,
    });

    // Every tool starts with one history entry so the dashboard has something to show.
    batch.set(logRef, {
      equipmentId: item.id,
      userUid: holder?.uid ?? adminUid,
      userName: holder?.name ?? "GP Admin",
      action: holder ? "issue" : "condition",
      locationId: item.locationId,
      at: FieldValue.serverTimestamp(),
    });

    batch.set(db.doc(`tags/${item.nfcTagId}`), { kind: "nfc", equipmentId: item.id });
  }

  for (const note of data.conditionNotes) {
    const author = uidByKey.get(note.author);
    if (!author) throw new Error(`Unknown note author '${note.author}'`);
    batch.set(db.collection(`equipment/${note.equipmentId}/conditionNotes`).doc(), {
      authorUid: author.uid,
      authorName: author.name,
      condition: note.condition,
      message: note.message,
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  await batch.commit();
  console.log(`Seeded ${data.users.length} users and ${data.equipment.length} tools.`);
}

seed().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
