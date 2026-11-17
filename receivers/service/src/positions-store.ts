// Writes tool positions to Firestore, `toolPositions/{beaconId}`. The dashboard and the phone read
// them; nothing but this service writes them (the rules allow no client writes). A person's phone
// (a major-2 beacon) goes in the same collection with `kind: "person"`, so the dashboard draws
// people and tools from one list. Writes only when a position moved enough to matter, its
// confidence changed, it is getting old, or (phones) it has new fits, and never more than every
// couple of seconds, so a still tool costs one write a minute and a carried one follows in small
// steps instead of half-metre jumps (the phone's arrow slides between them).
//
// A phone with fits to send (Tracked.track) is written while the boards place it, whatever its dot
// did: every couple of seconds while it moves, every four while it stands (a standing phone's fits
// say little that is new): at most 30 writes a minute per open app, and as many reads per
// listener. Each write carries its fits of the last eight seconds (track.ts TrackMs), twice the
// longest gap between two writes, so a listener that misses one write loses none.
//
// Times, for the app's AR finder, which has to know when each fit was made on the phone's own
// clock. `t` and `sentAt` are the service's time (service-clock.ts: the time of day at its start
// plus the time run since, so it never steps): sentAt - t is how long before the write a fit was
// made. The write also carries `sentSteady`, the same moment on a clock that never steps and
// means nothing by itself, and `run`, a name for this run of the service, because both clocks
// start afresh with each run.
// The app never compares the laptop's clock with its own: it takes the smallest "arrived minus
// sentSteady" it has seen within a run as the offset between the two. `windowMs` is how long a
// window each board's median is taken over, which is how far back a fit looks.

import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import type { Room } from "./room.ts";
import { WindowMs, type Tracked } from "./track.ts";

// 0.2 m: the tracker's smoothing already holds a still tool to well under that, and the phone's arrow
// slides between writes, so smaller steps read as motion, not jitter.
const MovedEnoughMetres = 0.2;
// A confidence swing this big changes the word on screen ("Roughly" to "Sure"), so it is worth a write.
const ConfidenceStep = 0.1;
const MinGapMs = 2_000;
// A phone that only has new fits to send (its dot didn't move) waits this long between writes.
// Half of the eight seconds of fits each write carries (track.ts TrackMs).
const FitsOnlyGapMs = 4_000;
// The tracker stamps a position with the tick's time only when the boards placed it on that tick;
// one they can no longer place (fewer than three boards hear it) keeps its old time for up to 30 s.
// Such a position is left as last written, so its age keeps growing on the phone and the dashboard:
// rewriting it would stamp it with a fresh server time and make a dot nobody can place look current.
// The last write may then be up to 0.2 m and a smoothing step behind where the dot was; that is the
// right trade for an answer the boards no longer stand behind. publish() gets the same `now` as the
// tick that made the positions (main.ts).
const RefreshMs = 60_000;
// A write that hasn't come back after this long is given up on, and the next tick writes afresh.
// Without it one commit that never settles (a connection that died without saying so) would hold
// every later write back until the service was restarted.
const WriteTimeoutMs = 10_000;

export type PositionsStore = {
  publish(positions: Tracked[], now: number): Promise<void>;
  /** The rooms' plans (box and receiver spots, never the keys), so the dashboard can draw them. */
  publishRooms(rooms: Room[]): Promise<void>;
};

/** A clock that never steps (ms, from no particular start), and a name for this run of it. */
export type SteadyClock = { run: string; now(): number };

function steadyClock(): SteadyClock {
  return { run: Math.random().toString(36).slice(2, 10), now: () => performance.now() };
}

export function firestorePositions(log: (line: string) => void = () => {}): PositionsStore {
  initializeApp();
  return positionsStore(getFirestore(), steadyClock(), log);
}

/** The store over any Firestore (the emulator in tests). */
export function positionsStore(db: Firestore, steady: SteadyClock = steadyClock(), log: (line: string) => void = () => {}): PositionsStore {
  type Written = { x: number; z: number; confidence: number; receivers: number; at: number; lastFit: number };
  const written = new Map<string, Written>();
  // The write in flight: which one, and when it began (`now` of its tick). Zero when none is.
  let writing = 0;
  let writingSince = 0;
  let writes = 0;
  return {
    async publish(positions, now) {
      // One write at a time. A write that hangs (Wi-Fi dropped) must not let the next seconds'
      // writes pile up behind it and land late or out of order: this tick is skipped instead, and
      // the next one sends what is current then.
      if (writing !== 0) {
        if (Math.abs(now - writingSince) < WriteTimeoutMs) return;
        // Said once per write given up on: without it a service gone quiet for a minute after the
        // Wi-Fi came back has nothing in its log to explain it.
        log(`a Firestore write has not come back for ${Math.round(Math.abs(now - writingSince) / 1000)} s (is the Wi-Fi down?); writing afresh`);
        writing = 0;
      }
      const batch = db.batch();
      const sending = new Map<string, Written>();
      for (const p of positions) {
        if (p.at < now) continue;
        let last = written.get(p.beacon);
        // The laptop's clock went back (a network sync, waking from sleep): what was written
        // "in the future" would otherwise hold this beacon's writes back until the clock caught up.
        if (last && now < last.at) last = undefined;
        if (last && now - last.at < MinGapMs) continue;
        const moved = !last || Math.hypot(p.x - last.x, p.z - last.z) >= MovedEnoughMetres;
        const changed = !last || Math.abs(p.confidence - last.confidence) >= ConfidenceStep || p.receivers !== last.receivers;
        const stale = !last || now - last.at >= RefreshMs;
        const newest = p.track?.[p.track.length - 1]?.t ?? 0;
        const newFits = newest > (last?.lastFit ?? 0) && (!last || now - last.at >= FitsOnlyGapMs);
        if (!moved && !changed && !stale && !newFits) continue;
        batch.set(db.collection("toolPositions").doc(p.beacon), {
          room: p.roomId,
          kind: p.kind,
          x: round(p.x),
          z: round(p.z),
          confidence: p.confidence,
          receivers: p.receivers,
          residualMetres: p.residualMetres,
          loudnessDb: p.loudnessDb,
          ...(p.track
            ? { track: p.track.map((f) => ({ x: round(f.x), z: round(f.z), t: f.t, c: f.c, ...(f.b ? { b: f.b } : {}) })), sentAt: now, sentSteady: Math.round(steady.now()), run: steady.run, windowMs: WindowMs }
            : {}),
          at: FieldValue.serverTimestamp(),
        });
        sending.set(p.beacon, { x: p.x, z: p.z, confidence: p.confidence, receivers: p.receivers, at: now, lastFit: newest });
      }
      if (sending.size === 0) return;
      const mine = ++writes;
      writing = mine;
      writingSince = now;
      try {
        await batch.commit();
        // Only now is it written: a write that failed is tried again on the next tick. One that
        // was given up on and came back after all is not noted, so its positions go out again.
        if (writing === mine) for (const [beacon, w] of sending) written.set(beacon, w);
      } finally {
        if (writing === mine) writing = 0;
      }
    },

    async publishRooms(rooms) {
      const batch = db.batch();
      for (const room of rooms) {
        batch.set(db.collection("rooms").doc(room.id), {
          name: room.name,
          bounds: room.bounds,
          // Field by field, never the receiver itself: it also holds the board's key. The heights
          // are for the AR finder, which draws a board and a tool at their height in the room.
          receivers: room.receivers.map((r) => ({ id: r.id, x: r.x, z: r.z, ...(r.y !== undefined ? { y: r.y } : {}) })),
          ...(room.toolHeight !== undefined ? { toolHeight: room.toolHeight } : {}),
          // How the plan was laid out, and how well the boards' signals fit it when they did it.
          layout: room.layout ?? "measured",
          ...(room.layoutResidualDb !== undefined ? { layoutResidualDb: room.layoutResidualDb } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      await batch.commit();
    },
  };
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}
