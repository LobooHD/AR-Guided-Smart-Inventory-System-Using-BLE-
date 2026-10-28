// Writes tool positions to Firestore, `toolPositions/{beaconId}`. The dashboard and the phone read
// them; nothing but this service writes them (the rules allow no client writes). A person's phone
// (a major-2 beacon) goes in the same collection with `kind: "person"`, so the dashboard draws
// people and tools from one list. Writes only when a position moved enough to matter, its
// confidence changed, it is getting old, or (phones) it has new fits, and never more than every
// couple of seconds, so a still tool costs one write a minute and a carried one follows in small
// steps instead of half-metre jumps (the phone's arrow slides between them).
//
// A phone with fits to send (Tracked.track) is written every couple of seconds while the boards
// place it, whatever its dot did: at most 30 writes a minute per open app, and as many reads per
// listener. Each write carries the last few seconds of its fits, so a listener that skips a
// snapshot loses none. `t` and `sentAt` are this laptop's clock: sentAt - t is how long before the
// write a fit was made. How long the write then took to reach the phone is not known here (a
// phone that was offline gets an old document late), so the app should fit the time offset
// itself, for example by trying offsets of 0 to 6 s and keeping the one that lines its AR track up
// best.

import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import type { Room } from "./room.ts";
import type { Tracked } from "./track.ts";

// 0.2 m: the tracker's smoothing already holds a still tool to well under that, and the phone's arrow
// slides between writes, so smaller steps read as motion, not jitter.
const MovedEnoughMetres = 0.2;
// A confidence swing this big changes the word on screen ("Roughly" to "Sure"), so it is worth a write.
const ConfidenceStep = 0.1;
const MinGapMs = 2_000;
// The tracker stamps a position with the tick's time only when the boards placed it on that tick;
// one they can no longer place (fewer than three boards hear it) keeps its old time for up to 30 s.
// Such a position is left as last written, so its age keeps growing on the phone and the dashboard:
// rewriting it would stamp it with a fresh server time and make a dot nobody can place look current.
// The last write may then be up to 0.2 m and a smoothing step behind where the dot was; that is the
// right trade for an answer the boards no longer stand behind. publish() gets the same `now` as the
// tick that made the positions (main.ts).
const RefreshMs = 60_000;

export type PositionsStore = {
  publish(positions: Tracked[], now: number): Promise<void>;
  /** The rooms' plans (box and receiver spots, never the keys), so the dashboard can draw them. */
  publishRooms(rooms: Room[]): Promise<void>;
};

export function firestorePositions(): PositionsStore {
  initializeApp();
  return positionsStore(getFirestore());
}

/** The store over any Firestore (the emulator in tests). */
export function positionsStore(db: Firestore): PositionsStore {
  const written = new Map<string, { x: number; z: number; confidence: number; receivers: number; at: number; lastFit: number }>();
  return {
    async publish(positions, now) {
      const batch = db.batch();
      let count = 0;
      for (const p of positions) {
        if (p.at < now) continue;
        const last = written.get(p.beacon);
        if (last && now - last.at < MinGapMs) continue;
        const moved = !last || Math.hypot(p.x - last.x, p.z - last.z) >= MovedEnoughMetres;
        const changed = !last || Math.abs(p.confidence - last.confidence) >= ConfidenceStep || p.receivers !== last.receivers;
        const stale = !last || now - last.at >= RefreshMs;
        const newest = p.track?.[p.track.length - 1]?.t ?? 0;
        const newFits = newest > (last?.lastFit ?? 0);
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
          ...(p.track ? { track: p.track.map((f) => ({ x: round(f.x), z: round(f.z), t: f.t, c: f.c })), sentAt: now } : {}),
          at: FieldValue.serverTimestamp(),
        });
        written.set(p.beacon, { x: p.x, z: p.z, confidence: p.confidence, receivers: p.receivers, at: now, lastFit: newest });
        count++;
      }
      if (count > 0) await batch.commit();
    },

    async publishRooms(rooms) {
      const batch = db.batch();
      for (const room of rooms) {
        batch.set(db.collection("rooms").doc(room.id), {
          name: room.name,
          bounds: room.bounds,
          receivers: room.receivers.map((r) => ({ id: r.id, x: r.x, z: r.z })),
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
