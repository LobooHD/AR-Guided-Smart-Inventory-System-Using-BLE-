// Starts the locating service on the laptop: loads rooms.json, listens for the receivers, and
// writes positions to Firestore once a second. See ../README.md. http://localhost:8787/setup is
// where a room is measured and laid out on the day; it saves back to rooms.json.
//
//   npm start                    rooms.json next to this folder, Firestore via GOOGLE_APPLICATION_CREDENTIALS
//   DRY_RUN=1 npm start          no Firestore: positions only on GET /positions and in the log

import { readFileSync } from "node:fs";
import { announce } from "./discovery.ts";
import { allPairs, calibrateBoards, cornersFor, LayoutFitter, MaxResidualDb } from "./layout.ts";
import { firestorePositions, type PositionsStore } from "./positions-store.ts";
import { boardsModelOf, saveRooms, validateRooms, type BoardsModel } from "./room.ts";
import { makeServer } from "./server.ts";
import { serviceClock } from "./service-clock.ts";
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
// How loud a board is at 1 m and how the signal fades between boards: known once a taped room
// has been calibrated, and needed before any room can be laid out by the boards alone. In a
// taped room the calibration keeps running, and what is kept is the median of the last few, so a
// board still being hung when the first one happened doesn't stick (24 October: it did).
let boards: BoardsModel | undefined = boardsModelOf(raw);
const calibrations: BoardsModel[] = [];
const KeepCalibrations = 5;
// The last few auto fits per room: what is applied is their median, so one odd half minute
// (a pair dropped, a person standing between two boards) doesn't resize the room.
const recentFits = new Map<string, { width: number; depth: number }[]>();
const KeepFits = 3;

const dryRun = process.env.DRY_RUN === "1";
// The Firestore emulator needs no service account (firebase-admin picks FIRESTORE_EMULATOR_HOST up itself).
const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
if (!dryRun && !emulator && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  console.error("Set GOOGLE_APPLICATION_CREDENTIALS to the service account file, FIRESTORE_EMULATOR_HOST for the emulator, or DRY_RUN=1 to run without Firestore.");
  process.exit(1);
}
const store: PositionsStore = dryRun ? { async publish() {}, async publishRooms() {} } : firestorePositions((line) => console.warn(`${new Date().toISOString()} ${line}`));
store.publishRooms(rooms).catch((e) => console.error(`Couldn't write the room plans: ${e instanceof Error ? e.message : e}`));

// Every time in the service comes from this, never from Date.now(): see service-clock.ts.
const clock = serviceClock();
const tracker = new Tracker(rooms);
const layoutFitter = new LayoutFitter();
const lastReport = new Map<string, number>();
const server = makeServer({
  rooms,
  tracker,
  layoutFitter,
  now: clock,
  layoutStatus: () => rooms.map((room) => {
    const pairs = layoutFitter.pairs(room, clock());
    const fit = boards ? layoutFitter.fit(room, clock(), boards.powerAt1m, boards.exponent) : null;
    return { room: room.id, layout: room.layout ?? "measured", boards: boards ?? null, pairsHeard: pairs.length, fit };
  }),
  onReport: (id, at) => {
    // Say hello once per receiver, so setting a room up shows each board coming online.
    if (!lastReport.has(id)) console.log(`${new Date().toISOString()} receiver ${id} is reporting`);
    lastReport.set(id, at);
  },
  onRoomsChanged: async (changed) => {
    await saveRooms(roomsPath, changed, boards);
    await store.publishRooms(changed);
  },
  log: (line) => console.log(`${new Date().toISOString()} ${line}`),
});

setInterval(() => {
  const now = clock();
  const positions = tracker.tick(now);
  store.publish(positions, now).catch((e) => console.error(`Firestore write failed: ${e instanceof Error ? e.message : e}`));
  if (dryRun) for (const p of positions) console.log(`${p.beacon} in ${p.roomId} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) confidence ${p.confidence}`);
}, 1000);

const loggedSpread = new Map<string, string>(); // room id -> the last spread logged

// Every half minute the boards' own signals are looked at. In a room taped by hand they calibrate
// the boards (once); in a room on "auto" they set its size, so nobody measures anything.
setInterval(async () => {
  const now = clock();
  for (const room of rooms) {
    // What the boards hearing each other say about how each one sends against how it hears. Only
    // logged: it cancels each board's antenna and mounting, so it can't say how a board hears, and
    // applied as hearsLowDb it pushed a loud-sending board's fixes the wrong way. The hearing comes
    // from a beacon at known spots instead (POST /rooms/{id}/hearing, src/hearing.ts).
    const spread = layoutFitter.hearingOffsets(room, now);
    if (spread) {
      const line = room.receivers.map((r) => `${r.id} ${spread.get(r.id) ?? 0} dB`).join(", ");
      if (line !== loggedSpread.get(room.id)) {
        loggedSpread.set(room.id, line);
        console.log(`${new Date().toISOString()} ${room.name}: boards' send-against-hear spread ${line} (not applied)`);
      }
    }
    const pairs = layoutFitter.pairs(room, now);
    if (pairs.length < 3) continue;
    if (room.layout !== "auto") {
      // Only with every board in its corner and heard by every other: calibrating from a board
      // lying on the desk while it is flashed would bake that in for every room after.
      if (pairs.length < allPairs(room.receivers.length)) continue;
      const width = room.bounds.maxX - room.bounds.minX, depth = room.bounds.maxZ - room.bounds.minZ;
      const c = calibrateBoards(pairs, width, depth);
      if (!c) { console.log(`${new Date().toISOString()} boards in ${room.name}: signals don't fit a ${width} x ${depth} m room yet`); continue; }
      calibrations.push({ powerAt1m: c.boardPowerAt1m, exponent: c.exponent });
      if (calibrations.length > KeepCalibrations) calibrations.shift();
      const settled = { powerAt1m: medianOf(calibrations.map((b) => b.powerAt1m)), exponent: medianOf(calibrations.map((b) => b.exponent)) };
      if (boards && boards.powerAt1m === settled.powerAt1m && boards.exponent === settled.exponent) continue;
      boards = settled;
      console.log(`${new Date().toISOString()} boards calibrated in ${room.name}: ${boards.powerAt1m} dBm at 1 m, fade ${boards.exponent} (this fit: residual ${c.residualDb} dB); saved`);
      await saveRooms(roomsPath, rooms, boards).catch((e) => console.error(`Couldn't save rooms.json: ${e instanceof Error ? e.message : e}`));
      continue;
    }
    if (!boards) { console.warn(`${room.name} is on auto layout but the boards aren't calibrated yet: tape a room, set its size on /setup with layout "measured", and wait a minute`); continue; }
    // With a board silent the room must keep its last size: three boards' pairs can't tell a
    // wall from a diagonal well enough, and on 24 October a quiet r1 stretched the room by 2 m.
    if (pairs.length < allPairs(room.receivers.length)) { recentFits.delete(room.id); console.warn(`${new Date().toISOString()} ${room.name}: only ${pairs.length} of ${allPairs(room.receivers.length)} board pairs heard; keeping the last size`); continue; }
    const fit = layoutFitter.fit(room, now, boards.powerAt1m, boards.exponent);
    if (!fit) continue;
    if (fit.residualDb > MaxResidualDb) { console.warn(`${new Date().toISOString()} ${room.name}: boards' signals don't make a rectangle (residual ${fit.residualDb} dB); is one off its corner?`); continue; }
    room.layoutResidualDb = fit.residualDb;
    const fits = recentFits.get(room.id) ?? [];
    fits.push({ width: fit.width, depth: fit.depth });
    if (fits.length > KeepFits) fits.shift();
    recentFits.set(room.id, fits);
    if (fits.length < KeepFits) continue;
    const width = medianOf(fits.map((f) => f.width)), depth = medianOf(fits.map((f) => f.depth));
    const moved = Math.abs(width - (room.bounds.maxX - room.bounds.minX)) > 0.3 || Math.abs(depth - (room.bounds.maxZ - room.bounds.minZ)) > 0.3;
    if (!moved) continue;
    const corners = cornersFor(room, width, depth);
    room.bounds = { minX: 0, maxX: width, minZ: 0, maxZ: depth };
    room.receivers.forEach((r, i) => { r.x = corners[i]!.x; r.z = corners[i]!.z; });
    console.log(`${new Date().toISOString()} ${room.name} measured by its boards: ${width} x ${depth} m (residual ${fit.residualDb} dB, ${fit.pairs} pairs${fit.dropped ? `, pair ${fit.dropped} left out` : ""})`);
    await saveRooms(roomsPath, rooms, boards).catch((e) => console.error(`Couldn't save rooms.json: ${e instanceof Error ? e.message : e}`));
    await store.publishRooms(rooms).catch((e) => console.error(`Couldn't write the room plans: ${e instanceof Error ? e.message : e}`));
  }
}, 30_000);

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : Math.round(((sorted[mid - 1]! + sorted[mid]!) / 2) * 10) / 10;
}

// Once a minute, say which receivers have gone quiet; a dead receiver is the usual reason positions drift.
setInterval(() => {
  const now = clock();
  for (const room of rooms) {
    for (const r of room.receivers) {
      const at = lastReport.get(r.id);
      if (!at || now - at > 15_000) console.warn(`receiver ${r.id} (${room.name}) silent for ${at ? Math.round((now - at) / 1000) : "?"} s`);
    }
  }
}, 60_000);

// The boards report every second over one kept-open connection; Node's default 5 s idle timeout
// would close it whenever a board misses a few reports, and the next one would fail on the dead socket.
server.keepAliveTimeout = 30_000;
// Tell the boards where to report, so a new laptop address needs no reflash (discovery.ts). A dry
// run stays quiet unless asked (DISCOVERY=1): it is usually a second laptop, and the boards' reports
// belong with the real service.
if (dryRun ? process.env.DISCOVERY === "1" : process.env.DISCOVERY !== "0") announce(port, (line) => console.log(`${new Date().toISOString()} ${line}`));

server.listen(port, () => {
  console.log(`locating service on port ${port}, ${rooms.length} room(s), ${rooms.reduce((n, r) => n + r.receivers.length, 0)} receivers${dryRun ? ", dry run" : ""}`);
});
