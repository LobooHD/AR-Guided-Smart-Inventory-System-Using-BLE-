import { describe, expect, it } from "vitest";
import { FreshMs, MinConfidence, nearestPlace, parsePlaces, whereabouts } from "./places.ts";

const places = parsePlaces({
  places: [
    { room: "workshop", name: "near receiver 1", x: 0, z: 0 },
    { room: "workshop", name: "middle of the room", x: 3, z: 4 },
    { room: "store", name: "by the door", x: 3, z: 4 },
  ],
});
const at = (x: number, z: number, more: object = {}) => ({ room: "workshop", x, z, confidence: 0.8, atMs: 1000, ...more });

describe("parsePlaces", () => {
  it("trims names and keeps the order", () => {
    expect(parsePlaces({ places: [{ room: " a ", name: " door ", x: 1, z: 2 }] })).toEqual([{ room: "a", name: "door", x: 1, z: 2 }]);
  });
  it.each([
    [{}, "non-empty"],
    [{ places: [] }, "non-empty"],
    [{ places: [{ name: "a", x: 0, z: 0 }] }, "no room"],
    [{ places: [{ room: "r", name: " ", x: 0, z: 0 }] }, "name"],
    [{ places: [{ room: "r", name: "x".repeat(81), x: 0, z: 0 }] }, "name"],
    [{ places: [{ room: "r", name: "a", x: "0", z: 0 }] }, "numbers"],
    [{ places: [{ room: "r", name: "a", x: 0, z: NaN }] }, "numbers"],
    [{ places: [{ room: "r", name: "a", x: 0, z: 0 }, { room: "r", name: "A", x: 1, z: 1 }] }, "twice"],
  ])("refuses %j", (data, message) => {
    expect(() => parsePlaces(data)).toThrow(message);
  });
  it("allows the same name in two rooms and a name of exactly 80 characters", () => {
    expect(parsePlaces({ places: [{ room: "a", name: "door", x: 0, z: 0 }, { room: "b", name: "door", x: 0, z: 0 }] })).toHaveLength(2);
    expect(parsePlaces({ places: [{ room: "a", name: "x".repeat(80), x: 0, z: 0 }] })).toHaveLength(1);
  });
});

describe("nearestPlace", () => {
  it("picks the closest place in the same room only", () => {
    expect(nearestPlace(at(2.9, 3.9), places)?.name).toBe("middle of the room");
    expect(nearestPlace(at(0.2, 0.1), places)?.name).toBe("near receiver 1");
    expect(nearestPlace({ room: "store", x: 0, z: 0 }, places)?.name).toBe("by the door");
    expect(nearestPlace({ room: "yard", x: 0, z: 0 }, places)).toBeNull();
  });
  it("gives a tie to the earlier place", () => {
    expect(nearestPlace(at(1.5, 2), places)?.name).toBe("near receiver 1");
  });
  it("always returns one of the listed names, wherever the point is", () => {
    const names = new Set(places.map((p) => p.name));
    for (let i = 0; i < 500; i++) {
      const p = nearestPlace(at((i * 37) % 101 - 50, (i * 53) % 97 - 48), places);
      expect(names.has(p!.name)).toBe(true);
    }
  });
});

describe("whereabouts", () => {
  it("names a place for a confident, fresh position", () => {
    expect(whereabouts(at(3, 4), places, 1000)).toEqual({ kind: "place", place: "middle of the room", fresh: true });
  });
  it("only names the room when confidence is under the limit", () => {
    expect(whereabouts(at(3, 4, { confidence: MinConfidence - 0.01 }), places, 1000)).toEqual({ kind: "room-only", room: "workshop", fresh: true });
    expect(whereabouts(at(3, 4, { confidence: MinConfidence }), places, 1000).kind).toBe("place");
  });
  it("only names the room when the room has no places", () => {
    expect(whereabouts(at(3, 4, { room: "yard" }), places, 1000)).toEqual({ kind: "room-only", room: "yard", fresh: true });
  });
  it("marks an old position as not fresh, exactly past the limit", () => {
    expect(whereabouts(at(3, 4), places, 1000 + FreshMs)).toMatchObject({ fresh: true });
    expect(whereabouts(at(3, 4), places, 1001 + FreshMs)).toMatchObject({ fresh: false });
  });
  it("knows nothing without a position or with broken numbers", () => {
    expect(whereabouts(null, places, 0)).toEqual({ kind: "unknown" });
    expect(whereabouts(at(NaN, 4), places, 0)).toEqual({ kind: "unknown" });
    expect(whereabouts(at(3, Infinity), places, 0)).toEqual({ kind: "unknown" });
  });
});
