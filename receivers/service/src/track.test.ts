import { describe, expect, it } from "vitest";
import type { Room } from "./room.ts";
import { Tracker } from "./track.ts";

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
const beacon = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1";

function rssiAt(x: number, z: number, receiverId: string): number {
  const r = room.receivers.find((rc) => rc.id === receiverId)!;
  return Math.round(room.model.powerAt1m - 10 * room.model.exponent * Math.log10(Math.max(0.1, Math.hypot(x - r.x, z - r.z))));
}

function hear(t: Tracker, x: number, z: number, at: number, receivers = room.receivers.map((r) => r.id)): void {
  for (const id of receivers) t.add(room.id, id, [{ beacon, rssi: rssiAt(x, z, id), n: 8 }], at);
}

describe("Tracker", () => {
  it("places a beacon once three receivers have reported", () => {
    const t = new Tracker([room]);
    hear(t, 3, 4, 1000, ["r1", "r2"]);
    expect(t.tick(1000)).toHaveLength(0);
    hear(t, 3, 4, 1100, ["r3"]);
    const [p] = t.tick(1100);
    expect(p?.beacon).toBe(beacon);
    expect(p?.x).toBeCloseTo(3, 0);
  });

  it("moves smoothly, not in jumps, when the tool is carried", () => {
    const t = new Tracker([room]);
    hear(t, 1, 1, 1000);
    t.tick(1000);
    hear(t, 5, 7, 2000);
    const [after] = t.tick(2000);
    // Part of the way there after one second, not all of it.
    expect(after!.x).toBeGreaterThan(1.1);
    expect(after!.x).toBeLessThan(4);
    for (let s = 3; s < 20; s++) { hear(t, 5, 7, s * 1000); t.tick(s * 1000); }
    const [settled] = t.tick(20_000);
    expect(Math.hypot(settled!.x - 5, settled!.z - 7)).toBeLessThan(0.7);
  });

  it("holds a still tool still through noisy readings", () => {
    const t = new Tracker([room]);
    // Signal strength that jumps 8 dB either way from one second to the next, as it does in a room.
    const noise = [4, -4, 3, -5, 5, -3, 4, -4];
    for (let s = 1; s <= 30; s++) {
      for (const id of room.receivers.map((r) => r.id)) {
        t.add(room.id, id, [{ beacon, rssi: rssiAt(3, 4, id) + noise[(s + id.charCodeAt(1)) % noise.length]!, n: 8 }], s * 1000);
      }
      t.tick(s * 1000);
    }
    const trail = [];
    for (let s = 31; s <= 50; s++) {
      for (const id of room.receivers.map((r) => r.id)) {
        t.add(room.id, id, [{ beacon, rssi: rssiAt(3, 4, id) + noise[(s + id.charCodeAt(1)) % noise.length]!, n: 8 }], s * 1000);
      }
      trail.push(t.tick(s * 1000)[0]!);
    }
    const xs = trail.map((p) => p.x), zs = trail.map((p) => p.z);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.6);
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(0.6);
    expect(Math.hypot(trail[trail.length - 1]!.x - 3, trail[trail.length - 1]!.z - 4)).toBeLessThan(1);
  });

  it("drops a receiver that went quiet from the fit", () => {
    const t = new Tracker([room]);
    hear(t, 3, 4, 1000);
    expect(t.tick(1000)[0]?.receivers).toBe(4);
    // A missed report or two keeps the board in the fit with what it last heard...
    hear(t, 3, 4, 6000, ["r1", "r2", "r3"]);
    expect(t.tick(6000)[0]?.receivers).toBe(4);
    // ...until it has been quiet for longer than a Wi-Fi hiccup.
    hear(t, 3, 4, 10000, ["r1", "r2", "r3"]);
    expect(t.tick(10000)[0]?.receivers).toBe(3);
  });

  it("tells a phone from a tool by the beacon's major", () => {
    const t = new Tracker([room]);
    const phone = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:1";
    for (const id of room.receivers.map((r) => r.id)) t.add(room.id, id, [{ beacon, rssi: rssiAt(3, 4, id), n: 8 }, { beacon: phone, rssi: rssiAt(1, 1, id), n: 8 }], 1000);
    const shown = t.tick(1000);
    expect(shown.find((p) => p.beacon === beacon)?.kind).toBe("tool");
    expect(shown.find((p) => p.beacon === phone)?.kind).toBe("person");
  });

  it("keeps a phone's last few fits before smoothing, and none for a tool", () => {
    const t = new Tracker([room]);
    const phone = beacon.replace(":1:1", ":2:1");
    const walk = (from: number, to: number) => {
      for (let s = from; s < to; s++) {
        const x = 1 + (s % 10) * 0.4;
        for (const r of room.receivers) t.add(room.id, r.id, [{ beacon: phone, rssi: rssiAt(x, 4, r.id), n: 8 }, { beacon, rssi: rssiAt(3, 4, r.id), n: 8 }], s * 1000);
        t.tick(s * 1000);
      }
    };
    walk(0, 10);
    const shown = t.current();
    const person = shown.find((p) => p.kind === "person")!;
    expect(person.track!.map((f) => f.t)).toEqual([2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000]);
    expect(person.track!.every((f) => f.c > 0 && f.c <= 1)).toBe(true);
    // Each fit says what it was made from: every board's signal, and how old its newest reading was.
    const newest = person.track![person.track!.length - 1]!;
    expect(Object.keys(newest.b!).sort()).toEqual(room.receivers.map((r) => r.id).sort());
    for (const r of room.receivers) {
      const [db, ageMs] = newest.b![r.id]!;
      expect(db).toBeLessThan(-30);
      expect(db).toBeGreaterThan(-100);
      expect(db * 2).toBe(Math.round(db * 2));
      expect(ageMs).toBe(0);
    }
    // Before smoothing: the newest fit is further along the walk than the dot.
    expect(newest.x).toBeGreaterThan(person.x);
    expect(shown.find((p) => p.kind === "tool")!.track).toBeUndefined();
    // A track handed out stays as it was; after a gap longer than the track, it starts afresh.
    const handed = person.track!.map((f) => ({ ...f }));
    // Silent from 10 s: the boards keep the last readings for KeepMs, so it is still placed to 17 s.
    for (let s = 10; s < 25; s++) t.tick(s * 1000);
    walk(25, 27);
    expect(person.track).toEqual(handed);
    expect(t.current().find((p) => p.kind === "person")!.track!.map((f) => f.t)).toEqual([25000, 26000]);
  });

  it("forgets a beacon nobody hears any more", () => {
    const t = new Tracker([room]);
    hear(t, 3, 4, 1000);
    expect(t.tick(1000)).toHaveLength(1);
    expect(t.tick(20_000)).toHaveLength(1);
    expect(t.tick(40_000)).toHaveLength(0);
  });

  it("reads the positions without moving them", () => {
    const t = new Tracker([room]);
    hear(t, 1, 1, 1000);
    t.tick(1000);
    hear(t, 5, 7, 2000);
    const [ticked] = t.tick(2000);
    // However often /positions is read, the dot stays where the last tick put it.
    for (let i = 0; i < 20; i++) expect(t.current()[0]).toEqual(ticked);
  });

  it("treats a tool's channel sets as one tool, each board counting its loudest channel", () => {
    const t = new Tracker([room]);
    const uuid = beacon.split(":")[0];
    for (let s = 1; s <= 3; s++) {
      for (const id of room.receivers.map((r) => r.id)) {
        // Channel 38 is faded 9 dB at r1 (a reflection that cancels on that frequency only).
        const fade = id === "r1" ? 9 : 0;
        t.add(room.id, id, [
          { beacon, rssi: rssiAt(3, 4, id) - 1, n: 9 },
          { beacon: `${uuid}:38:1`, rssi: rssiAt(3, 4, id) - fade, n: 8 },
          { beacon: `${uuid}:39:1`, rssi: rssiAt(3, 4, id) - 2, n: 9 },
        ], s * 1000);
      }
      t.tick(s * 1000);
    }
    const placed = t.current();
    expect(placed).toHaveLength(1);
    expect(placed[0]!.beacon).toBe(beacon);
    expect(Math.hypot(placed[0]!.x - 3, placed[0]!.z - 4)).toBeLessThan(0.3);
    const [readings] = t.heard(3000);
    expect(readings!.beacon).toBe(beacon);
    // All three sets' adverts together, per report.
    expect(readings!.receivers.find((r) => r.id === "r1")!.perSecond).toBe(26);
  });

  it("keeps a still tool's confidence steady through noise", () => {
    const t = new Tracker([room]);
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const shown: number[] = [];
    for (let s = 1; s <= 120; s++) {
      for (const id of room.receivers.map((r) => r.id)) t.add(room.id, id, [{ beacon, rssi: rssiAt(2, 3, id) + Math.round((rnd() - 0.5) * 6), n: 8 }], s * 1000);
      const [p] = t.tick(s * 1000);
      if (s > 20) shown.push(p!.confidence);
    }
    // No second-to-second swings of a tenth or more, which is what makes a Firestore write.
    const swings = shown.slice(1).filter((c, i) => Math.abs(c - shown[i]!) >= 0.1).length;
    expect(swings).toBe(0);
  });
});
