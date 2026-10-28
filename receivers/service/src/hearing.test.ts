import { describe, expect, it } from "vitest";
import { hearingFromSpots, type Spot } from "./hearing.ts";
import type { Room } from "./room.ts";

// The home room of 28 October 2026: boards high on the walls, not quite in the corners.
const room: Room = {
  id: "home",
  name: "Home",
  bounds: { minX: 0, maxX: 3.89, minZ: 0, maxZ: 6.43 },
  receivers: [
    { id: "r1", key: "k1k1k1k1k1k1k1k1", x: 0.7, z: 0, y: 2.27 },
    { id: "r2", key: "k2k2k2k2k2k2k2k2", x: 3.2, z: 0, y: 2.23 },
    { id: "r3", key: "k3k3k3k3k3k3k3k3", x: 3.89, z: 5.93, y: 2.31 },
    { id: "r4", key: "k4k4k4k4k4k4k4k4", x: 0, z: 6.01, y: 2.39 },
  ],
  model: { powerAt1m: -46, exponent: 3.6 },
  toolHeight: 0.75,
};

// What the boards would read of a beacon at (x, z), each hearing `low` dB under the model, with
// the beacon `loud` dB over its usual level and a little wobble.
function spot(x: number, z: number, low: Record<string, number>, loud = 0, wobble: number[] = []): Spot {
  const readings: Record<string, number> = {};
  room.receivers.forEach((r, i) => {
    const d = Math.hypot(x - r.x, z - r.z, r.y! - room.toolHeight!);
    readings[r.id] = Math.round(room.model.powerAt1m - 10 * room.model.exponent * Math.log10(d) + loud - (low[r.id] ?? 0) + (wobble[i] ?? 0));
  });
  return { x, z, readings };
}

describe("hearingFromSpots", () => {
  it("finds the board that hears low, whatever the beacon's level at each spot", () => {
    const low = { r4: 8 };
    const spots = [
      spot(0.7, 1, low, -3, [1, -1, 0, 1]),
      spot(3.2, 1, low, 2, [0, 1, -1, 0]),
      spot(3.4, 5, low, -6, [-1, 0, 1, 0]),
      spot(0.5, 5, low, 0, [1, 0, 0, -1]),
      spot(1.9, 3.2, low, 4, [0, -1, 1, 1]),
    ];
    const hearing = hearingFromSpots(room, spots);
    if ("problem" in hearing) throw new Error(hearing.problem);
    // Offsets sum to zero: r4 is 8 under the others, so +6 against -2 each.
    expect(hearing.hearsLowDb.r4).toBe(6);
    for (const id of ["r1", "r2", "r3"]) expect(Math.abs(hearing.hearsLowDb[id]! + 2)).toBeLessThanOrEqual(1);
    for (const id of ["r1", "r2", "r3", "r4"]) expect(hearing.residualDb[id]).toBeLessThan(1.5);
  });

  it("gives nothing to correct when every board hears alike", () => {
    const spots = [spot(1, 1, {}, -4), spot(3, 1, {}, 0), spot(3, 5, {}, 3), spot(1, 5, {}, -1)];
    const hearing = hearingFromSpots(room, spots);
    if ("problem" in hearing) throw new Error(hearing.problem);
    for (const id of ["r1", "r2", "r3", "r4"]) expect(Math.abs(hearing.hearsLowDb[id]!)).toBe(0);
  });

  it("copes with a board that missed a spot", () => {
    const low = { r2: -5 };
    const spots = [spot(1, 1, low), spot(3, 1, low), spot(3, 5, low), spot(1, 5, low)];
    delete spots[2]!.readings.r2;
    const hearing = hearingFromSpots(room, spots);
    if ("problem" in hearing) throw new Error(hearing.problem);
    expect(hearing.spots.r2).toBe(3);
    expect(hearing.hearsLowDb.r2! - hearing.hearsLowDb.r1!).toBe(-5);
  });

  it("says what is missing instead of guessing", () => {
    expect(hearingFromSpots(room, [spot(1, 1, {}), spot(3, 5, {})])).toHaveProperty("problem");
    const spots = [spot(1, 1, {}), spot(3, 1, {}), spot(3, 5, {}), spot(1, 5, {})];
    for (const s of spots.slice(1)) delete s.readings.r3;
    expect(hearingFromSpots(room, spots)).toEqual({ problem: "r3 needs readings at 2 or more spots" });
  });

  it("won't vouch for an offset too big to be a board's hearing", () => {
    const low = { r1: 25 };
    const spots = [spot(1, 1, low), spot(3, 1, low), spot(3, 5, low), spot(1, 5, low)];
    const hearing = hearingFromSpots(room, spots);
    if ("problem" in hearing) throw new Error(hearing.problem);
    expect(hearing.consistent).toBe(false);
    expect(hearing.note).toMatch(/^r1 comes out/);
  });
});

describe("hearingFromSpots on the home room walk", () => {
  // The five spots of 28 October 2026 with the beacon resting (docs/research/2026-10-28-board-hearing.md).
  const walk: Spot[] = [
    { x: 0.7, z: 1.0, y: 0.73, readings: { r1: -60, r2: -78, r3: -75, r4: -75 } },
    { x: 3.2, z: 1.0, y: 0.46, readings: { r1: -85, r2: -65, r3: -76, r4: -79 } },
    { x: 2.89, z: 6.1, y: 0.46, readings: { r1: -65, r2: -68, r3: -61, r4: -71 } },
    { x: 1.0, z: 6.01, y: 0.46, readings: { r1: -68, r2: -71, r3: -66, r4: -66 } },
    { x: 1.9, z: 3.15, y: 0.5, readings: { r1: -72, r2: -70, r3: -72, r4: -61 } },
  ];

  it("finds no board that hears far off, and says the spread is too big to trust", () => {
    const hearing = hearingFromSpots(room, walk);
    if ("problem" in hearing) throw new Error(hearing.problem);
    // Nothing like the -8 dB the boards hearing each other gave r4.
    for (const id of ["r1", "r2", "r3", "r4"]) expect(Math.abs(hearing.hearsLowDb[id]!)).toBeLessThanOrEqual(2);
    expect(hearing.consistent).toBe(false);
    expect(hearing.note).toMatch(/better guess/);
  });
});
