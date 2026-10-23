// Writes tool positions to Firestore, `toolPositions/{beaconId}`. The dashboard and the phone read
// them; nothing but this service writes them (the rules allow no client writes). Writes only when
// a position moved enough to matter or is getting old, so a still tool costs one write a minute.

import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import type { Room } from "./room.ts";
import type { Tracked } from "./track.ts";

// Half a metre: below that is signal noise, not a tool going somewhere, and every write moves the dot.
const MovedEnoughMetres = 0.5;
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
  const written = new Map<string, { x: number; z: number; at: number }>();
  return {
    async publish(positions, now) {
      const batch = db.batch();
      let count = 0;
      for (const p of positions) {
        const last = written.get(p.beacon);
        const moved = !last || Math.hypot(p.x - last.x, p.z - last.z) >= MovedEnoughMetres;
        const stale = !last || now - last.at >= RefreshMs;
        if (!moved && !stale) continue;
        batch.set(db.collection("toolPositions").doc(p.beacon), {
          room: p.roomId,
          x: round(p.x),
          z: round(p.z),
          confidence: p.confidence,
          receivers: p.receivers,
          at: FieldValue.serverTimestamp(),
        });
        written.set(p.beacon, { x: p.x, z: p.z, at: now });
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
