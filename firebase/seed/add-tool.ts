// Adds one tool from dummy-data.json to a database that already has data, without changing
// anything that exists. Usage: `npm run add-tool -- eq-power-drill`.
//
// By default this talks to the local emulators. A real Firebase project needs
// SEED_ALLOW_PRODUCTION=1 and a service account in GOOGLE_APPLICATION_CREDENTIALS, the same as the
// seed. Unlike the seed it is safe on a project in use: a tool or place that already exists is
// left exactly as it is, and running it twice changes nothing.
import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { addTool } from "./seed-database.ts";
import { resolveSeedTarget } from "./target.ts";
import type { SeedData } from "./types.ts";
import { validateSeed } from "./validate.ts";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const equipmentId = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (!equipmentId) fail("Say which tool to add, for example: npm run add-tool -- eq-power-drill");

const resolved = resolveSeedTarget(process.env, []);
if (!resolved.ok) fail(resolved.problem);
const target = resolved.target;
if (target.kind === "emulator") {
  process.env.FIRESTORE_EMULATOR_HOST = target.firestoreHost;
  process.env.METADATA_SERVER_DETECTION ??= "none";
}

const data: SeedData = JSON.parse(readFileSync(new URL("./dummy-data.json", import.meta.url), "utf8"));
const problems = validateSeed(data);
if (problems.length > 0) fail(`dummy-data.json has problems, nothing was written:\n  - ${problems.join("\n  - ")}`);

initializeApp(target.kind === "emulator" ? { projectId: target.projectId } : undefined);
addTool(getFirestore(), data, equipmentId, "add-tool-script")
  .then((result) => {
    const where = target.kind === "emulator" ? "the emulator" : "the Firebase project";
    console.log(result.added ? `Added ${equipmentId} to ${where}${result.placeAdded ? ", with its place" : ""}.` : `${equipmentId} is already in ${where}; nothing was changed.`);
  })
  .catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
