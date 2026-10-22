// Writes a demo room and a few tool positions to the Firestore EMULATOR, to look at the dashboard's
// room plan without receivers. Refuses to run against a real project.
//
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx tsx src/demo-positions.ts
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { positionsStore } from "./positions-store.ts";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error("Set FIRESTORE_EMULATOR_HOST; this demo only writes to the emulator.");
  process.exit(1);
}
process.env.METADATA_SERVER_DETECTION ??= "none";
initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? "demo-gp" });
const store = positionsStore(getFirestore());

const room = {
  id: "workshop",
  name: "Workshop",
  bounds: { minX: 0, maxX: 6, minZ: 0, maxZ: 8 },
  model: { powerAt1m: -64, exponent: 2.8 },
  receivers: [
    { id: "r1", key: "demo-key-r1-0000000000", x: 0, z: 0 },
    { id: "r2", key: "demo-key-r2-0000000000", x: 6, z: 0 },
    { id: "r3", key: "demo-key-r3-0000000000", x: 6, z: 8 },
    { id: "r4", key: "demo-key-r4-0000000000", x: 0, z: 8 },
  ],
};
const uuid = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C";
const now = Date.now();
await store.publishRooms([room]);
await store.publish(
  [
    { beacon: `${uuid}:1:1`, roomId: "workshop", x: 1.4, z: 6.2, confidence: 0.85, receivers: 4, residualMetres: 0.4, at: now },
    { beacon: `${uuid}:1:2`, roomId: "workshop", x: 4.6, z: 2.1, confidence: 0.45, receivers: 3, residualMetres: 1.6, at: now },
    { beacon: `${uuid}:1:3`, roomId: "workshop", x: 3.0, z: 4.0, confidence: 0.15, receivers: 3, residualMetres: 2.8, at: now },
  ],
  now,
);
console.log("demo room and three positions written to the emulator");
process.exit(0);
