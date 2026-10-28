import { describe, expect, it } from "vitest";
import { allPairs, LayoutFitter, boardNumber, calibrateBoards, cornerIndexes, cornersFor, cornersOf, fitRectangle, MaxResidualDb } from "./layout.ts";
import type { Room } from "./room.ts";

const room: Room = {
  id: "workshop",
  name: "Workshop",
  bounds: { minX: 0, maxX: 1, minZ: 0, maxZ: 1 },
  receivers: [
    { id: "r1", key: "k1k1k1k1k1k1k1k1", x: 0, z: 0 },
    { id: "r2", key: "k2k2k2k2k2k2k2k2", x: 1, z: 0 },
    { id: "r3", key: "k3k3k3k3k3k3k3k3", x: 1, z: 1 },
    { id: "r4", key: "k4k4k4k4k4k4k4k4", x: 0, z: 1 },
  ],
  model: { powerAt1m: -60, exponent: 2 },
};

// What one board hears of another across a room this size, with the boards in the corners.
function rssiBetween(a: number, b: number, width: number, depth: number, power: number, exponent: number): number {
  const corners = cornersOf(width, depth, 4);
  const metres = Math.hypot(corners[a]!.x - corners[b]!.x, corners[a]!.z - corners[b]!.z);
  return Math.round(power - 10 * exponent * Math.log10(metres));
}

function hearEachOther(fitter: LayoutFitter, width: number, depth: number, power: number, exponent: number, seconds: number, noise: number[] = []) {
  let i = 0;
  for (let s = 1; s <= seconds; s++) {
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) {
        if (a === b) continue;
        fitter.add(`r${a + 1}`, b + 1, rssiBetween(a, b, width, depth, power, exponent) + (noise[i++ % noise.length] ?? 0), s * 1000);
      }
    }
  }
}

describe("allPairs", () => {
  it("counts the pairs the boards make", () => {
    expect(allPairs(4)).toBe(6);
    expect(allPairs(3)).toBe(3);
  });
});

describe("cornerIndexes", () => {
  it("keeps each board in the corner it stands in on the plan, whatever its name", () => {
    expect(cornerIndexes(room)).toEqual([0, 1, 2, 3]);
    const flipped: Room = { ...room, bounds: { minX: 0, maxX: 3.9, minZ: 0, maxZ: 6.5 }, receivers: [
      { id: "r1", key: "k1k1k1k1k1k1k1k1", x: 0, z: 6.5 },
      { id: "r2", key: "k2k2k2k2k2k2k2k2", x: 3.9, z: 6.5 },
      { id: "r3", key: "k3k3k3k3k3k3k3k3", x: 3.9, z: 0 },
      { id: "r4", key: "k4k4k4k4k4k4k4k4", x: 0, z: 0 },
    ] };
    expect(cornerIndexes(flipped)).toEqual([3, 2, 1, 0]);
    expect(cornersFor(flipped, 4, 6)).toEqual([{ x: 0, z: 6 }, { x: 4, z: 6 }, { x: 4, z: 0 }, { x: 0, z: 0 }]);
  });

  it("fits a room whose boards are named out of order", () => {
    const flipped: Room = { ...room, receivers: [room.receivers[3]!, room.receivers[2]!, room.receivers[1]!, room.receivers[0]!].map((r, i) => ({ ...r, id: `r${i + 1}` })) };
    // Board "r1" now stands back-left, "r4" front-left; the signals are between corners as before.
    const fitter = new LayoutFitter();
    const cornerOfName = (name: string) => [3, 2, 1, 0][Number(name.slice(1)) - 1]!;
    for (let s = 1; s <= 10; s++) for (let a = 1; a <= 4; a++) for (let b = 1; b <= 4; b++) if (a !== b) fitter.add(`r${a}`, b, rssiBetween(cornerOfName(`r${a}`), cornerOfName(`r${b}`), 3.9, 6.5, -55, 2.4), s * 1000);
    const fit = fitter.fit(flipped, 10_000, -55, 2.4)!;
    expect(Math.abs(fit.width - 3.9)).toBeLessThan(0.6);
    expect(Math.abs(fit.depth - 6.5)).toBeLessThan(1);
  });
});

describe("hearingOffsets", () => {
  it("shows a board that reads low for what it sends", () => {
    const fitter = new LayoutFitter();
    // r2 sits on a steel case and hears everything 8 dB down; the others hear true.
    for (let s = 1; s <= 10; s++) for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b) fitter.add(`r${a + 1}`, b + 1, rssiBetween(a, b, 3.9, 6.5, -55, 2.4) - (a === 1 ? 8 : 0), s * 1000);
    const offsets = fitter.hearingOffsets(room, 10_000)!;
    expect(offsets).not.toBeNull();
    expect(offsets.get("r2")).toBe(6);
    expect(offsets.get("r1")).toBe(-2);
    expect([...offsets.values()].reduce((a, v) => a + v, 0)).toBe(0);
  });

  it("can't tell a board that sends loud from one that hears low", () => {
    const loud = new LayoutFitter(), deaf = new LayoutFitter();
    for (let s = 1; s <= 10; s++) for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b) {
      const rssi = rssiBetween(a, b, 3.9, 6.5, -55, 2.4);
      loud.add(`r${a + 1}`, b + 1, rssi + (b === 3 ? 8 : 0), s * 1000); // r4 sends 8 dB loud
      deaf.add(`r${a + 1}`, b + 1, rssi - (a === 3 ? 8 : 0), s * 1000); // r4 hears 8 dB low
    }
    // Why the service no longer applies it: a beacon heard by these two r4s reads 8 dB apart.
    expect(loud.hearingOffsets(room, 10_000)).toEqual(deaf.hearingOffsets(room, 10_000));
  });

  it("is null until every board has heard every other", () => {
    const fitter = new LayoutFitter();
    for (let s = 1; s <= 10; s++) for (let a = 0; a < 3; a++) for (let b = 0; b < 4; b++) if (a !== b) fitter.add(`r${a + 1}`, b + 1, -60, s * 1000);
    expect(fitter.hearingOffsets(room, 10_000)).toBeNull();
  });
});

describe("boardNumber", () => {
  it("is the number in the receiver's id", () => {
    expect(boardNumber("r2")).toBe(2);
    expect(boardNumber("board-12")).toBe(12);
    expect(boardNumber("door")).toBe(0);
  });
});

describe("fitRectangle", () => {
  it("finds the room's size from six clean signals", () => {
    const pairs = [];
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) pairs.push({ a, b, rssi: rssiBetween(a, b, 3.9, 6.5, -55, 2.4) });
    const fit = fitRectangle(pairs, -55, 2.4);
    expect(fit.width).toBeCloseTo(3.9, 0);
    expect(fit.depth).toBeCloseTo(6.5, 0);
    expect(fit.residualDb).toBeLessThan(1);
  });

  it("still gives a size with three boards", () => {
    const pairs = [0, 1, 2].flatMap((a) => [0, 1, 2].filter((b) => b > a).map((b) => ({ a, b, rssi: rssiBetween(a, b, 4, 6, -55, 2.4) })));
    const fit = fitRectangle(pairs, -55, 2.4);
    expect(fit.width).toBeCloseTo(4, 0);
    expect(fit.depth).toBeCloseTo(6, 0);
  });

  it("says when the signals don't make a rectangle", () => {
    // A board that isn't in its corner: r4 hears everyone as if it were in the middle.
    const pairs = [];
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) pairs.push({ a, b, rssi: rssiBetween(a, b, 3.9, 6.5, -55, 2.4) + (b === 3 ? 24 : 0) });
    const fit = fitRectangle(pairs, -55, 2.4);
    expect(fit.residualDb).toBeGreaterThan(MaxResidualDb);
    expect(fit.dropped).toBeNull();
  });

  it("drops one pair blocked by furniture and still gets the size", () => {
    // A TV between boards 2 and 3: that pair reads 14 dB down; the other five agree.
    const pairs = [];
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) pairs.push({ a, b, rssi: rssiBetween(a, b, 3.9, 6.5, -55, 2.4) - (a === 1 && b === 2 ? 14 : 0) });
    const fit = fitRectangle(pairs, -55, 2.4);
    expect(fit.dropped).toBe("2-3");
    expect(Math.abs(fit.width - 3.9)).toBeLessThan(0.6);
    expect(Math.abs(fit.depth - 6.5)).toBeLessThan(1);
  });
});

describe("calibrateBoards", () => {
  it("finds how loud a board is at 1 m from a room measured by hand", () => {
    const pairs = [];
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) pairs.push({ a, b, rssi: rssiBetween(a, b, 3.9, 6.5, -55, 2.4) });
    const c = calibrateBoards(pairs, 3.9, 6.5)!;
    expect(c).not.toBeNull();
    expect(Math.abs(c.boardPowerAt1m + 55)).toBeLessThanOrEqual(2);
    expect(Math.abs(c.exponent - 2.4)).toBeLessThan(0.3);
  });

  it("leaves a blocked pair out of the calibration too", () => {
    const pairs = [];
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) pairs.push({ a, b, rssi: rssiBetween(a, b, 3.9, 6.5, -55, 2.4) - (a === 1 && b === 2 ? 14 : 0) });
    const c = calibrateBoards(pairs, 3.9, 6.5)!;
    expect(c.dropped).toBe("2-3");
    expect(Math.abs(c.boardPowerAt1m + 55)).toBeLessThanOrEqual(3);
    expect(Math.abs(c.exponent - 2.4)).toBeLessThan(0.4);
  });
});

describe("LayoutFitter", () => {
  it("needs a few seconds of readings before it fits", () => {
    const fitter = new LayoutFitter();
    hearEachOther(fitter, 3.9, 6.5, -55, 2.4, 2);
    expect(fitter.fit(room, 2000, -55, 2.4)).toBeNull();
  });

  it("fits the room from noisy board-to-board readings", () => {
    const fitter = new LayoutFitter();
    hearEachOther(fitter, 3.9, 6.5, -55, 2.4, 30, [3, -4, 5, -3, 0, 4, -5, 2]);
    const fit = fitter.fit(room, 30_000, -55, 2.4)!;
    expect(fit).not.toBeNull();
    expect(Math.abs(fit.width - 3.9)).toBeLessThan(1);
    expect(Math.abs(fit.depth - 6.5)).toBeLessThan(1.5);
    expect(fit.pairs).toBe(6);
  });

  it("forgets readings older than a minute, so a moved board is noticed", () => {
    const fitter = new LayoutFitter();
    hearEachOther(fitter, 3.9, 6.5, -55, 2.4, 30);
    expect(fitter.fit(room, 30_000, -55, 2.4)!.width).toBeCloseTo(3.9, 0);
    // Later the boards are in a bigger room; the old readings have aged out.
    for (let s = 100; s <= 130; s++) for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b) fitter.add(`r${a + 1}`, b + 1, rssiBetween(a, b, 8, 12, -55, 2.4), s * 1000);
    expect(fitter.fit(room, 130_000, -55, 2.4)!.width).toBeCloseTo(8, 0);
  });
});

describe("boards at different heights", () => {
  it("calibrate from the straight line between them, not the floor distance", () => {
    // Two short-wall pairs where one board of each is fixed 1.5 m higher than the other.
    const pairs = [];
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) {
      const rise = (a < 2) !== (b < 2) ? 0 : 1.5;
      const c = cornersOf(3.9, 6.5, 4);
      const metres = Math.hypot(c[a]!.x - c[b]!.x, c[a]!.z - c[b]!.z, rise);
      pairs.push({ a, b, rssi: Math.round(-55 - 10 * 2.4 * Math.log10(metres)), ...(rise ? { rise } : {}) });
    }
    const c = calibrateBoards(pairs, 3.9, 6.5)!;
    expect(Math.abs(c.boardPowerAt1m + 55)).toBeLessThanOrEqual(2);
    expect(Math.abs(c.exponent - 2.4)).toBeLessThan(0.3);
  });

  it("are paired with the difference in their heights", () => {
    const fitter = new LayoutFitter();
    hearEachOther(fitter, 3.9, 6.5, -55, 2.4, 10);
    const high: Room = { ...room, receivers: room.receivers.map((r, i) => ({ ...r, y: i < 2 ? 2.22 : 2.15 })) };
    const pairs = fitter.pairs(high, 10_000);
    expect(pairs.find((p) => p.a === 0 && p.b === 1)!.rise).toBeUndefined();
    expect(pairs.find((p) => p.a === 1 && p.b === 2)!.rise).toBeCloseTo(0.07, 5);
    expect(fitter.pairs(room, 10_000).every((p) => p.rise === undefined)).toBe(true);
  });
});
