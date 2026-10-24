import { describe, expect, it } from "vitest";
import { applyLayout, publicRoom, type Room } from "./room.ts";

const room = (): Room => ({
  id: "workshop",
  name: "Workshop",
  bounds: { minX: 0, maxX: 6, minZ: 0, maxZ: 8 },
  model: { powerAt1m: -64, exponent: 2.8 },
  receivers: [
    { id: "r1", key: "m1r3d4b0hvgq7l5ynciszx8w", x: 0, z: 0 },
    { id: "r2", key: "dgcb3zu4frq2em5twps17hkn", x: 6, z: 0 },
    { id: "r3", key: "91eowgz865ilqdhxm0b2jfyp", x: 6, z: 8 },
    { id: "r4", key: "kg27breia9jcux5640wzhnmd", x: 0, z: 8 },
  ],
});

const layout = {
  name: "Presentation room",
  bounds: { minX: 0, maxX: 9, minZ: 0, maxZ: 12 },
  receivers: [
    { id: "r1", x: 9, z: 0 },
    { id: "r2", x: 0, z: 0 },
    { id: "r3", x: 0, z: 12 },
    { id: "r4", x: 9, z: 12 },
  ],
  model: { powerAt1m: -60, exponent: 2.5 },
};

describe("applyLayout", () => {
  it("moves the receivers and resizes the room, keeping the keys", () => {
    const r = room();
    expect(applyLayout(r, layout)).toEqual([]);
    expect(r.name).toBe("Presentation room");
    expect(r.bounds).toEqual({ minX: 0, maxX: 9, minZ: 0, maxZ: 12 });
    expect(r.model).toEqual({ powerAt1m: -60, exponent: 2.5 });
    expect(r.receivers.find((x) => x.id === "r1")).toEqual({ id: "r1", key: "m1r3d4b0hvgq7l5ynciszx8w", x: 9, z: 0 });
    expect(r.receivers.find((x) => x.id === "r3")).toEqual({ id: "r3", key: "91eowgz865ilqdhxm0b2jfyp", x: 0, z: 12 });
  });

  it("keeps the same object, so whoever holds the rooms list sees the change", () => {
    const r = room();
    const receivers = r.receivers;
    applyLayout(r, layout);
    expect(r.receivers).toBe(receivers);
  });

  it("takes a phone's own 1 m reading, and drops it when the page sends 0 for blank", () => {
    const r = room();
    expect(applyLayout(r, { ...layout, model: { ...layout.model, personPowerAt1m: -55 } })).toEqual([]);
    expect(r.model).toEqual({ powerAt1m: -60, exponent: 2.5, personPowerAt1m: -55 });
    expect(applyLayout(r, { ...layout, model: { ...layout.model, personPowerAt1m: 0 } })).toEqual([]);
    expect(r.model).toEqual({ powerAt1m: -60, exponent: 2.5 });
    expect(applyLayout(r, { ...layout, model: { ...layout.model, personPowerAt1m: 12 } })).toEqual(["model personPowerAt1m must be negative dBm"]);
  });

  it("leaves the model and name alone when they are not given", () => {
    const r = room();
    expect(applyLayout(r, { bounds: layout.bounds, receivers: layout.receivers })).toEqual([]);
    expect(r.name).toBe("Workshop");
    expect(r.model).toEqual({ powerAt1m: -64, exponent: 2.8 });
  });

  it("refuses an unknown receiver, a missing one, or one outside the room, and changes nothing", () => {
    const r = room();
    const before = JSON.stringify(r);
    expect(applyLayout(r, { ...layout, receivers: [...layout.receivers.slice(0, 3), { id: "r9", x: 0, z: 0 }] })).toEqual([
      "receivers: r9 is not a receiver of this room",
      "receivers: every receiver needs a place (missing r4)",
    ]);
    expect(applyLayout(r, { ...layout, receivers: layout.receivers.slice(0, 3) })).toEqual(["receivers: every receiver needs a place (missing r4)"]);
    expect(applyLayout(r, { ...layout, receivers: [...layout.receivers.slice(0, 3), { id: "r4", x: 10, z: 12 }] })).toEqual(["receivers: r4 is outside the room"]);
    expect(JSON.stringify(r)).toBe(before);
  });

  it("refuses a bad box, a bad model or a blank name", () => {
    const r = room();
    expect(applyLayout(r, { ...layout, bounds: { minX: 0, maxX: 0, minZ: 0, maxZ: 12 } })).toEqual(["bounds must be a box with min < max"]);
    expect(applyLayout(r, { ...layout, model: { powerAt1m: 5, exponent: 2 } })).toEqual(["model needs powerAt1m (negative dBm) and exponent (> 0)"]);
    expect(applyLayout(r, { ...layout, name: "  " })).toEqual(["name is missing"]);
    expect(applyLayout(r, "junk")).toEqual(["the layout must be an object"]);
  });

  it("refuses two receivers in the same place", () => {
    const r = room();
    const receivers = layout.receivers.map((x) => (x.id === "r2" ? { ...x, x: 9, z: 0 } : x)); // r2 on top of r1
    expect(applyLayout(r, { ...layout, receivers })).toEqual(["receivers: r1 and r2 are in the same place"]);
  });
});

describe("publicRoom", () => {
  it("drops the keys and nothing else", () => {
    const p = publicRoom(room());
    expect(p.receivers).toEqual([{ id: "r1", x: 0, z: 0 }, { id: "r2", x: 6, z: 0 }, { id: "r3", x: 6, z: 8 }, { id: "r4", x: 0, z: 8 }]);
    expect(JSON.stringify(p)).not.toContain("key");
    expect(p).toMatchObject({ id: "workshop", name: "Workshop", model: { powerAt1m: -64 } });
  });
});
