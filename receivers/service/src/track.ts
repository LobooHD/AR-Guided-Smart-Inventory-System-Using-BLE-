// Keeps the last few seconds of readings per beacon and turns them into a steady position. A
// receiver's report is only kept for a short while, so a receiver that goes quiet drops out of
// the fit instead of pinning the tool where it last heard it. Positions are smoothed so the dot
// on the plan doesn't dance. Pure, so it is unit tested.

import { locate, type Heard, type Position } from "./locate.ts";
import type { Room } from "./room.ts";
import type { Reading } from "./report.ts";

export type Tracked = Position & { beacon: string; roomId: string; at: number };

/** Readings older than this no longer count. */
const KeepMs = 4_000;
/** How much of a new estimate goes into the shown position each second (0 to 1). */
const Smoothing = 0.35;
/** Forget a beacon nobody has heard for this long. */
const ForgetMs = 30_000;

type Window = Map<string, { rssi: number; at: number }>; // receiverId -> latest

export class Tracker {
  private readonly windows = new Map<string, Window>(); // beacon -> readings
  private readonly shown = new Map<string, Tracked>();

  constructor(private readonly rooms: Room[]) {}

  /** One receiver's report, as it arrives. */
  add(roomId: string, receiverId: string, readings: Reading[], at: number): void {
    for (const r of readings) {
      const key = `${roomId}/${r.beacon}`;
      let w = this.windows.get(key);
      if (!w) this.windows.set(key, (w = new Map()));
      w.set(receiverId, { rssi: r.rssi, at });
    }
  }

  /** What each receiver heard lately, per beacon: the raw material, for setting a room up. */
  heard(now: number): { room: string; beacon: string; receivers: { id: string; rssi: number; ageMs: number }[] }[] {
    const out = [];
    for (const [key, w] of this.windows) {
      const slash = key.indexOf("/");
      out.push({
        room: key.slice(0, slash),
        beacon: key.slice(slash + 1),
        receivers: [...w].map(([id, r]) => ({ id, rssi: r.rssi, ageMs: now - r.at })).sort((a, b) => b.rssi - a.rssi),
      });
    }
    return out;
  }

  /** Recomputes every beacon's position from what was heard recently. Call about once a second. */
  tick(now: number): Tracked[] {
    for (const [key, w] of this.windows) {
      for (const [receiverId, reading] of w) if (now - reading.at > KeepMs) w.delete(receiverId);
      if (w.size === 0) { this.windows.delete(key); continue; }

      const slash = key.indexOf("/");
      const roomId = key.slice(0, slash);
      const beacon = key.slice(slash + 1);
      const room = this.rooms.find((r) => r.id === roomId);
      if (!room) continue;

      const heard: Heard[] = [...w].map(([receiverId, reading]) => ({ receiverId, rssi: reading.rssi }));
      const fresh = locate(room, heard);
      if (!fresh) continue;

      const old = this.shown.get(key);
      if (!old || old.roomId !== roomId) {
        this.shown.set(key, { ...fresh, beacon, roomId, at: now });
      } else {
        this.shown.set(key, {
          ...fresh,
          x: old.x + (fresh.x - old.x) * Smoothing,
          z: old.z + (fresh.z - old.z) * Smoothing,
          beacon,
          roomId,
          at: now,
        });
      }
    }
    for (const [key, t] of this.shown) if (now - t.at > ForgetMs) this.shown.delete(key);
    return [...this.shown.values()];
  }
}
