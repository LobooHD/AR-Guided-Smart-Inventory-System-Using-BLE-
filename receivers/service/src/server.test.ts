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
});
