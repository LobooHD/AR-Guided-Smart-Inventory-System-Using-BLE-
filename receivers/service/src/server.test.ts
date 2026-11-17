import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { Room } from "./room.ts";
import { makeServer } from "./server.ts";
import type { Tracked, Tracker } from "./track.ts";

const room: Room = {
  id: "workshop",
  name: "Workshop",
  bounds: { minX: 0, maxX: 4, minZ: 0, maxZ: 7 },
  receivers: [{ id: "r1", key: "k1k1k1k1k1k1k1k1", x: 0, z: 0 }],
  model: { powerAt1m: -46, exponent: 3.6 },
};
const placed: Tracked = { beacon: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", kind: "tool", roomId: "workshop", x: 1, z: 2, confidence: 0.8, receivers: 4, residualMetres: 0.3, loudnessDb: 0, at: 1000 };

let close: (() => void) | undefined;
afterEach(() => close?.());

describe("GET /positions", () => {
  it("shows the last tick's positions without ticking", async () => {
    let ticks = 0;
    const tracker = { current: () => [placed], tick: () => { ticks++; return [placed]; } } as unknown as Tracker;
    const server = makeServer({ rooms: [room], tracker });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    close = () => server.close();
    const { port } = server.address() as AddressInfo;
    for (let i = 0; i < 3; i++) {
      const res = await fetch(`http://127.0.0.1:${port}/positions`);
      expect(await res.json()).toEqual([placed]);
    }
    expect(ticks).toBe(0);
  });

  it("leaves a phone's track out: the route is open to the whole network", async () => {
    const phone = { ...placed, kind: "person", track: [{ x: 1, z: 2, t: 1000, c: 0.7 }] };
    const tracker = { current: () => [phone] } as unknown as Tracker;
    const server = makeServer({ rooms: [room], tracker });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    close = () => server.close();
    const { port } = server.address() as AddressInfo;
    const [shown] = (await (await fetch(`http://127.0.0.1:${port}/positions`)).json()) as Record<string, unknown>[];
    expect(shown).not.toHaveProperty("track");
    expect(shown).toMatchObject({ kind: "person", x: placed.x, z: placed.z });
  });
});

describe("POST /rooms/{id}/hearing", () => {
  const corners: Room = {
    ...room,
    receivers: [
      { id: "r1", key: "k1k1k1k1k1k1k1k1", x: 0, z: 0, hearsLowDb: -8 },
      { id: "r2", key: "k2k2k2k2k2k2k2k2", x: 4, z: 0 },
      { id: "r3", key: "k3k3k3k3k3k3k3k3", x: 4, z: 7 },
      { id: "r4", key: "k4k4k4k4k4k4k4k4", x: 0, z: 7 },
    ],
  };
  // Every board hears alike: what the model says at each spot.
  const at = (x: number, z: number) => ({
    x, z,
    readings: Object.fromEntries(corners.receivers.map((r) => [r.id, Math.round(-46 - 36 * Math.log10(Math.max(0.1, Math.hypot(x - r.x, z - r.z))))])),
  });
  const spots = [at(1, 1), at(3, 1), at(3, 6), at(1, 6)];

  async function post(body: unknown, rooms: Room[], saved: Room[][] = []) {
    const server = makeServer({ rooms, tracker: {} as Tracker, onRoomsChanged: async (r) => { saved.push(r); } });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    close = () => server.close();
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/rooms/workshop/hearing`, { method: "POST", body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  }

  it("answers what it found and changes nothing without apply", async () => {
    const rooms = [structuredClone(corners)];
    const saved: Room[][] = [];
    const { status, body } = await post({ spots }, rooms, saved);
    expect(status).toBe(200);
    expect(body.applied).toBe(false);
    expect(body.hearsLowDb).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
    expect(rooms[0]!.receivers[0]!.hearsLowDb).toBe(-8);
    expect(saved).toHaveLength(0);
  });

  it("replaces the boards' offsets and saves with apply", async () => {
    const rooms = [structuredClone(corners)];
    const saved: Room[][] = [];
    const { status } = await post({ spots, apply: true }, rooms, saved);
    expect(status).toBe(200);
    expect(rooms[0]!.receivers[0]!.hearsLowDb).toBeUndefined();
    expect(saved).toHaveLength(1);
  });

  it("won't save offsets the spots can't back, unless forced", async () => {
    const scattered = spots.map((s, i) => ({ ...s, readings: { ...s.readings, r1: s.readings.r1! + [8, -8, 8, -8][i]! } }));
    const rooms = [structuredClone(corners)];
    const saved: Room[][] = [];
    const refused = await post({ spots: scattered, apply: true }, rooms, saved);
    expect(refused.status).toBe(409);
    expect(refused.body.consistent).toBe(false);
    expect(rooms[0]!.receivers[0]!.hearsLowDb).toBe(-8);
    expect(saved).toHaveLength(0);
    expect((await post({ spots: scattered, apply: true, force: true }, rooms, saved)).status).toBe(200);
    expect(saved).toHaveLength(1);
  });

  it("refuses spots it can't use", async () => {
    const rooms = [structuredClone(corners)];
    expect((await post({ spots: spots.slice(0, 3) }, rooms)).status).toBe(400);
    expect((await post({ spots: [{ x: 1, z: 1, readings: { r1: "loud" } }] }, rooms)).status).toBe(400);
    expect((await post({ spots: [...spots.slice(1), { ...spots[0]!, readings: { ...spots[0]!.readings, r9: -60 } }] }, rooms)).status).toBe(400);
    expect((await post({ spots: [...spots.slice(1), { ...spots[0]!, x: 9 }] }, rooms)).status).toBe(400);
    expect((await post({ spots: [...spots.slice(1), { ...spots[0]!, readings: {} }] }, rooms)).status).toBe(400);
    expect((await post({ spots, apply: "true" }, rooms)).status).toBe(400);
  });
});
