import { describe, expect, it } from "vitest";
import { toPosition, toRoomPlan } from "./positions-mapper";

const beacon = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1";

describe("toPosition", () => {
  it("reads what the service writes", () => {
    const p = toPosition(beacon, { room: "workshop", x: 2.5, z: 4, confidence: 0.8, receivers: 4, at: { toDate: () => new Date(2026, 9, 22) } });
    expect(p).toMatchObject({ beaconId: beacon, roomId: "workshop", x: 2.5, z: 4, confidence: 0.8, receivers: 4 });
    expect(p.at?.getFullYear()).toBe(2026);
  });

  it("tells a phone from a tool, and takes anything else for a tool", () => {
    expect(toPosition("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:7", { room: "workshop", x: 1, z: 2, confidence: 0.8, receivers: 4, kind: "person" }).kind).toBe("person");
    expect(toPosition("b", { room: "workshop", x: 1, z: 2, confidence: 0.8, receivers: 4, kind: "tool" }).kind).toBe("tool");
    expect(toPosition("b", { room: "workshop", x: 1, z: 2, confidence: 0.8, receivers: 4 }).kind).toBe("tool");
  });

  it("survives a half-written document", () => {
    const p = toPosition(beacon, { x: "far", confidence: 7, receivers: -2 });
    expect(p).toMatchObject({ roomId: "", x: 0, z: 0, confidence: 1, receivers: 0, at: null });
  });
});

describe("toRoomPlan", () => {
  it("reads a room with its receivers", () => {
    const room = toRoomPlan("workshop", { name: "Workshop", bounds: { minX: 0, maxX: 6, minZ: 0, maxZ: 8 }, receivers: [{ id: "r1", x: 0, z: 0 }, "junk"] });
    expect(room).not.toBeNull();
    expect(room?.name).toBe("Workshop");
    expect(room?.bounds.maxZ).toBe(8);
    expect(room?.receivers).toEqual([{ id: "r1", x: 0, z: 0 }]);
  });

  it("refuses a room without a usable box", () => {
    expect(toRoomPlan("x", { name: "No box" })).toBeNull();
    expect(toRoomPlan("x", { bounds: { minX: 5, maxX: 1, minZ: 0, maxZ: 8 } })).toBeNull();
  });
});
