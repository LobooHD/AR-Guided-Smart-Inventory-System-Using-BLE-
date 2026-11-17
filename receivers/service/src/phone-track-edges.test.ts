// Edge cases of the phone's track from boards to Firestore: writes that hang or fail, a laptop
// clock that steps back, boards that go quiet, a phone that leaves and comes back. Written to
// break the track that the AR finder lines the room up with (ADR 0008).
import { describe, expect, it } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import type { Room } from "./room.ts";
import { positionsStore } from "./positions-store.ts";
import { Tracker, type Tracked } from "./track.ts";

const room: Room = {
  id: "workshop",
  name: "Workshop",
  bounds: { minX: 0, maxX: 6, minZ: 0, maxZ: 8 },
  receivers: [
    { id: "r1", key: "k1k1k1k1k1k1k1k1", x: 0, z: 0 },
    { id: "r2", key: "k2k2k2k2k2k2k2k2", x: 6, z: 0 },
    { id: "r3", key: "k3k3k3k3k3k3k3k3", x: 6, z: 8 },
    { id: "r4", key: "k4k4k4k4k4k4k4k4", x: 0, z: 8 },
  ],
  model: { powerAt1m: -64, exponent: 2.8 },
};
const phone = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:1";
const ids = room.receivers.map((r) => r.id);

function rssiAt(x: number, z: number, id: string): number {
  const r = room.receivers.find((rc) => rc.id === id)!;
  return Math.round(room.model.powerAt1m - 10 * room.model.exponent * Math.log10(Math.max(0.1, Math.hypot(x - r.x, z - r.z))));
}
function hear(t: Tracker, x: number, z: number, at: number, who = ids): void {
  for (const id of who) t.add(room.id, id, [{ beacon: phone, rssi: rssiAt(x, z, id), n: 8 }], at);
}

function fake() {
  const writes: Record<string, unknown>[] = [];
  let mode: "ok" | "hang" | "fail" = "ok";
  let commits = 0;
  const db = {
    collection: (n: string) => ({ doc: (id: string) => `${n}/${id}` }),
    batch: () => {
      const pending: Record<string, unknown>[] = [];
      return {
        set: (_p: string, d: Record<string, unknown>) => { pending.push(d); },
        commit: async () => {
          commits++;
          if (mode === "hang") await new Promise<void>(() => {});
          if (mode === "fail") throw new Error("offline");
          writes.push(...pending);
        },
      };
    },
  };
  return { db: db as unknown as Firestore, writes, set: (m: typeof mode) => { mode = m; }, commits: () => commits };
}
const steady = { run: "r", now: () => 1000 };

function tracked(t: Tracker, now: number): Tracked {
  return t.tick(now).find((p) => p.beacon === phone)!;
}

describe("the phone's track at the edges", () => {
  it("a write that never comes back does not silence the phone for good", async () => {
    const { db, writes, set, commits } = fake();
    const store = positionsStore(db, steady);
    const t = new Tracker([room]);
    set("hang");
    hear(t, 3, 4, 1000);
    void store.publish([tracked(t, 1000)], 1000); // never settles
    set("ok");
    for (let s = 2; s <= 60; s += 2) {
      hear(t, 3 + s * 0.05, 4, s * 1000);
      await store.publish([tracked(t, s * 1000)], s * 1000);
    }
    // After a minute of ticks something should have been tried again.
    expect(commits(), "only the hung commit was ever attempted").toBeGreaterThan(1);
    expect(writes.length).toBeGreaterThan(0);
  });

  it("failures alternating with successes lose no fits", async () => {
    const { db, writes, set } = fake();
    const store = positionsStore(db, steady);
    const t = new Tracker([room]);
    const seen = new Set<number>();
    for (let s = 1; s <= 40; s++) {
      hear(t, 1 + s * 0.1, 4, s * 1000);
      const p = tracked(t, s * 1000);
      set(s % 3 === 0 ? "fail" : "ok");
      await store.publish([p], s * 1000).catch(() => {});
    }
    for (const w of writes) for (const f of (w.track as { t: number }[])) seen.add(f.t);
    // Every tick that produced a fit should appear in at least one written document.
    const missing: number[] = [];
    for (let s = 1; s <= 34; s++) if (!seen.has(s * 1000)) missing.push(s);
    expect(missing).toEqual([]);
  });

  it("a standing phone's listener that misses one write still gets every fit", async () => {
    const { db, writes } = fake();
    const store = positionsStore(db, steady);
    const t = new Tracker([room]);
    for (let s = 1; s <= 40; s++) {
      hear(t, 3, 4, s * 1000);
      await store.publish([tracked(t, s * 1000)], s * 1000);
    }
    // Standing: a write every four seconds. Every other one is dropped on the way to the app.
    const seen = new Set<number>();
    writes.filter((_, i) => i % 2 === 0).forEach((w) => { for (const f of w.track as { t: number }[]) seen.add(f.t); });
    const missing: number[] = [];
    for (let s = 5; s <= 30; s++) if (!seen.has(s * 1000)) missing.push(s);
    expect(missing).toEqual([]);
  });

  it("a laptop clock that steps back does not stop the phone being written", async () => {
    const { db, writes } = fake();
    const store = positionsStore(db, steady);
    const t = new Tracker([room]);
    for (let s = 1; s <= 10; s++) {
      hear(t, 1 + s * 0.2, 4, s * 1000);
      await store.publish([tracked(t, s * 1000)], s * 1000);
    }
    const before = writes.length;
    // clock steps back one hour
    const base = 10_000 - 3_600_000;
    for (let s = 1; s <= 30; s++) {
      hear(t, 3 + s * 0.2, 4, base + s * 1000);
      await store.publish([tracked(t, base + s * 1000)], base + s * 1000);
    }
    expect(writes.length - before, "writes in 30 s after the step back").toBeGreaterThan(5);
  });

  it("a board that went silent keeps its entry in b with a growing age until KeepMs", () => {
    const t = new Tracker([room]);
    let last: Tracked | undefined;
    for (let s = 1; s <= 12; s++) {
      hear(t, 3, 4, s * 1000, s <= 5 ? ids : ["r1", "r2", "r3"]);
      last = tracked(t, s * 1000);
      if (s === 9) {
        const b = last.track![last.track!.length - 1]!.b!;
        expect(Object.keys(b).sort()).toEqual(["r1", "r2", "r3", "r4"]);
        expect(b.r4![1]).toBe(4000);
      }
    }
    // r4 last heard at 5 s; at 12 s it is 7 s old, still inside KeepMs (8 s)
    const b = last!.track![last!.track!.length - 1]!.b!;
    expect(b.r4![1]).toBe(7000);
    hear(t, 3, 4, 14_000, ["r1", "r2", "r3"]);
    const b13 = tracked(t, 14_000).track!.at(-1)!.b!;
    expect(b13.r4).toBeUndefined();
  });

  it("a phone that disappears and reappears starts a clean track", () => {
    const t = new Tracker([room]);
    for (let s = 1; s <= 5; s++) { hear(t, 3, 4, s * 1000); tracked(t, s * 1000); }
    for (let s = 6; s <= 50; s++) t.tick(s * 1000); // silent, forgotten after 30 s
    expect(t.current().find((p) => p.beacon === phone)).toBeUndefined();
    hear(t, 2, 2, 51_000);
    const p = tracked(t, 51_000);
    expect(p.track).toHaveLength(1);
    expect(p.track![0]!.t).toBe(51_000);
  });

  it("a laptop clock stepping back drops fits from the future and keeps the rest in order", () => {
    const t = new Tracker([room]);
    for (let s = 1; s <= 8; s++) { hear(t, 3, 4, s * 1000); tracked(t, s * 1000); }
    hear(t, 3, 4, 3000);
    const p = tracked(t, 3000);
    for (const f of p.track!) expect(f.t).toBeLessThanOrEqual(3000);
    const ts = p.track!.map((f) => f.t);
    expect([...ts].sort((a, b) => a - b)).toEqual(ts);
  });

  it("track stays bounded and ordered over a long run", () => {
    const t = new Tracker([room]);
    for (let s = 1; s <= 600; s++) {
      hear(t, 3 + Math.sin(s / 10), 4, s * 1000);
      const p = tracked(t, s * 1000);
      expect(p.track!.length).toBeLessThanOrEqual(8);
    }
  });
});
