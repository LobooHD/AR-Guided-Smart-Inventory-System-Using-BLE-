import { describe, expect, it } from "vitest";
import { estimateDistance, locate, powerAt1mFor, type Heard } from "./locate.ts";
import type { Room } from "./room.ts";

// A 6 m by 8 m room with a receiver in each corner, like the workshop plan.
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

// What each receiver would read with a beacon at (x, z), plus a per-receiver wobble in dB.
function readings(x: number, z: number, noiseDb: number[] = [], powerAt1m = room.model.powerAt1m): Heard[] {
  return room.receivers.map((r, i) => {
    const d = Math.max(0.1, Math.hypot(x - r.x, z - r.z));
    const rssi = powerAt1m - 10 * room.model.exponent * Math.log10(d) + (noiseDb[i] ?? 0);
    return { receiverId: r.id, rssi: Math.round(rssi) };
  });
}

describe("estimateDistance", () => {
  it("gives one metre for the one-metre signal and grows as it fades", () => {
    expect(estimateDistance(-64, room.model)).toBeCloseTo(1, 2);
    expect(estimateDistance(-78, room.model)).toBeGreaterThan(3);
    expect(estimateDistance(-78, room.model)).toBeLessThan(4);
  });

  it("stays within a range that makes sense", () => {
    expect(estimateDistance(-10, room.model)).toBe(0.1);
    expect(estimateDistance(-150, room.model)).toBe(40);
  });
});

describe("locate", () => {
  it("finds a beacon in the middle of the room from clean readings", () => {
    const p = locate(room, readings(3, 4))!;
    expect(p.x).toBeCloseTo(3, 0);
    expect(p.z).toBeCloseTo(4, 0);
    expect(p.confidence).toBeGreaterThan(0.8);
    expect(p.receivers).toBe(4);
    expect(p.kind).toBe("tool");
  });

  it("finds a beacon near a wall", () => {
    const p = locate(room, readings(5.5, 1))!;
    expect(Math.hypot(p.x - 5.5, p.z - 1)).toBeLessThan(0.7);
  });

  it("lands within a couple of metres with the noise a room really has", () => {
    // 3 dB of disagreement between receivers is a normal indoor afternoon.
    const p = locate(room, readings(2, 6, [3, -3, 2, -2]))!;
    expect(Math.hypot(p.x - 2, p.z - 6)).toBeLessThan(2.5);
    expect(p.confidence).toBeLessThan(0.95);
  });

  it("is less sure when the receivers disagree a lot", () => {
    const clean = locate(room, readings(3, 4))!;
    const messy = locate(room, readings(3, 4, [8, -8, 6, -6]))!;
    expect(messy.confidence).toBeLessThan(clean.confidence);
    expect(messy.residualMetres).toBeGreaterThan(clean.residualMetres);
  });

  it("needs three receivers", () => {
    expect(locate(room, readings(3, 4).slice(0, 2))).toBeNull();
    expect(locate(room, readings(3, 4).slice(0, 3))).not.toBeNull();
  });

  it("ignores receivers the room doesn't know", () => {
    const heard = [...readings(3, 4), { receiverId: "stranger", rssi: -40 }];
    expect(locate(room, heard)!.receivers).toBe(4);
  });

  it("keeps the answer inside the room", () => {
    // Everyone hears it faintly: the fit wants to drift far off; the room's box holds it.
    const p = locate(room, room.receivers.map((r) => ({ receiverId: r.id, rssi: -95 })))!;
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThanOrEqual(6);
    expect(p.z).toBeGreaterThanOrEqual(0);
    expect(p.z).toBeLessThanOrEqual(8);
  });
});

describe("a person's phone", () => {
  // The same room, with a phone measured 6 dB louder than the tools' beacons at 1 m.
  const withPhone: Room = { ...room, model: { ...room.model, personPowerAt1m: -58 } };

  it("uses the phone's own 1 m reading, and the tools' when there is none", () => {
    expect(powerAt1mFor(withPhone.model, "person")).toBe(-58);
    expect(powerAt1mFor(withPhone.model, "tool")).toBe(-64);
    expect(powerAt1mFor(room.model, "person")).toBe(-64);
    expect(estimateDistance(-58, withPhone.model, "person")).toBeCloseTo(1, 2);
    expect(estimateDistance(-58, withPhone.model, "tool")).toBeLessThan(1);
  });

  it("is placed where it stands, and marked as a person", () => {
    const heard = readings(2, 6, [], -58);
    const p = locate(withPhone, heard, "person")!;
    expect(p.kind).toBe("person");
    expect(Math.hypot(p.x - 2, p.z - 6)).toBeLessThan(0.5);
    expect(p.confidence).toBeGreaterThan(0.8);
    // Fitted as a tool, the phone's own level is found by the loudness search instead: same spot,
    // and the difference shows up as its loudness.
    const asTool = locate(withPhone, heard, "tool")!;
    expect(Math.hypot(asTool.x - 2, asTool.z - 6)).toBeLessThan(0.5);
    expect(asTool.loudnessDb).toBe(withPhone.model.personPowerAt1m! - withPhone.model.powerAt1m);
  });

  it("still gets a low-hearing board's dB back before the fit", () => {
    const corrected: Room = JSON.parse(JSON.stringify(withPhone));
    corrected.receivers.find((r) => r.id === "r2")!.hearsLowDb = 7;
    const heard = readings(1.4, 1.4, [0, -7, 0, 0], -58);
    const miss = (p: { x: number; z: number }) => Math.hypot(p.x - 1.4, p.z - 1.4);
    expect(miss(locate(corrected, heard, "person")!)).toBeLessThan(0.3);
    expect(miss(locate(withPhone, heard, "person")!)).toBeGreaterThan(miss(locate(corrected, heard, "person")!));
  });
});

describe("a board that hears low", () => {
  it("is corrected before the fit, so it no longer pushes the tool away from itself", () => {
    const corrected: Room = JSON.parse(JSON.stringify(room));
    corrected.receivers.find((r) => r.id === "r2")!.hearsLowDb = 7;
    const heard = readings(1.4, 1.4, [0, -7, 0, 0]);
    const skewed = locate(room, heard)!;
    const fixed = locate(corrected, heard)!;
    const miss = (p: { x: number; z: number }) => Math.hypot(p.x - 1.4, p.z - 1.4);
    expect(miss(fixed)).toBeLessThan(0.3);
    expect(miss(skewed)).toBeGreaterThan(miss(fixed));
  });
});

describe("a shaded or weak beacon", () => {
  it("is placed from how the boards compare, not how loud it is", () => {
    // Every board hears it 10 dB down, as a beacon lying behind a TV does.
    const quiet = readings(2.0, 5.0, [-10, -10, -10, -10]);
    const fix = locate(room, quiet)!;
    expect(Math.hypot(fix.x - 2.0, fix.z - 5.0)).toBeLessThan(0.5);
    expect(fix.loudnessDb).toBe(-10);
    expect(fix.confidence).toBeGreaterThan(0.6);
  });

  it("keeps the room's own level for a beacon in the open", () => {
    expect(locate(room, readings(2.0, 5.0))!.loudnessDb).toBe(0);
  });
});

describe("boards fixed high on the wall", () => {
  // The same room with every board 2.2 m up and tools on 0.75 m tables, as in the workshop.
  const high: Room = { ...room, toolHeight: 0.75, receivers: room.receivers.map((r) => ({ ...r, y: 2.2 })) };
  // What each board reads of a beacon on a table at (x, z): the straight line up to it, not across the floor.
  const fromTable = (x: number, z: number): Heard[] => high.receivers.map((r) => {
    const d = Math.hypot(x - r.x, z - r.z, 2.2 - 0.75);
    return { receiverId: r.id, rssi: Math.round(high.model.powerAt1m - 10 * high.model.exponent * Math.log10(d)) };
  });

  it("places a tool near a board where it is, not pushed away by the board's height", () => {
    const near = { x: 1, z: 1 };
    const withHeights = locate(high, fromTable(near.x, near.z))!;
    const flat = locate(room, fromTable(near.x, near.z))!;
    const miss = (p: { x: number; z: number }) => Math.hypot(p.x - near.x, p.z - near.z);
    expect(miss(withHeights)).toBeLessThan(0.4);
    expect(miss(flat)).toBeGreaterThan(miss(withHeights));
  });

  it("still finds the middle of the room", () => {
    const p = locate(high, fromTable(3, 4))!;
    expect(Math.hypot(p.x - 3, p.z - 4)).toBeLessThan(0.4);
    expect(p.confidence).toBeGreaterThan(0.8);
  });

  it("changes nothing for a room whose boards have no height", () => {
    const tooHigh: Room = { ...room, toolHeight: 0.75 };
    expect(locate(tooHigh, readings(2, 6, [3, -3, 2, -2]))).toEqual(locate(room, readings(2, 6, [3, -3, 2, -2])));
  });
});

describe("how sure the fit says it is", () => {
  // The presentation room (2026-10-25): 3.7 x 7.35 m, a board in each corner, -46 dBm at 1 m, fade 3.6.
  const hall: Room = {
    id: "hall",
    name: "Hall",
    bounds: { minX: 0, maxX: 3.7, minZ: 0, maxZ: 7.35 },
    receivers: [
      { id: "r1", key: "k1k1k1k1k1k1k1k1", x: 0, z: 0 },
      { id: "r2", key: "k2k2k2k2k2k2k2k2", x: 3.7, z: 0 },
      { id: "r3", key: "k3k3k3k3k3k3k3k3", x: 3.7, z: 7.35 },
      { id: "r4", key: "k4k4k4k4k4k4k4k4", x: 0, z: 7.35 },
    ],
    model: { powerAt1m: -46, exponent: 3.6 },
  };
  const Sure = 0.7, Roughly = 0.3; // the phone's and the dashboard's words (RoomPositionText.cs)
  const heardAt = (x: number, z: number, db: number[] = []): Heard[] =>
    hall.receivers.map((r, i) => ({ receiverId: r.id, rssi: Math.round(-46 - 36 * Math.log10(Math.max(0.1, Math.hypot(x - r.x, z - r.z))) + (db[i] ?? 0)) }));

  it("is never sure with three boards: nothing is left over to check the answer", () => {
    const p = locate(hall, heardAt(1, 2).slice(0, 3))!;
    expect(p.confidence).toBeLessThan(Sure);
    expect(p.confidence).toBeGreaterThanOrEqual(Roughly);
  });

  it("stays sure of a clean fix from four boards", () => {
    expect(locate(hall, heardAt(1, 2))!.confidence).toBeGreaterThan(0.8);
  });

  it("is much less sure when one board is shaded, though the dB residual stays small", () => {
    // r1 10 dB down (a TV, a body): the dot lands about 1.5 m off. Before 2026-10-28 this read 0.9.
    const clean = locate(hall, heardAt(1, 2))!;
    const p = locate(hall, heardAt(1, 2, [-10]))!;
    expect(Math.hypot(p.x - 1, p.z - 2)).toBeGreaterThan(1);
    expect(p.confidence).toBeLessThan(Sure);
    expect(clean.confidence).toBeGreaterThan(0.8);
  });

  it("says sure far more often for good fixes than for fixes a metre or more off", () => {
    // 2000 spots, 2 dB of wobble, half of them with one board shaded by 6 to 14 dB. Over seeds and
    // room shapes (3.7 x 7.35, 8 x 12, 10 x 5 m) about 3 in 10 bad fixes still say "Sure" and about
    // 2 in 3 good ones do; the thresholds leave room for that spread.
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
    const good: number[] = [], bad: number[] = [];
    for (let k = 0; k < 2000; k++) {
      const x = 0.3 + rnd() * 3.1, z = 0.3 + rnd() * 6.7;
      const shaded = rnd() < 0.5 ? Math.floor(rnd() * 4) : -1, depth = 6 + rnd() * 8;
      const p = locate(hall, heardAt(x, z, [0, 1, 2, 3].map((i) => 2 * gauss() - (i === shaded ? depth : 0))))!;
      const error = Math.hypot(p.x - x, p.z - z);
      if (error < 0.5) good.push(p.confidence);
      if (error > 1.2) bad.push(p.confidence);
    }
    const sureShare = (c: number[]) => c.filter((v) => v >= Sure).length / c.length;
    // Before 2026-10-28 about 7 in 10 of the bad fixes said "Sure", and 9 in 10 good ones.
    expect(sureShare(bad)).toBeLessThan(0.4);
    expect(sureShare(good)).toBeGreaterThan(0.5);
  });
});
