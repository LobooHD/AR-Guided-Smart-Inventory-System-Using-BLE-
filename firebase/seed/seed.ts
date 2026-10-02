// Loads the dummy users, locations, tools and notes into Firestore.
//
// By default this talks to the local emulator (start it with `npm run emulators` first).
// Pointing it at a real Firebase project needs SEED_ALLOW_PRODUCTION=1, a service account in
// GOOGLE_APPLICATION_CREDENTIALS, and a SEED_PASSWORD you pick yourself. We never ship a
// default password to a real project, and never reset passwords or wipe data there.
//
// `npm run seed:reset` (or SEED_RESET=1) deletes the seeded collections first, for a clean demo.
// Emulator only.
import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { seedDatabase } from "./seed-database.ts";
import type { SeedData } from "./types.ts";
import { validateSeed } from "./validate.ts";

const toProduction = process.env.SEED_ALLOW_PRODUCTION === "1";

if (!toProduction) {
  // Setting these before initializeApp() makes the Admin SDK talk to the emulator only.
  process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
  process.env.FIREBASE_AUTH_EMULATOR_HOST ??= "127.0.0.1:9099";
  // Not on Google Cloud, so don't probe its metadata server (it only prints a confusing warning).
  process.env.METADATA_SERVER_DETECTION ??= "none";
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const password = process.env.SEED_PASSWORD ?? (toProduction ? undefined : "Admin1234567");
if (!password || password.length < 12) fail("SEED_PASSWORD must be set and at least 12 characters long.");

const data: SeedData = JSON.parse(readFileSync(new URL("./dummy-data.json", import.meta.url), "utf8"));
const problems = validateSeed(data);
if (problems.length > 0) fail(`dummy-data.json has problems, nothing was written:\n  - ${problems.join("\n  - ")}`);

// Without this check a stopped emulator shows up as a long gRPC timeout instead of a clear message.
async function emulatorsReachable(): Promise<boolean> {
  const hosts = [process.env.FIRESTORE_EMULATOR_HOST, process.env.FIREBASE_AUTH_EMULATOR_HOST];
  try {
    await Promise.all(hosts.map((host) => fetch(`http://${host}/`, { signal: AbortSignal.timeout(3000) })));
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  if (!toProduction && !(await emulatorsReachable())) {
    fail(
      `Can't reach the Firebase emulators (${process.env.FIRESTORE_EMULATOR_HOST}, ${process.env.FIREBASE_AUTH_EMULATOR_HOST}).\n` +
        "Start them first: `npm run emulators` in this folder (or start-firebase.cmd), then run the seed again.",
    );
  }

  initializeApp(toProduction ? undefined : { projectId: "demo-gp" });
  await seedDatabase(getAuth(), getFirestore(), data, {
    password: password!,
    resetPasswords: !toProduction,
    wipeFirst: !toProduction && (process.argv.includes("--reset") || process.env.SEED_RESET === "1"),
  });
  console.log(`Seeded ${data.users.length} users, ${data.locations.length} places and ${data.equipment.length} tools.`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
