// Adds one tool from dummy-data.json to a real Firebase project by signing in as an admin, for a
// PC with no service account. The security rules check every write, exactly as for the dashboard.
// Like add-tool, it never changes a tool or place that exists; running it twice changes nothing.
//
// Usage (in firebase/):  npm run add-tool:signed-in -- eq-power-drill
// Needs GP_FIREBASE_PROJECT_ID and GP_FIREBASE_API_KEY (the web API key). It asks for the admin's
// email and password in the terminal; nothing is stored. GP_FIREBASE_EMULATOR_HOST=127.0.0.1 points
// it at the local emulators instead, for trying it.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectFirestoreEmulator, doc, getFirestore, runTransaction, serverTimestamp } from "firebase/firestore";
import type { SeedData } from "./types.ts";
import { validateSeed } from "./validate.ts";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const equipmentId = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (!equipmentId) fail("Say which tool to add, for example: npm run add-tool:signed-in -- eq-power-drill");
const projectId = process.env.GP_FIREBASE_PROJECT_ID?.trim();
const apiKey = process.env.GP_FIREBASE_API_KEY?.trim();
const emulator = process.env.GP_FIREBASE_EMULATOR_HOST?.trim();
if (!projectId || !apiKey) fail("Set GP_FIREBASE_PROJECT_ID and GP_FIREBASE_API_KEY first.");

const data: SeedData = JSON.parse(readFileSync(new URL("./dummy-data.json", import.meta.url), "utf8"));
const problems = validateSeed(data);
if (problems.length > 0) fail(`dummy-data.json has problems, nothing was written:\n  - ${problems.join("\n  - ")}`);
const item = data.equipment.find((e) => e.id === equipmentId) ?? fail(`'${equipmentId}' is not in dummy-data.json.`);
if (item.issuedTo !== null) fail(`'${equipmentId}' is issued in the data file; only a tool in storage can be added this way.`);
if (item.beaconId !== "") fail(`'${equipmentId}' has a beacon in the data file; link beacons from the dashboard instead.`);
const place = data.locations.find((l) => l.id === item.locationId) ?? fail(`The place '${item.locationId}' is not in dummy-data.json.`);

const app = initializeApp({ projectId, apiKey, authDomain: `${projectId}.firebaseapp.com` });
const auth = getAuth(app);
const db = getFirestore(app);
if (emulator) {
  connectAuthEmulator(auth, `http://${emulator}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, emulator, 8080);
}

// One reader for both answers, so typed and piped input both work.
const reader = createInterface({ input: process.stdin, terminal: false });
const lines = reader[Symbol.asyncIterator]();
const ask = async (prompt: string): Promise<string> => {
  process.stdout.write(prompt);
  const next = await lines.next();
  return next.done ? "" : String(next.value);
};
const email = (await ask(`Admin email for ${emulator ? "the emulators" : projectId}: `)).trim();
const password = await ask("Password: ");
reader.close();

const { user } = await signInWithEmailAndPassword(auth, email, password).catch((error: unknown) => {
  // The code says whether it was the password (auth/invalid-credential) or the setup (an api-key or network code).
  const code = (error as { code?: unknown }).code;
  return fail(`Sign-in failed (${typeof code === "string" ? code : "unknown reason"}); nothing was written.`);
});
const result = await runTransaction(db, async (tx) => {
  const toolRef = doc(db, "equipment", item.id);
  const placeRef = doc(db, "locations", place.id);
  const [tool, existingPlace] = [await tx.get(toolRef), await tx.get(placeRef)];
  if (tool.exists()) return { added: false, placeAdded: false };
  if (!existingPlace.exists()) tx.set(placeRef, { name: place.name, zone: place.zone, position: place.position });
  tx.set(toolRef, {
    name: item.name, category: item.category, serialNumber: item.serialNumber, beaconId: "", locationId: item.locationId,
    status: "available", condition: item.condition, holderUid: null, holderName: null, lastUserUid: null, lastUserName: null,
    lastLogId: "", updatedAt: serverTimestamp(), updatedBy: user.uid,
  });
  return { added: true, placeAdded: !existingPlace.exists() };
}).catch((error: unknown) => fail(`Nothing was written: ${error instanceof Error ? error.message : String(error)}`));

console.log(result.added ? `Added ${item.id} (${item.name})${result.placeAdded ? ` and its place "${place.name}"` : ""}.` : `${item.id} is already there; nothing was changed.`);
process.exit(0);
