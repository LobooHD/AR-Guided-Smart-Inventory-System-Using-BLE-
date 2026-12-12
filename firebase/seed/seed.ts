// Loads the dummy users, locations, tools and notes into Firestore.
//
// By default this talks to the local emulator (start it with `npm run emulators` first).
// Pointing it at a real Firebase project needs SEED_ALLOW_PRODUCTION=1, a service account in
// GOOGLE_APPLICATION_CREDENTIALS, and a SEED_PASSWORD you pick yourself, and it only runs while
// that project is still empty: the seed overwrites tools, profiles and history by fixed id. We
// never ship a default password to a real project, and never reset passwords or wipe data there.
//
// `npm run seed:reset` (or SEED_RESET=1) deletes the seeded collections first, for a clean demo.
// Emulator only.
import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { collectionsInUse, seedDatabase } from "./seed-database.ts";
import { resolveSeedTarget } from "./target.ts";
import type { SeedData } from "./types.ts";
import { validateSeed } from "./validate.ts";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const resolved = resolveSeedTarget(process.env, process.argv);
if (!resolved.ok) fail(resolved.problem);
const target = resolved.target;
const toProduction = target.kind === "production";

if (target.kind === "emulator") {
  // Setting these before initializeApp() makes the Admin SDK talk to the emulator only.
  process.env.FIRESTORE_EMULATOR_HOST = target.firestoreHost;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = target.authHost;
  // Not on Google Cloud, so don't probe its metadata server (it only prints a confusing warning).
  process.env.METADATA_SERVER_DETECTION ??= "none";
}

const password = process.env.SEED_PASSWORD ?? (toProduction ? undefined : "Admin1234567");
if (!password || password.length < 12) fail("SEED_PASSWORD must be set and at least 12 characters long.");
// The AI assistant's own sign-in. On a real project it is only created when you pick a password.
const aiPassword = process.env.SEED_AI_PASSWORD ?? (toProduction ? undefined : "Assistant1234567");
if (aiPassword !== undefined && aiPassword.length < 12) fail("SEED_AI_PASSWORD must be at least 12 characters long.");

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

  initializeApp(target.kind === "emulator" ? { projectId: target.projectId } : undefined);
  if (toProduction) {
    const inUse = await collectionsInUse(getFirestore());
    if (inUse.length > 0) {
      fail(
        `This project already has data in ${inUse.join(", ")}, so nothing was written: the seed would overwrite ` +
          "tools, profiles and history people rely on. It only sets up an empty project.",
      );
    }
  }
  await seedDatabase(getAuth(), getFirestore(), data, {
    password: password!,
    aiPassword,
    resetPasswords: !toProduction,
    wipeFirst: target.kind === "emulator" && target.reset,
  });
  console.log(`Seeded ${data.users.length} users, ${data.locations.length} places and ${data.equipment.length} tools.`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
