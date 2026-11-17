import { describe, expect, it } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import { positionsStore } from "./positions-store.ts";
import type { Tracked } from "./track.ts";

// Just enough of Firestore to see what a publish would write: a batch that remembers its sets.
// `hold` makes commits wait until released (a write stuck on a dropped connection) or fail.
function fakeFirestore(): { db: Firestore; writes: Map<string, Record<string, unknown>>; hold: { release?: () => void; fail?: () => void; on: boolean } } {
  const writes = new Map<string, Record<string, unknown>>();
  const hold: { release?: () => void; fail?: () => void; on: boolean } = { on: false };
  const db = {
    collection: (name: string) => ({ doc: (id: string) => `${name}/${id}` }),
    batch: () => {
      const pending: [string, Record<string, unknown>][] = [];
      return {
        set: (path: string, data: Record<string, unknown>) => { pending.push([path, data]); },
        commit: async () => {
          if (hold.on) await new Promise<void>((resolve, reject) => { hold.release = resolve; hold.fail = () => reject(new Error("offline")); });
          for (const [path, data] of pending) writes.set(path, data);
        },
      };
    },
  };
  return { db: db as unknown as Firestore, writes, hold };
}

const steady = (at = 500_000) => ({ run: "run-a", now: () => at });

const uuid = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C";
const tool: Tracked = { beacon: `${uuid}:1:1`, kind: "tool", roomId: "workshop", x: 1.4, z: 6.2, confidence: 0.85, receivers: 4, residualMetres: 0.4, loudnessDb: 0, at: 1000 };
const person: Tracked = { beacon: `${uuid}:2:1`, kind: "person", roomId: "workshop", x: 2.2, z: 3.1, confidence: 0.7, receivers: 4, residualMetres: 0.9, loudnessDb: -11, at: 1000 };

describe("positionsStore.publish", () => {
  it("writes each position under its beacon id with its kind", async () => {
    const { db, writes } = fakeFirestore();
    await positionsStore(db).publish([tool, person], 1000);
    expect(writes.get(`toolPositions/${uuid}:1:1`)).toMatchObject({ room: "workshop", kind: "tool", x: 1.4, z: 6.2, confidence: 0.85 });
    expect(writes.get(`toolPositions/${uuid}:2:1`)).toMatchObject({ room: "workshop", kind: "person", x: 2.2, z: 3.1, confidence: 0.7 });
  });

  it("does not write again for a position that barely moved", async () => {
    const { db, writes } = fakeFirestore();
    const store = positionsStore(db);
    await store.publish([person], 1000);
    writes.clear();
    await store.publish([{ ...person, x: person.x + 0.05, at: 4000 }], 4000);
    expect(writes.size).toBe(0);
    await store.publish([{ ...person, x: person.x + 0.5, at: 7000 }], 7000);
    expect(writes.get(`toolPositions/${uuid}:2:1`)).toMatchObject({ kind: "person", x: 2.7 });
  });

  it("leaves a lapsed position as last written instead of making it look fresh", async () => {
    const { db, writes } = fakeFirestore();
    const store = positionsStore(db);
    await store.publish([tool], 1000);
    writes.clear();
    // The boards stopped placing it at 1000; a minute later the refresh would have rewritten it.
    await store.publish([tool], 62_000);
    expect(writes.size).toBe(0);
    // Placed again: written again.
    await store.publish([{ ...tool, at: 63_000 }], 63_000);
    expect(writes.get(`toolPositions/${uuid}:1:1`)).toMatchObject({ kind: "tool" });
  });

  it("writes a phone's fits every few seconds, even when its dot holds still, and tools as before", async () => {
    const { db, writes } = fakeFirestore();
    const store = positionsStore(db, steady(77_000.4));
    const track = [{ x: 2.1, z: 3.0, t: 999, c: 0.6 }, { x: 2.24, z: 3.2, t: 1000, c: 0.7 }];
    await store.publish([tool, { ...person, track }], 1000);
    // With the write's moment on the steady clock, this run's name and how far back a fit looks.
    expect(writes.get(`toolPositions/${uuid}:2:1`)).toMatchObject({ track, sentAt: 1000, sentSteady: 77_000, run: "run-a", windowMs: 4000 });
    for (const field of ["sentSteady", "run", "windowMs"]) expect(writes.get(`toolPositions/${uuid}:1:1`)).not.toHaveProperty(field);
    expect(writes.get(`toolPositions/${uuid}:1:1`)).not.toHaveProperty("track");
    expect(writes.get(`toolPositions/${uuid}:1:1`)).not.toHaveProperty("sentAt");
    writes.clear();
    // Too soon, then the same fits again: nothing.
    await store.publish([{ ...tool, at: 2000 }, { ...person, at: 2000, track: [...track, { x: 2.4, z: 3.3, t: 2000, c: 0.7 }] }], 2000);
    await store.publish([{ ...tool, at: 5000 }, { ...person, at: 5000, track }], 5000);
    expect(writes.size).toBe(0);
    // New fits but the dot stood still: not before four seconds are up.
    const newer = [...track, { x: 2.4, z: 3.3, t: 3000, c: 0.7 }];
    await store.publish([{ ...tool, at: 3000 }, { ...person, at: 3000, track: newer }], 3000);
    expect(writes.size).toBe(0);
    await store.publish([{ ...tool, at: 5000 }, { ...person, at: 5000, track: newer }], 5000);
    expect(writes.get(`toolPositions/${uuid}:2:1`)).toMatchObject({ x: 2.2, track: newer, sentAt: 5000 });
    // The tool didn't move: still not rewritten.
    expect(writes.has(`toolPositions/${uuid}:1:1`)).toBe(false);
  });

  it("leaves a phone the boards can no longer place as last written, track and all", async () => {
    const { db, writes } = fakeFirestore();
    const store = positionsStore(db);
    await store.publish([{ ...person, track: [{ x: 2.2, z: 3.1, t: 1000, c: 0.7 }] }], 1000);
    writes.clear();
    await store.publish([{ ...person, at: 1000, track: [{ x: 2.2, z: 3.1, t: 5000, c: 0.7 }] }], 5000);
    expect(writes.size).toBe(0);
  });

  it("passes on what each fit was made from", async () => {
    const { db, writes } = fakeFirestore();
    const b = { r1: [-71.5, 0] as [number, number], r2: [-80, 5200] as [number, number] };
    await positionsStore(db, steady()).publish([{ ...person, track: [{ x: 2.2, z: 3.1, t: 1000, c: 0.7, b }, { x: 2.3, z: 3.1, t: 900, c: 0.7 }] }], 1000);
    const track = writes.get(`toolPositions/${uuid}:2:1`)!.track as Record<string, unknown>[];
    expect(track[0]).toEqual({ x: 2.2, z: 3.1, t: 1000, c: 0.7, b });
    expect(track[1]).not.toHaveProperty("b");
  });

  it("writes a walking phone's fits every couple of seconds", async () => {
    const { db, writes } = fakeFirestore();
    const store = positionsStore(db, steady());
    await store.publish([{ ...person, track: [{ x: 2.2, z: 3.1, t: 1000, c: 0.7 }] }], 1000);
    writes.clear();
    await store.publish([{ ...person, x: 2.9, at: 3000, track: [{ x: 2.2, z: 3.1, t: 1000, c: 0.7 }, { x: 3.4, z: 3.1, t: 3000, c: 0.7 }] }], 3000);
    expect(writes.get(`toolPositions/${uuid}:2:1`)).toMatchObject({ x: 2.9, sentAt: 3000 });
  });

  it("sends one write at a time: a tick is skipped while the last write hangs", async () => {
    const { db, writes, hold } = fakeFirestore();
    const store = positionsStore(db, steady());
    hold.on = true;
    const first = store.publish([person], 1000);
    // Seconds pass and the write still hangs: nothing queues up behind it.
    await store.publish([{ ...person, x: 3.5, at: 4000 }], 4000);
    await store.publish([{ ...person, x: 4.5, at: 7000 }], 7000);
    hold.on = false;
    hold.release!();
    await first;
    expect(writes.get(`toolPositions/${uuid}:2:1`)).toMatchObject({ x: 2.2 });
    writes.clear();
    // The next tick sends what is current then.
    await store.publish([{ ...person, x: 4.5, at: 8000 }], 8000);
    expect(writes.get(`toolPositions/${uuid}:2:1`)).toMatchObject({ x: 4.5 });
  });

  it("tries again after a write that failed", async () => {
    const { db, writes, hold } = fakeFirestore();
    const store = positionsStore(db, steady());
    hold.on = true;
    const failing = store.publish([tool], 1000);
    hold.fail!();
    await expect(failing).rejects.toThrow("offline");
    hold.on = false;
    // The tool didn't move, but it was never written: it goes out now.
    await store.publish([{ ...tool, at: 2000 }], 2000);
    expect(writes.get(`toolPositions/${uuid}:1:1`)).toMatchObject({ kind: "tool", x: 1.4 });
  });

  it("gives up on a write that hasn't come back after ten seconds and writes afresh", async () => {
    const { db, writes, hold } = fakeFirestore();
    const said: string[] = [];
    const store = positionsStore(db, steady(), (line) => said.push(line));
    hold.on = true;
    void store.publish([tool], 1000); // never settles
    hold.on = false;
    await store.publish([{ ...tool, at: 9000 }], 9000);
    expect(writes.size).toBe(0);
    expect(said).toEqual([]);
    await store.publish([{ ...tool, at: 11_000 }], 11_000);
    expect(said).toEqual(["a Firestore write has not come back for 10 s (is the Wi-Fi down?); writing afresh"]);
    expect(writes.get(`toolPositions/${uuid}:1:1`)).toMatchObject({ kind: "tool", x: 1.4 });
    // The write given up on comes back after all: nothing is noted as written by it, and the
    // write that replaced it is not unlocked or undone by it.
    hold.release!();
    await Promise.resolve();
    writes.clear();
    await store.publish([{ ...tool, x: 3, at: 14_000 }], 14_000);
    expect(writes.get(`toolPositions/${uuid}:1:1`)).toMatchObject({ x: 3 });
  });

  it("keeps writing when the laptop's clock steps back", async () => {
    const { db, writes } = fakeFirestore();
    const store = positionsStore(db, steady());
    await store.publish([{ ...person, at: 3_600_000 }], 3_600_000);
    writes.clear();
    // An hour back: the last write now lies in the future.
    await store.publish([{ ...person, x: person.x + 1, at: 5000 }], 5000);
    expect(writes.get(`toolPositions/${uuid}:2:1`)).toMatchObject({ kind: "person", x: 3.2 });
  });
});

describe("positionsStore.publishRooms", () => {
  const room = {
    id: "workshop",
    name: "Workshop",
    bounds: { minX: 0, maxX: 3.89, minZ: 0, maxZ: 6.43 },
    model: { powerAt1m: -58, exponent: 3.5 },
    toolHeight: 0.75,
    receivers: [{ id: "r1", key: "secret-key-1", x: 0, z: 0, y: 2.27, hearsLowDb: 3 }, { id: "r2", key: "secret-key-2", x: 3.89, z: 0 }],
  };

  it("writes the plan with the boards' heights and never their keys", async () => {
    const { db, writes } = fakeFirestore();
    await positionsStore(db).publishRooms([room]);
    const written = writes.get("rooms/workshop")!;
    expect(written).toMatchObject({ name: "Workshop", bounds: room.bounds, toolHeight: 0.75, layout: "measured" });
    expect(written.receivers).toEqual([{ id: "r1", x: 0, z: 0, y: 2.27 }, { id: "r2", x: 3.89, z: 0 }]);
    expect(JSON.stringify(written)).not.toContain("secret-key");
  });

  it("leaves the heights out of a room that has none", async () => {
    const { db, writes } = fakeFirestore();
    const { toolHeight: _toolHeight, ...flat } = room;
    await positionsStore(db).publishRooms([{ ...flat, receivers: [{ id: "r1", key: "k", x: 0, z: 0 }] }]);
    expect(writes.get("rooms/workshop")).not.toHaveProperty("toolHeight");
    expect(writes.get("rooms/workshop")!.receivers).toEqual([{ id: "r1", x: 0, z: 0 }]);
  });
});
