import { describe, expect, it } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import { positionsStore } from "./positions-store.ts";
import type { Tracked } from "./track.ts";

// Just enough of Firestore to see what a publish would write: a batch that remembers its sets.
function fakeFirestore(): { db: Firestore; writes: Map<string, Record<string, unknown>> } {
  const writes = new Map<string, Record<string, unknown>>();
  const db = {
    collection: (name: string) => ({ doc: (id: string) => `${name}/${id}` }),
    batch: () => {
      const pending: [string, Record<string, unknown>][] = [];
      return {
        set: (path: string, data: Record<string, unknown>) => { pending.push([path, data]); },
        commit: async () => { for (const [path, data] of pending) writes.set(path, data); },
      };
    },
  };
  return { db: db as unknown as Firestore, writes };
}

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

  it("writes a phone's fits every couple of seconds, even when its dot holds still, and tools as before", async () => {
    const { db, writes } = fakeFirestore();
    const store = positionsStore(db);
    const track = [{ x: 2.1, z: 3.0, t: 999, c: 0.6 }, { x: 2.24, z: 3.2, t: 1000, c: 0.7 }];
    await store.publish([tool, { ...person, track }], 1000);
    expect(writes.get(`toolPositions/${uuid}:2:1`)).toMatchObject({ track, sentAt: 1000 });
    expect(writes.get(`toolPositions/${uuid}:1:1`)).not.toHaveProperty("track");
    expect(writes.get(`toolPositions/${uuid}:1:1`)).not.toHaveProperty("sentAt");
    writes.clear();
    // Too soon, then the same fits again: nothing.
    await store.publish([{ ...tool, at: 2000 }, { ...person, at: 2000, track: [...track, { x: 2.4, z: 3.3, t: 2000, c: 0.7 }] }], 2000);
    await store.publish([{ ...tool, at: 3000 }, { ...person, at: 3000, track }], 3000);
    expect(writes.size).toBe(0);
    const newer = [...track, { x: 2.4, z: 3.3, t: 3000, c: 0.7 }];
    await store.publish([{ ...tool, at: 3000 }, { ...person, at: 3000, track: newer }], 3000);
    expect(writes.get(`toolPositions/${uuid}:2:1`)).toMatchObject({ x: 2.2, track: newer, sentAt: 3000 });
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
});
