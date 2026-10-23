// Starts the locating service on the laptop: loads rooms.json, listens for the receivers, and
// writes positions to Firestore once a second. See ../README.md. http://localhost:8787/setup is
// where a room is measured and laid out on the day; it saves back to rooms.json.
//
//   npm start                    rooms.json next to this folder, Firestore via GOOGLE_APPLICATION_CREDENTIALS
//   DRY_RUN=1 npm start          no Firestore: positions only on GET /positions and in the log

import { readFileSync } from "node:fs";
import { firestorePositions, type PositionsStore } from "./positions-store.ts";
import { saveRooms, validateRooms } from "./room.ts";
import { makeServer } from "./server.ts";
import { Tracker } from "./track.ts";

const port = Number(process.env.PORT ?? 8787);
const roomsPath = process.env.ROOMS ?? new URL("../rooms.json", import.meta.url);

let raw: unknown;
try {
  // Notepad and PowerShell like to start a file with a byte-order mark, which JSON.parse refuses.
  raw = JSON.parse(readFileSync(roomsPath, "utf8").replace(/^﻿/, ""));
} catch (e) {
  console.error(`Can't read the rooms file (${roomsPath}): ${e instanceof Error ? e.message : e}`);
  console.error("Copy rooms.example.json to rooms.json and fill in your receivers.");
  process.exit(1);
}
const { rooms, problems } = validateRooms(raw);
if (problems.length > 0) {
  console.error(`rooms.json has problems:\n  - ${problems.join("\n  - ")}`);
  process.exit(1);
}

const dryRun = process.env.DRY_RUN === "1";
// The Firestore emulator needs no service account (firebase-admin picks FIRESTORE_EMULATOR_HOST up itself).
const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
if (!dryRun && !emulator && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  console.error("Set GOOGLE_APPLICATION_CREDENTIALS to the service account file, FIRESTORE_EMULATOR_HOST for the emulator, or DRY_RUN=1 to run without Firestore.");
  process.exit(1);
}
const store: PositionsStore = dryRun ? { async publish() {}, async publishRooms() {} } : firestorePositions();
store.publishRooms(rooms).catch((e) => console.error(`Couldn't write the room plans: ${e instanceof Error ? e.message : e}`));

const tracker = new Tracker(rooms);
const lastReport = new Map<string, number>();
const server = makeServer({
  rooms,
  tracker,
  onReport: (id, at) => {
    // Say hello once per receiver, so setting a room up shows each board coming online.
    if (!lastReport.has(id)) console.log(`${new Date().toISOString()} receiver ${id} is reporting`);
    lastReport.set(id, at);
  },
  onRoomsChanged: async (changed) => {
    await saveRooms(roomsPath, changed);
    await store.publishRooms(changed);
  },
  log: (line) => console.log(`${new Date().toISOString()} ${line}`),
});

setInterval(() => {
  const now = Date.now();
  const positions = tracker.tick(now);
  store.publish(positions, now).catch((e) => console.error(`Firestore write failed: ${e instanceof Error ? e.message : e}`));
  if (dryRun) for (const p of positions) console.log(`${p.beacon} in ${p.roomId} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) confidence ${p.confidence}`);
}, 1000);

// Once a minute, say which receivers have gone quiet; a dead receiver is the usual reason positions drift.
setInterval(() => {
  const now = Date.now();
  for (const room of rooms) {
    for (const r of room.receivers) {
      const at = lastReport.get(r.id);
      if (!at || now - at > 15_000) console.warn(`receiver ${r.id} (${room.name}) silent for ${at ? Math.round((now - at) / 1000) : "?"} s`);
    }
  }
}, 60_000);

server.listen(port, () => {
  console.log(`locating service on port ${port}, ${rooms.length} room(s), ${rooms.reduce((n, r) => n + r.receivers.length, 0)} receivers${dryRun ? ", dry run" : ""}`);
});
