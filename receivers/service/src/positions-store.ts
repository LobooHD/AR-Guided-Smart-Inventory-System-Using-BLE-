// Writes tool positions to Firestore, `toolPositions/{beaconId}`. The dashboard and the phone read
// them; nothing but this service writes them (the rules allow no client writes). A person's phone
// (a major-2 beacon) goes in the same collection with `kind: "person"`, so the dashboard draws
// people and tools from one list. Writes only when
// a position moved enough to matter, its confidence changed, or it is getting old, and never more
// than every couple of seconds, so a still tool costs one write a minute and a carried one follows
// in small steps instead of half-metre jumps (the phone's arrow slides between them).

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
// A position whose last fit is older than this has lapsed (fewer than three boards hear it): it is
// left as last written, so its age keeps growing on the phone and the dashboard. Rewriting it would
// stamp it with a fresh server time and make a dot nobody can place look current. The tracker fits
// once a second, so three seconds allows for a slow tick.
const LapsedAfterMs = 3_000;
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
  const written = new Map<string, { x: number; z: number; confidence: number; receivers: number; at: number }>();
  return {
    async publish(positions, now) {
      const batch = db.batch();
      let count = 0;
      for (const p of positions) {
        if (now - p.at > LapsedAfterMs) continue;
        const last = written.get(p.beacon);
        if (last && now - last.at < MinGapMs) continue;
        const moved = !last || Math.hypot(p.x - last.x, p.z - last.z) >= MovedEnoughMetres;
        const changed = !last || Math.abs(p.confidence - last.confidence) >= ConfidenceStep || p.receivers !== last.receivers;
        const stale = !last || now - last.at >= RefreshMs;
        if (!moved && !changed && !stale) continue;
        batch.set(db.collection("toolPositions").doc(p.beacon), {
          room: p.roomId,
          kind: p.kind,
          x: round(p.x),
          z: round(p.z),
          confidence: p.confidence,
          receivers: p.receivers,
          residualMetres: p.residualMetres,
          loudnessDb: p.loudnessDb,
          at: FieldValue.serverTimestamp(),
        });
        written.set(p.beacon, { x: p.x, z: p.z, confidence: p.confidence, receivers: p.receivers, at: now });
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
